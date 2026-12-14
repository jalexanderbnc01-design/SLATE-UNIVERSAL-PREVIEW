export type CompatibilityLevel = "L0" | "L1" | "L2" | "L3" | "L4" | "L5" | "L6";

export type SupportStatus =
  | "Native support"
  | "Library support"
  | "Experimental"
  | "Conversion required"
  | "External application required"
  | "Unsupported";

export type FormatCategory =
  | "Images"
  | "Vector graphics"
  | "Documents"
  | "Spreadsheets"
  | "Presentations"
  | "Audio"
  | "Video"
  | "3D models"
  | "CAD"
  | "BIM"
  | "GIS"
  | "Point clouds"
  | "Engineering"
  | "Design"
  | "Textures"
  | "Web"
  | "Programming"
  | "Structured data"
  | "Databases"
  | "Archives"
  | "Documentation"
  | "Fonts"
  | "Email"
  | "Executables"
  | "Project files"
  | "Other";

export type LibraryFilter = "all" | "recent" | "favorites" | "folders" | "document" | "media" | "model" | "code" | "data";
export type LibraryViewMode = "list" | "grid" | "thumbs";
export type LibrarySortBy = "recent" | "name" | "size" | "type";
export type InspectorTabId = "general" | "technical" | "structure" | "dependencies" | "activity";
export type UnitSystem = "m" | "cm" | "mm" | "in" | "ft";
export type VerificationStatus = "Untested" | "Passed" | "Partial" | "Failed";

export interface FormatDefinition {
  ext: string;
  category: FormatCategory;
  rendererId: string;
  compatibilityLevel: CompatibilityLevel;
  supportStatus: SupportStatus;
  library: string;
  notes: string;
  nativeSupport?: string;
  conversionRequirement?: string;
  knownLimitations?: string;
  testStatus?: VerificationStatus;
  lastVerifiedAt?: string;
}

export interface SignatureDetection {
  detectedType: string;
  detectedExtHint: string | null;
  mimeMatch: boolean;
  mismatchWarning: string | null;
  isTextLikely: boolean;
  magicHex: string;
}

export interface StructureNode {
  label: string;
  detail?: string;
  kind?: string;
  children?: StructureNode[];
}

export interface DependencyItem {
  name: string;
  kind: string;
  status: "Embedded" | "Linked" | "Missing" | "External";
}

export interface ResolvedDependency {
  id: string;
  parentFileId: string;
  parentFileName: string;
  referencedName: string;
  relativePath: string;
  dependencyType: string;
  availability: "Embedded" | "Resolved Locally" | "Missing" | "External" | "Blocked (Unsafe Path)";
  replacementFileName?: string;
  replacementSizeLabel?: string;
  children?: ResolvedDependency[];
}

export interface ActivityEvent {
  timestamp: string;
  event: string;
  detail: string;
  level: "info" | "warn" | "error";
}

export interface ExtractedMetadata {
  general: Record<string, string>;
  technical: Record<string, string>;
  structure: StructureNode[];
  dependencies: DependencyItem[];
  extractedText?: string;
}

export interface FileSessionItem {
  id: string;
  name: string;
  ext: string;
  category: FormatCategory;
  mime: string;
  sizeBytes: number;
  sizeLabel: string;
  modifiedAt: number;
  modifiedLabel: string;
  createdAt?: number;
  relativePath: string;
  localPath?: string;
  sourceLabel: "Demo Library" | "Local File" | "Sample Asset" | "Slate Bridge" | "Converted Artifact" | "Windows Explorer";
  demo: boolean;
  demoKind?: "atrium" | "portfolio" | "video" | "audio" | "schedule" | "code" | "render";
  sampleUrl?: string;
  file?: File;
  hashSha256?: string;
  signature?: SignatureDetection;
  compatibilityLevel: CompatibilityLevel;
  supportStatus: SupportStatus;
  favorite: boolean;
  collections: string[];
  lastOpenedAt: number;
  thumbnailDataUrl?: string;
  metadata?: ExtractedMetadata;
  activity: ActivityEvent[];
}

export interface AnnotationRecord {
  id: string;
  fileKey: string;
  createdAt: string;
  note: string;
  target?: string;
}

export interface BookmarkRecord {
  id: string;
  fileKey: string;
  label: string;
  target: string;
  createdAt: string;
}

export interface PreviewTab {
  tabId: string;
  fileId: string;
  rendererId: string;
  zoom: number;
  activeControlState: Record<string, string | number | boolean>;
}

export type ControlKind = "button" | "toggle" | "select" | "range" | "search" | "label";

export interface RendererControlDef {
  id: string;
  kind: ControlKind;
  label: string;
  title?: string;
  active?: boolean;
  value?: string | number;
  min?: number;
  max?: number;
  step?: number;
  options?: Array<{ value: string; label: string }>;
  placeholder?: string;
}

export interface RendererMountContext {
  fileItem: FileSessionItem;
  container: HTMLElement;
  stageEl: HTMLElement;
  signal: AbortSignal;
  memoryLimitMb: number;
  autoFit: boolean;
  measurementUnit?: UnitSystem;
  measurementScale?: number;
  onControlsChange: (controls: RendererControlDef[]) => void;
  onStatusChange: (status: string, engineLabel?: string) => void;
  onMetadataUpdate: (partial: Partial<ExtractedMetadata>) => void;
  onActivity: (event: string, detail: string, level?: "info" | "warn" | "error") => void;
  onToast: (msg: string, isError?: boolean) => void;
  onOpenFileRequest: () => void;
  onOpenExternalRequest: () => void;
  onSelectFileById: (id: string) => void;
  createObjectUrl: (blob: Blob) => string;
  getBytes: () => Promise<Uint8Array>;
  getText: (maxBytes?: number) => Promise<string>;
}

