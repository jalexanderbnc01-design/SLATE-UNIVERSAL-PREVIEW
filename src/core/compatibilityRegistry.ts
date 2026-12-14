import type {
  CompatibilityLevel,
  FormatCategory,
  FormatDefinition,
  SupportStatus,
  VerificationStatus
} from "./types";

const definitions: FormatDefinition[] = [];

interface ExtraAuditMeta {
  nativeSupport: string;
  conversionRequirement: string;
  knownLimitations: string;
}

function registerGroup(
  exts: string[],
  category: FormatCategory,
  rendererId: string,
  compatibilityLevel: CompatibilityLevel,
  supportStatus: SupportStatus,
  library: string,
  notes: string,
  extra?: Partial<ExtraAuditMeta>
) {
  const nativeSupport =
    extra?.nativeSupport ??
    (supportStatus === "Native support"
      ? "Full browser native decode & render"
      : supportStatus === "Library support"
      ? `Client-side WASM / JS parser (${library})`
      : supportStatus === "Experimental"
      ? "Partial header / heuristic extraction only"
      : "No native browser geometry/codec support");

  const conversionRequirement =
    extra?.conversionRequirement ??
    (supportStatus === "Conversion required" || supportStatus === "External application required"
      ? "Requires verified desktop adapter or external conversion"
      : "None required for core inspection");

  const knownLimitations = extra?.knownLimitations ?? notes;

  for (const ext of exts) {
    definitions.push({
      ext: ext.toUpperCase(),
      category,
      rendererId,
      compatibilityLevel,
      supportStatus,
      library,
      notes,
      nativeSupport,
      conversionRequirement,
      knownLimitations,
      testStatus: "Untested",
      lastVerifiedAt: "—"
    });
  }
}

// Phase 1 — Core Preview
registerGroup(
  ["PNG", "JPG", "JPEG", "WEBP", "BMP", "GIF", "ICO", "AVIF"],
  "Images",
  "image",
  "L5",
  "Native support",
  "Browser Image + Canvas2D",
  "Full image preview, zoom, rotate, channel isolation, histogram, crop preview",
  {
    nativeSupport: "Full browser raster codec",
    conversionRequirement: "Optional Canvas2D export to PNG / WEBP / JPG",
    knownLimitations: "EXIF/ICC color profile transformations depend on host browser"
  }
);
registerGroup(
  ["TIFF", "HEIC"],
  "Images",
  "image",
  "L2",
  "Experimental",
  "Browser Image / Metadata",
  "Browser support varies by OS codec; falls back to metadata & hex if unsupported",
  {
    nativeSupport: "Limited OS-dependent browser decode",
    conversionRequirement: "ImageMagick desktop adapter -> PNG for cross-platform raster",
    knownLimitations: "Chrome/Firefox generally lack native HEIC/16-bit TIFF image decoding"
  }
);
registerGroup(
  ["SVG"],
  "Vector graphics",
  "vector",
  "L5",
  "Native support",
  "DOMPurify + Inline SVG",
  "Sanitized vector preview, zoom, grid overlay, and XML source view",
  {
    nativeSupport: "Native SVG DOM + DOMPurify sanitization",
    conversionRequirement: "Canvas2D -> PNG or Inkscape desktop adapter",
    knownLimitations: "Scripts and foreignObject tags are stripped for XSS isolation"
  }
);
registerGroup(
  ["EPS", "AI"],
  "Vector graphics",
  "hex",
  "L1",
  "Conversion required",
  "Header & Hex Inspector",
  "PostScript/Illustrator proprietary streams require Ghostscript/external conversion",
  {
    nativeSupport: "Header & hex byte signature only",
    conversionRequirement: "Inkscape / Ghostscript desktop adapter -> Plain SVG / PNG",
    knownLimitations: "PostScript vector curves are not executed in the browser"
  }
);
registerGroup(
  ["PDF"],
  "Documents",
  "pdf",
  "L5",
  "Library support",
  "PDF.js (pdfjs-dist)",
  "Multi-page canvas rendering, thumbnails, fit-width, text selection & search",
  {
    nativeSupport: "Client-side PDF.js WASM/Canvas renderer",
    conversionRequirement: "None required for viewing or text extraction",
    knownLimitations: "JavaScript PDF actions and XFA dynamic forms are disabled"
  }
);
registerGroup(
  ["TXT", "LOG"],
  "Documents",
  "code",
  "L5",
  "Native support",
  "Text Inspector",
  "Line-numbered text viewer with search and text extraction",
  {
    nativeSupport: "Full UTF-8 / text stream preview",
    conversionRequirement: "None",
    knownLimitations: "Truncates inline text slices above configured memory buffer"
  }
);
registerGroup(
  ["MD", "MDX"],
  "Documentation",
  "markdown",
  "L5",
  "Library support",
  "Marked + DOMPurify",
  "Rendered Markdown with sanitized HTML and raw source toggle",
  {
    nativeSupport: "Marked parser + DOMPurify HTML sanitizer",
    conversionRequirement: "Built-in local export to sanitized HTML",
    knownLimitations: "MDX JSX components render as static/code text rather than live React"
  }
);

