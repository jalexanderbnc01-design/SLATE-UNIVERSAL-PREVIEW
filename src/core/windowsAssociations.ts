import { FORMAT_REGISTRY } from "./compatibilityRegistry";
import type { FormatCategory, FormatDefinition } from "./types";

export interface WindowsAssociationEntry {
  ext: string;
  category: FormatCategory;
  rendererId: string;
  engine: string;
  compatibilityLevel: FormatDefinition["compatibilityLevel"];
  supportStatus: FormatDefinition["supportStatus"];
  mimeType: string;
  progId: string;
  description: string;
}

// Formats excluded from auto-registration: executables/scripts, unrendered proprietary CAD/BIM/design containers, and partial experimental streams.
const EXCLUDED_FROM_ASSOCIATION = new Set<string>([
  "EXE",
  "DLL",
  "MSI",
  "APK",
  "BAT",
  "SH",
  "DWG",
  "DGN",
  "RVT",
  "RFA",
  "NWD",
  "NWC",
  "BLEND",
  "STEP",
  "STP",
  "IGES",
  "IGS",
  "BREP",
  "RAR",
  "7Z",
  "GZ",
  "TAR",
  "MDB",
  "MIDI",
  "MID",
  "PSD",
  "PSB",
  "FIG",
  "SKETCH",
  "XD",
  "AFDESIGN",
  "MKV",
  "AVI",
  "WMV",
  "DOC",
  "RTF",
  "ODT",
  "PPT",
  "ODP",
  "LAZ",
  "E57",
  "GEOTIFF",
  "TIFF",
  "HEIC",
  "EPS",
  "AI",
  "DDS",
  "KTX2",
  "WOFF2",
  "MSG",
  "UPROJECT",
  "UNITY",
  "AEP",
  "PRPROJ"
]);

const MIME_MAP: Record<string, string> = {
  PNG: "image/png",
  JPG: "image/jpeg",
  JPEG: "image/jpeg",
  WEBP: "image/webp",
  BMP: "image/bmp",
  GIF: "image/gif",
  ICO: "image/x-icon",
  AVIF: "image/avif",
  SVG: "image/svg+xml",
  PDF: "application/pdf",
  TXT: "text/plain",
  LOG: "text/plain",
  MD: "text/markdown",
  MDX: "text/markdown",
  DOCX: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  XLSX: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  XLS: "application/vnd.ms-excel",
  ODS: "application/vnd.oasis.opendocument.spreadsheet",
  CSV: "text/csv",
  TSV: "text/tab-separated-values",
  PPTX: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  JSON: "application/json",
  XML: "application/xml",
  YAML: "text/yaml",
  YML: "text/yaml",
  MP3: "audio/mpeg",
  WAV: "audio/wav",
  OGG: "audio/ogg",
  AAC: "audio/aac",
  M4A: "audio/mp4",
  FLAC: "audio/flac",
  OPUS: "audio/opus",
  MP4: "video/mp4",
  WEBM: "video/webm",
  MOV: "video/quicktime",
  M4V: "video/mp4",
  HTML: "text/html",
  HTM: "text/html",
  CSS: "text/css",
  JS: "text/javascript",
  ZIP: "application/zip",
  GLB: "model/gltf-binary",
  GLTF: "model/gltf+json",
  STL: "model/stl",
  OBJ: "model/obj",
  GEOJSON: "application/geo+json",
  KML: "application/vnd.google-earth.kml+xml",
  KMZ: "application/vnd.google-earth.kmz",
  EML: "message/rfc822"
};

export const CURATED_WINDOWS_ASSOCIATIONS: WindowsAssociationEntry[] = FORMAT_REGISTRY.filter(
  (def) =>
    !EXCLUDED_FROM_ASSOCIATION.has(def.ext.toUpperCase()) &&
    ["L4", "L5", "L6"].includes(def.compatibilityLevel) &&
    (def.supportStatus === "Native support" || def.supportStatus === "Library support")
).map((def) => ({
  ext: def.ext.toUpperCase(),
  category: def.category,
  rendererId: def.rendererId,
  engine: def.library,
  compatibilityLevel: def.compatibilityLevel,
  supportStatus: def.supportStatus,
  mimeType: MIME_MAP[def.ext.toUpperCase()] || "application/octet-stream",
  progId: `Slate.UniversalPreview.${def.ext.toUpperCase()}`,
  description: `Slate Universal Preview — ${def.category} (.${def.ext.toLowerCase()})`
}));

export const EXCLUDED_ASSOCIATION_FORMATS: FormatDefinition[] = FORMAT_REGISTRY.filter((def) =>
  EXCLUDED_FROM_ASSOCIATION.has(def.ext.toUpperCase())
);

const CURATED_EXT_SET = new Set(CURATED_WINDOWS_ASSOCIATIONS.map((a) => a.ext));

export function isCuratedWindowsAssociation(ext: string): boolean {
  return CURATED_EXT_SET.has(ext.replace(/^\./, "").toUpperCase());
}
