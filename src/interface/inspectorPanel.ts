import type {
  AnnotationRecord,
  BookmarkRecord,
  FileSessionItem,
  InspectorTabId,
  ResolvedDependency,
  StructureNode,
  WorkspacePreferences
} from "../core/types";
import { escapeHTML } from "../services/securityService";

export interface InspectorCallbacks {
  onTabChange: (tab: InspectorTabId) => void;
  onToggleSetting: (key: "showGrid" | "highContrast" | "autoFit") => void;
  onOpenExternal: () => void;
  onOpenFileLocation: () => void;
  onCopyInfo: () => void;
  onExportMetadata: () => void;
  onExtractText: () => void;
  onSwitchToHex: () => void;
  onConvert: (format: "json" | "csv" | "html" | "png" | "webp" | "jpg") => void;
  onOpenConversionEngine: () => void;
  onLinkDependency: (dep: ResolvedDependency) => void;
  onAddAnnotation: (note: string) => void;
  onDeleteAnnotation: (id: string) => void;
  onAddBookmark: (label: string, target: string) => void;
  onDeleteBookmark: (id: string) => void;
  onJumpToBookmark: (target: string) => void;
}

function renderStructureTree(nodes: StructureNode[], depth = 0): string {
  if (!nodes.length) return `<div class="insp-empty">No structural outline extracted for this file.</div>`;
  return nodes
    .slice(0, 60)
    .map((n) => {
      const childHtml = n.children?.length ? `<div class="struct-children">${renderStructureTree(n.children, depth + 1)}</div>` : "";
      return `<div class="struct-item"><span class="struct-label">${escapeHTML(n.label)}</span>${
        n.detail ? `<span class="struct-detail">${escapeHTML(n.detail)}</span>` : ""
      }${childHtml}</div>`;
    })
    .join("");
}

function depBadgeClass(avail: ResolvedDependency["availability"]): string {
  if (avail === "Embedded" || avail === "Resolved Locally") return "ok";
  if (avail === "External") return "ext";
  return "miss";
}

