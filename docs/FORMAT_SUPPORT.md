# Format Support & Architecture Matrix (Phases 1–9)

Slate Universal Preview classifies every extension in its File Format Registry (`src/core/compatibilityRegistry.ts`) from `L0` (Unsupported) to `L6` (Advanced Analysis / Conversion) and never simulates support for proprietary binary formats.

| Category | Extensions | Support Level | Engine / Behavior |
| --- | --- | --- | --- |
| Images | PNG, JPG, JPEG, WEBP, BMP, GIF, ICO, AVIF | `L5` Native support | Browser Canvas2D with zoom, 90° rotation, R/G/B/Luma channels, live histogram, transparency grid, PNG/WebP/JPG conversion |
| Vector | SVG | `L5` Native support | DOMPurify-sanitized SVG viewport, zoom, checkerboard grid, XML source toggle |
| Documents | PDF, DOCX, MD, MDX, TXT, LOG | `L5` Library / Native | PDF.js multi-page + text layer + search; Mammoth DOCX + outline; Marked + DOMPurify Markdown |
| Documents (Extract) | ODT, RTF, DOC | `L3` Experimental | JSZip ODT XML / RTF control stripping / printable ASCII extraction |
| Spreadsheets | XLSX, XLS, ODS, CSV, TSV | `L5` Library support | SheetJS multi-sheet viewer, filtering, cell formula inspection, CSV/JSON local export |
| Presentations | PPTX, ODP | `L2`–`L4` Library / Conv. | JSZip XML slide text, speaker notes, slide navigation, fullscreen |
| Audio | MP3, WAV, FLAC, AAC, OGG, M4A, OPUS | `L5` Native support | Preserved Retro MP3 player + real Web Audio API frequency spectrum & waveform + PCM WAV export |
| Video | MP4, WEBM, MOV, M4V, MKV, AVI | `L3`–`L5` Native / Exp. | Preserved Retro MP4 player + playback speed, frame stepping, PNG frame capture, fullscreen |
| 3D Models | GLB, GLTF, OBJ, STL, FBX, PLY, DAE, 3MF | `L5` Library support | Three.js WebGL PBR viewport, OrbitControls, Perspective/Ortho, wireframe, clay/normals, mesh surface area/volume, section planes & measurements |
| Textures | HDR, EXR, TGA | `L4` Library support | Three.js RGBELoader / EXRLoader / TGALoader with ACES filmic exposure slider |
| CAD | DXF | `L4` Library support | Three.js WebGL DXF vector viewport with layer filter, ACI colors, XY coordinate inspection & distance measurement |
| CAD (Binary) | DWG, DGN | `L2` Conversion required | AutoCAD DWG version header decoder + conversion guidance (FreeCAD / ODA) |
| BIM & Engineering | IFC, STEP, STP, IGES, IGS, BREP | `L3`–`L4` Library / Exp. | ISO-10303-21 / IGES entity schema browser, IFCSIUNIT/CRS inspector & 3D Cartesian point preview |
| BIM (Proprietary) | RVT, RFA, NWD, NWC | `L2` External app req. | OLE2 container & BasicFileInfo Unicode metadata extraction |
| GIS | GeoJSON, KML, KMZ, SHP, GPKG | `L4` Library support | Interactive pan/zoom Canvas2D spatial map, geodesic Haversine distance, spherical polygon area & sql.js GeoPackage layer table |
| Point Clouds | LAS, PCD, XYZ | `L4` Library support | Three.js WebGL point cloud viewer with RGB/elevation/intensity modes, coordinate picking & 3D distance measurement |
| Point Clouds (Compressed) | LAZ, E57 | `L2` Conversion required | ASPRS LASF / E57 container metadata inspection |
| Code & Web | HTML, HTM, CSS, JS, JSX, TS, TSX, PY, C, CPP, CS, JAVA, RS, GO, PHP, SQL | `L5` Native support | Syntax highlighting, line numbers, folding, search, script-disabled `<iframe sandbox="">` HTML preview |
| Structured Data | JSON, XML, YAML, YML, TOML, INI | `L5` Library support | Interactive collapsible tree view, schema stats, validation, JSON/YAML/CSV conversions |
| Databases | DB, SQLITE, SQLITE3 | `L5` Library support | sql.js (SQLite WASM) read-only table browser, DDL schema viewer, SELECT/PRAGMA query console |
| Archives | ZIP, TAR | `L2`–`L5` Library / Conv. | JSZip + POSIX TAR directory tree, expansion safety limits (2,500 entries / 250 MB), read-only single-file preview |
| Fonts | TTF, OTF, WOFF, WOFF2 | `L3`–`L5` Library / Exp. | OpenType.js live specimen, waterfall sizes, Unicode glyph map |
| Email | EML, MBOX, MSG | `L3`–`L5` Library / Exp. | RFC822 headers, attachments, sandboxed HTML with blocked remote tracking images |
| Design / Executables | PSD, PSB, FIG, SKETCH, XD, EXE, DLL, MSI, APK | `L2`–`L4` Insp. / Exp. | Read-only header dimensions, embedded thumbnails, PE/COFF & APK metadata, Hex viewer |

## Platform Phases Completed (Phases 7–9)

- **Phase 7 — Audit, Testing & Security**: Live File Compatibility Center (10-column audit per extension), Renderer Testing Lab with synthetic & `/samples/*` fixtures, Renderer Plugin SDK (`rendererRegistry.register()`), origin-restricted `SlatePreviewBridge`, and XSS/archive/SQLite isolation.
- **Phase 8 — Native Processing & Technical Inspection**: Universal Conversion Engine with cancellation & caching, External Software Manager (`FFmpeg`, `LibreOffice`, `Blender`, `FreeCAD`, `Open Cascade`, `IfcOpenShell`, `GDAL`, `PDAL`, `ImageMagick`, `Inkscape`) truthfully reporting unavailability in browser mode, Technical Inspection measurements, File Dependency Resolver with path-traversal protection, IndexedDB Preview Cache, and Batch Processing queue.
- **Phase 9 — Native Desktop Host & Windows Associations**: `UniversalPreviewHost` adapter layer (`BrowserHostAdapter` + `ElectronHostAdapter`), secure Electron main/preload architecture (`electron/`), single-instance CLI/Explorer/UNC/Unicode path launching, curated per-user `HKCU` Windows File Associations, optional Explorer context menu, Quick Preview window mode, and `electron-builder.yml` NSIS + portable packaging.