// Phase 2 — Office & Data
registerGroup(
  ["DOCX"],
  "Documents",
  "docx",
  "L5",
  "Library support",
  "Mammoth.js + DOMPurify",
  "Extracts structured HTML, headings, and plain text locally",
  {
    nativeSupport: "Client-side OOXML Word parser (Mammoth)",
    conversionRequirement: "LibreOffice adapter for pixel-exact page pagination PDF",
    knownLimitations: "Complex floating text boxes and legacy VML shapes flatten to flow layout"
  }
);
registerGroup(
  ["DOC", "RTF", "ODT"],
  "Documents",
  "text-extract",
  "L3",
  "Experimental",
  "Local Text / Metadata Extractor",
  "Extracts readable RTF/ODT XML or printable ASCII runs without executing macros",
  {
    nativeSupport: "Read-only text/XML stream extraction",
    conversionRequirement: "LibreOffice desktop adapter -> PDF for full visual layout",
    knownLimitations: "Legacy binary .DOC formatting, tables, and embedded OLE objects are omitted"
  }
);
registerGroup(
  ["XLSX", "XLS", "ODS"],
  "Spreadsheets",
  "spreadsheet",
  "L5",
  "Library support",
  "SheetJS (xlsx)",
  "Multi-sheet tabs, table grid, filtering, row/col navigation & cell inspector",
  {
    nativeSupport: "Full tabular grid & formula metadata via SheetJS",
    conversionRequirement: "Built-in CSV / JSON conversion; LibreOffice -> PDF",
    knownLimitations: "Charts, pivot slicers, and VBA macros are not evaluated"
  }
);
registerGroup(
  ["CSV", "TSV"],
  "Spreadsheets",
  "spreadsheet",
  "L5",
  "Native support",
  "Slate CSV Engine + SheetJS",
  "Fast local delimited table parsing, filtering & cell inspection",
  {
    nativeSupport: "Full native delimited table parser",
    conversionRequirement: "Built-in local conversion -> JSON",
    knownLimitations: "Assumes UTF-8 encoding and consistent row delimiters"
  }
);
registerGroup(
  ["PPTX"],
  "Presentations",
  "presentation",
  "L4",
  "Library support",
  "JSZip + XML Slide Parser",
  "Extracts slide titles, body text, speaker notes, and slide thumbnails",
  {
    nativeSupport: "Slide XML structure & text extractor",
    conversionRequirement: "LibreOffice desktop adapter -> PDF for full slide graphics",
    knownLimitations: "Slide animations, SmartArt, and custom theme transitions are not rendered"
  }
);
registerGroup(
  ["PPT", "ODP"],
  "Presentations",
  "presentation",
  "L2",
  "Conversion required",
  "JSZip / Fallback",
  "ODP XML partial extraction; binary PPT requires LibreOffice/external converter",
  {
    nativeSupport: "ODP XML partial text; binary PPT header/strings only",
    conversionRequirement: "LibreOffice desktop adapter -> PDF",
    knownLimitations: "Legacy binary PowerPoint OLE records cannot be visually rendered in browser"
  }
);
registerGroup(
  ["JSON"],
  "Structured data",
  "structured",
  "L5",
  "Native support",
  "JSON AST Inspector",
  "Interactive tree explorer, formatted JSON, validation & key metrics",
  {
    nativeSupport: "Native JSON.parse AST tree",
    conversionRequirement: "Built-in local export -> YAML or CSV (for arrays)",
    knownLimitations: "Large single-line JSON files over 16 MB switch to bounded preview"
  }
);
registerGroup(
  ["XML"],
  "Structured data",
  "structured",
  "L5",
  "Native support",
  "DOMParser XML Inspector",
  "Collapsible XML DOM tree, attributes & syntax view",
  {
    nativeSupport: "Native browser DOMParser",
    conversionRequirement: "None",
    knownLimitations: "External DTD entity expansion is disabled for XXE safety"
  }
);
registerGroup(
  ["YAML", "YML"],
  "Structured data",
  "structured",
  "L5",
  "Library support",
  "js-yaml",
  "Parsed YAML tree, validation & formatted source",
  {
    nativeSupport: "Safe js-yaml schema parsing",
    conversionRequirement: "Built-in local conversion -> JSON",
    knownLimitations: "Unsafe custom YAML JS tags are disabled"
  }
);
registerGroup(
  ["TOML", "INI"],
  "Structured data",
  "structured",
  "L5",
  "Native support",
  "TOML/INI Parser",
  "Sectioned key-value tree and source inspector",
  {
    nativeSupport: "Built-in section/key-value parser",
    conversionRequirement: "None",
    knownLimitations: "Deeply nested inline TOML arrays-of-tables simplify to key paths"
  }
);

