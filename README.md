# Slate Universal Preview

Slate Universal Preview is a portable, browser-based local file preview application extracted from the Slate window of the same name. It preserves the approved interface, library rail, details panel, local importer, preview stage, zoom controls, and retro MP3/MP4 player design.

![Initial standalone preview](screenshots/standalone-initial.png)

## Run locally

Requires Node.js 18 or newer. The application has no package dependencies.

```bash
npm install
npm start
```

Then open `http://127.0.0.1:4173` and use **Import files** or **Add file**. Local files stay in the browser session; this standalone app does not upload them.

## Features

- File library, search, category filters, keyboard navigation, and drag-and-drop/local file selection.
- Details panel with filename, format, size, source, renderer, and controls.
- Image, browser-PDF, text/code, CSV/TSV, audio, and video previews.
- Retro audio and video devices with playback, seek, volume, speed, fullscreen (video), repeat, shuffle, and session-only favorites.
- Honest fallback UI for unsupported formats; imported HTML is rendered as text rather than executed.
- Responsive rails and stage layout; zoom and fit controls for applicable previews.

Supported formats and limitations are listed in [docs/FORMAT_SUPPORT.md](docs/FORMAT_SUPPORT.md). Desktop host, Windows file associations, and packaging details are documented in [docs/DESKTOP_AND_PACKAGING.md](docs/DESKTOP_AND_PACKAGING.md).

## Architecture

Slate Universal Preview runs identically as a browser SPA (`npm run dev` / `npm run build`) and inside an Electron Windows desktop host (`electron/main.ts` + `src/adapters/universalHost.ts`). Browser compatibility is strictly preserved across all renderers and services.

In Slate, `SlateUniversalPreviewWindow.js` / `SlatePreviewBridge` integrates with File Browser, Evidence, Notes, Asset Manager, Workspace, and AI modules over origin-validated `postMessage` and programmatic bridge APIs.

## Windows Desktop & Packaging

```bash
npm run electron:build   # Build web bundle (dist/) and Electron host (dist-electron/)
npm run dist:win         # Build Windows NSIS installer (run on Windows)
npm run dist:portable    # Build portable Windows executable
```

## Samples and testing

`public/samples/` contains synthetic, redistribution-safe test files: tone audio, generated test-pattern video, PDF, image, text, CSV, and JSON.

```bash
npm test
```

No license is included; none has been assigned.

## Known limitations

- Browser codec support determines whether a specific audio/video file can play.
- PDF rendering depends on browser support.
- Office documents, CAD/3D files, archives, and other binaries intentionally use a fallback rather than claiming native rendering.
- The app is local-session only: it does not persist imported files or provide a filesystem API.
