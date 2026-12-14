import type { ConversionJob, FileSessionItem } from "../core/types";
import { conversionEngine, getAvailableConversions } from "../services/conversionEngine";
import { downloadBlob } from "../services/exportService";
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

export class BrowserHostAdapter implements UniversalPreviewHost {
  private pickViaInput(multiple: boolean): Promise<HostOpenedFile[]> {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.multiple = multiple;
      input.hidden = true;
      document.body.appendChild(input);

      const cleanup = () => input.remove();
      input.addEventListener("change", () => {
        const list = Array.from(input.files || []).map((file) => ({
          file,
          sourceLabel: "Local File" as const
        }));
        cleanup();
        resolve(list);
      });
      input.addEventListener("cancel", () => {
        cleanup();
        resolve([]);
      });
      input.click();
    });
  }

  getRuntimeInfo(): HostRuntimeInfo {
    return {
      kind: "browser",
      platform: typeof navigator !== "undefined" ? navigator.platform : "web",
      version: "9.0.0-web",
      supportsNativeFilePaths: false,
      supportsAssociations: false,
      supportsContextMenu: false,
      supportsAlwaysOnTop: false
    };
  }

  async openFile(): Promise<HostOpenedFile | null> {
    const picked = await this.pickViaInput(false);
    return picked[0] || null;
  }

  async openMultipleFiles(): Promise<HostOpenedFile[]> {
    return this.pickViaInput(true);
  }

  async readFileMetadata(fileOrPath: File | string): Promise<HostFileMetadata> {
    if (typeof fileOrPath === "string") {
      return {
        path: fileOrPath,
        name: fileOrPath.split(/[\\/]/).pop() || fileOrPath,
        sizeBytes: 0,
        modifiedAt: 0,
        isReadable: false,
        error: "Direct filesystem paths require the Slate Electron desktop host."
      };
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
      throw new Error("Browser runtime cannot read raw filesystem paths directly.");
    }
    const end = Math.min(fileOrPath.size, Math.max(0, offset) + Math.max(0, length));
    return new Uint8Array(await fileOrPath.slice(Math.max(0, offset), end).arrayBuffer());
  }

  async openFileLocation(): Promise<HostOperationResult> {
    return {
      ok: false,
      unsupportedInBrowser: true,
      message: "Show in File Explorer is only available in the Slate Electron desktop application."
    };
  }

  async openWithExternalApplication(item: FileSessionItem): Promise<HostOperationResult> {
    if (item.demo || !item.file) {
      return { ok: false, message: "Demo item is generated locally. Add a local file to download or open externally." };
    }
    downloadBlob(item.file, item.name);
    return { ok: true, message: `Triggered local browser download for ${item.name}` };
  }

  onOpenFileEvent(_handler: (ev: HostOpenEvent) => void): () => void {
    return () => {};
  }

  async getPendingOpenEvents(): Promise<HostOpenEvent[]> {
    return [];
  }

  async requestNewPreviewWindow(options: { mode: "workspace" | "quick"; filePath?: string }): Promise<HostOperationResult> {
    return {
      ok: false,
      unsupportedInBrowser: true,
      message: `Separate native OS ${options.mode} windows require Electron desktop host; using in-app view.`
    };
  }

  async promoteToFullWorkspace(): Promise<HostOperationResult> {
    return { ok: true, message: "Promoted to Full Workspace view in browser." };
  }

  async setAlwaysOnTop(): Promise<boolean> {
    return false;
  }

  async setAllowMultipleWindows(): Promise<void> {}

  async getAssociationStatus(extensions: string[]): Promise<AssociationStatusRow[]> {
    return extensions.map((ext) => ({
      ext: ext.toUpperCase(),
      progId: `Slate.UniversalPreview.${ext.toUpperCase()}`,
      registeredBySlate: false,
      currentDefaultProgId: null,
      statusDetail: "Browser-only runtime (Windows registry inspection unavailable)"
    }));
  }

  async registerSupportedFileAssociations(): Promise<HostOperationResult> {
    return {
      ok: false,
      unsupportedInBrowser: true,
      message: "Windows File Association registration requires the installed Slate Windows Desktop app."
    };
  }

  async removeFileAssociations(): Promise<HostOperationResult> {
    return {
      ok: false,
      unsupportedInBrowser: true,
      message: "Windows File Association removal requires the installed Slate Windows Desktop app."
    };
  }

  async openWindowsDefaultApps(): Promise<HostOperationResult> {
    return {
      ok: false,
      unsupportedInBrowser: true,
      message: "Opening Windows Default Apps settings requires the Windows Desktop host."
    };
  }

  async getContextMenuStatus(): Promise<ContextMenuState> {
    return {
      supported: false,
      platform: "browser",
      enabledActions: [],
      error: "Explorer context menu requires the Windows Desktop host."
    };
  }

  async setContextMenuActions(): Promise<HostOperationResult> {
    return {
      ok: false,
      unsupportedInBrowser: true,
      message: "Windows Explorer context menu integration requires the Windows Desktop host."
    };
  }

  async requestLocalConversion(item: FileSessionItem, targetFormat: string): Promise<ConversionJob | null> {
    const route = getAvailableConversions(item.ext).find((r) => r.targetFormat === targetFormat.toUpperCase());
    if (!route) return null;
    return conversionEngine.runConversion(item, route);
  }
}