export interface RendererInstance {
  resize?: () => void;
  setZoom?: (zoom: number) => void;
  onControlAction?: (controlId: string, value: string | number | boolean) => void;
  captureScreenshot?: () => Promise<Blob | string | null>;
  extractText?: () => Promise<string | null>;
  jumpToTarget?: (target: string) => void;
  dispose: () => void;
}

export interface RendererDescriptor {
  id: string;
  name: string;
  category: FormatCategory | "Universal";
  extensions: string[];
  library: string;
  version: string;
  compatibilityLevel: CompatibilityLevel;
  supportStatus: SupportStatus;
  description: string;
  dependencies: string[];
  enabled: boolean;
  lastLoadMs: number | null;
  lastError: string | null;
  load: () => Promise<(ctx: RendererMountContext) => Promise<RendererInstance> | RendererInstance>;
}

export interface WorkspacePreferences {
  leftOpen: boolean;
  rightOpen: boolean;
  leftWidth: number;
  rightWidth: number;
  viewMode: LibraryViewMode;
  sortBy: LibrarySortBy;
  showGrid: boolean;
  highContrast: boolean;
  autoFit: boolean;
  disabledRenderers: string[];
  memoryLimitMb: number;
  collections: string[];
  measurementUnit: UnitSystem;
  measurementScale: number;
  allowMultipleWindows: boolean;
  quickPreviewAlwaysOnTop: boolean;
}

export type SlateOriginModule =
  | "Slate File Browser"
  | "Slate Evidence"
  | "Slate Notes"
  | "Slate Asset Manager"
  | "Slate Workspace"
  | "Slate AI"
  | "External Host";

export interface SlateOpenOptions {
  collection?: string;
  rendererId?: string;
  sourceModule?: SlateOriginModule;
  quickPreview?: boolean;
  compareWithCurrent?: boolean;
}

export interface SlateBridgeAPI {
  version: string;
  openFile: (file: File, options?: SlateOpenOptions) => Promise<string>;
  openFilePath: (filePath: string, options?: SlateOpenOptions) => Promise<string>;
  openFiles: (files: Array<File | string>, options?: SlateOpenOptions) => Promise<string[]>;
  switchRenderer: (rendererId: string) => Promise<boolean>;
  getMetadata: (fileId?: string) => Promise<ExtractedMetadata | null>;
  getThumbnail: (fileId?: string) => Promise<string | null>;
  getExtractedText: (fileId?: string) => Promise<string | null>;
  listSupportedFormats: () => FormatDefinition[];
  registerRendererPlugin?: (descriptor: RendererDescriptor) => void;
  getRuntimeHost: () => { runtime: "browser" | "electron"; version: string };
}

export type ExternalAppId =
  | "ffmpeg"
  | "libreoffice"
  | "blender"
  | "freecad"
  | "opencascade"
  | "ifcopenshell"
  | "gdal"
  | "pdal"
  | "imagemagick"
  | "inkscape";

export interface ExternalAppAdapter {
  id: ExternalAppId;
  name: string;
  installedVersion: string;
  executablePath: string;
  supportedFormats: string[];
  availableCommands: string[];
  connectionStatus: "Unavailable (Browser Runtime)" | "Connected (Verified)" | "Disconnected" | "Error";
  capabilities: string[];
  permissions: string[];
  lastExecution: string | null;
  lastError: string | null;
}

export interface ConversionSettings {
  quality: number;
  maxDimension?: number;
  backgroundFill?: "transparent" | "white" | "dark";
  preserveMetadata?: boolean;
  bypassCache?: boolean;
}

export interface ConversionJob {
  id: string;
  sourceFileId: string;
  sourceName: string;
  sourceFormat: string;
  targetFormat: string;
  providerId: string;
  providerLabel: string;
  providerAvailable: boolean;
  settings: ConversionSettings;
  status: "Queued" | "Processing" | "Completed" | "Cancelled" | "Failed";
  progress: number;
  error?: string;
  cachedHit?: boolean;
  createdAt: string;
  completedAt?: string;
  outputFileName?: string;
  outputMime?: string;
  outputSizeBytes?: number;
  outputBlob?: Blob;
}

export interface PreviewCacheEntry {
  cacheKey: string;
  fileHash: string;
  fileName: string;
  rendererVersion: string;
  kind: "thumbnail" | "conversion";
  thumbnailDataUrl?: string;
  artifactBlob?: Blob;
  artifactMime?: string;
  artifactName?: string;
  targetFormat?: string;
  sizeBytes: number;
  createdAt: number;
  lastAccessedAt: number;
  expiresAt: number;
}

export type BatchOperation =
  | "thumbnails"
  | "metadata"
  | "hashes"
  | "convert"
  | "extract-text"
  | "validate-compat"
  | "export-report";

export interface BatchJobItem {
  fileId: string;
  fileName: string;
  ext: string;
  operation: BatchOperation;
  status: "Queued" | "Running" | "Completed" | "Skipped" | "Cancelled" | "Failed";
  progress: number;
  resultSummary: string;
  error?: string;
}