// Media — Retro Audio & Video
registerGroup(
  ["MP3", "WAV", "OGG", "AAC", "M4A", "FLAC", "OPUS"],
  "Audio",
  "media",
  "L5",
  "Native support",
  "Retro Audio Player + Web Audio API",
  "Retro hardware UI, real-time frequency spectrum, waveform, repeat & shuffle",
  {
    nativeSupport: "HTML5 Audio + Web Audio API spectrum analyzer",
    conversionRequirement: "Built-in Web Audio PCM WAV export; FFmpeg desktop adapter",
    knownLimitations: "Some browsers omit Opus/FLAC hardware codecs in certain containers"
  }
);
registerGroup(
  ["MIDI", "MID"],
  "Audio",
  "hex",
  "L1",
  "External application required",
  "MIDI Header / Hex Inspector",
  "SMF track header metadata & hex inspection",
  {
    nativeSupport: "SMF header & hex inspection only",
    conversionRequirement: "External synth / FFmpeg+Timidity rendering to WAV",
    knownLimitations: "No General MIDI SoundFont synthesizer bundled"
  }
);
registerGroup(
  ["MP4", "WEBM", "MOV", "M4V"],
  "Video",
  "media",
  "L5",
  "Native support",
  "Retro Video Player",
  "Retro hardware UI, playback speed, frame stepping, fullscreen & resolution readout",
  {
    nativeSupport: "HTML5 Video hardware playback",
    conversionRequirement: "FFmpeg desktop adapter for ProRes/HEVC transcode to H.264 MP4",
    knownLimitations: "Codec availability (e.g. Apple ProRes MOV) depends on browser decoders"
  }
);
registerGroup(
  ["MKV", "AVI", "WMV"],
  "Video",
  "media",
  "L3",
  "Experimental",
  "Browser Media / Hex Fallback",
  "Playback depends on local browser codecs; metadata & hex always available",
  {
    nativeSupport: "Container metadata & best-effort browser media element",
    conversionRequirement: "FFmpeg desktop adapter -> MP4",
    knownLimitations: "AVI/WMV and AC3/DTS audio tracks typically fail without native remuxing"
  }
);

