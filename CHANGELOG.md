# Changelog

## 1.3.0 — Phase 9: Native Desktop Host & Windows File Associations

- Added `UniversalPreviewHost` abstraction (`BrowserHostAdapter`, `ElectronHostAdapter`) preserving standalone browser compatibility across all renderers.
- Added Electron main process (`electron/`), preload `contextBridge` (`SlateElectronAPI` and `SlateNativeHost`), single-instance lock, CLI/Explorer/UNC/Unicode/spaced path launching, and approved-path read allowlists.
- Added curated per-user `HKCU` Windows File Associations (`OpenWithProgids`), optional reversible Explorer context menu integration, and Settings → File Associations management UI.
- Added Quick Preview mode (`--quick` / `?mode=quick` / toolbar toggle) with Always-on-Top pin, `Esc` close, one-click promotion to Full Workspace, and fast external-launch startup skipping demo generation.
- Added Windows NSIS installer and portable packaging (`electron-builder.yml`, generated PNG/ICO app icons, NSIS macros) and `docs/DESKTOP_AND_PACKAGING.md`.

## 1.2.0 — Phase 8: Native Processing & Technical Inspection

- Added Universal Conversion Engine with provider routing, queue progress, cancellation, output preview, history, and IndexedDB conversion artifact cache.
- Added External Software Manager covering 10 native toolchains with truthful browser-mode unavailability reporting and verified Electron desktop detection/execution.
- Added Technical Inspection measurements (3D distance, angle, surface area, signed volume, section planes, Box3 bounds, DXF XY coordinates, GIS Haversine/polygon area, and unit/scale calibration).
- Added File Dependency Resolver with local resource linking and path-traversal blocking, Preview Cache management, and Batch Processing operations.

## 1.1.0 — Phase 7: Compatibility Audit, Testing Lab, Studio Precision & Security

- Audited all registered extensions (`FORMAT_REGISTRY`) with honest compatibility tiers (`L0`–`L6`), parser/engine mapping, native support, conversion requirements, and known limitations.
- Built the File Compatibility Center, Renderer Testing Lab, and Renderer Plugin SDK (`rendererRegistry.register()`).
- Verified `SlatePreviewBridge` origin restrictions, DOMPurify HTML/SVG sanitization, `<iframe sandbox="">` isolation, read-only SQLite queries, and archive expansion caps.

## 1.0.0 — Base Extraction

- Extracted the approved Universal Preview application from Slate with retro media players, local import flow, and redistribution-safe bundled samples.
