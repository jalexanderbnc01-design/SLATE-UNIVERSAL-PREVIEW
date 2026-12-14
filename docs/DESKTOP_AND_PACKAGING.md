# Slate Universal Preview — Desktop Host & Windows Packaging

This guide documents the **Phase 9** Electron desktop host, Windows File Associations, Explorer context menu integration, Quick Preview mode, and installer packaging configuration.

## 1. Runtime Architecture (`UniversalPreviewHost`)

Renderers and services remain **100% browser-compatible** and never import Electron or Node APIs directly. All platform capabilities flow through `src/adapters/universalHost.ts`:

- **`BrowserHostAdapter`** (`src/adapters/browserHostAdapter.ts`): Active in standard web browsers. Uses HTML `<input type="file">`, `Blob.slice()`, and download triggers; truthfully reports Windows registry, File Explorer context menus, and OS-level Always-on-Top as unavailable.
- **`ElectronHostAdapter`** (`src/adapters/electronHostAdapter.ts`): Active when `window.SlateElectronAPI` is exposed by `electron/preload.ts`. Streams approved local files via bounded range/buffer IPC, listens for OS/Explorer file-open events, and manages native Windows integrations.

### Electron Security Boundaries

- BrowserWindows launch with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, and `webSecurity: true`.
- Navigation (`will-navigate`) and popup creation (`setWindowOpenHandler`) are locked to the local bundle / dev origin.
- Every local file path opened from the file picker, CLI, `second-instance`, or `open-file` is validated (`stat.isFile()`, `R_OK`), normalized, and recorded in an in-memory **approved-path allowlist** (`electron/fileHandler.ts`) before `slate:read-file-range`, `slate:read-file-full`, `slate:show-in-folder`, or `slate:open-external-path` will accept it.
- Registry operations (`electron/associationManager.ts`, `electron/contextMenuManager.ts`) execute `reg.exe` via `execFile(..., { shell: false })` with strict extension/action allowlists, writing only under per-user `HKCU\Software\Classes`.

## 2. Windows File Associations & Explorer Context Menu

- **Curated Format Selection** (`src/core/windowsAssociations.ts`): Registers only verified previewable formats (`L4`/`L5`/`L6`), including images, PDF/Office/Markdown docs, audio/video, verified 3D/CAD/GIS (`GLB`, `GLTF`, `OBJ`, `STL`, `PLY`, `DXF`, `IFC`, `GEOJSON`), fonts, archives, spreadsheets, and structured/code text. Proprietary or non-verified formats (`DWG`, `RVT`, `BLEND`, `STEP`, `EXE`, `DLL`, etc.) are intentionally excluded.
- **Non-Intrusive Registration**: Registers ProgIDs and per-extension `OpenWithProgids` under `HKCU` without overwriting Windows `UserChoice` defaults. Users can click **Open Windows Default Apps** (`ms-settings:defaultapps`) in **Settings → File Associations** to assign Slate as default.
- **Optional Explorer Context Menu**: Reversible `HKCU\Software\Classes\*\shell\SlateUniversalPreview.*` actions (`Preview with Slate` (`--quick`), `Open in Slate Universal Preview`, `Inspect with Slate` (`--inspect`), `Compare with Slate` (`--compare`)).

## 3. Single Instance, CLI Opening & Quick Preview Mode

- Uses `app.requestSingleInstanceLock()` (`com.slate.universalpreview`). Opening additional files from Explorer forwards paths to the running instance, restores/focuses the window, and opens a new preview tab (unless **Allow separate preview windows** is enabled or `--new-window` is passed).
- Handles paths with spaces, Unicode characters, `file://` URIs, multiple file arguments, and UNC network paths (`\\server\share\file`).
- **Quick Preview Mode** (`--quick` or `?mode=quick` or toolbar eye icon): Lightweight floating viewer with minimal controls, Always-on-Top pin, `Esc` dismiss, and one-click **Open in Full Workspace** promotion. When launched externally (`?external=1` or `?mode=quick`), the built-in demo library is skipped for fast startup.

## 4. Build, Verification & Windows Packaging Commands

Run all commands from the repository root:

```bash
# Install dependencies (includes electron & electron-builder devDependencies)
npm install

# Web development server (browser mode on port 3000)
npm run dev

# Web production build (dist/ with relative ./ paths for Electron ASAR)
npm run build

# Run static smoke checks + Phase 8 & Phase 9 verification suites
npm test

# Compile web + Electron main/preload TypeScript into dist-electron/ & generate icons
npm run electron:build

# Launch Electron desktop host locally (requires Electron binary installed on host OS)
npm run electron:dev

# Package Windows NSIS installer (release/Slate Universal Preview Setup.exe)
npm run dist:win

# Package Windows portable executable (release/Slate Universal Preview.exe)
npm run dist:portable
```

> **Note on Code Signing**: `electron-builder.yml` is intentionally configured for **unsigned** builds (`verifyUpdateCodeSignature: false`) because no publisher code-signing certificate is bundled. Add your organization's `WIN_CSC_LINK` / `WIN_CSC_KEY_PASSWORD` environment variables before distributing signed installers.

## 5. Manual Windows Verification Checklist (Run on Windows)

1. Run `npm install && npm run dist:win` on Windows 10/11 to produce `release/Slate Universal Preview Setup.exe`.
2. Install via NSIS and verify Start Menu / Desktop shortcut launch and `Slate Universal Preview` icon.
3. Launch from Windows Explorer via **Open With** on a `.pdf`, `.png`, `.mp3`, `.glb`, `.dxf`, and `.geojson` file, including paths containing spaces and Unicode characters (e.g. `C:\Test Folder\建築図面 Plan.pdf`).
4. With Slate already running, double-click/Open With a second file and verify it opens as a new tab in the existing window without spawning a duplicate process.
5. Open **Settings → File Associations**, toggle **Register Curated Open With**, inspect `OpenWithProgids` rows, toggle Explorer context menu entries (`Preview with Slate`, `Inspect with Slate`), and verify **Open Windows Default Apps** opens Windows Settings.
6. Test **Quick Preview** (`--quick`), Always-on-Top pin, `Esc` close, and **Open in Full Workspace** handoff.
7. Uninstall via Windows Settings and confirm `HKCU\Software\Classes` Slate entries are cleanly removed.
