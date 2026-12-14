import type { RendererDescriptor } from "./types";

const initialDescriptors: RendererDescriptor[] = [
  {
    id: "image",
    name: "Image Renderer",
    category: "Images",
    extensions: ["PNG", "JPG", "JPEG", "WEBP", "BMP", "GIF", "ICO", "AVIF", "TIFF", "HEIC"],
    library: "Browser Image + Canvas2D",
    version: "1.0.0",
    compatibilityLevel: "L5",
    supportStatus: "Native support",
    description: "Zoom, rotate, crop preview, R/G/B/Luma channel isolation, live RGB histogram, transparency grid.",
    dependencies: ["Browser Canvas2D"],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/imageRenderer")).mountImageRenderer
  },
  {
    id: "vector",
    name: "Vector Graphics Renderer",
    category: "Vector graphics",
    extensions: ["SVG"],
    library: "DOMPurify + SVG Viewport",
    version: "1.0.0",
    compatibilityLevel: "L5",
    supportStatus: "Native support",
    description: "Sanitized SVG vector preview with zoom, transparency toggle, and XML source switch.",
    dependencies: ["dompurify"],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/vectorRenderer")).mountVectorRenderer
  },
  {
    id: "pdf",
    name: "PDF Document Renderer",
    category: "Documents",
    extensions: ["PDF"],
    library: "PDF.js (pdfjs-dist)",
    version: "6.5.x",
    compatibilityLevel: "L5",
    supportStatus: "Library support",
    description: "Multi-page PDF canvas rendering, page thumbnails, fit-width, text extraction, and in-document search.",
    dependencies: ["pdfjs-dist"],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/documentRenderer")).mountPdfRenderer
  },
  {
    id: "docx",
    name: "DOCX Document Renderer",
    category: "Documents",
    extensions: ["DOCX"],
    library: "Mammoth.js + DOMPurify",
    version: "1.13.x",
    compatibilityLevel: "L5",
    supportStatus: "Library support",
    description: "Converts Word DOCX documents into sanitized, read-only HTML and extracts document outline.",
    dependencies: ["mammoth", "dompurify"],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/documentRenderer")).mountDocxRenderer
  },
  {
    id: "markdown",
    name: "Markdown Renderer",
    category: "Documentation",
    extensions: ["MD", "MDX"],
    library: "Marked + DOMPurify",
    version: "18.x",
    compatibilityLevel: "L5",
    supportStatus: "Library support",
    description: "Sanitized Markdown document rendering with heading outline and raw source toggle.",
    dependencies: ["marked", "dompurify"],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/documentRenderer")).mountMarkdownRenderer
  },
  {
    id: "text-extract",
    name: "Document Text Extractor",
    category: "Documents",
    extensions: ["RTF", "ODT", "DOC"],
    library: "JSZip / RTF Stripper",
    version: "1.0.0",
    compatibilityLevel: "L3",
    supportStatus: "Experimental",
    description: "Safely extracts readable text from ODT XML, RTF control streams, or legacy binary DOC files.",
    dependencies: ["jszip"],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/documentRenderer")).mountTextExtractRenderer
  },
  {
    id: "spreadsheet",
    name: "Spreadsheet Renderer",
    category: "Spreadsheets",
    extensions: ["XLSX", "XLS", "ODS", "CSV", "TSV"],
    library: "SheetJS (xlsx)",
    version: "0.18.5",
    compatibilityLevel: "L5",
    supportStatus: "Library support",
    description: "Workbook sheet tabs, row/column navigation, filtering, and cell formula/value inspection.",
    dependencies: ["xlsx"],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/spreadsheetRenderer")).mountSpreadsheetRenderer
  },
  {
    id: "presentation",
    name: "Presentation Renderer",
    category: "Presentations",
    extensions: ["PPTX", "ODP", "PPT"],
    library: "JSZip + XML Slide Parser",
    version: "1.0.0",
    compatibilityLevel: "L4",
    supportStatus: "Library support",
    description: "Extracts slide titles, body text, and speaker notes from PPTX/ODP decks with slide navigation.",
    dependencies: ["jszip"],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/presentationRenderer")).mountPresentationRenderer
  },
  {
    id: "media",
    name: "Retro Audio & Video Renderer",
    category: "Audio",
    extensions: ["MP3", "WAV", "FLAC", "AAC", "OGG", "M4A", "OPUS", "MP4", "WEBM", "MOV", "M4V", "MKV", "AVI"],
    library: "Retro Hardware UI + Web Audio API",
    version: "2.0.0",
    compatibilityLevel: "L5",
    supportStatus: "Native support",
    description: "Preserved satin-silver retro MP3/MP4 devices with live Web Audio spectrum/waveform, speed, frame-step, and fullscreen.",
    dependencies: ["HTML5 Media", "Web Audio API"],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/mediaRenderer")).mountMediaRenderer
  },
  {
    id: "code",
    name: "Code & Web Inspector",
    category: "Programming",
    extensions: ["HTML", "HTM", "CSS", "JS", "JSX", "TS", "TSX", "PY", "C", "CPP", "H", "CS", "JAVA", "RS", "GO", "PHP", "SQL", "TXT", "LOG", "SH", "BAT", "TEX", "RST"],
    library: "Slate Code & Sandbox Engine",
    version: "1.0.0",
    compatibilityLevel: "L5",
    supportStatus: "Native support",
    description: "Syntax highlighting, line numbers, folding, in-file search, and script-disabled sandboxed HTML preview.",
    dependencies: ["dompurify"],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/codeRenderer")).mountCodeRenderer
  },
  {
    id: "structured",
    name: "Structured Data Renderer",
    category: "Structured data",
    extensions: ["JSON", "XML", "YAML", "YML", "TOML", "INI", "GEOJSON", "KML", "KMZ"],
    library: "JSON / DOMParser / js-yaml",
    version: "1.0.0",
    compatibilityLevel: "L5",
    supportStatus: "Library support",
    description: "Interactive collapsible tree view, schema stats, validation, and formatted code inspection.",
    dependencies: ["js-yaml", "jszip"],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/structuredDataRenderer")).mountStructuredDataRenderer
  },
  {
    id: "database",
    name: "SQLite Database Renderer",
    category: "Databases",
    extensions: ["DB", "SQLITE", "SQLITE3"],
    library: "sql.js (SQLite WASM)",
    version: "1.17.x",
    compatibilityLevel: "L5",
    supportStatus: "Library support",
    description: "Read-only SQLite table browser, CREATE TABLE schema viewer, record grid, and SELECT query console.",
    dependencies: ["sql.js", "sql-wasm.wasm"],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/databaseRenderer")).mountDatabaseRenderer
  },
  {
    id: "archive",
    name: "Archive Renderer",
    category: "Archives",
    extensions: ["ZIP", "TAR", "GZ", "7Z", "RAR"],
    library: "JSZip + TAR/Header Parser",
    version: "3.10.2",
    compatibilityLevel: "L5",
    supportStatus: "Library support",
    description: "Folder tree, compression statistics, expansion limits, and safe single-file preview inside ZIPs.",
    dependencies: ["jszip"],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/archiveRenderer")).mountArchiveRenderer
  },
  {
    id: "font",
    name: "Font Inspector",
    category: "Fonts",
    extensions: ["TTF", "OTF", "WOFF", "WOFF2"],
    library: "OpenType.js",
    version: "2.0.x",
    compatibilityLevel: "L5",
    supportStatus: "Library support",
    description: "Live sample typography, font size/weight controls, metrics, and interactive Unicode glyph map.",
    dependencies: ["opentype.js"],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/fontRenderer")).mountFontRenderer
  },
  {
    id: "model",
    name: "3D Model Renderer",
    category: "3D models",
    extensions: ["GLB", "GLTF", "OBJ", "STL", "FBX", "PLY", "DAE", "3MF"],
    library: "Three.js + Addon Loaders",
    version: "0.187.x",
    compatibilityLevel: "L5",
    supportStatus: "Library support",
    description: "WebGL PBR 3D viewport with OrbitControls, perspective/orthographic projection, wireframe, materials, and mesh stats.",
    dependencies: ["three"],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/modelRenderer")).mountModelRenderer
  },
  {
    id: "texture",
    name: "HDR / EXR / TGA Texture Renderer",
    category: "Textures",
    extensions: ["HDR", "EXR", "TGA"],
    library: "Three.js RGBE / EXR / TGA Loaders",
    version: "0.187.x",
    compatibilityLevel: "L4",
    supportStatus: "Library support",
    description: "Tone-mapped high-dynamic-range texture inspection with adjustable exposure.",
    dependencies: ["three"],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/textureRenderer")).mountTextureRenderer
  },
  {
    id: "design",
    name: "Design File Inspector",
    category: "Design",
    extensions: ["PSD", "PSB", "FIG", "SKETCH", "XD", "AFDESIGN"],
    library: "Header & Embedded Thumbnail Extractor",
    version: "1.0.0",
    compatibilityLevel: "L2",
    supportStatus: "Experimental",
    description: "Extracts PSD dimensions/channels or embedded Sketch/XD/Figma thumbnails and JSON structure without fake rendering.",
    dependencies: ["jszip"],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/designRenderer")).mountDesignRenderer
  },
  {
    id: "cad",
    name: "CAD Vector Renderer",
    category: "CAD",
    extensions: ["DXF", "DWG", "DGN"],
    library: "Slate DXF Parser + Three.js",
    version: "1.0.0",
    compatibilityLevel: "L4",
    supportStatus: "Library support",
    description: "Interactive WebGL DXF vector viewport with layer filtering, plan/isometric camera, and DWG header inspection.",
    dependencies: ["three"],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/cadRenderer")).mountCadRenderer
  },
  {
    id: "pointcloud",
    name: "Point Cloud 3D Renderer",
    category: "Point clouds",
    extensions: ["LAS", "LAZ", "E57", "PCD", "XYZ"],
    library: "Three.js Points + LAS/PCD Parser",
    version: "1.0.0",
    compatibilityLevel: "L4",
    supportStatus: "Library support",
    description: "3D WebGL point cloud viewer for LAS, PCD, and XYZ with RGB/elevation/intensity modes and point sizing.",
    dependencies: ["three"],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/pointCloudRenderer")).mountPointCloudRenderer
  },
  {
    id: "gis",
    name: "GIS Spatial Map Renderer",
    category: "GIS",
    extensions: ["GEOJSON", "KML", "KMZ", "SHP", "GPKG", "GEOTIFF"],
    library: "Slate GIS Canvas2D + Shapefile/GeoPackage",
    version: "1.0.0",
    compatibilityLevel: "L4",
    supportStatus: "Library support",
    description: "Interactive pan/zoom spatial map for GeoJSON, KML, KMZ, and ESRI Shapefiles plus GeoPackage and GeoTIFF inspection.",
    dependencies: ["jszip", "sql.js"],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/gisRenderer")).mountGisRenderer
  },
  {
    id: "bim",
    name: "BIM & Engineering Inspector",
    category: "BIM",
    extensions: ["IFC", "RVT", "RFA", "NWD", "NWC", "STEP", "STP", "IGES", "IGS", "BREP"],
    library: "STEP-SPF / IGES Parser + Three.js",
    version: "1.0.0",
    compatibilityLevel: "L4",
    supportStatus: "Library support",
    description: "Entity schema explorer and 3D Cartesian point preview for IFC, STEP, and IGES plus Revit/Navisworks header inspection.",
    dependencies: ["three"],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/bimEngineeringRenderer")).mountBimEngineeringRenderer
  },
  {
    id: "email",
    name: "Email Message Renderer",
    category: "Email",
    extensions: ["EML", "MBOX", "MSG"],
    library: "RFC822 Parser + DOMPurify Sandbox",
    version: "1.0.0",
    compatibilityLevel: "L4",
    supportStatus: "Library support",
    description: "Safe EML/MBOX email reader with header/attachment extraction, blocked remote tracking pixels, and sandboxed HTML view.",
    dependencies: ["dompurify"],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/emailRenderer")).mountEmailRenderer
  },
  {
    id: "executable",
    name: "Binary Executable & APK Inspector",
    category: "Executables",
    extensions: ["EXE", "DLL", "MSI", "APK"],
    library: "PE Header Parser + JSZip",
    version: "1.0.0",
    compatibilityLevel: "L4",
    supportStatus: "Library support",
    description: "Read-only inspection of Windows PE/COFF architecture, sections, DLL imports, and Android APK manifests.",
    dependencies: ["jszip"],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/binaryExecutableRenderer")).mountBinaryExecutableRenderer
  },
  {
    id: "project",
    name: "Project & Game Asset Inspector",
    category: "Project files",
    extensions: ["BLEND", "UPROJECT", "UNITY", "AEP", "PRPROJ"],
    library: "Unreal / Unity / Adobe Manifest Parser",
    version: "1.0.0",
    compatibilityLevel: "L4",
    supportStatus: "Library support",
    description: "Structured metadata, modules, and dependency inspection for Unreal, Unity, Blender, Premiere, and After Effects projects.",
    dependencies: ["jszip"],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/projectAssetRenderer")).mountProjectAssetRenderer
  },
  {
    id: "hex",
    name: "Hex & Binary Inspector",
    category: "Universal",
    extensions: ["*"],
    library: "Slate Hex Engine",
    version: "1.0.0",
    compatibilityLevel: "L3",
    supportStatus: "Native support",
    description: "Universal byte offset, hexadecimal, and ASCII inspector with read-only PE/ELF/APK header analysis.",
    dependencies: [],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => (await import("../renderers/hexRenderer")).mountHexRenderer
  }
];

