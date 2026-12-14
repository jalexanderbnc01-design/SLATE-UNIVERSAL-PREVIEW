import "./styles/slate.css";

import { getUniversalHost } from "./adapters/hostFactory";
import type { HostOpenEvent } from "./adapters/universalHost";
import { getFormatDefinition } from "./core/compatibilityRegistry";
import { createDemoLibrary, ingestHostOpenedFiles, ingestLocalFiles, loadSampleFileFromPublic } from "./core/fileLoader";
import { rendererRegistry } from "./core/rendererRegistry";
import { mountWithFallback, resolveRendererForFile } from "./core/rendererRouter";
import { FileSessionManager } from "./core/sessionManager";
import type {
  ExtractedMetadata,
  FileSessionItem,
  InspectorTabId,
  LibraryFilter,
  LibrarySortBy,
  LibraryViewMode,
  RendererMountContext,
  ResolvedDependency,
  WorkspacePreferences
} from "./core/types";
import { SVG_SPRITE } from "./interface/icons";
import { renderInspectorPanel } from "./interface/inspectorPanel";
import { filterAndSortFiles, renderLibraryPanel, type LibraryState } from "./interface/libraryPanel";
import { openSettingsModal, type SettingsTabId } from "./interface/settingsModal";
import { initResizers, mountComparisonView, renderPreviewTabs, renderRendererControls } from "./interface/workspaceShell";
import { dependencyResolver } from "./services/dependencyResolver";
import { convertFileLocally, downloadBlob, exportExtractedText, exportMetadataJson } from "./services/exportService";
import { escapeHTML } from "./services/securityService";
import { installSlateBridge } from "./services/slateBridge";
import { loadPreferences, localStore, savePreferences } from "./services/storageService";
import { openCompatibilityCenterModal } from "./interface/compatibilityCenter";

const SAMPLE_PACK_ASSETS: Array<{ path: string; name: string }> = [
  { path: "/samples/slate_test.pdf", name: "slate_test.pdf" },
  { path: "/samples/slate_test.png", name: "slate_test.png" },
  { path: "/samples/slate_test.csv", name: "slate_test.csv" },
  { path: "/samples/slate_test.json", name: "slate_test.json" },
  { path: "/samples/slate_test.txt", name: "slate_test.txt" },
  { path: "/samples/slate_test.mp3", name: "slate_test.mp3" },
  { path: "/samples/slate_test.wav", name: "slate_test.wav" },
  { path: "/samples/slate_test.mp4", name: "slate_test.mp4" }
];

