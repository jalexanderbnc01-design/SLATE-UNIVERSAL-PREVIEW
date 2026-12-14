import type { ConversionJob, FileSessionItem } from "../core/types";
import { conversionEngine, getAvailableConversions } from "../services/conversionEngine";
import type {
  AssociationStatusRow,
  ContextMenuState,
  HostFileMetadata,
  HostOpenEvent,
  HostOpenedFile,
  HostOperationResult,
  HostRuntimeInfo,
  UniversalPreviewHost
} from "./universalHost";

export interface SlateElectronBridge {
  version: string;
  platform: string;
  openFileDialog: (multiple: boolean) => Promise<HostFileMetadata[]>;
  approveAndReadFileMeta: (filePath: string) => Promise<HostFileMetadata>;
  readFileRange: (filePath: string, offset: number, length: number) => Promise<ArrayBuffer>;
  readApprovedFileFull: (filePath: string, maxBytes: number) => Promise<ArrayBuffer>;
  showInFolder: (filePath: string) => Promise<HostOperationResult>;
  openExternalPath: (filePath: string) => Promise<HostOperationResult>;
  onOpenFileEvent: (cb: (ev: HostOpenEvent) => void) => () => void;
  getPendingOpenEvents: () => Promise<HostOpenEvent[]>;
  requestNewWindow: (opts: { mode: "workspace" | "quick"; filePath?: string }) => Promise<HostOperationResult>;
  promoteToWorkspace: (filePath?: string) => Promise<HostOperationResult>;
  setAlwaysOnTop: (enabled: boolean) => Promise<boolean>;
  setAllowMultipleWindows: (enabled: boolean) => Promise<void>;
  getAssociationStatus: (extensions: string[]) => Promise<AssociationStatusRow[]>;
  registerAssociations: (extensions: string[]) => Promise<HostOperationResult>;
  removeAssociations: (extensions: string[]) => Promise<HostOperationResult>;
  openWindowsDefaultApps: () => Promise<HostOperationResult>;
  getContextMenuStatus: () => Promise<ContextMenuState>;
  setContextMenuActions: (actions: Array<"preview" | "open" | "inspect" | "compare">) => Promise<HostOperationResult>;
}

declare global {
  interface Window {
    SlateElectronAPI?: SlateElectronBridge;
  }
}

const MAX_DIRECT_READ_BYTES = 256 * 1024 * 1024;

function guessMimeFromExt(name: string): string {
  const ext = (name.split(".").pop() || "").toLowerCase();
  const map: Record<string, string> = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
    gif: "image/gif",
    svg: "image/svg+xml",
    pdf: "application/pdf",
    mp3: "audio/mpeg",
    wav: "audio/wav",
    ogg: "audio/ogg",
    mp4: "video/mp4",
    webm: "video/webm",
    json: "application/json",
    csv: "text/csv",
    txt: "text/plain",
    html: "text/html"
  };
  return map[ext] || "application/octet-stream";
}

export class ElectronHostAdapter implements UniversalPreviewHost {
  private get api(): SlateElectronBridge {
    if (!window.SlateElectronAPI) {
      throw new Error("SlateElectronAPI preload bridge is not available.");
    }
    return window.SlateElectronAPI;
  }

  getRuntimeInfo(): HostRuntimeInfo {
    return {
      kind: "electron",
      platform: this.api.platform || "win32",
      version: this.api.version || "9.0.0-desktop",
      supportsNativeFilePaths: true,
      supportsAssociations: this.api.platform === "win32",
      supportsContextMenu: this.api.platform === "win32",
      supportsAlwaysOnTop: true
    };
  }

  private async materializeFile(meta: HostFileMetadata): Promise<HostOpenedFile | null> {
    if (!meta.isReadable) return null;
    // For huge files >256MB, read initial slice while preserving exact reported size metadata
    const buf =
      meta.sizeBytes <= MAX_DIRECT_READ_BYTES
        ? await this.api.readApprovedFileFull(meta.path, MAX_DIRECT_READ_BYTES)
        : await this.api.readFileRange(meta.path, 0, Math.min(meta.sizeBytes, 8 * 1024 * 1024));
    const file = new File([buf], meta.name, {
      type: guessMimeFromExt(meta.name),
      lastModified: meta.modifiedAt || Date.now()
    });
    return {
      file,
      localPath: meta.path,
      sourceLabel: "Windows Explorer"
    };
  }