class RendererRegistry {
  private map = new Map<string, RendererDescriptor>();
  private customIds = new Set<string>();

  constructor() {
    for (const d of initialDescriptors) {
      this.map.set(d.id, { ...d });
    }
  }

  list(): RendererDescriptor[] {
    return Array.from(this.map.values());
  }

  get(id: string): RendererDescriptor | undefined {
    return this.map.get(id);
  }

  register(descriptor: RendererDescriptor): void {
    if (!descriptor || typeof descriptor.id !== "string" || !descriptor.id.trim()) {
      throw new Error("Renderer plugin descriptor requires a non-empty id.");
    }
    if (typeof descriptor.load !== "function") {
      throw new Error(`Renderer plugin "${descriptor.id}" requires a lazy load() function.`);
    }
    const normalized: RendererDescriptor = {
      ...descriptor,
      id: descriptor.id.trim(),
      extensions: (descriptor.extensions || []).map((e) => e.replace(/^\./, "").trim().toUpperCase()).filter(Boolean),
      enabled: descriptor.enabled ?? true,
      lastLoadMs: null,
      lastError: null
    };
    this.map.set(normalized.id, normalized);
    this.customIds.add(normalized.id);
  }

  unregister(id: string): boolean {
    if (!this.customIds.has(id)) return false;
    this.customIds.delete(id);
    return this.map.delete(id);
  }