export function renderInspectorPanel(
  root: HTMLElement,
  fileItem: FileSessionItem | null,
  activeTab: InspectorTabId,
  prefs: WorkspacePreferences,
  annotations: AnnotationRecord[],
  bookmarks: BookmarkRecord[],
  resolvedDeps: ResolvedDependency[],
  engineName: string,
  cb: InspectorCallbacks
): void {
  root.querySelectorAll<HTMLButtonElement>(".insp-tab-btn").forEach((btn) => {
    const isAct = btn.dataset.tab === activeTab;
    btn.classList.toggle("active", isAct);
    btn.setAttribute("aria-selected", String(isAct));
  });

  const body = root.querySelector<HTMLElement>("#inspectorBody");
  if (!body) return;

  if (!fileItem) {
    body.innerHTML = `<div class="insp-empty">Select a file to inspect its properties, technical metadata, and structure.</div>`;
    return;
  }

  const ext = fileItem.ext.toUpperCase();
  const convertOptions: Array<{ fmt: "json" | "csv" | "html" | "png" | "webp" | "jpg"; label: string }> = [];
  if (ext === "CSV" || ext === "TSV") convertOptions.push({ fmt: "json", label: "Convert to JSON" });
  if (ext === "XLSX" || ext === "XLS" || ext === "ODS") {
    convertOptions.push({ fmt: "csv", label: "Export Sheet CSV" }, { fmt: "json", label: "Export Sheet JSON" });
  }
  if (ext === "JSON") convertOptions.push({ fmt: "csv", label: "Convert Array to CSV" });
  if (ext === "MD" || ext === "MDX") convertOptions.push({ fmt: "html", label: "Export Sanitized HTML" });
  if (["PNG", "JPG", "JPEG", "WEBP", "BMP"].includes(ext) && !fileItem.demo) {
    convertOptions.push({ fmt: "png", label: "Save as PNG" }, { fmt: "webp", label: "Save as WebP" });
  }

  let tabHtml = "";

  if (activeTab === "general") {
    const gen = fileItem.metadata?.general || {};
    const rows = Object.entries(gen)
      .map(([k, v]) => `<div class="data-row"><span>${escapeHTML(k)}</span><strong class="tabular-nums">${escapeHTML(v)}</strong></div>`)
      .join("");

    const sigBanner = fileItem.signature?.mismatchWarning
      ? `<div class="insp-warn">${escapeHTML(fileItem.signature.mismatchWarning)}</div>`
      : "";

    tabHtml = `
      ${sigBanner}
      <div class="inspect-section">
        <h4>File Information</h4>
        ${rows}
      </div>
      <div class="inspect-section">
        <h4>Preview Settings</h4>
        <div class="toggle-row">Show background grid <button type="button" class="toggle${prefs.showGrid ? " on" : ""}" data-setting="showGrid" aria-checked="${prefs.showGrid}"></button></div>
        <div class="toggle-row">High contrast <button type="button" class="toggle${prefs.highContrast ? " on" : ""}" data-setting="highContrast" aria-checked="${prefs.highContrast}"></button></div>
        <div class="toggle-row">Auto fit content <button type="button" class="toggle${prefs.autoFit ? " on" : ""}" data-setting="autoFit" aria-checked="${prefs.autoFit}"></button></div>
      </div>
      <div class="inspect-section">
        <h4>Bookmarks & Annotations</h4>
        <div class="insp-note-form">
          <input type="text" id="newNoteInput" placeholder="Add local note for this file…" aria-label="Add file annotation" />
          <button type="button" id="saveNoteBtn">Save</button>
        </div>
        <div class="insp-notes-list">
          ${
            annotations.length
              ? annotations
                  .map(
                    (a) => `<div class="insp-note-item"><div>${escapeHTML(a.note)}</div><small>${escapeHTML(a.createdAt)} <button type="button" data-del-note="${a.id}">Remove</button></small></div>`
                  )
                  .join("")
              : `<div class="insp-muted">No local annotations yet.</div>`
          }
        </div>
        <div class="insp-bm-form">
          <input type="text" id="bmLabelInput" placeholder="Bookmark label (e.g. Page 3)" aria-label="Bookmark label" />
          <input type="text" id="bmTargetInput" placeholder="Target (page #)" aria-label="Bookmark target" />
          <button type="button" id="saveBmBtn">Pin</button>
        </div>
        <div class="insp-notes-list">
          ${bookmarks
            .map(
              (b) => `<div class="insp-bm-item"><button type="button" class="bm-jump" data-bm-target="${escapeHTML(b.target)}">${escapeHTML(b.label)}</button><button type="button" data-del-bm="${b.id}">×</button></div>`
            )
            .join("")}
        </div>
      </div>
      <div class="inspect-section" style="border:0">
        <h4>Actions & Conversions</h4>
        <button type="button" class="inspector-button amber" id="inspExternalBtn">Open externally</button>
        ${fileItem.localPath ? `<button type="button" class="inspector-button" id="inspRevealBtn">Open file location</button>` : ""}
        <button type="button" class="inspector-button amber" id="inspOpenConvEngineBtn">Open Conversion Engine</button>
        <button type="button" class="inspector-button" id="inspCopyBtn">Copy file info</button>
        <button type="button" class="inspector-button" id="inspMetaJsonBtn">Export metadata JSON</button>
        <button type="button" class="inspector-button" id="inspExtractTextBtn">Extract & download text</button>
        <button type="button" class="inspector-button" id="inspHexBtn">Inspect raw Hex bytes</button>
        ${convertOptions.map((o) => `<button type="button" class="inspector-button" data-convert="${o.fmt}">${escapeHTML(o.label)}</button>`).join("")}
      </div>
    `;
  } else if (activeTab === "technical") {
    const tech = fileItem.metadata?.technical || {};
    const rows = Object.entries(tech).length
      ? Object.entries(tech)
          .map(([k, v]) => `<div class="data-row"><span>${escapeHTML(k)}</span><strong class="tabular-nums">${escapeHTML(v)}</strong></div>`)
          .join("")
      : `<div class="insp-empty">No extra technical metrics extracted for this file type.</div>`;
    tabHtml = `
      <div class="inspect-section" style="border:0">
        <h4>Extracted Technical Metrics</h4>
        ${rows}
      </div>
      <div class="inspect-section" style="border:0">
        <h4>Active Renderer & Calibration</h4>
        <div class="engine-card">
          <div class="engine-name">${escapeHTML(engineName)}</div>
          <div class="engine-hint">Compatibility: ${escapeHTML(fileItem.compatibilityLevel)} (${escapeHTML(fileItem.supportStatus)})</div>
          <div class="engine-hint">Calibration: ${escapeHTML(prefs.measurementUnit)} (Scale ${prefs.measurementScale}x)</div>
        </div>
      </div>
    `;
  } else if (activeTab === "structure") {
    tabHtml = `<div class="inspect-section" style="border:0"><h4>Document / Model Structure</h4>${renderStructureTree(
      fileItem.metadata?.structure || []
    )}</div>`;
  } else if (activeTab === "dependencies") {
    const missingCount = resolvedDeps.filter((d) => d.availability === "Missing").length;
    const blockedCount = resolvedDeps.filter((d) => d.availability === "Blocked (Unsafe Path)").length;
    tabHtml = `
      <div class="inspect-section" style="border:0">
        <h4>File Dependency Resolver</h4>
        <div class="data-row"><span>Parent File</span><strong>${escapeHTML(fileItem.name)}</strong></div>
        <div class="data-row"><span>Detected References</span><strong>${resolvedDeps.length}</strong></div>
        <div class="data-row"><span>Missing Local Refs</span><strong style="color:${missingCount ? "#fca5a5" : "#86efac"}">${missingCount}</strong></div>
        ${blockedCount ? `<div class="insp-warn">Blocked ${blockedCount} unsafe path traversal / escape reference(s).</div>` : ""}
        <div style="margin-top:10px">
          ${
            resolvedDeps.length
              ? resolvedDeps
                  .map(
                    (d) => `
                <div class="dep-card">
                  <div class="dep-card-head">
                    <strong style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHTML(d.referencedName)}</strong>
                    <span class="dep-badge ${depBadgeClass(d.availability)}">${escapeHTML(d.availability)}</span>
                  </div>
                  <div class="data-row"><span>Type</span><strong>${escapeHTML(d.dependencyType)}</strong></div>
                  <div class="data-row"><span>Relative Path</span><strong>${escapeHTML(d.relativePath)}</strong></div>
                  ${
                    d.replacementFileName
                      ? `<div class="data-row"><span>Replacement</span><strong>${escapeHTML(d.replacementFileName)} (${escapeHTML(d.replacementSizeLabel || "")})</strong></div>`
                      : ""
                  }
                  ${
                    d.availability === "Missing"
                      ? `<button type="button" class="inspector-button" data-link-dep="${escapeHTML(d.id)}" style="margin-top:6px;height:28px">Link Local Resource…</button>`
                      : ""
                  }
                </div>
              `
                  )
                  .join("")
              : `<div class="insp-empty">No external or embedded dependencies detected for this file.</div>`
          }
        </div>
      </div>
    `;
  } else {
    const evs = [...fileItem.activity].reverse();
    tabHtml = `<div class="inspect-section" style="border:0"><h4>Session Activity</h4>${
      evs.length
        ? evs
            .map(
              (ev) => `<div class="activity-row level-${ev.level}"><div><strong>${escapeHTML(ev.event)}</strong><span>${escapeHTML(ev.timestamp)}</span></div><p>${escapeHTML(ev.detail)}</p></div>`
            )
            .join("")
        : `<div class="insp-empty">No activity recorded yet.</div>`
    }</div>`;
  }

  body.innerHTML = tabHtml;

  body.querySelectorAll<HTMLButtonElement>("[data-setting]").forEach((btn) => {
    btn.onclick = () => cb.onToggleSetting(btn.dataset.setting as "showGrid" | "highContrast" | "autoFit");
  });
  body.querySelector("#inspExternalBtn")?.addEventListener("click", cb.onOpenExternal);
  body.querySelector("#inspRevealBtn")?.addEventListener("click", cb.onOpenFileLocation);
  body.querySelector("#inspOpenConvEngineBtn")?.addEventListener("click", cb.onOpenConversionEngine);
  body.querySelector("#inspCopyBtn")?.addEventListener("click", cb.onCopyInfo);
  body.querySelector("#inspMetaJsonBtn")?.addEventListener("click", cb.onExportMetadata);
  body.querySelector("#inspExtractTextBtn")?.addEventListener("click", cb.onExtractText);
  body.querySelector("#inspHexBtn")?.addEventListener("click", cb.onSwitchToHex);
  body.querySelectorAll<HTMLButtonElement>("[data-convert]").forEach((btn) => {
    btn.onclick = () => cb.onConvert(btn.dataset.convert as "json" | "csv" | "html" | "png" | "webp" | "jpg");
  });
  body.querySelectorAll<HTMLButtonElement>("[data-link-dep]").forEach((btn) => {
    btn.onclick = () => {
      const target = resolvedDeps.find((d) => d.id === btn.dataset.linkDep);
      if (target) cb.onLinkDependency(target);
    };
  });

  body.querySelector("#saveNoteBtn")?.addEventListener("click", () => {
    const input = body.querySelector<HTMLInputElement>("#newNoteInput");
    if (input && input.value.trim()) {
      cb.onAddAnnotation(input.value.trim());
      input.value = "";
    }
  });
  body.querySelectorAll<HTMLButtonElement>("[data-del-note]").forEach((btn) => {
    btn.onclick = () => cb.onDeleteAnnotation(btn.dataset.delNote!);
  });

  body.querySelector("#saveBmBtn")?.addEventListener("click", () => {
    const lbl = body.querySelector<HTMLInputElement>("#bmLabelInput");
    const tgt = body.querySelector<HTMLInputElement>("#bmTargetInput");
    if (lbl && lbl.value.trim()) {
      cb.onAddBookmark(lbl.value.trim(), tgt?.value.trim() || "1");
    }
  });
  body.querySelectorAll<HTMLButtonElement>(".bm-jump").forEach((btn) => {
    btn.onclick = () => cb.onJumpToBookmark(btn.dataset.bmTarget || "1");
  });
  body.querySelectorAll<HTMLButtonElement>("[data-del-bm]").forEach((btn) => {
    btn.onclick = () => cb.onDeleteBookmark(btn.dataset.delBm!);
  });
}