// Phase 3 — Developer Tools
registerGroup(
  ["HTML", "HTM"],
  "Web",
  "code",
  "L5",
  "Library support",
  "DOMPurify + Sandboxed Iframe",
  "Sandboxed preview (scripts disabled) + source code inspector",
  {
    nativeSupport: "DOMPurify + sandbox='' iframe",
    conversionRequirement: "None",
    knownLimitations: "External JS, forms, and same-origin APIs are intentionally blocked"
  }
);
registerGroup(
  ["CSS", "JS", "JSX", "TS", "TSX"],
  "Web",
  "code",
  "L5",
  "Native support",
  "Slate Code Inspector",
  "Syntax highlighting, line numbers, block folding & in-file search",
  {
    nativeSupport: "Read-only syntax inspection",
    conversionRequirement: "None",
    knownLimitations: "Source code is never executed or eval'd"
  }
);
registerGroup(
  ["PY", "C", "CPP", "H", "CS", "JAVA", "RS", "GO", "PHP", "SQL", "SH", "BAT"],
  "Programming",
  "code",
  "L5",
  "Native support",
  "Slate Code Inspector",
  "Read-only syntax highlighting, line numbers, folding & search",
  {
    nativeSupport: "Read-only syntax inspection",
    conversionRequirement: "None",
    knownLimitations: "Static text/code inspection only; no local compiler execution"
  }
);
registerGroup(
  ["TEX", "RST"],
  "Documentation",
  "code",
  "L4",
  "Native support",
  "Slate Code Inspector",
  "Source inspection with section outline extraction",
  {
    nativeSupport: "Source highlighting & outline extraction",
    conversionRequirement: "External TeX/Sphinx toolchain for PDF output",
    knownLimitations: "Macros and LaTeX math packages are shown as source rather than typeset"
  }
);
registerGroup(
  ["DB", "SQLITE", "SQLITE3"],
  "Databases",
  "database",
  "L5",
  "Library support",
  "sql.js (SQLite WASM)",
  "Tables, schema DDL, record browser & read-only SELECT query runner",
  {
    nativeSupport: "Client-side SQLite WASM (sql.js)",
    conversionRequirement: "None",
    knownLimitations: "Mutating queries (INSERT/UPDATE/DROP/PRAGMA write) are blocked read-only"
  }
);
registerGroup(
  ["MDB"],
  "Databases",
  "hex",
  "L1",
  "External application required",
  "Binary Header / Hex",
  "Microsoft Access Jet DB requires external tooling",
  {
    nativeSupport: "Jet DB header signature & hex only",
    conversionRequirement: "mdbtools / MS Access export to SQLite or CSV",
    knownLimitations: "Binary Access page/table B-trees are not parsed in browser"
  }
);
registerGroup(
  ["ZIP"],
  "Archives",
  "archive",
  "L5",
  "Library support",
  "JSZip",
  "Folder tree, compression stats & controlled single-file preview with expansion caps",
  {
    nativeSupport: "Client-side ZIP directory & entry inspection via JSZip",
    conversionRequirement: "None",
    knownLimitations: "Archive bomb protection caps expansion at 2,500 entries / 250 MB"
  }
);
registerGroup(
  ["RAR", "7Z", "TAR", "GZ"],
  "Archives",
  "archive",
  "L2",
  "Conversion required",
  "Header / TAR Toc Inspector",
  "TAR listing & GZ/7Z/RAR signature inspection; full extraction requires native tool",
  {
    nativeSupport: "POSIX TAR ToC listing; GZ/7Z/RAR header verification only",
    conversionRequirement: "Repack to .ZIP or extract via native desktop archiver",
    knownLimitations: "Proprietary RAR5 and LZMA2 7z solid streams are not extracted in browser"
  }
);
registerGroup(
  ["TTF", "OTF", "WOFF"],
  "Fonts",
  "font",
  "L5",
  "Library support",
  "OpenType.js",
  "Live sample text, size & weight preview, metrics & interactive glyph map",
  {
    nativeSupport: "OpenType.js table parser + FontFace specimen",
    conversionRequirement: "None",
    knownLimitations: "Variable font axis interpolation sliders are basic specimen views"
  }
);
registerGroup(
  ["WOFF2"],
  "Fonts",
  "font",
  "L3",
  "Experimental",
  "CSS FontFace + Metadata",
  "Live CSS FontFace preview; table parsing requires WOFF2 brotli decoder",
  {
    nativeSupport: "Browser CSS FontFace specimen + header metrics",
    conversionRequirement: "Decode WOFF2 -> TTF/OTF for individual glyph table inspection",
    knownLimitations: "Per-glyph Bezier metrics unavailable without WASM Brotli unpacker"
  }
);
registerGroup(
  ["EML", "MBOX"],
  "Email",
  "email",
  "L5",
  "Library support",
  "RFC822 Parser + DOMPurify Sandbox",
  "Parses headers, attachments, plain text, and sandboxed HTML with remote tracking images blocked",
  {
    nativeSupport: "Client-side MIME multipart & RFC822 parser",
    conversionRequirement: "None",
    knownLimitations: "Remote HTTP/HTTPS images in HTML bodies are stripped for tracking privacy"
  }
);
registerGroup(
  ["MSG"],
  "Email",
  "email",
  "L3",
  "Experimental",
  "MSG Unicode Extractor",
  "Extracts readable Unicode headers and body strings from binary Outlook .MSG files",
  {
    nativeSupport: "OLE2 UTF-16 string extractor",
    conversionRequirement: "Convert to .EML for full MIME attachment structure",
    knownLimitations: "Rich RTF compressed MAPI bodies are extracted as filtered text"
  }
);
registerGroup(
  ["EXE", "DLL", "MSI"],
  "Executables",
  "executable",
  "L4",
  "Library support",
  "PE/COFF Section & Import Inspector",
  "Read-only inspection of Windows architecture, subsystem, compile timestamp, sections, and linked DLL imports",
  {
    nativeSupport: "Read-only PE32 / PE32+ binary header & import parser",
    conversionRequirement: "None (static forensic inspection only)",
    knownLimitations: "Never executes code; packed/obfuscated binaries mask original import tables"
  }
);
registerGroup(
  ["APK"],
  "Executables",
  "executable",
  "L4",
  "Library support",
  "APK Package Manifest Inspector",
  "Inspects Android APK archive contents and AndroidManifest.xml structure",
  {
    nativeSupport: "JSZip package browser + binary XML manifest string probe",
    conversionRequirement: "apktool for full decompiled Smali/AXML resources",
    knownLimitations: "Binary AXML attribute tables decode readable strings rather than full XML DOM"
  }
);