  async openFile(): Promise<HostOpenedFile | null> {
    const metas = await this.api.openFileDialog(false);
    if (!metas.length) return null;
    return this.materializeFile(metas[0]);
  }

  async openMultipleFiles(): Promise<HostOpenedFile[]> {
    const metas = await this.api.openFileDialog(true);
    const results: HostOpenedFile[] = [];
    for (const m of metas) {
      const opened = await this.materializeFile(m);
      if (opened) results.push(opened);
    }
    return results;
  }

  async openLocalPath(filePath: string): Promise<HostOpenedFile | null> {
    const meta = await this.api.approveAndReadFileMeta(filePath);
    if (!meta.isReadable) {
      throw new Error(meta.error || `Cannot read file at path: ${filePath}`);
    }
    return this.materializeFile(meta);
  }

  async readFileMetadata(fileOrPath: File | string): Promise<HostFileMetadata> {
    if (typeof fileOrPath === "string") {
      return this.api.approveAndReadFileMeta(fileOrPath);
    }
    return {
      path: fileOrPath.name,
      name: fileOrPath.name,
      sizeBytes: fileOrPath.size,
      modifiedAt: fileOrPath.lastModified,
      isReadable: true
    };
  }

  async readFileRange(fileOrPath: File | string, offset: number, length: number): Promise<Uint8Array> {
    if (typeof fileOrPath === "string") {
      return new Uint8Array(await this.api.readFileRange(fileOrPath, offset, length));
    }
    const end = Math.min(fileOrPath.size, Math.max(0, offset) + Math.max(0, length));
    return new Uint8Array(await fileOrPath.slice(Math.max(0, offset), end).arrayBuffer());
  }

  async openFileLocation(filePath?: string): Promise<HostOperationResult> {
    if (!filePath) return { ok: false, message: "No native filesystem path associated with this item." };
    return this.api.showInFolder(filePath);
  }

  async openWithExternalApplication(item: FileSessionItem): Promise<HostOperationResult> {
    if (item.localPath) {
      return this.api.openExternalPath(item.localPath);
    }
    return { ok: false, message: "Item does not have a native filesystem path." };
  }

  onOpenFileEvent(handler: (ev: HostOpenEvent) => void): () => void {
    return this.api.onOpenFileEvent(handler);
  }

  async getPendingOpenEvents(): Promise<HostOpenEvent[]> {
    return this.api.getPendingOpenEvents();
  }

  async requestNewPreviewWindow(options: { mode: "workspace" | "quick"; filePath?: string }): Promise<HostOperationResult> {
    return this.api.requestNewWindow(options);
  }

  async promoteToFullWorkspace(filePath?: string): Promise<HostOperationResult> {
    return this.api.promoteToWorkspace(filePath);
  }

  async setAlwaysOnTop(enabled: boolean): Promise<boolean> {
    return this.api.setAlwaysOnTop(enabled);
  }

  async setAllowMultipleWindows(enabled: boolean): Promise<void> {
    await this.api.setAllowMultipleWindows(enabled);
  }

  async getAssociationStatus(extensions: string[]): Promise<AssociationStatusRow[]> {
    return this.api.getAssociationStatus(extensions);
  }

  async registerSupportedFileAssociations(extensions: string[]): Promise<HostOperationResult> {
    return this.api.registerAssociations(extensions);
  }

  async removeFileAssociations(extensions: string[]): Promise<HostOperationResult> {
    return this.api.removeAssociations(extensions);
  }

  async openWindowsDefaultApps(): Promise<HostOperationResult> {
    return this.api.openWindowsDefaultApps();
  }

  async getContextMenuStatus(): Promise<ContextMenuState> {
    return this.api.getContextMenuStatus();
  }

  async setContextMenuActions(actions: Array<"preview" | "open" | "inspect" | "compare">): Promise<HostOperationResult> {
    return this.api.setContextMenuActions(actions);
  }

  async requestLocalConversion(item: FileSessionItem, targetFormat: string): Promise<ConversionJob | null> {
    const route = getAvailableConversions(item.ext).find((r) => r.targetFormat === targetFormat.toUpperCase());
    if (!route) return null;
    return conversionEngine.runConversion(item, route);
  }
}
