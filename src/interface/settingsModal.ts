import { getUniversalHost } from "../adapters/hostFactory";
import { FORMAT_REGISTRY } from "../core/compatibilityRegistry";
import { rendererRegistry } from "../core/rendererRegistry";
import type {
  BatchOperation,
  ConversionSettings,
  FileSessionItem,
  ResolvedDependency,
  UnitSystem,
  WorkspacePreferences
} from "../core/types";
import { CURATED_WINDOWS_ASSOCIATIONS, EXCLUDED_ASSOCIATION_FORMATS } from "../core/windowsAssociations";
import { batchService } from "../services/batchService";
import { conversionEngine, getAvailableConversions } from "../services/conversionEngine";
import { dependencyResolver } from "../services/dependencyResolver";
import { downloadBlob } from "../services/exportService";
import { externalAppsService } from "../services/externalAppsService";
import { previewCacheService } from "../services/previewCacheService";
import { escapeHTML } from "../services/securityService";
import { openCompatibilityCenterModal } from "./compatibilityCenter";

export type SettingsTabId =
  | "renderers"
  | "associations"
  | "conversion"
  | "external"
  | "dependencies"
  | "cache"
  | "inspection"
  | "batch"
  | "diagnostics";

export interface SettingsModalCallbacks {
  files: FileSessionItem[];
  activeFileId: string | null;
  initialTab?: SettingsTabId;
  preselectedFileIds?: string[];
  onToggleRenderer: (rendererId: string, enabled: boolean) => void;
  onMemoryLimitChange: (mb: number) => void;
  onMeasurementChange: (unit: UnitSystem, scale: number) => void;
  onWindowBehaviorChange: (allowMultipleWindows: boolean, quickPreviewAlwaysOnTop: boolean) => void;
  onOpenConvertedArtifact: (blob: Blob, fileName: string, sourceItem: FileSessionItem) => void;
  onLinkDependency: (dep: ResolvedDependency, onDone: () => void) => void;
  onSelectFileById: (fileId: string) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(2)} MB`;
}

export function openSettingsModal(prefs: WorkspacePreferences, cb: SettingsModalCallbacks): void {
  document.getElementById("settingsOverlay")?.remove();

  const overlay = document.createElement("div");
  overlay.id = "settingsOverlay";
  overlay.className = "modal-overlay";
  overlay.innerHTML = `
    <div class="modal-dialog" role="dialog" aria-modal="true" aria-label="Settings and Processing Center">
      <div class="modal-header">
        <div>
          <div class="eyebrow">SYSTEM & PROCESSING STUDIO</div>
          <h2>Slate Preferences, Conversion & Technical Inspection</h2>
        </div>
        <button type="button" class="icon-btn" id="closeSettingsBtn" aria-label="Close settings">✕</button>
      </div>
      <div class="modal-tabs" role="tablist">
        <button type="button" class="modal-tab" data-mtab="renderers">Renderer Manager</button>
        <button type="button" class="modal-tab" data-mtab="associations">File Associations</button>
        <button type="button" class="modal-tab" data-mtab="conversion">Conversion Engine</button>
        <button type="button" class="modal-tab" data-mtab="external">External Apps</button>
        <button type="button" class="modal-tab" data-mtab="dependencies">Dependency Manager</button>
        <button type="button" class="modal-tab" data-mtab="cache">Storage & Cache</button>
        <button type="button" class="modal-tab" data-mtab="inspection">Technical Inspection</button>
        <button type="button" class="modal-tab" data-mtab="batch">Batch Processing</button>
        <button type="button" class="modal-tab" data-mtab="diagnostics">Diagnostics</button>
      </div>
      <div class="modal-body" id="settingsModalBody"></div>
    </div>
  `;

  document.body.appendChild(overlay);
  const body = overlay.querySelector<HTMLElement>("#settingsModalBody")!;

  let activeTab: SettingsTabId = cb.initialTab || "renderers";
  let selectedSourceId = cb.activeFileId || cb.files.find((f) => !f.demo)?.id || cb.files[0]?.id || "";
  let selectedRouteIdx = 0;
  let convSettings: ConversionSettings = {
    quality: 0.92,
    maxDimension: 0,
    backgroundFill: "transparent",
    preserveMetadata: true,
    bypassCache: false
  };
  let batchOp: BatchOperation = "validate-compat";
  const batchSelectedIds = new Set<string>(
    cb.preselectedFileIds && cb.preselectedFileIds.length
      ? cb.preselectedFileIds
      : cb.files.filter((f) => !f.demo).map((f) => f.id)
  );
  if (!batchSelectedIds.size && cb.files[0]) batchSelectedIds.add(cb.files[0].id);

  let depFilterMissingOnly = false;
  let depScanCache: Array<{ file: FileSessionItem; deps: ResolvedDependency[] }> | null = null;
  let unsubConv: (() => void) | null = null;
  let unsubBatch: (() => void) | null = null;

  const closeAll = () => {
    unsubConv?.();
    unsubBatch?.();
    overlay.remove();
  };

  const syncTabsUI = () => {
    overlay.querySelectorAll<HTMLButtonElement>(".modal-tab").forEach((t) => {
      t.classList.toggle("active", t.dataset.mtab === activeTab);
    });
  };

  async function renderBody() {
    syncTabsUI();

    if (activeTab === "renderers") {
      const renderers = rendererRegistry.list();
      body.innerHTML = `
        <div class="settings-top-row">
          <div class="settings-stat"><span>Registered Engines</span><strong>${renderers.length} modular renderers (${FORMAT_REGISTRY.length} extensions)</strong></div>
          <label class="settings-mem-ctl">
            <span>Max File Buffer (MB)</span>
            <input type="number" id="memLimitInput" min="32" max="1024" step="32" value="${prefs.memoryLimitMb}" />
          </label>
        </div>
        <div class="renderer-grid">
          ${renderers
            .map(
              (r) => `
              <div class="renderer-card">
                <div class="rc-head">
                  <div>
                    <strong>${escapeHTML(r.name)}</strong>
                    <div class="rc-meta">${escapeHTML(r.library)} · v${escapeHTML(r.version)} · ${escapeHTML(r.compatibilityLevel)} (${escapeHTML(r.supportStatus)})</div>
                  </div>
                  <label class="rc-switch">
                    <input type="checkbox" data-toggle-renderer="${r.id}" ${r.enabled ? "checked" : ""} ${r.id === "hex" ? "disabled" : ""} />
                    <span>${r.enabled ? "Enabled" : "Disabled"}</span>
                  </label>
                </div>
                <p class="rc-desc">${escapeHTML(r.description)}</p>
                <div class="rc-foot tabular-nums">
                  <span>Exts: ${escapeHTML(r.extensions.slice(0, 7).join(", "))}${r.extensions.length > 7 ? ` +${r.extensions.length - 7}` : ""}</span>
                  <span>Load: ${r.lastLoadMs !== null ? `${r.lastLoadMs} ms` : "Lazy"}</span>
                  ${r.lastError ? `<span class="rc-err">Err: ${escapeHTML(r.lastError)}</span>` : ""}
                  <button type="button" class="rc-test-btn" data-test-renderer="${r.id}">Test Module</button>
                </div>
              </div>
            `
            )
            .join("")}
        </div>
      `;

      body.querySelector<HTMLInputElement>("#memLimitInput")?.addEventListener("change", (e) => {
        const val = Math.min(1024, Math.max(32, Number((e.target as HTMLInputElement).value) || 256));
        cb.onMemoryLimitChange(val);
      });
      body.querySelectorAll<HTMLInputElement>("[data-toggle-renderer]").forEach((inp) => {
        inp.onchange = () => {
          cb.onToggleRenderer(inp.dataset.toggleRenderer!, inp.checked);
          void renderBody();
        };
      });
      body.querySelectorAll<HTMLButtonElement>("[data-test-renderer]").forEach((btn) => {
        btn.onclick = async () => {
          btn.disabled = true;
          btn.textContent = "Testing…";
          const res = await rendererRegistry.testRenderer(btn.dataset.testRenderer!);
          cb.onToast(res.message, !res.ok);
          void renderBody();
        };
      });
      return;
    }

    if (activeTab === "associations") {
      const host = getUniversalHost();
      const runtime = host.getRuntimeInfo();
      const exts = CURATED_WINDOWS_ASSOCIATIONS.map((a) => a.ext);
      const [statusRows, ctxState] = await Promise.all([
        host.getAssociationStatus(exts),
        host.getContextMenuStatus()
      ]);
      const statusByExt = new Map(statusRows.map((r) => [r.ext.toUpperCase(), r]));
      const enabledCtx = new Set(ctxState.enabledActions);

      body.innerHTML = `
        <div class="settings-top-row" style="gap:10px">
          <div class="settings-stat">
            <span>Host Runtime & Windows Integration</span>
            <strong style="color:${runtime.supportsAssociations ? "#86efac" : "#fde68a"}">
              ${
                runtime.kind === "electron"
                  ? `Electron Desktop Host (${escapeHTML(runtime.platform)})`
                  : "Browser-only Runtime (Windows Registry & Explorer integration unavailable)"
              }
            </strong>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="primary-action" id="regAssocBtn">Register Curated Open With</button>
            <button type="button" class="rc-test-btn" id="remAssocBtn">Remove Slate Entries</button>
            <button type="button" class="rc-test-btn" id="openWinDefaultAppsBtn">Open Windows Default Apps</button>
          </div>
        </div>

        <div class="insp-warn" style="margin-bottom:12px">
          Only verified L4/L5 formats (${CURATED_WINDOWS_ASSOCIATIONS.length} extensions) are included. Proprietary or unverified formats (${EXCLUDED_ASSOCIATION_FORMATS.length}, e.g. DWG, RVT, BLEND, EXE, DLL) are excluded, and existing Windows UserChoice defaults are never silently overwritten.
        </div>

        <div class="settings-top-row" style="gap:12px">
          <label class="rc-switch">
            <input type="checkbox" id="prefAllowMultiWin" ${prefs.allowMultipleWindows ? "checked" : ""}/>
            <span>Open Explorer files in separate windows (disables single-instance tab reuse)</span>
          </label>
          <label class="rc-switch">
            <input type="checkbox" id="prefQuickOnTop" ${prefs.quickPreviewAlwaysOnTop ? "checked" : ""}/>
            <span>Keep Quick Preview window always on top</span>
          </label>
        </div>

        <div class="renderer-card" style="margin-bottom:12px">
          <div class="rc-head">
            <div>
              <strong>Windows File Explorer Context Menu (Optional & Reversible)</strong>
              <div class="rc-meta">${
                ctxState.supported
                  ? "Registers per-user HKCU Explorer actions cleanly without admin rights."
                  : escapeHTML(ctxState.error || "Requires installed Slate Windows Desktop app.")
              }</div>
            </div>
            <div style="display:flex;gap:6px">
              <button type="button" class="rc-test-btn" id="applyCtxMenuBtn">Save Context Menu</button>
              <button type="button" class="rc-test-btn" id="clearCtxMenuBtn">Remove All</button>
            </div>
          </div>
          <div style="display:flex;gap:14px;flex-wrap:wrap;margin-top:4px">
            <label class="rc-switch"><input type="checkbox" data-ctx-act="preview" ${enabledCtx.has("preview") ? "checked" : ""}/><span>Preview with Slate</span></label>
            <label class="rc-switch"><input type="checkbox" data-ctx-act="open" ${enabledCtx.has("open") ? "checked" : ""}/><span>Open in Slate Universal Preview</span></label>
            <label class="rc-switch"><input type="checkbox" data-ctx-act="inspect" ${enabledCtx.has("inspect") ? "checked" : ""}/><span>Inspect with Slate</span></label>
            <label class="rc-switch"><input type="checkbox" data-ctx-act="compare" ${enabledCtx.has("compare") ? "checked" : ""}/><span>Compare with Slate</span></label>
          </div>
        </div>

        <div class="registry-table-wrap" style="max-height:310px">
          <table class="data-table">
            <thead>
              <tr><th>Ext</th><th>Category</th><th>Renderer / Engine</th><th>Slate Status</th><th>Current Default Handler</th></tr>
            </thead>
            <tbody>
              ${CURATED_WINDOWS_ASSOCIATIONS.map((a) => {
                const st = statusByExt.get(a.ext);
                return `
                  <tr>
                    <td><strong>.${escapeHTML(a.ext.toLowerCase())}</strong></td>
                    <td>${escapeHTML(a.category)}</td>
                    <td>${escapeHTML(a.engine)} (${escapeHTML(a.compatibilityLevel)})</td>
                    <td><span class="typechip">${escapeHTML(st?.registeredBySlate ? "Registered" : st?.statusDetail || "Unregistered")}</span></td>
                    <td>${escapeHTML(st?.currentDefaultProgId || "Not detected")}</td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>
      `;

      body.querySelector("#regAssocBtn")?.addEventListener("click", async () => {
        const res = await host.registerSupportedFileAssociations(exts);
        cb.onToast(res.message, !res.ok);
        void renderBody();
      });
      body.querySelector("#remAssocBtn")?.addEventListener("click", async () => {
        const res = await host.removeFileAssociations(exts);
        cb.onToast(res.message, !res.ok);
        void renderBody();
      });
      body.querySelector("#openWinDefaultAppsBtn")?.addEventListener("click", async () => {
        const res = await host.openWindowsDefaultApps();
        cb.onToast(res.message, !res.ok);
      });
      body.querySelector<HTMLInputElement>("#prefAllowMultiWin")?.addEventListener("change", (e) => {
        const multi = (e.target as HTMLInputElement).checked;
        cb.onWindowBehaviorChange(multi, prefs.quickPreviewAlwaysOnTop);
        cb.onToast(multi ? "External files will open in separate windows." : "Single-instance tab reuse enabled.");
      });
      body.querySelector<HTMLInputElement>("#prefQuickOnTop")?.addEventListener("change", (e) => {
        const onTop = (e.target as HTMLInputElement).checked;
        cb.onWindowBehaviorChange(prefs.allowMultipleWindows, onTop);
        cb.onToast(`Quick Preview always-on-top ${onTop ? "enabled" : "disabled"}.`);
      });
      body.querySelector("#applyCtxMenuBtn")?.addEventListener("click", async () => {
        const picked = Array.from(body.querySelectorAll<HTMLInputElement>("[data-ctx-act]:checked")).map(
          (i) => i.dataset.ctxAct as "preview" | "open" | "inspect" | "compare"
        );
        const res = await host.setContextMenuActions(picked);
        cb.onToast(res.message, !res.ok);
        void renderBody();
      });
      body.querySelector("#clearCtxMenuBtn")?.addEventListener("click", async () => {
        const res = await host.setContextMenuActions([]);
        cb.onToast(res.message, !res.ok);
        void renderBody();
      });
      return;
    }

    if (activeTab === "conversion") {
      const sourceItem = cb.files.find((f) => f.id === selectedSourceId) || cb.files[0];
      const routes = sourceItem ? getAvailableConversions(sourceItem.ext) : [];
      if (selectedRouteIdx >= routes.length) selectedRouteIdx = 0;
      const activeRoute = routes[selectedRouteIdx];
      const jobs = conversionEngine.listJobs();

      body.innerHTML = `
        <div class="settings-top-row" style="gap:10px">
          <label class="settings-mem-ctl" style="flex:1;min-width:210px">
            <span>Source File</span>
            <select id="convSourceSelect" style="flex:1">
              ${cb.files
                .map(
                  (f) =>
                    `<option value="${escapeHTML(f.id)}" ${f.id === sourceItem?.id ? "selected" : ""}>${escapeHTML(f.name)} (${escapeHTML(f.ext)}${f.demo ? " · Demo" : ""})</option>`
                )
                .join("")}
            </select>
          </label>
          <label class="settings-mem-ctl" style="flex:1;min-width:230px">
            <span>Target & Provider</span>
            <select id="convTargetSelect" style="flex:1">
              ${
                routes.length
                  ? routes
                      .map(
                        (r, idx) =>
                          `<option value="${idx}" ${idx === selectedRouteIdx ? "selected" : ""}>-> ${escapeHTML(r.targetFormat)} · ${escapeHTML(r.providerLabel)} [${r.available ? "Ready" : "Unavailable"}]</option>`
                      )
                      .join("")
                  : `<option value="">No registered routes for ${escapeHTML(sourceItem?.ext || "file")}</option>`
              }
            </select>
          </label>
          <button type="button" class="primary-action" id="startConvBtn" ${!sourceItem || !activeRoute ? "disabled" : ""}>Convert (Preserve Original)</button>
        </div>

        ${
          activeRoute && !activeRoute.available
            ? `<div class="insp-warn">${escapeHTML(activeRoute.reasonIfUnavailable || "Native desktop adapter required and currently disconnected.")}</div>`
            : ""
        }

        <div class="settings-top-row">
          <label class="settings-mem-ctl"><span>Quality</span><input type="number" id="convQuality" min="0.2" max="1" step="0.05" value="${convSettings.quality}" style="width:74px"/></label>
          <label class="settings-mem-ctl"><span>Max Dim (px)</span><input type="number" id="convMaxDim" min="0" max="8192" step="128" value="${convSettings.maxDimension || 0}" style="width:84px"/></label>
          <label class="settings-mem-ctl"><span>Fill</span>
            <select id="convBgFill">
              <option value="transparent" ${convSettings.backgroundFill === "transparent" ? "selected" : ""}>Transparent</option>
              <option value="white" ${convSettings.backgroundFill === "white" ? "selected" : ""}>White</option>
              <option value="dark" ${convSettings.backgroundFill === "dark" ? "selected" : ""}>Dark</option>
            </select>
          </label>
          <label class="rc-switch"><input type="checkbox" id="convBypassCache" ${convSettings.bypassCache ? "checked" : ""}/><span>Bypass Cache</span></label>
          <button type="button" class="rc-test-btn" id="clearConvHistoryBtn">Clear Finished</button>
        </div>

        <div class="registry-table-wrap" style="max-height:360px">
          <table class="data-table">
            <thead>
              <tr><th>Source</th><th>Target</th><th>Provider</th><th>Status / Progress</th><th>Artifact</th><th>Actions</th></tr>
            </thead>
            <tbody>
              ${
                jobs.length
                  ? jobs
                      .map(
                        (j) => `
                  <tr>
                    <td><strong>${escapeHTML(j.sourceName)}</strong><br/><small style="color:var(--text-dim)">${escapeHTML(j.createdAt)}</small></td>
                    <td>${escapeHTML(j.sourceFormat)} -> <strong>${escapeHTML(j.targetFormat)}</strong></td>
                    <td>${escapeHTML(j.providerLabel)}<br/><small style="color:var(--text-dim)">${j.cachedHit ? "Cache Hit" : j.providerAvailable ? "Local Engine" : "Host Required"}</small></td>
                    <td>
                      <span class="typechip">${escapeHTML(j.status)} (${j.progress}%)</span>
                      ${j.error ? `<div style="color:#fca5a5;white-space:normal;max-width:260px;margin-top:3px">${escapeHTML(j.error)}</div>` : ""}
                    </td>
                    <td>${j.outputFileName ? `${escapeHTML(j.outputFileName)} (${fmtBytes(j.outputSizeBytes || 0)})` : "—"}</td>
                    <td>
                      ${j.status === "Queued" || j.status === "Processing" ? `<button type="button" class="rc-test-btn" data-cancel-conv="${j.id}">Cancel</button>` : ""}
                      ${j.outputBlob && j.outputFileName ? `<button type="button" class="rc-test-btn" data-prev-conv="${j.id}">Preview</button> <button type="button" class="rc-test-btn" data-dl-conv="${j.id}">Save</button>` : ""}
                    </td>
                  </tr>
                `
                      )
                      .join("")
                  : `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px">No conversion jobs queued yet. Select a file and target above; original source files are never modified.</td></tr>`
              }
            </tbody>
          </table>
        </div>
      `;

      body.querySelector<HTMLSelectElement>("#convSourceSelect")?.addEventListener("change", (e) => {
        selectedSourceId = (e.target as HTMLSelectElement).value;
        selectedRouteIdx = 0;
        void renderBody();
      });
      body.querySelector<HTMLSelectElement>("#convTargetSelect")?.addEventListener("change", (e) => {
        selectedRouteIdx = Number((e.target as HTMLSelectElement).value) || 0;
        void renderBody();
      });
      body.querySelector<HTMLInputElement>("#convQuality")?.addEventListener("change", (e) => {
        convSettings.quality = Math.min(1, Math.max(0.2, Number((e.target as HTMLInputElement).value) || 0.92));
      });
      body.querySelector<HTMLInputElement>("#convMaxDim")?.addEventListener("change", (e) => {
        convSettings.maxDimension = Math.max(0, Number((e.target as HTMLInputElement).value) || 0);
      });
      body.querySelector<HTMLSelectElement>("#convBgFill")?.addEventListener("change", (e) => {
        convSettings.backgroundFill = (e.target as HTMLSelectElement).value as ConversionSettings["backgroundFill"];
      });
      body.querySelector<HTMLInputElement>("#convBypassCache")?.addEventListener("change", (e) => {
        convSettings.bypassCache = (e.target as HTMLInputElement).checked;
      });
      body.querySelector("#clearConvHistoryBtn")?.addEventListener("click", () => {
        conversionEngine.clearCompleted();
        void renderBody();
      });
      body.querySelector("#startConvBtn")?.addEventListener("click", () => {
        if (!sourceItem || !activeRoute) return;
        void conversionEngine.runConversion(sourceItem, activeRoute, { ...convSettings }).then((res) => {
          if (res.status === "Completed") cb.onToast(`Converted ${res.sourceName} -> ${res.outputFileName}`);
          else if (res.error) cb.onToast(res.error, true);
        });
      });
      body.querySelectorAll<HTMLButtonElement>("[data-cancel-conv]").forEach((b) => {
        b.onclick = () => {
          conversionEngine.cancelJob(b.dataset.cancelConv!);
        };
      });
      body.querySelectorAll<HTMLButtonElement>("[data-dl-conv]").forEach((b) => {
        b.onclick = () => {
          const j = conversionEngine.listJobs().find((x) => x.id === b.dataset.dlConv);
          if (j?.outputBlob && j.outputFileName) downloadBlob(j.outputBlob, j.outputFileName);
        };
      });
      body.querySelectorAll<HTMLButtonElement>("[data-prev-conv]").forEach((b) => {
        b.onclick = () => {
          const j = conversionEngine.listJobs().find((x) => x.id === b.dataset.prevConv);
          const src = cb.files.find((f) => f.id === j?.sourceFileId) || cb.files[0];
          if (j?.outputBlob && j.outputFileName && src) {
            cb.onOpenConvertedArtifact(j.outputBlob, j.outputFileName, src);
            closeAll();
          }
        };
      });
      return;
    }

    if (activeTab === "external") {
      const adapters = externalAppsService.listAdapters();
      const hasHost = externalAppsService.hasNativeHost();
      body.innerHTML = `
        <div class="settings-top-row">
          <div class="settings-stat">
            <span>Native Host Bridge</span>
            <strong style="color:${hasHost ? "#86efac" : "#fde68a"}">${
              hasHost ? "Connected to SlateNativeHost" : "Unavailable (Browser-only runtime — native tools NOT executed locally)"
            }</strong>
          </div>
          <button type="button" class="rc-test-btn" id="refreshNativeAppsBtn">Re-probe Native Host</button>
        </div>
        <div class="registry-table-wrap" style="max-height:370px;margin-bottom:14px">
          <table class="data-table">
            <thead>
              <tr>
                <th>Application</th>
                <th>Installed Version</th>
                <th>Executable Path</th>
                <th>Supported Formats</th>
                <th>Commands</th>
                <th>Status</th>
                <th>Capabilities & Permissions</th>
                <th>Last Run / Errors</th>
              </tr>
            </thead>
            <tbody>
              ${adapters
                .map(
                  (a) => `
                  <tr>
                    <td><strong>${escapeHTML(a.name)}</strong></td>
                    <td>${escapeHTML(a.installedVersion)}</td>
                    <td style="white-space:normal;min-width:160px">${escapeHTML(a.executablePath)}</td>
                    <td style="white-space:normal;min-width:140px">${escapeHTML(a.supportedFormats.join(", "))}</td>
                    <td style="white-space:normal;min-width:150px"><code>${escapeHTML(a.availableCommands.join(" | "))}</code></td>
                    <td><span class="typechip">${escapeHTML(a.connectionStatus)}</span></td>
                    <td style="white-space:normal;min-width:210px">
                      <div>${escapeHTML(a.capabilities.join("; "))}</div>
                      <small style="color:var(--text-dim)">Permissions: ${escapeHTML(a.permissions.join(", "))}</small>
                    </td>
                    <td style="white-space:normal;min-width:160px">
                      <div>${a.lastExecution ? `Last: ${escapeHTML(a.lastExecution)}` : "Never executed"}</div>
                      ${a.lastError ? `<div style="color:#fca5a5">${escapeHTML(a.lastError)}</div>` : ""}
                    </td>
                  </tr>
                `
                )
                .join("")}
            </tbody>
          </table>
        </div>
        <div class="slate-api-doc">
          <h3>Future Electron / Slate Desktop Adapter Interface (<code>window.SlateNativeHost</code>)</h3>
          <pre class="code-view"><code>export interface SlateNativeHost {
  version: string;
  hostKind: "electron" | "slate-desktop";
  detectApps: () =&gt; Promise&lt;Partial&lt;Record&lt;ExternalAppId, { installedVersion: string; executablePath: string; connected: boolean }&gt;&gt;&gt;;
  executeConversion: (req: { appId: ExternalAppId; command: string; args: string[]; inputFile: File; targetFormat: string }) =&gt; Promise&lt;NativeExecutionResult&gt;;
}</code></pre>
        </div>
      `;

      body.querySelector("#refreshNativeAppsBtn")?.addEventListener("click", async () => {
        await externalAppsService.refreshStatus();
        cb.onToast(
          externalAppsService.hasNativeHost()
            ? "Detected native desktop host adapters."
            : "Browser-only runtime: no SlateNativeHost bridge present.",
          !externalAppsService.hasNativeHost()
        );
        void renderBody();
      });
      return;
    }

    if (activeTab === "dependencies") {
      if (!depScanCache) {
        const scanned: Array<{ file: FileSessionItem; deps: ResolvedDependency[] }> = [];
        for (const f of cb.files) {
          const deps = await dependencyResolver.resolveDependenciesForFile(f, cb.files);
          if (deps.length) scanned.push({ file: f, deps });
        }
        depScanCache = scanned;
      }

      const flatDeps = depScanCache.flatMap((entry) => entry.deps);
      const visibleDeps = depFilterMissingOnly ? flatDeps.filter((d) => d.availability === "Missing") : flatDeps;

      body.innerHTML = `
        <div class="settings-top-row">
          <div class="settings-stat"><span>Workspace Dependency Scan</span><strong>${flatDeps.length} reference(s) across ${depScanCache.length} file(s)</strong></div>
          <div style="display:flex;gap:8px;align-items:center">
            <label class="rc-switch"><input type="checkbox" id="depMissingOnly" ${depFilterMissingOnly ? "checked" : ""}/><span>Missing only</span></label>
            <button type="button" class="rc-test-btn" id="rescanDepsBtn">Rescan Workspace</button>
          </div>
        </div>
        <div class="registry-table-wrap" style="max-height:460px">
          <table class="data-table">
            <thead><tr><th>Parent File</th><th>Referenced File</th><th>Type</th><th>Relative Path</th><th>Availability</th><th>Replacement / Action</th></tr></thead>
            <tbody>
              ${
                visibleDeps.length
                  ? visibleDeps
                      .map(
                        (d) => `
                  <tr>
                    <td><button type="button" class="bm-jump" data-jump-file="${escapeHTML(d.parentFileId)}">${escapeHTML(d.parentFileName)}</button></td>
                    <td><strong>${escapeHTML(d.referencedName)}</strong></td>
                    <td>${escapeHTML(d.dependencyType)}</td>
                    <td style="white-space:normal;max-width:220px">${escapeHTML(d.relativePath)}</td>
                    <td><span class="typechip">${escapeHTML(d.availability)}</span></td>
                    <td>
                      ${
                        d.replacementFileName
                          ? `${escapeHTML(d.replacementFileName)} (${escapeHTML(d.replacementSizeLabel || "")})`
                          : d.availability === "Missing"
                          ? `<button type="button" class="rc-test-btn" data-mod-link-dep="${escapeHTML(d.id)}">Link Local File…</button>`
                          : "—"
                      }
                    </td>
                  </tr>
                `
                      )
                      .join("")
                  : `<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px">No external references detected across workspace files.</td></tr>`
              }
            </tbody>
          </table>
        </div>
      `;

      body.querySelector<HTMLInputElement>("#depMissingOnly")?.addEventListener("change", (e) => {
        depFilterMissingOnly = (e.target as HTMLInputElement).checked;
        void renderBody();
      });
      body.querySelector("#rescanDepsBtn")?.addEventListener("click", () => {
        depScanCache = null;
        void renderBody();
      });
      body.querySelectorAll<HTMLButtonElement>("[data-jump-file]").forEach((b) => {
        b.onclick = () => {
          cb.onSelectFileById(b.dataset.jumpFile!);
          closeAll();
        };
      });
      body.querySelectorAll<HTMLButtonElement>("[data-mod-link-dep]").forEach((b) => {
        b.onclick = () => {
          const target = flatDeps.find((x) => x.id === b.dataset.modLinkDep);
          if (target) {
            cb.onLinkDependency(target, () => {
              depScanCache = null;
              void renderBody();
            });
          }
        };
      });
      return;
    }

    if (activeTab === "cache") {
      const [stats, entries] = await Promise.all([previewCacheService.getStats(), previewCacheService.listEntries()]);
      body.innerHTML = `
        <div class="settings-top-row">
          <div class="settings-stat">
            <span>IndexedDB Preview & Conversion Cache</span>
            <strong>${stats.entryCount} entries · ${fmtBytes(stats.totalBytes)} (${stats.thumbnailCount} thumbs, ${stats.conversionCount} artifacts, ${stats.expiredCount} expired)</strong>
          </div>
          <div style="display:flex;gap:8px">
            <button type="button" class="rc-test-btn" id="purgeExpiredCacheBtn">Purge Expired</button>
            <button type="button" class="rc-test-btn" id="clearAllCacheBtn">Clear All Cache</button>
          </div>
        </div>
        <div class="registry-table-wrap" style="max-height:460px">
          <table class="data-table">
            <thead><tr><th>File</th><th>SHA-256 Hash</th><th>Kind</th><th>Renderer Ver</th><th>Size</th><th>Last Access</th><th>Expires</th><th>Action</th></tr></thead>
            <tbody>
              ${
                entries.length
                  ? entries
                      .map(
                        (e) => `
                  <tr>
                    <td><strong>${escapeHTML(e.fileName)}</strong>${e.targetFormat ? ` -> ${escapeHTML(e.targetFormat)}` : ""}</td>
                    <td class="tabular-nums">${escapeHTML(e.fileHash.slice(0, 14))}…</td>
                    <td><span class="typechip">${escapeHTML(e.kind)}</span></td>
                    <td class="tabular-nums">v${escapeHTML(e.rendererVersion)}</td>
                    <td class="tabular-nums">${fmtBytes(e.sizeBytes)}</td>
                    <td class="tabular-nums">${new Date(e.lastAccessedAt).toLocaleString()}</td>
                    <td class="tabular-nums">${new Date(e.expiresAt).toLocaleDateString()}</td>
                    <td><button type="button" class="rc-test-btn" data-inv-cache="${escapeHTML(e.cacheKey)}">Invalidate</button></td>
                  </tr>
                `
                      )
                      .join("")
                  : `<tr><td colspan="8" style="text-align:center;color:var(--text-muted);padding:24px">Preview cache is empty. Import local files or convert files to populate thumbnails & artifacts.</td></tr>`
              }
            </tbody>
          </table>
        </div>
      `;

      body.querySelector("#purgeExpiredCacheBtn")?.addEventListener("click", async () => {
        const n = await previewCacheService.purgeExpired();
        cb.onToast(`Purged ${n} expired or stale-version cache entry(s).`);
        void renderBody();
      });
      body.querySelector("#clearAllCacheBtn")?.addEventListener("click", async () => {
        await previewCacheService.clearAll();
        cb.onToast("Cleared all preview thumbnails and cached conversion artifacts.");
        void renderBody();
      });
      body.querySelectorAll<HTMLButtonElement>("[data-inv-cache]").forEach((b) => {
        b.onclick = async () => {
          await previewCacheService.invalidateEntry(b.dataset.invCache!);
          cb.onToast("Cache entry invalidated.");
          void renderBody();
        };
      });
      return;
    }

    if (activeTab === "inspection") {
      body.innerHTML = `
        <div class="settings-top-row">
          <label class="settings-mem-ctl">
            <span>Default Measurement Unit</span>
            <select id="inspUnitSelect">
              ${(["m", "cm", "mm", "in", "ft"] as UnitSystem[])
                .map((u) => `<option value="${u}" ${prefs.measurementUnit === u ? "selected" : ""}>${u}</option>`)
                .join("")}
            </select>
          </label>
          <label class="settings-mem-ctl">
            <span>Scale Calibration Multiplier</span>
            <input type="number" id="inspScaleInput" min="0.0001" max="10000" step="0.1" value="${prefs.measurementScale}" style="width:110px" />
          </label>
          <button type="button" class="primary-action" id="saveCalibBtn">Apply Calibration</button>
        </div>
        <div class="renderer-grid">
          <div class="renderer-card">
            <strong>3D Mesh & Engineering Engine</strong>
            <p class="rc-desc">Point-to-point distance, 3-point angle measurement, calibrated surface area & signed tetrahedron volume computed from unnormalized source triangles, Y-axis section planes, and Box3 bounds.</p>
          </div>
          <div class="renderer-card">
            <strong>CAD Vector & Point Clouds</strong>
            <p class="rc-desc">DXF XY coordinate inspection, layer toggles, and point cloud vertex raycasting using original geometry scale before viewport camera normalization.</p>
          </div>
          <div class="renderer-card">
            <strong>GIS Spatial & BIM CRS</strong>
            <p class="rc-desc">Geodesic Haversine distance & spherical polygon area for WGS84 vector layers, plus IFC IFCSIUNIT / IFCPROJECTEDCRS inspection.</p>
          </div>
        </div>
      `;

      body.querySelector("#saveCalibBtn")?.addEventListener("click", () => {
        const unit = (body.querySelector<HTMLSelectElement>("#inspUnitSelect")?.value || "m") as UnitSystem;
        const scale = Math.max(0.0001, Number(body.querySelector<HTMLInputElement>("#inspScaleInput")?.value) || 1);
        cb.onMeasurementChange(unit, scale);
        cb.onToast(`Saved inspection calibration: ${unit} @ ${scale}x`);
      });
      return;
    }

    if (activeTab === "batch") {
      const jobs = batchService.listJobs();
      const running = batchService.isRunning();
      body.innerHTML = `
        <div class="settings-top-row" style="gap:10px">
          <label class="settings-mem-ctl">
            <span>Batch Operation</span>
            <select id="batchOpSelect">
              <option value="validate-compat" ${batchOp === "validate-compat" ? "selected" : ""}>Validate Compatibility</option>
              <option value="thumbnails" ${batchOp === "thumbnails" ? "selected" : ""}>Generate Thumbnails</option>
              <option value="metadata" ${batchOp === "metadata" ? "selected" : ""}>Extract Technical Metadata</option>
              <option value="hashes" ${batchOp === "hashes" ? "selected" : ""}>Calculate SHA-256 Hashes</option>
              <option value="convert" ${batchOp === "convert" ? "selected" : ""}>Convert Supported Files</option>
              <option value="extract-text" ${batchOp === "extract-text" ? "selected" : ""}>Extract Text Content</option>
              <option value="export-report" ${batchOp === "export-report" ? "selected" : ""}>Export Inspection Report (JSON)</option>
            </select>
          </label>
          <span style="font-size:12px;color:var(--text-muted)">${batchSelectedIds.size} of ${cb.files.length} workspace file(s) checked</span>
          <div style="margin-left:auto;display:flex;gap:8px">
            ${running ? `<button type="button" class="rc-test-btn" id="cancelBatchBtn">Cancel Batch</button>` : ""}
            <button type="button" class="primary-action" id="runBatchBtn" ${!batchSelectedIds.size || running ? "disabled" : ""}>Run Batch Queue</button>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:280px 1fr;gap:12px;min-height:360px">
          <div class="registry-table-wrap" style="max-height:400px;padding:8px">
            <div style="display:flex;justify-content:space-between;margin-bottom:6px;font-size:11px">
              <strong>Select Files</strong>
              <button type="button" class="bm-jump" id="batchToggleAllBtn">Toggle All</button>
            </div>
            ${cb.files
              .map(
                (f) => `
              <label style="display:flex;align-items:center;gap:8px;padding:5px 4px;font-size:11px;cursor:pointer">
                <input type="checkbox" data-batch-file="${escapeHTML(f.id)}" ${batchSelectedIds.has(f.id) ? "checked" : ""}/>
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHTML(f.name)}</span>
              </label>
            `
              )
              .join("")}
          </div>

          <div class="registry-table-wrap" style="max-height:400px">
            <table class="data-table">
              <thead><tr><th>File</th><th>Operation</th><th>Status</th><th>Result / Error</th></tr></thead>
              <tbody>
                ${
                  jobs.length
                    ? jobs
                        .map(
                          (j) => `
                    <tr>
                      <td><strong>${escapeHTML(j.fileName)}</strong></td>
                      <td>${escapeHTML(j.operation)}</td>
                      <td><span class="typechip">${escapeHTML(j.status)}</span></td>
                      <td style="white-space:normal">${escapeHTML(j.resultSummary)}</td>
                    </tr>
                  `
                        )
                        .join("")
                    : `<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:24px">Choose files and an operation, then click Run Batch Queue.</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>
      `;

      body.querySelector<HTMLSelectElement>("#batchOpSelect")?.addEventListener("change", (e) => {
        batchOp = (e.target as HTMLSelectElement).value as BatchOperation;
      });
      body.querySelectorAll<HTMLInputElement>("[data-batch-file]").forEach((inp) => {
        inp.onchange = () => {
          if (inp.checked) batchSelectedIds.add(inp.dataset.batchFile!);
          else batchSelectedIds.delete(inp.dataset.batchFile!);
          void renderBody();
        };
      });
      body.querySelector("#batchToggleAllBtn")?.addEventListener("click", () => {
        if (batchSelectedIds.size === cb.files.length) batchSelectedIds.clear();
        else cb.files.forEach((f) => batchSelectedIds.add(f.id));
        void renderBody();
      });
      body.querySelector("#cancelBatchBtn")?.addEventListener("click", () => batchService.cancelAll());
      body.querySelector("#runBatchBtn")?.addEventListener("click", () => {
        const targets = cb.files.filter((f) => batchSelectedIds.has(f.id));
        void batchService.runBatch(targets, batchOp, {
          onConvertedArtifact: (blob, name, source) => cb.onOpenConvertedArtifact(blob, name, source)
        });
      });
      return;
    }

    // Diagnostics & Security
    const memInfo = (performance as unknown as { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
    const memLine = memInfo
      ? `${Math.round(memInfo.usedJSHeapSize / 1048576)} MB / ${Math.round(memInfo.jsHeapSizeLimit / 1048576)} MB JS Heap`
      : "Heap counters restricted in current browser runtime";

    body.innerHTML = `
      <div class="settings-top-row">
        <div class="settings-stat"><span>Runtime Diagnostics</span><strong>${escapeHTML(memLine)}</strong></div>
        <button type="button" class="primary-action" id="diagOpenCompatBtn">Open Compatibility Center & Lab</button>
      </div>
      <div class="renderer-grid" style="margin-bottom:14px">
        <div class="renderer-card">
          <strong>Verified Browser Protections</strong>
          <p class="rc-desc">• DOMPurify strips &lt;script&gt;, event handlers &amp; foreignObject in SVG/HTML/EML.<br/>• HTML preview uses empty sandbox=&quot;&quot; iframe + no-referrer.<br/>• SQLite renderer runs read-only SELECT queries.<br/>• Archive extractor enforces 2,500 entry / 250 MB decompression caps.<br/>• Native args block shell metacharacters; dependency resolver rejects <code>..</code> and absolute escapes.<br/>• postMessage listener enforces approved same-origin verification.</p>
        </div>
        <div class="renderer-card">
          <strong>Remaining Risks & Honest Limitations</strong>
          <p class="rc-desc">• Client-side browsers cannot guarantee zero-day isolation inside browser media codecs, PDF.js canvas decoders, or host WebGL GPU drivers.<br/>• Without a verified SlateNativeHost desktop process, native converters remain disconnected and non-executable.<br/>• Proprietary binary CAD/BIM geometry (DWG, RVT, BLEND, STEP faces) is inspected at header/schema level rather than full solid rendering.</p>
        </div>
      </div>
      <div class="slate-api-doc">
        <h3>Slate Preview Bridge (<code>window.SlatePreviewBridge</code>)</h3>
        <pre class="code-view"><code>await window.SlatePreviewBridge.openFile(file, { collection: "Evidence" });
await window.SlatePreviewBridge.switchRenderer("hex");
const metadata = await window.SlatePreviewBridge.getMetadata();
const thumbnail = await window.SlatePreviewBridge.getThumbnail();
const text = await window.SlatePreviewBridge.getExtractedText();</code></pre>
      </div>
    `;

    body.querySelector("#diagOpenCompatBtn")?.addEventListener("click", () => {
      closeAll();
      openCompatibilityCenterModal();
    });
  }

  unsubConv = conversionEngine.subscribe(() => {
    if (activeTab === "conversion") void renderBody();
  });
  unsubBatch = batchService.subscribe(() => {
    if (activeTab === "batch") void renderBody();
  });

  overlay.querySelectorAll<HTMLButtonElement>(".modal-tab").forEach((tab) => {
    tab.onclick = () => {
      activeTab = tab.dataset.mtab as SettingsTabId;
      void renderBody();
    };
  });

  overlay.querySelector("#closeSettingsBtn")?.addEventListener("click", closeAll);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeAll();
  });

  void renderBody();
}