function buildShellMarkup(): string {
  return `
    ${SVG_SPRITE}
    <div class="ambient-canvas" aria-hidden="true">
      <div class="orb orb-1"></div>
      <div class="orb orb-2"></div>
      <div class="orb orb-3"></div>
    </div>
    <div class="app" id="slateApp">
      <header class="topbar">
        <div class="brand">
          <div class="brand-mark" aria-hidden="true"><span>S</span></div>
          <div class="brand-name">SLATE</div>
          <div class="brand-rule" aria-hidden="true"></div>
          <div class="app-name">Universal Preview <span>Local Inspection Studio</span></div>
        </div>
        <div class="top-spacer"></div>
        <div class="quick-only-bar">
          <span class="quick-pill-badge">QUICK PREVIEW</span>
          <button type="button" class="panel-button" id="quickPinBtn" title="Toggle Always-on-Top window">Pin Top</button>
          <button type="button" class="panel-button" id="quickWorkspaceBtn" title="Promote to Full Slate Workspace">Open in Full Workspace</button>
          <button type="button" class="panel-button" id="quickCloseBtn" title="Exit Quick Preview (Esc)">Close</button>
        </div>
        <label class="top-search-wrap" title="Filter workspace files (Press /)">
          <svg class="icon small"><use href="#i-search"/></svg>
          <input id="globalSearchInput" type="search" placeholder="Search files or formats…" aria-label="Search files" />
          <span class="kbd">/</span>
        </label>
        <div class="panel-controls">
          <button type="button" class="panel-button" id="compatCenterBtn" title="File Compatibility Center & Testing Lab">
            <svg class="icon small"><use href="#i-check"/></svg>
            <span>Compatibility</span>
          </button>
          <button type="button" class="panel-button" id="leftToggleBtn" aria-expanded="true" title="Toggle Library rail">
            <svg class="icon small"><use href="#i-list"/></svg>
            <span>Library</span>
          </button>
          <button type="button" class="panel-button" id="rightToggleBtn" aria-expanded="true" title="Toggle Details inspector">
            <svg class="icon small"><use href="#i-info"/></svg>
            <span>Details</span>
          </button>
          <button type="button" class="icon-btn" id="shortcutsBtn" title="Keyboard shortcuts" aria-label="Keyboard shortcuts">
            <span class="kbd">?</span>
          </button>
          <button type="button" class="icon-btn" id="settingsBtn" title="Renderer Manager & Compatibility Center" aria-label="Settings">
            <svg class="icon"><use href="#i-settings"/></svg>
          </button>
        </div>
      </header>

      <main class="main show-left show-right" id="mainGrid">
        <aside class="rail" id="libraryPanel" aria-label="File Library">
          <div class="rail-head">
            <div class="eyebrow">FILE LIBRARY</div>
            <div class="rail-row">
              <div class="section-h">Workspace</div>
              <div class="rail-counter tabular-nums" id="fileCount">00</div>
            </div>
          </div>
          <div class="lib-controls-row">
            <div class="view-mode-btns" role="group" aria-label="Library view mode">
              <button type="button" class="view-mode-btn active" data-view="list">List</button>
              <button type="button" class="view-mode-btn" data-view="grid">Grid</button>
              <button type="button" class="view-mode-btn" data-view="thumbs">Thumbs</button>
            </div>
            <select id="libSortSelect" class="lib-sort-select" aria-label="Sort files">
              <option value="recent">Recent</option>
              <option value="name">Name</option>
              <option value="size">Size</option>
              <option value="type">Type</option>
            </select>
          </div>
          <div class="filter-btns" role="group" aria-label="Category filter">
            <button type="button" class="filter-btn active" data-filter="all">All</button>
            <button type="button" class="filter-btn" data-filter="recent">Recent</button>
            <button type="button" class="filter-btn" data-filter="favorites">Favorites</button>
            <button type="button" class="filter-btn" data-filter="folders">Folders</button>
            <button type="button" class="filter-btn" data-filter="document">Docs</button>
            <button type="button" class="filter-btn" data-filter="media">Media</button>
            <button type="button" class="filter-btn" data-filter="model">3D/CAD</button>
            <button type="button" class="filter-btn" data-filter="code">Code</button>
            <button type="button" class="filter-btn" data-filter="data">Data</button>
          </div>
          <div class="collections-row" id="collectionsRow"></div>
          <div class="batch-bar" id="batchBar" hidden></div>
          <div class="files-scroll view-list" id="filesList"></div>
          <div class="rail-bottom">
            <div class="rail-bottom-actions">
              <button type="button" class="import-btn" id="addFilesBtn">
                <svg class="icon small"><use href="#i-upload"/></svg>
                <span>Add Files</span>
              </button>
              <button type="button" class="import-btn" id="addFolderBtn">
                <svg class="icon small"><use href="#i-folder"/></svg>
                <span>Folder</span>
              </button>
            </div>
            <button type="button" class="sample-pack-btn" id="loadSamplesBtn">Load Bundled Sample Pack</button>
          </div>
        </aside>

        <div class="resizer-handle resizer-left" id="leftResizer" role="separator" aria-orientation="vertical" aria-label="Resize Library panel"></div>

        <section class="workspace" aria-label="Preview Workspace">
          <div class="tabs-bar" id="tabsBar" role="tablist"></div>

          <div class="workspace-header">
            <div style="min-width:0">
              <div class="breadcrumb">Slate <span>/</span> Preview <span>/</span> <b id="crumbCategory">Audio</b></div>
              <div class="filename-display">
                <h1 id="fileNameTitle">Slate_Test_Tone.mp3</h1>
                <span class="typechip" id="typeChip">MP3</span>
                <span class="compat-chip" id="compatChip" title="Compatibility level">L5 · Native</span>
              </div>
            </div>
            <div class="toolbar">
              <button type="button" class="icon-btn" id="prevFileBtn" title="Previous file"><svg class="icon"><use href="#i-left"/></svg></button>
              <button type="button" class="icon-btn" id="nextFileBtn" title="Next file"><svg class="icon"><use href="#i-right"/></svg></button>
              <div class="tool-sep"></div>
              <button type="button" class="icon-btn" id="zoomOutBtn" title="Zoom out (-)"><svg class="icon"><use href="#i-minus"/></svg></button>
              <div class="toolbar-label tabular-nums" id="zoomLabel">100%</div>
              <button type="button" class="icon-btn" id="zoomInBtn" title="Zoom in (+)"><svg class="icon"><use href="#i-plus"/></svg></button>
              <button type="button" class="icon-btn" id="zoomResetBtn" title="Fit / Reset zoom (0)"><svg class="icon"><use href="#i-refresh"/></svg></button>
              <div class="tool-sep"></div>
              <button type="button" class="secondary-action" id="compareBtn" title="Compare with another file">
                <svg class="icon small"><use href="#i-columns"/></svg>
                <span>Compare</span>
              </button>
              <button type="button" class="icon-btn" id="screenshotBtn" title="Capture preview PNG">
                <svg class="icon"><use href="#i-camera"/></svg>
              </button>
              <button type="button" class="icon-btn" id="quickModeBtn" title="Toggle Quick Preview mode">
                <svg class="icon"><use href="#i-eye"/></svg>
              </button>
              <button type="button" class="icon-btn" id="fullscreenBtn" title="Fullscreen stage (F)">
                <svg class="icon"><use href="#i-fit"/></svg>
              </button>
              <button type="button" class="primary-action" id="openExternalBtn" title="Open file externally">
                <svg class="icon small"><use href="#i-external"/></svg>
                <span>Open</span>
              </button>
            </div>
          </div>

          <div class="renderer-controls-bar" id="rendererControlsBar" hidden></div>

          <div class="stage-zone">
            <div class="stage-split-wrap" id="stageSplitWrap">
              <div class="stage" id="stage">
                <div class="stage-marker">
                  <div class="marker-main" id="markerTitle">PREVIEW STAGE</div>
                  <div class="marker-sub" id="markerSub">Ready</div>
                  <div class="stage-progress-track" id="stageProgressWrap" hidden>
                    <div class="stage-progress-fill" id="stageProgressFill"></div>
                  </div>
                </div>
                <div class="stage-stage">
                  <div class="stage-inner" id="stageInner"></div>
                </div>
              </div>

              <div class="compare-pane" id="comparePane" hidden>
                <div class="compare-pane-head">
                  <span>Compare with:</span>
                  <select id="compareFileSelect" aria-label="Comparison target file"></select>
                  <button type="button" class="compare-mode-btn" id="compareModeBtn">Side-by-Side</button>
                  <button type="button" class="icon-btn" id="closeCompareBtn" aria-label="Close comparison">
                    <svg class="icon small"><use href="#i-close"/></svg>
                  </button>
                </div>
                <div class="compare-pane-body" id="compareBody"></div>
              </div>
            </div>
          </div>
        </section>

        <div class="resizer-handle resizer-right" id="rightResizer" role="separator" aria-orientation="vertical" aria-label="Resize Inspector panel"></div>

        <aside class="inspector" id="inspectorPanel" aria-label="Properties Inspector">
          <div class="inspector-head">
            <div class="inspect-eyebrow">PROPERTIES INSPECTOR</div>
            <div class="inspector-title">Details</div>
          </div>
          <div class="insp-tabs" role="tablist">
            <button type="button" class="insp-tab-btn active" data-tab="general" role="tab" aria-selected="true">General</button>
            <button type="button" class="insp-tab-btn" data-tab="technical" role="tab" aria-selected="false">Technical</button>
            <button type="button" class="insp-tab-btn" data-tab="structure" role="tab" aria-selected="false">Structure</button>
            <button type="button" class="insp-tab-btn" data-tab="dependencies" role="tab" aria-selected="false">Deps</button>
            <button type="button" class="insp-tab-btn" data-tab="activity" role="tab" aria-selected="false">Activity</button>
          </div>
          <div class="inspector-scroll" id="inspectorBody"></div>
        </aside>
      </main>

      <footer class="bottom-status">
        <div>File: <strong id="statusFile">—</strong></div>
        <div class="tabular-nums">Size: <strong id="statusSize">—</strong></div>
        <div>Engine: <strong id="statusEngine">—</strong></div>
        <div class="right-status">
          <div class="tabular-nums">Zoom: <strong id="statusZoom">100%</strong></div>
          <div>Status: <strong id="statusState">Ready</strong></div>
        </div>
      </footer>
    </div>

    <div class="drop-overlay" id="dropOverlay">
      <svg class="icon" style="width:42px;height:42px"><use href="#i-upload"/></svg>
      <div>Drop files to inspect locally in Slate</div>
    </div>
    <div class="toast-container" id="toastContainer" aria-live="polite"></div>
    <input id="filePicker" type="file" multiple hidden />
    <input id="folderPicker" type="file" webkitdirectory multiple hidden />
    <input id="depLinkPicker" type="file" hidden />
  `;
}

