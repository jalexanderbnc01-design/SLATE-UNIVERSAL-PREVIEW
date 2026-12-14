import type { ConversionJob, FileSessionItem } from "../core/types";

export interface HostFileMetadata {
  path: string;
  name: string;
  sizeBytes: number;
  modifiedAt: number;
  createdAt?: number;
  isReadable: boolean;
  isNetworkPath?: boolean;
  error?: string;
}

export interface HostOpenedFile {
  file: File;
  localPath?: string;
  sourceLabel?: FileSessionItem["sourceLabel"];
}

export interface HostOpenEvent {
  paths: string[];
  mode: "workspace" | "quick" | "inspect" | "compare";
  source: "cli" | "second-instance" | "explorer" | "open-with" | "bridge";
}

export interface AssociationStatusRow {
  ext: string;
  progId: string;
  registeredBySlate: boolean;
  currentDefaultProgId: string | null;
  statusDetail: string;
}

export interface ContextMenuState {
  supported: boolean;
  platform: string;
  enabledActions: Array<"preview" | "open" | "inspect" | "compare">;
  error?: string;
}

export interface HostOperationResult {
  ok: boolean;
  message: string;
  unsupportedInBrowser?: boolean;
}

export interface HostRuntimeInfo {
  kind: "browser" | "electron";
  platform: string;
  version: string;
  supportsNativeFilePaths: boolean;
  supportsAssociations: boolean;
  supportsContextMenu: boolean;
  supportsAlwaysOnTop: boolean;
}

export interface UniversalPreviewHost {
  getRuntimeInfo(): HostRuntimeInfo;
  openFile(): Promise<HostOpenedFile | null>;
  openMultipleFiles(): Promise<HostOpenedFile[]>;
  openLocalPath?(filePath: string): Promise<HostOpenedFile | null>;
  readFileMetadata(fileOrPath: File | string): Promise<HostFileMetadata>;
  readFileRange(fileOrPath: File | string, offset: number, length: number): Promise<Uint8Array>;
  openFileLocation(filePath?: string): Promise<HostOperationResult>;
  openWithExternalApplication(item: FileSessionItem): Promise<HostOperationResult>;
  onOpenFileEvent(handler: (ev: HostOpenEvent) => void): () => void;
  getPendingOpenEvents(): Promise<HostOpenEvent[]>;
  requestNewPreviewWindow(options: { mode: "workspace" | "quick"; filePath?: string }): Promise<HostOperationResult>;
  promoteToFullWorkspace(filePath?: string): Promise<HostOperationResult>;
  setAlwaysOnTop(enabled: boolean): Promise<boolean>;
  setAllowMultipleWindows(enabled: boolean): Promise<void>;
  getAssociationStatus(extensions: string[]): Promise<AssociationStatusRow[]>;
  registerSupportedFileAssociations(extensions: string[]): Promise<HostOperationResult>;
  removeFileAssociations(extensions: string[]): Promise<HostOperationResult>;
  openWindowsDefaultApps(): Promise<HostOperationResult>;
  getContextMenuStatus(): Promise<ContextMenuState>;
  setContextMenuActions(actions: Array<"preview" | "open" | "inspect" | "compare">): Promise<HostOperationResult>;
  requestLocalConversion(item: FileSessionItem, targetFormat: string): Promise<ConversionJob | null>;
}