// Phase 4 — 3D, Textures & Design
registerGroup(
  ["GLB", "GLTF", "OBJ", "STL", "FBX", "PLY", "DAE", "3MF"],
  "3D models",
  "model",
  "L5",
  "Library support",
  "Three.js + Addon Loaders",
  "Interactive 3D orbit/pan/zoom, orthographic/perspective, wireframe, mesh area/volume & point-to-point measurements",
  {
    nativeSupport: "WebGL Three.js loaders + Geometry measurement engine",
    conversionRequirement: "OBJ -> ASCII STL built-in; Blender adapter for proprietary scenes",
    knownLimitations: "External glTF texture paths must be loaded into workspace or linked locally"
  }
);
registerGroup(
  ["HDR", "EXR", "TGA"],
  "Textures",
  "texture",
  "L4",
  "Library support",
  "Three.js RGBELoader / EXRLoader / TGALoader",
  "Tone-mapped HDR/EXR/TGA inspection with exposure & channel controls",
  {
    nativeSupport: "Three.js HDR/EXR/TGA WebGL texture decoders",
    conversionRequirement: "ImageMagick adapter -> LDR PNG",
    knownLimitations: "Deep-pixel EXR multi-part layers flatten to primary RGBA buffer"
  }
);
registerGroup(
  ["DDS", "KTX2"],
  "Textures",
  "hex",
  "L1",
  "Conversion required",
  "Texture Header / Hex Inspector",
  "Parses DDS/KTX2 container dimensions & format header",
  {
    nativeSupport: "Binary header dimensions & FourCC inspection only",
    conversionRequirement: "ImageMagick / Basis Universal transcoder -> PNG",
    knownLimitations: "BCn/ASTC GPU block surfaces require external transcoder for 2D preview"
  }
);
registerGroup(
  ["PSD", "PSB", "FIG", "SKETCH", "XD", "AFDESIGN"],
  "Design",
  "design",
  "L2",
  "Experimental",
  "Header / Embedded Thumbnail Extractor",
  "Extracts PSD dimensions/channels or Sketch/XD/Fig embedded thumbnails & JSON metadata",
  {
    nativeSupport: "Embedded composite thumbnail & container metadata only",
    conversionRequirement: "ImageMagick adapter -> flattened PNG",
    knownLimitations: "Editable vector layers, blend modes, and smart filters are not composited"
  }
);