  findByExtension(ext: string, customOnly = false): RendererDescriptor | undefined {
    const clean = ext.replace(/^\./, "").trim().toUpperCase();
    if (!clean) return undefined;
    for (const desc of this.map.values()) {
      if (!desc.enabled) continue;
      if (customOnly && !this.customIds.has(desc.id)) continue;
      if (desc.extensions.includes(clean)) return desc;
    }
    return undefined;
  }

  setEnabled(id: string, enabled: boolean): void {
    const desc = this.map.get(id);
    if (desc) {
      if (id === "hex") return; // Hex fallback always stays enabled
      desc.enabled = enabled;
    }
  }

  syncDisabledList(disabledIds: string[]): void {
    const set = new Set(disabledIds);
    for (const desc of this.map.values()) {
      desc.enabled = desc.id === "hex" ? true : !set.has(desc.id);
    }
  }

  async testRenderer(id: string): Promise<{ ok: boolean; loadMs: number; message: string }> {
    const desc = this.map.get(id);
    if (!desc) return { ok: false, loadMs: 0, message: "Renderer not found." };
    const t0 = performance.now();
    try {
      const mountFn = await desc.load();
      const loadMs = Math.round(performance.now() - t0);
      desc.lastLoadMs = loadMs;
      desc.lastError = null;
      if (typeof mountFn !== "function") {
        throw new Error("Renderer module did not export a mount function");
      }
      return { ok: true, loadMs, message: `${desc.name} loaded cleanly in ${loadMs} ms.` };
    } catch (err) {
      const loadMs = Math.round(performance.now() - t0);
      const msg = err instanceof Error ? err.message : String(err);
      desc.lastLoadMs = loadMs;
      desc.lastError = msg;
      return { ok: false, loadMs, message: msg };
    }
  }
}

export const rendererRegistry = new RendererRegistry();