function bootstrap(): void {
  const root = document.getElementById("appRoot") || document.body;
  root.innerHTML = buildShellMarkup();

  const urlParams = new URLSearchParams(window.location.search);
  let isQuickMode = urlParams.get("mode") === "quick";
  const launchedExternally = urlParams.get("external") === "1" || isQuickMode;

  const host = getUniversalHost();
  const prefs: WorkspacePreferences = loadPreferences();
  rendererRegistry.syncDisabledList(prefs.disabledRenderers);
  void host.setAllowMultipleWindows(prefs.allowMultipleWindows);

  const session = new FileSessionManager();
  const files: FileSessionItem[] = launchedExternally ? [] : createDemoLibrary();

  const libState: LibraryState = {
    filter: "all",
    collectionFilter: null,
    search: "",
    viewMode: prefs.viewMode,
    sortBy: prefs.sortBy,
    selectedIds: new Set<string>()
  };

  let inspectorTab: InspectorTabId = "general";
  let currentEngineName = "—";
  let compareStyle: "side-by-side" | "diff" | "overlay" = "side-by-side";
  let dragDepth = 0;

  // DOM refs
  const slateApp = document.getElementById("slateApp")!;
  const mainGrid = document.getElementById("mainGrid")!;
  const libraryPanel = document.getElementById("libraryPanel")!;
  const inspectorPanel = document.getElementById("inspectorPanel")!;
  const leftToggleBtn = document.getElementById("leftToggleBtn")!;
  const rightToggleBtn = document.getElementById("rightToggleBtn")!;
  const leftResizer = document.getElementById("leftResizer")!;
  const rightResizer = document.getElementById("rightResizer")!;
  const globalSearchInput = document.getElementById("globalSearchInput") as HTMLInputElement;
  const libSortSelect = document.getElementById("libSortSelect") as HTMLSelectElement;
  const tabsBar = document.getElementById("tabsBar")!;
  const controlsBar = document.getElementById("rendererControlsBar")!;
  const stageEl = document.getElementById("stage")!;
  const stageInner = document.getElementById("stageInner")!;
  const stageSplitWrap = document.getElementById("stageSplitWrap")!;
  const stageProgressWrap = document.getElementById("stageProgressWrap")!;
  const stageProgressFill = document.getElementById("stageProgressFill")!;
  const quickPinBtn = document.getElementById("quickPinBtn")!;
  const quickWorkspaceBtn = document.getElementById("quickWorkspaceBtn")!;
  const quickCloseBtn = document.getElementById("quickCloseBtn")!;
  const quickModeBtn = document.getElementById("quickModeBtn")!;
  const comparePane = document.getElementById("comparePane")!;
  const compareFileSelect = document.getElementById("compareFileSelect") as HTMLSelectElement;
  const compareModeBtn = document.getElementById("compareModeBtn")!;
  const compareBody = document.getElementById("compareBody")!;
  const filePicker = document.getElementById("filePicker") as HTMLInputElement;
  const folderPicker = document.getElementById("folderPicker") as HTMLInputElement;
  const depLinkPicker = document.getElementById("depLinkPicker") as HTMLInputElement;
  const dropOverlay = document.getElementById("dropOverlay")!;
  const toastContainer = document.getElementById("toastContainer")!;
  let pendingDepLink: { dep: ResolvedDependency; onDone?: () => void } | null = null;
  let alwaysOnTopState = prefs.quickPreviewAlwaysOnTop;

  const crumbCategory = document.getElementById("crumbCategory")!;
  const fileNameTitle = document.getElementById("fileNameTitle")!;
  const typeChip = document.getElementById("typeChip")!;
  const compatChip = document.getElementById("compatChip")!;
  const zoomLabel = document.getElementById("zoomLabel")!;
  const markerTitle = document.getElementById("markerTitle")!;
  const markerSub = document.getElementById("markerSub")!;
  const statusFile = document.getElementById("statusFile")!;
  const statusSize = document.getElementById("statusSize")!;
  const statusEngine = document.getElementById("statusEngine")!;
  const statusZoom = document.getElementById("statusZoom")!;
  const statusState = document.getElementById("statusState")!;

  function showToast(msg: string, isError = false): void {
    const t = document.createElement("div");
    t.className = `toast${isError ? " error" : ""}`;
    t.textContent = msg;
    toastContainer.appendChild(t);
    setTimeout(() => t.remove(), 4200);
  }

  function getActiveFile(): FileSessionItem | null {
    const id = session.getActiveFileId();
    return files.find((f) => f.id === id) || null;
  }

  function applyWorkspaceLayout(): void {
    mainGrid.classList.toggle("show-left", prefs.leftOpen);
    mainGrid.classList.toggle("show-right", prefs.rightOpen);
    mainGrid.style.setProperty("--left-w", `${prefs.leftWidth}px`);
    mainGrid.style.setProperty("--right-w", `${prefs.rightWidth}px`);
    leftToggleBtn.setAttribute("aria-expanded", String(prefs.leftOpen));
    rightToggleBtn.setAttribute("aria-expanded", String(prefs.rightOpen));
    stageEl.classList.toggle("grid", prefs.showGrid);
    stageEl.style.filter = prefs.highContrast ? "contrast(1.16)" : "";
  }

  function updateZoomDisplay(zoom: number): void {
    const pct = `${Math.round(zoom * 100)}%`;
    zoomLabel.textContent = pct;
    statusZoom.textContent = pct;
    const renderer = session.getPrimaryRenderer();
    renderer?.setZoom?.(zoom);
  }

  function adjustZoom(delta: number): void {
    const tab = session.getActiveTab();
    if (!tab) return;
    tab.zoom = Math.min(4, Math.max(0.25, Number((tab.zoom + delta).toFixed(2))));
    updateZoomDisplay(tab.zoom);
  }

  function resetZoom(): void {
    const tab = session.getActiveTab();
    if (!tab) return;
    tab.zoom = 1;
    updateZoomDisplay(1);
  }

  function setStageProgress(pct: number | null): void {
    if (pct === null) {
      stageProgressWrap.hidden = true;
      stageProgressFill.style.width = "0%";
      return;
    }
    stageProgressWrap.hidden = false;
    stageProgressFill.style.width = `${Math.max(4, Math.min(100, pct))}%`;
  }

  function applyQuickModeUi(): void {
    slateApp.classList.toggle("quick-mode", isQuickMode);
    quickModeBtn.classList.toggle("active", isQuickMode);
    quickPinBtn.textContent = alwaysOnTopState ? "Pinned" : "Pin Top";
    quickPinBtn.classList.toggle("active", alwaysOnTopState);
    if (isQuickMode) {
      void host.setAlwaysOnTop(alwaysOnTopState);
    } else {
      void host.setAlwaysOnTop(false);
    }
    session.getPrimaryRenderer()?.resize?.();
  }

  function setQuickMode(enabled: boolean): void {
    isQuickMode = enabled;
    applyQuickModeUi();
  }

  async function openExternalFile(item: FileSessionItem | null): Promise<void> {
    if (!item) return;
    if (item.localPath && host.getRuntimeInfo().kind === "electron") {
      const res = await host.openWithExternalApplication(item);
      showToast(res.message, !res.ok);
      return;
    }
    if (item.demo || !item.file) {
      showToast("Demo item is generated locally. Add a local file to download or open externally.");
      return;
    }
    downloadBlob(item.file, item.name);
    showToast(`Triggered local download for ${item.name}`);
  }

  function createMountContext(
    item: FileSessionItem,
    container: HTMLElement,
    signal: AbortSignal,
    trackUrl: (u: string) => string,
    isPrimary: boolean
  ): RendererMountContext {
    return {
      fileItem: item,
      container,
      stageEl: isPrimary ? stageEl : container,
      signal,
      memoryLimitMb: prefs.memoryLimitMb,
      autoFit: prefs.autoFit,
      measurementUnit: prefs.measurementUnit,
      measurementScale: prefs.measurementScale,
      onControlsChange: (controls) => {
        if (!isPrimary) return;
        renderRendererControls(controlsBar, controls, (controlId, val) => {
          session.getPrimaryRenderer()?.onControlAction?.(controlId, val);
        });
      },
      onStatusChange: (status, engineLabel) => {
        if (!isPrimary) return;
        statusState.textContent = status;
        markerSub.textContent = status;
        if (engineLabel) {
          currentEngineName = engineLabel;
          statusEngine.textContent = engineLabel;
        }
      },
      onMetadataUpdate: (partial: Partial<ExtractedMetadata>) => {
        if (!item.metadata) {
          item.metadata = { general: {}, technical: {}, structure: [], dependencies: [] };
        }
        if (partial.general) Object.assign(item.metadata.general, partial.general);
        if (partial.technical) Object.assign(item.metadata.technical, partial.technical);
        if (partial.structure) item.metadata.structure = partial.structure;
        if (partial.dependencies) item.metadata.dependencies = partial.dependencies;
        if (partial.extractedText !== undefined) item.metadata.extractedText = partial.extractedText;
        if (isPrimary && getActiveFile()?.id === item.id) {
          void refreshInspector();
        }
      },
      onActivity: (event, detail, level = "info") => {
        item.activity.push({
          timestamp: new Date().toLocaleTimeString(),
          event,
          detail,
          level
        });
        if (item.activity.length > 60) item.activity.shift();
        if (isPrimary && inspectorTab === "activity" && getActiveFile()?.id === item.id) {
          void refreshInspector();
        }
      },
      onToast: showToast,
      onOpenFileRequest: () => filePicker.click(),
      onOpenExternalRequest: () => void openExternalFile(item),
      onSelectFileById: (id) => void selectAndRenderFile(id),
      createObjectUrl: (blob: Blob) => trackUrl(URL.createObjectURL(blob)),
      getBytes: async () => {
        if (!item.file) return new Uint8Array();
        const limitBytes = prefs.memoryLimitMb * 1024 * 1024;
        if (item.file.size > limitBytes) {
          throw new Error(`File (${item.sizeLabel}) exceeds max buffer limit (${prefs.memoryLimitMb} MB).`);
        }
        return new Uint8Array(await item.file.arrayBuffer());
      },
      getText: async (maxBytes = 4 * 1024 * 1024) => {
        if (!item.file) return "";
        const slice = item.file.size > maxBytes ? item.file.slice(0, maxBytes) : item.file;
        return slice.text();
      }
    };
  }

  function refreshLibrary(): void {
    const activeId = session.getActiveFileId();
    renderLibraryPanel(libraryPanel, files, activeId, libState, prefs.collections, {
      onSelectFile: (id) => void selectAndRenderFile(id),
      onToggleFavorite: (id) => {
        const target = files.find((f) => f.id === id);
        if (!target) return;
        target.favorite = !target.favorite;
        if (target.hashSha256) {
          void localStore.upsertFileMeta({ fileKey: target.hashSha256, favorite: target.favorite });
        }
        refreshLibrary();
      },
      onFilterChange: (filter, collection) => {
        libState.filter = filter;
        libState.collectionFilter = collection;
        libraryPanel.querySelectorAll<HTMLButtonElement>(".filter-btn").forEach((b) => {
          b.classList.toggle("active", b.dataset.filter === filter);
        });
        refreshLibrary();
      },
      onViewModeChange: (mode) => {
        libState.viewMode = mode;
        prefs.viewMode = mode;
        savePreferences(prefs);
        refreshLibrary();
      },
      onSortChange: (sort) => {
        libState.sortBy = sort;
        prefs.sortBy = sort;
        savePreferences(prefs);
        refreshLibrary();
      },
      onSearchChange: (q) => {
        libState.search = q;
        refreshLibrary();
      },
      onImportFiles: () => filePicker.click(),
      onImportFolder: () => folderPicker.click(),
      onLoadSamplePack: () => void handleLoadSamplePack(),
      onAssignCollection: (fileIds, col) => {
        for (const id of fileIds) {
          const item = files.find((f) => f.id === id);
          if (item && !item.collections.includes(col)) {
            item.collections.push(col);
            if (item.hashSha256) {
              void localStore.upsertFileMeta({ fileKey: item.hashSha256, collections: item.collections });
            }
          }
        }
        libState.selectedIds.clear();
        showToast(`Assigned selected files to ${col}`);
        refreshLibrary();
      },
      onAddCollection: (name) => {
        if (!prefs.collections.includes(name)) {
          prefs.collections.push(name);
          savePreferences(prefs);
          showToast(`Created collection: ${name}`);
          refreshLibrary();
        }
      },
      onBatchProcess: (selectedIds) => {
        openSettings("batch", selectedIds);
      }
    });
  }

  function triggerDependencyLink(dep: ResolvedDependency, onDone?: () => void): void {
    pendingDepLink = { dep, onDone };
    depLinkPicker.click();
  }

  async function addConvertedArtifact(blob: Blob, fileName: string, sourceItem: FileSessionItem): Promise<void> {
    const convertedFile = new File([blob], fileName, {
      type: blob.type || "application/octet-stream",
      lastModified: Date.now()
    });
    const { added } = await ingestLocalFiles([convertedFile], files, "Converted Artifact", sourceItem.collections[0]);
    if (added.length) {
      files.unshift(...added);
      refreshLibrary();
      await selectAndRenderFile(added[0].id);
      showToast(`Opened converted artifact: ${fileName}`);
    } else {
      const existing = files.find((f) => f.name === fileName && f.sizeBytes === convertedFile.size);
      if (existing) await selectAndRenderFile(existing.id);
    }
  }

  function openSettings(initialTab: SettingsTabId = "renderers", preselectedFileIds?: string[]): void {
    openSettingsModal(prefs, {
      files,
      activeFileId: session.getActiveFileId(),
      initialTab,
      preselectedFileIds,
      onToggleRenderer: (rendererId, enabled) => {
        rendererRegistry.setEnabled(rendererId, enabled);
        prefs.disabledRenderers = rendererRegistry
          .list()
          .filter((r) => !r.enabled)
          .map((r) => r.id);
        savePreferences(prefs);
        const cur = getActiveFile();
        if (cur) void selectAndRenderFile(cur.id);
      },
      onMemoryLimitChange: (mb) => {
        prefs.memoryLimitMb = mb;
        savePreferences(prefs);
        showToast(`Max local file buffer updated to ${mb} MB.`);
      },
      onMeasurementChange: (unit, scale) => {
        prefs.measurementUnit = unit;
        prefs.measurementScale = scale;
        savePreferences(prefs);
        const cur = getActiveFile();
        if (cur) void selectAndRenderFile(cur.id);
      },
      onWindowBehaviorChange: (allowMultipleWindows, quickPreviewAlwaysOnTop) => {
        prefs.allowMultipleWindows = allowMultipleWindows;
        prefs.quickPreviewAlwaysOnTop = quickPreviewAlwaysOnTop;
        alwaysOnTopState = quickPreviewAlwaysOnTop;
        savePreferences(prefs);
        void host.setAllowMultipleWindows(allowMultipleWindows);
        if (isQuickMode) {
          void host.setAlwaysOnTop(quickPreviewAlwaysOnTop);
        }
        applyQuickModeUi();
      },
      onOpenConvertedArtifact: (blob, fileName, sourceItem) => {
        void addConvertedArtifact(blob, fileName, sourceItem);
      },
      onLinkDependency: (dep, onDone) => triggerDependencyLink(dep, onDone),
      onSelectFileById: (fileId) => void selectAndRenderFile(fileId),
      onToast: showToast
    });
  }

  async function refreshInspector(): Promise<void> {
    const item = getActiveFile();
    const key = item ? item.hashSha256 || item.id : "";
    const [annotations, bookmarks, resolvedDeps] = item
      ? await Promise.all([
          localStore.getAnnotations(key),
          localStore.getBookmarks(key),
          dependencyResolver.resolveDependenciesForFile(item, files)
        ])
      : [[], [], []];

    renderInspectorPanel(inspectorPanel, item, inspectorTab, prefs, annotations, bookmarks, resolvedDeps, currentEngineName, {
      onTabChange: (tab) => {
        inspectorTab = tab;
        void refreshInspector();
      },
      onToggleSetting: (settingKey) => {
        prefs[settingKey] = !prefs[settingKey];
        savePreferences(prefs);
        applyWorkspaceLayout();
        void refreshInspector();
      },
      onOpenExternal: () => void openExternalFile(item),
      onOpenFileLocation: () => {
        void host.openFileLocation(item?.localPath).then((res) => showToast(res.message, !res.ok));
      },
      onCopyInfo: () => {
        if (!item) return;
        const summary = `${item.name} (${item.ext}, ${item.sizeLabel}, ${item.compatibilityLevel} - ${item.supportStatus})`;
        void navigator.clipboard?.writeText(summary).then(
          () => showToast("Copied file info to clipboard"),
          () => showToast("Clipboard unavailable in this browser context", true)
        );
      },
      onExportMetadata: () => {
        if (item) exportMetadataJson(item);
      },
      onExtractText: async () => {
        if (!item) return;
        const rendererText = await session.getPrimaryRenderer()?.extractText?.();
        const text = rendererText || item.metadata?.extractedText || "";
        if (!text) {
          showToast("No extractable text found for this file.", true);
          return;
        }
        exportExtractedText(item, text);
        showToast("Downloaded extracted text.");
      },
      onSwitchToHex: () => {
        if (!item) return;
        void selectAndRenderFile(item.id, "hex");
      },
      onConvert: async (fmt) => {
        if (!item) return;
        const res = await convertFileLocally(item, fmt, async () => {
          if (item.metadata?.extractedText) return item.metadata.extractedText;
          if (item.file) return item.file.text();
          return "";
        });
        showToast(res.message, !res.ok);
      },
      onOpenConversionEngine: () => openSettings("conversion"),
      onLinkDependency: (dep) => triggerDependencyLink(dep),
      onAddAnnotation: async (note) => {
        if (!item) return;
        await localStore.addAnnotation({
          id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          fileKey: key,
          createdAt: new Date().toLocaleString(),
          note
        });
        await refreshInspector();
      },
      onDeleteAnnotation: async (id) => {
        await localStore.deleteAnnotation(id);
        await refreshInspector();
      },
      onAddBookmark: async (label, target) => {
        if (!item) return;
        await localStore.addBookmark({
          id: `bm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          fileKey: key,
          label,
          target,
          createdAt: new Date().toLocaleString()
        });
        await refreshInspector();
      },
      onDeleteBookmark: async (id) => {
        await localStore.deleteBookmark(id);
        await refreshInspector();
      },
      onJumpToBookmark: (target) => {
        session.getPrimaryRenderer()?.jumpToTarget?.(target);
      }
    });
  }

  function refreshTabs(): void {
    renderPreviewTabs(
      tabsBar,
      session.tabs,
      files,
      session.activeTabId,
      (tabId) => {
        const tab = session.tabs.find((t) => t.tabId === tabId);
        if (tab) void selectAndRenderFile(tab.fileId, tab.rendererId);
      },
      (tabId) => {
        const nextFileId = session.closeTab(tabId);
        if (nextFileId) {
          void selectAndRenderFile(nextFileId);
        } else {
          session.disposePrimary();
          stageInner.replaceChildren();
          controlsBar.replaceChildren();
          controlsBar.hidden = true;
          fileNameTitle.textContent = "No File Selected";
          statusFile.textContent = "—";
          statusSize.textContent = "—";
          statusEngine.textContent = "—";
          statusState.textContent = "Idle";
          refreshTabs();
          refreshLibrary();
          void refreshInspector();
        }
      }
    );
  }

  function populateCompareSelector(): void {
    const activeId = session.getActiveFileId();
    const candidates = files.filter((f) => f.id !== activeId);
    compareFileSelect.replaceChildren();
    for (const c of candidates) {
      const opt = document.createElement("option");
      opt.value = c.id;
      opt.textContent = `${c.name} (${c.ext})`;
      if (c.id === session.compareFileId) opt.selected = true;
      compareFileSelect.appendChild(opt);
    }
    if (!session.compareFileId && candidates.length) {
      session.compareFileId = candidates[0].id;
    }
  }

  async function updateComparisonPane(): Promise<void> {
    if (session.compareMode === "off") {
      stageSplitWrap.classList.remove("comparing");
      comparePane.hidden = true;
      session.disposeCompare();
      return;
    }
    const left = getActiveFile();
    populateCompareSelector();
    const right = files.find((f) => f.id === (compareFileSelect.value || session.compareFileId)) || null;
    stageSplitWrap.classList.add("comparing");
    comparePane.hidden = false;
    compareModeBtn.textContent =
      compareStyle === "side-by-side" ? "Side-by-Side" : compareStyle === "diff" ? "Text Diff" : "Image Overlay";

    if (!left || !right) {
      compareBody.innerHTML = `<div class="insp-empty" style="padding:20px">Add or select a second file to compare.</div>`;
      return;
    }
    await mountComparisonView(compareBody, left, right, compareStyle, session, (f, c, s, t) =>
      createMountContext(f, c, s, t, false)
    );
  }

  async function selectAndRenderFile(fileId: string, preferredRendererId?: string): Promise<void> {
    const item = files.find((f) => f.id === fileId);
    if (!item) return;

    item.lastOpenedAt = Date.now();
    const resolvedDesc = resolveRendererForFile(item, preferredRendererId);
    const tab = session.openOrActivateTab(item.id, resolvedDesc.id);

    crumbCategory.textContent = item.category;
    fileNameTitle.textContent = item.name;
    typeChip.textContent = item.ext;
    const fmt = getFormatDefinition(item.ext);
    compatChip.textContent = `${item.compatibilityLevel} · ${fmt.supportStatus}`;
    compatChip.classList.toggle("warn", ["L0", "L1", "L2", "L3"].includes(item.compatibilityLevel));
    compatChip.title = `${fmt.notes} (${fmt.library})`;

    statusFile.textContent = item.name;
    statusSize.textContent = item.sizeLabel;
    currentEngineName = resolvedDesc.name;
    statusEngine.textContent = resolvedDesc.name;
    statusState.textContent = "Loading…";
    markerTitle.textContent = item.name.toUpperCase();
    markerSub.textContent = `Resolving ${resolvedDesc.name}`;
    setStageProgress(22);

    refreshTabs();
    refreshLibrary();
    updateZoomDisplay(tab.zoom);

    const { signal, trackUrl } = session.beginPrimaryRender();
    stageInner.replaceChildren();
    controlsBar.replaceChildren();
    controlsBar.hidden = true;

    const ctx = createMountContext(item, stageInner, signal, trackUrl, true);
    try {
      setStageProgress(56);
      const { descriptor, instance } = await mountWithFallback(resolvedDesc, ctx);
      if (signal.aborted) {
        instance.dispose();
        setStageProgress(null);
        return;
      }
      setStageProgress(94);
      tab.rendererId = descriptor.id;
      currentEngineName = descriptor.name;
      statusEngine.textContent = descriptor.name;
      session.setPrimaryRenderer(instance);
      instance.setZoom?.(tab.zoom);
      setStageProgress(100);
      setTimeout(() => {
        if (!signal.aborted) setStageProgress(null);
      }, 240);
    } catch (err) {
      setStageProgress(null);
      if (err instanceof DOMException && err.name === "AbortError") return;
      const msg = err instanceof Error ? err.message : String(err);
      statusState.textContent = "Error";
      stageInner.innerHTML = `<div class="insp-empty" style="padding:24px;text-align:center">Preview failed: ${escapeHTML(msg)}</div>`;
    }

    await refreshInspector();
    if (session.compareMode !== "off") {
      await updateComparisonPane();
    }
  }

  async function openHostPaths(
    paths: string[],
    mode: HostOpenEvent["mode"] = "workspace",
    sourceLabel: FileSessionItem["sourceLabel"] = "Windows Explorer"
  ): Promise<string[]> {
    if (!paths.length) return [];
    const openedEntries: Array<{ file: File; localPath?: string; sourceLabel?: FileSessionItem["sourceLabel"] }> = [];
    const errors: string[] = [];

    for (const filePath of paths) {
      try {
        if (host.openLocalPath) {
          const opened = await host.openLocalPath(filePath);
          if (opened) {
            openedEntries.push({ ...opened, sourceLabel });
          }
        } else {
          errors.push(`Direct filesystem path access is unavailable in browser runtime: ${filePath}`);
        }
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
    }

    if (errors.length) {
      showToast(errors[0], true);
    }

    const addedIds: string[] = [];
    if (openedEntries.length) {
      const { added } = await ingestHostOpenedFiles(openedEntries, files);
      if (added.length) {
        files.unshift(...added);
        refreshLibrary();
      }
      for (const entry of openedEntries) {
        const match = files.find((f) => f.localPath === entry.localPath) || added[0];
        if (match) addedIds.push(match.id);
      }
    }

    if (addedIds.length) {
      if (mode === "quick") {
        setQuickMode(true);
      } else if (mode === "inspect") {
        setQuickMode(false);
        inspectorTab = "technical";
        if (!prefs.rightOpen) {
          prefs.rightOpen = true;
          applyWorkspaceLayout();
        }
      } else if (mode === "compare") {
        setQuickMode(false);
        session.compareMode = "split";
        document.getElementById("compareBtn")!.classList.toggle("active", true);
        if (addedIds.length >= 2) {
          session.compareFileId = addedIds[1];
        }
      }
      await selectAndRenderFile(addedIds[0]);
    }

    return addedIds;
  }

  async function handleIncomingFiles(fileList: FileList | File[], sourceLabel: FileSessionItem["sourceLabel"] = "Local File"): Promise<void> {
    if (!fileList || !fileList.length) return;
    const { added, skipped } = await ingestLocalFiles(fileList, files, sourceLabel);
    if (added.length) {
      files.unshift(...added);
      refreshLibrary();
      await selectAndRenderFile(added[0].id);
      showToast(`Added ${added.length} file${added.length === 1 ? "" : "s"} to local workspace.`);
    } else if (skipped > 0) {
      showToast(`Skipped ${skipped} duplicate file${skipped === 1 ? "" : "s"}.`);
    }
  }

  async function handleLoadSamplePack(): Promise<void> {
    showToast("Loading bundled test sample pack…");
    const fetched: File[] = [];
    for (const s of SAMPLE_PACK_ASSETS) {
      const f = await loadSampleFileFromPublic(s.path, s.name);
      if (f) fetched.push(f);
    }
    if (!fetched.length) {
      showToast("No bundled sample assets found under /samples/.", true);
      return;
    }
    await handleIncomingFiles(fetched, "Sample Asset");
  }

  function showShortcutsModal(): void {
    document.getElementById("shortcutsOverlay")?.remove();
    const overlay = document.createElement("div");
    overlay.id = "shortcutsOverlay";
    overlay.className = "modal-overlay";
    overlay.innerHTML = `
      <div class="modal-dialog" style="width:min(480px,92vw);height:auto" role="dialog" aria-modal="true" aria-label="Keyboard Shortcuts">
        <div class="modal-header">
          <div><div class="eyebrow">NAVIGATION</div><h2>Keyboard Shortcuts</h2></div>
          <button type="button" class="icon-btn" id="closeShortcutsBtn" aria-label="Close">✕</button>
        </div>
        <div class="modal-body">
          <div class="data-row"><span>Focus file search</span><strong>/</strong></div>
          <div class="data-row"><span>Previous / Next file</span><strong>ArrowUp / ArrowDown</strong></div>
          <div class="data-row"><span>Zoom In / Out / Reset</span><strong>+ / - / 0</strong></div>
          <div class="data-row"><span>Fullscreen preview stage</span><strong>F</strong></div>
          <div class="data-row"><span>Close dialog or exit Compare</span><strong>Esc</strong></div>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    overlay.querySelector("#closeShortcutsBtn")?.addEventListener("click", () => overlay.remove());
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) overlay.remove();
    });
  }

  // Wire topbar & workspace events
  leftToggleBtn.addEventListener("click", () => {
    prefs.leftOpen = !prefs.leftOpen;
    savePreferences(prefs);
    applyWorkspaceLayout();
    session.getPrimaryRenderer()?.resize?.();
  });

  rightToggleBtn.addEventListener("click", () => {
    prefs.rightOpen = !prefs.rightOpen;
    savePreferences(prefs);
    applyWorkspaceLayout();
    session.getPrimaryRenderer()?.resize?.();
  });

  globalSearchInput.addEventListener("input", () => {
    libState.search = globalSearchInput.value;
    refreshLibrary();
  });

  libraryPanel.querySelectorAll<HTMLButtonElement>(".view-mode-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === libState.viewMode);
    btn.addEventListener("click", () => {
      const mode = btn.dataset.view as LibraryViewMode;
      libState.viewMode = mode;
      prefs.viewMode = mode;
      savePreferences(prefs);
      libraryPanel.querySelectorAll(".view-mode-btn").forEach((b) => b.classList.toggle("active", b === btn));
      refreshLibrary();
    });
  });

  libSortSelect.value = libState.sortBy;
  libSortSelect.addEventListener("change", () => {
    libState.sortBy = libSortSelect.value as LibrarySortBy;
    prefs.sortBy = libState.sortBy;
    savePreferences(prefs);
    refreshLibrary();
  });

  libraryPanel.querySelectorAll<HTMLButtonElement>(".filter-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      libState.filter = btn.dataset.filter as LibraryFilter;
      libraryPanel.querySelectorAll(".filter-btn").forEach((b) => b.classList.toggle("active", b === btn));
      refreshLibrary();
    });
  });

  document.getElementById("addFilesBtn")!.addEventListener("click", () => {
    if (host.getRuntimeInfo().kind === "electron") {
      void host.openMultipleFiles().then(async (picked) => {
        if (!picked.length) return;
        const { added, skipped } = await ingestHostOpenedFiles(picked, files);
        if (added.length) {
          files.unshift(...added);
          refreshLibrary();
          await selectAndRenderFile(added[0].id);
          showToast(`Opened ${added.length} local file${added.length === 1 ? "" : "s"}.`);
        } else if (skipped > 0) {
          showToast(`Skipped ${skipped} duplicate file${skipped === 1 ? "" : "s"}.`);
        }
      });
    } else {
      filePicker.click();
    }
  });
  document.getElementById("addFolderBtn")!.addEventListener("click", () => folderPicker.click());
  document.getElementById("loadSamplesBtn")!.addEventListener("click", () => void handleLoadSamplePack());

  filePicker.addEventListener("change", () => {
    if (filePicker.files?.length) void handleIncomingFiles(filePicker.files, "Local File");
    filePicker.value = "";
  });
  folderPicker.addEventListener("change", () => {
    if (folderPicker.files?.length) void handleIncomingFiles(folderPicker.files, "Local File");
    folderPicker.value = "";
  });
  depLinkPicker.addEventListener("change", () => {
    const file = depLinkPicker.files?.[0];
    if (file && pendingDepLink) {
      const status = dependencyResolver.associateLocalResource(
        pendingDepLink.dep.parentFileId,
        pendingDepLink.dep.relativePath,
        file
      );
      if (status === "Resolved Locally") {
        showToast(`Linked ${file.name} -> ${pendingDepLink.dep.relativePath}`);
        void refreshInspector();
        pendingDepLink.onDone?.();
      } else {
        showToast(`Dependency blocked: ${status}`, true);
      }
    }
    pendingDepLink = null;
    depLinkPicker.value = "";
  });

  function stepFile(offset: number): void {
    const visible = filterAndSortFiles(files, libState);
    if (!visible.length) return;
    const curId = session.getActiveFileId();
    const idx = visible.findIndex((f) => f.id === curId);
    const nextIdx = idx === -1 ? 0 : (idx + offset + visible.length) % visible.length;
    void selectAndRenderFile(visible[nextIdx].id);
  }

  document.getElementById("prevFileBtn")!.addEventListener("click", () => stepFile(-1));
  document.getElementById("nextFileBtn")!.addEventListener("click", () => stepFile(1));
  document.getElementById("zoomOutBtn")!.addEventListener("click", () => adjustZoom(-0.15));
  document.getElementById("zoomInBtn")!.addEventListener("click", () => adjustZoom(0.15));
  document.getElementById("zoomResetBtn")!.addEventListener("click", () => resetZoom());
  document.getElementById("openExternalBtn")!.addEventListener("click", () => void openExternalFile(getActiveFile()));

  document.getElementById("compareBtn")!.addEventListener("click", () => {
    session.compareMode = session.compareMode === "off" ? "split" : "off";
    document.getElementById("compareBtn")!.classList.toggle("active", session.compareMode !== "off");
    void updateComparisonPane();
  });
  document.getElementById("closeCompareBtn")!.addEventListener("click", () => {
    session.compareMode = "off";
    document.getElementById("compareBtn")!.classList.remove("active");
    void updateComparisonPane();
  });
  compareFileSelect.addEventListener("change", () => {
    session.compareFileId = compareFileSelect.value;
    void updateComparisonPane();
  });
  compareModeBtn.addEventListener("click", () => {
    compareStyle = compareStyle === "side-by-side" ? "diff" : compareStyle === "diff" ? "overlay" : "side-by-side";
    void updateComparisonPane();
  });

  document.getElementById("screenshotBtn")!.addEventListener("click", async () => {
    const renderer = session.getPrimaryRenderer();
    const result = await renderer?.captureScreenshot?.();
    const active = getActiveFile();
    if (!result) {
      showToast("Active renderer does not expose a canvas screenshot for this item.", true);
      return;
    }
    if (result instanceof Blob) {
      downloadBlob(result, `${active?.name || "slate-preview"}.png`);
      showToast("Saved PNG snapshot.");
    } else if (typeof result === "string" && result.startsWith("data:")) {
      const a = document.createElement("a");
      a.href = result;
      a.download = `${active?.name || "slate-preview"}.png`;
      a.click();
      showToast("Saved PNG snapshot.");
    }
  });

  document.getElementById("fullscreenBtn")!.addEventListener("click", () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void stageEl.requestFullscreen?.().catch(() => showToast("Fullscreen not permitted in this frame.", true));
  });

  quickModeBtn.addEventListener("click", () => setQuickMode(!isQuickMode));
  quickPinBtn.addEventListener("click", () => {
    alwaysOnTopState = !alwaysOnTopState;
    prefs.quickPreviewAlwaysOnTop = alwaysOnTopState;
    savePreferences(prefs);
    applyQuickModeUi();
  });
  quickWorkspaceBtn.addEventListener("click", () => {
    if (host.getRuntimeInfo().kind === "electron" && urlParams.get("mode") === "quick") {
      void host.promoteToFullWorkspace(getActiveFile()?.localPath);
    } else {
      setQuickMode(false);
    }
  });
  quickCloseBtn.addEventListener("click", () => {
    if (host.getRuntimeInfo().kind === "electron" && urlParams.get("mode") === "quick") {
      window.close();
    } else {
      setQuickMode(false);
    }
  });

  document.getElementById("shortcutsBtn")!.addEventListener("click", showShortcutsModal);
  document.getElementById("compatCenterBtn")!.addEventListener("click", () => openCompatibilityCenterModal());
  document.getElementById("settingsBtn")!.addEventListener("click", () => openSettings("renderers"));

  // Drag & drop support
  window.addEventListener("dragenter", (e) => {
    if (!e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
    dragDepth++;
    dropOverlay.classList.add("on");
  });
  window.addEventListener("dragover", (e) => {
    if (!e.dataTransfer?.types.includes("Files")) return;
    e.preventDefault();
  });
  window.addEventListener("dragleave", () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropOverlay.classList.remove("on");
  });
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    dragDepth = 0;
    dropOverlay.classList.remove("on");
    if (e.dataTransfer?.files?.length) {
      void handleIncomingFiles(e.dataTransfer.files, "Local File");
    }
  });

  // Global keyboard shortcuts
  window.addEventListener("keydown", (e) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    const isTyping = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
    if (e.key === "Escape") {
      const hadOverlay =
        Boolean(document.getElementById("settingsOverlay")) ||
        Boolean(document.getElementById("compatCenterOverlay")) ||
        Boolean(document.getElementById("shortcutsOverlay"));
      document.getElementById("settingsOverlay")?.remove();
      document.getElementById("compatCenterOverlay")?.remove();
      document.getElementById("shortcutsOverlay")?.remove();
      if (session.compareMode !== "off") {
        session.compareMode = "off";
        document.getElementById("compareBtn")!.classList.remove("active");
        void updateComparisonPane();
        return;
      }
      if (!hadOverlay && isQuickMode) {
        if (host.getRuntimeInfo().kind === "electron" && urlParams.get("mode") === "quick") {
          window.close();
        } else {
          setQuickMode(false);
        }
      }
      return;
    }
    if (isTyping) return;
    if (e.key === "/") {
      e.preventDefault();
      globalSearchInput.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      stepFile(-1);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      stepFile(1);
    } else if (e.key === "=" || e.key === "+") {
      adjustZoom(0.15);
    } else if (e.key === "-") {
      adjustZoom(-0.15);
    } else if (e.key === "0") {
      resetZoom();
    } else if (e.key.toLowerCase() === "f") {
      if (!document.fullscreenElement) void stageEl.requestFullscreen?.().catch(() => {});
    }
  });

  // 3-panel resizers + Stage ResizeObserver
  initResizers(
    mainGrid,
    leftResizer,
    rightResizer,
    prefs,
    () => savePreferences(prefs),
    () => session.getPrimaryRenderer()?.resize?.()
  );

  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(() => {
      session.getPrimaryRenderer()?.resize?.();
    });
    ro.observe(stageEl);
  }

  // Install programmatic Slate integration bridge
  installSlateBridge({
    openFile: async (file, options) => {
      if (options?.quickPreview) {
        setQuickMode(true);
      }
      const sourceLabel: FileSessionItem["sourceLabel"] = "Slate Bridge";
      const { added } = await ingestLocalFiles([file], files, sourceLabel, options?.collection);
      if (added.length) {
        files.unshift(...added);
        refreshLibrary();
        await selectAndRenderFile(added[0].id, options?.rendererId);
        return added[0].id;
      }
      const existing = files.find((f) => f.name === file.name && f.sizeBytes === file.size);
      if (existing) {
        await selectAndRenderFile(existing.id, options?.rendererId);
        return existing.id;
      }
      return "";
    },
    openFilePath: async (filePath, options) => {
      const mode: HostOpenEvent["mode"] = options?.quickPreview
        ? "quick"
        : options?.compareWithCurrent
          ? "compare"
          : "workspace";
      const ids = await openHostPaths([filePath], mode, "Slate Bridge");
      if (ids[0] && options?.rendererId) {
        await selectAndRenderFile(ids[0], options.rendererId);
      }
      return ids[0] || "";
    },
    switchRenderer: async (rendererId) => {
      const active = getActiveFile();
      if (!active || !rendererRegistry.get(rendererId)) return false;
      await selectAndRenderFile(active.id, rendererId);
      return true;
    },
    getSelectedFile: () => getActiveFile(),
    getFileById: (id) => files.find((f) => f.id === id) || null,
    getExtractedText: async () => {
      const active = getActiveFile();
      const fromRenderer = await session.getPrimaryRenderer()?.extractText?.();
      return fromRenderer || active?.metadata?.extractedText || null;
    }
  });

  applyWorkspaceLayout();
  applyQuickModeUi();
  refreshLibrary();

  host.onOpenFileEvent((ev) => {
    void openHostPaths(ev.paths, ev.mode, "Windows Explorer");
  });

  void host.getPendingOpenEvents().then(async (pending) => {
    let openedAny = false;
    for (const ev of pending) {
      if (ev.paths.length > 0) {
        const ids = await openHostPaths(ev.paths, ev.mode, "Windows Explorer");
        if (ids.length) openedAny = true;
      }
    }
    if (!openedAny && !launchedExternally && files.length > 0) {
      await selectAndRenderFile("audio");
    } else if (!openedAny && files.length === 0) {
      markerTitle.textContent = isQuickMode ? "SLATE QUICK PREVIEW" : "SLATE UNIVERSAL PREVIEW";
      markerSub.textContent = "Drop a local file or pick one to preview";
      statusState.textContent = "Ready";
    }
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootstrap);
} else {
  bootstrap();
}