// Phase 5 — Technical, Spatial & Engineering Renderers
registerGroup(
  ["DXF"],
  "CAD",
  "cad",
  "L4",
  "Library support",
  "DXF Vector Parser + Three.js",
  "Interactive 2D/3D CAD vector viewport with layer filtering, bounds, XY coordinates & distance measurement",
  {
    nativeSupport: "ASCII DXF ENTITIES parser + Three.js WebGL viewport",
    conversionRequirement: "FreeCAD adapter for solid conversions",
    knownLimitations: "Supports common LINE/LWPOLYLINE/CIRCLE/ARC/3DFACE entities; ACIS 3DSOLID omitted"
  }
);
registerGroup(
  ["DWG", "DGN"],
  "CAD",
  "cad",
  "L2",
  "Conversion required",
  "CAD Container Header Inspector",
  "Decodes AutoCAD DWG version (R13–2025) header only; geometry is proprietary",
  {
    nativeSupport: "Header version & metadata signature only (no geometry render)",
    conversionRequirement: "FreeCAD / ODA Converter desktop adapter -> DXF",
    knownLimitations: "Proprietary encrypted/compressed DWG/DGN geometry cannot be decoded natively"
  }
);
registerGroup(
  ["IFC"],
  "BIM",
  "bim",
  "L4",
  "Library support",
  "IFC STEP-SPF Parser + Three.js",
  "Entity class breakdown, IFCSIUNIT/CRS parser, searchable IFC browser & 3D Cartesian placement cloud with distance measurement",
  {
    nativeSupport: "STEP-SPF text entity parser + 3D Cartesian vertex/bounds preview",
    conversionRequirement: "IfcOpenShell desktop adapter -> GLB for full B-Rep solid meshes",
    knownLimitations: "Displays Cartesian placement/vertex clouds & schema metadata rather than full swept solid faces"
  }
);
registerGroup(
  ["RVT", "RFA", "NWD", "NWC"],
  "BIM",
  "bim",
  "L2",
  "External application required",
  "OLE2 / BasicFileInfo Inspector",
  "Extracts Revit/Navisworks container metadata strings only; proprietary BIM geometry is not rendered",
  {
    nativeSupport: "OLE2 / BasicFileInfo metadata strings only (no 3D geometry)",
    conversionRequirement: "Autodesk Revit / Navisworks export to IFC or GLB",
    knownLimitations: "Proprietary Autodesk RVT/NWD schemas cannot be tessellated outside Revit/Navisworks"
  }
);
registerGroup(
  ["GEOJSON", "KML", "KMZ", "SHP"],
  "GIS",
  "gis",
  "L4",
  "Library support",
  "Slate GIS Spatial Canvas2D",
  "Interactive pan/zoom spatial map viewport, bounds, CRS readout, geodesic Haversine distance & spherical polygon area",
  {
    nativeSupport: "Client-side vector GIS parser + geodesic Canvas2D viewport",
    conversionRequirement: "Built-in GeoJSON -> CSV attribute export; GDAL desktop adapter",
    knownLimitations: "SHP coordinates assume unprojected WGS84 unless paired with GDAL reprojection"
  }
);
registerGroup(
  ["GPKG"],
  "GIS",
  "gis",
  "L4",
  "Library support",
  "sql.js GeoPackage Inspector",
  "Inspects OGC GeoPackage spatial layers, data types, and SRS identifiers",
  {
    nativeSupport: "SQLite Wasm (sql.js) GeoPackage metadata & feature table inspector",
    conversionRequirement: "GDAL ogr2ogr desktop adapter -> GeoJSON",
    knownLimitations: "WKB geometry blobs render as metadata/table records unless converted via GDAL"
  }
);
registerGroup(
  ["GEOTIFF"],
  "GIS",
  "gis",
  "L2",
  "Experimental",
  "GeoTIFF IFD Tag Inspector",
  "Reads TIFF byte order, pixel dimensions, and GeoKey/PixelScale/Tiepoint tags",
  {
    nativeSupport: "TIFF IFD & GeoKey header inspector",
    conversionRequirement: "GDAL gdal_translate desktop adapter -> GeoJSON / PNG",
    knownLimitations: "Tiled/compressed multi-band GeoTIFF rasters are not full-map-rendered"
  }
);
registerGroup(
  ["LAS", "PCD", "XYZ"],
  "Point clouds",
  "pointcloud",
  "L4",
  "Library support",
  "Three.js Points + LAS/PCD Parser",
  "Interactive 3D WebGL point cloud with RGB/elevation/intensity modes, coordinate picking & 3D distance measurement",
  {
    nativeSupport: "LAS 1.0–1.4 / ASCII PCD / XYZ parser + Three.js Points",
    conversionRequirement: "PDAL desktop adapter for LAZ/E57",
    knownLimitations: "Subsamples ultra-dense point clouds above 120k vertices for responsive WebGL"
  }
);
registerGroup(
  ["LAZ", "E57"],
  "Point clouds",
  "pointcloud",
  "L2",
  "Conversion required",
  "Point Cloud Container Inspector",
  "Inspects ASPRS LASF/E57 container headers only; compressed point payloads require PDAL",
  {
    nativeSupport: "Binary header inspection only (no point cloud decode)",
    conversionRequirement: "PDAL / CloudCompare desktop adapter -> uncompressed LAS/XYZ",
    knownLimitations: "LASzip arithmetic compression and E57 XML+binary slabs require native PDAL"
  }
);
registerGroup(
  ["STEP", "STP", "IGES", "IGS", "BREP"],
  "Engineering",
  "bim",
  "L3",
  "Experimental",
  "ISO-10303-21 / IGES Inspector + Three.js",
  "Inspects product schema, entity counts & 3D Cartesian control point cloud (not tessellated NURBS faces)",
  {
    nativeSupport: "Entity schema explorer + Cartesian control-point cloud only",
    conversionRequirement: "Open Cascade (OCCT) / FreeCAD desktop adapter -> GLB/STL",
    knownLimitations: "NURBS/B-Rep trimmed surfaces are not solid-tessellated in browser without OCCT WASM/native"
  }
);
registerGroup(
  ["BLEND", "UPROJECT", "UNITY", "AEP", "PRPROJ"],
  "Project files",
  "project",
  "L3",
  "Experimental",
  "Unreal / Unity / Blender / Adobe Manifest Parser",
  "Header, engine version, module & asset dependency extraction only (no full 3D/timeline scene render)",
  {
    nativeSupport: "Manifest / DNA header & external dependency graph inspection only",
    conversionRequirement: "Blender desktop adapter -> GLB (for .blend); native editor for game/video scenes",
    knownLimitations: "Proprietary .blend DNA blocks, Unreal blueprints, and Premiere timelines cannot be rendered natively"
  }
);

export const FORMAT_REGISTRY: FormatDefinition[] = definitions;

const BY_EXT = new Map<string, FormatDefinition>();
for (const def of definitions) {
  BY_EXT.set(def.ext.toUpperCase(), def);
}

export function getFormatDefinition(extName: string): FormatDefinition {
  const key = extName.replace(/^\./, "").toUpperCase();
  return (
    BY_EXT.get(key) || {
      ext: key || "BIN",
      category: "Other",
      rendererId: "hex",
      compatibilityLevel: "L1",
      supportStatus: "Unsupported",
      library: "Hex & Metadata Fallback",
      notes: "Unrecognized extension; falls back to genuine metadata, text probe, and hex inspection.",
      nativeSupport: "Hex & text probe fallback only",
      conversionRequirement: "Unknown",
      knownLimitations: "No specialized parser registered for this file extension",
      testStatus: "Untested",
      lastVerifiedAt: "—"
    }
  );
}

export function markFormatVerification(
  exts: string[],
  status: VerificationStatus,
  timestamp = new Date().toLocaleTimeString()
): void {
  for (const rawExt of exts) {
    const def = BY_EXT.get(rawExt.replace(/^\./, "").toUpperCase());
    if (def) {
      def.testStatus = status;
      def.lastVerifiedAt = timestamp;
    }
  }
}

export const COMPATIBILITY_LEGEND: Array<{ level: CompatibilityLevel; label: string }> = [
  { level: "L0", label: "File recognized" },
  { level: "L1", label: "Metadata available" },
  { level: "L2", label: "Embedded thumbnail / header available" },
  { level: "L3", label: "Static or partial preview available" },
  { level: "L4", label: "Interactive preview available" },
  { level: "L5", label: "Structured content inspection" },
  { level: "L6", label: "Advanced analysis or conversion" }
];
