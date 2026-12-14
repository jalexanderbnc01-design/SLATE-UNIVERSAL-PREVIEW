import { resolveRendererForFile, mountWithFallback } from "../core/rendererRouter";
import type { FileSessionManager } from "../core/sessionManager";
import type {
  FileSessionItem,
  PreviewTab,
  RendererControlDef,
  RendererMountContext,
  WorkspacePreferences
} from "../core/types";
import { computeLineDiff, renderDiffView, renderImageOverlayCompare } from "../services/comparisonService";
import { escapeHTML } from "../services/securityService";

export function renderPreviewTabs(
  tabsBar: HTMLElement,
  tabs: PreviewTab[],
  files: FileSessionItem[],
  activeTabId: string | null,
  onSelectTab: (tabId: string) => void,
  onCloseTab: (tabId: string) => void
): void {
  tabsBar.replaceChildren();
  for (const tab of tabs) {
    const file = files.find((f) => f.id === tab.fileId);
    if (!file) continue;
    const el = document.createElement("div");
    el.className = `preview-tab${tab.tabId === activeTabId ? " active" : ""}`;
    el.setAttribute("role", "tab");
    el.setAttribute("aria-selected", String(tab.tabId === activeTabId));
    el.title = file.relativePath || file.name;

    const nameSpan = document.createElement("span");
    nameSpan.textContent = file.name;

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", `Close ${file.name}`);
    closeBtn.textContent = "×";
    closeBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      onCloseTab(tab.tabId);
    });

    el.append(nameSpan, closeBtn);
    el.addEventListener("click", () => onSelectTab(tab.tabId));
    tabsBar.appendChild(el);
  }
}

export function renderRendererControls(
  barEl: HTMLElement,
  controls: RendererControlDef[],
  onAction: (controlId: string, value: string | number | boolean) => void
): void {
  barEl.replaceChildren();
  if (!controls.length) {
    barEl.hidden = true;
    return;
  }
  barEl.hidden = false;

  for (const ctl of controls) {
    if (ctl.kind === "label") {
      const span = document.createElement("span");
      span.className = "rc-ctl-label tabular-nums";
      span.textContent = ctl.label;
      if (ctl.title) span.title = ctl.title;
      barEl.appendChild(span);
    } else if (ctl.kind === "button" || ctl.kind === "toggle") {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `rc-ctl-btn${ctl.kind === "toggle" && ctl.active ? " active" : ""}`;
      btn.textContent = ctl.label;
      if (ctl.title) btn.title = ctl.title;
      if (ctl.kind === "toggle") btn.setAttribute("aria-pressed", String(Boolean(ctl.active)));
      btn.addEventListener("click", () => {
        onAction(ctl.id, ctl.kind === "toggle" ? !ctl.active : true);
      });
      barEl.appendChild(btn);
    } else if (ctl.kind === "select") {
      const sel = document.createElement("select");
      sel.className = "rc-ctl-select";
      sel.setAttribute("aria-label", ctl.label);
      if (ctl.title) sel.title = ctl.title;
      for (const opt of ctl.options || []) {
        const o = document.createElement("option");
        o.value = opt.value;
        o.textContent = opt.label;
        if (String(ctl.value ?? "") === opt.value) o.selected = true;
        sel.appendChild(o);
      }
      sel.addEventListener("change", () => onAction(ctl.id, sel.value));
      barEl.appendChild(sel);
    } else if (ctl.kind === "range") {
      const wrap = document.createElement("label");
      wrap.className = "rc-ctl-range-wrap";
      const lbl = document.createElement("span");
      lbl.textContent = ctl.label;
      const inp = document.createElement("input");
      inp.type = "range";
      inp.min = String(ctl.min ?? 0);
      inp.max = String(ctl.max ?? 100);
      inp.step = String(ctl.step ?? 1);
      inp.value = String(ctl.value ?? 0);
      inp.addEventListener("input", () => onAction(ctl.id, Number(inp.value)));
      wrap.append(lbl, inp);
      barEl.appendChild(wrap);
    } else if (ctl.kind === "search") {
      const inp = document.createElement("input");
      inp.type = "search";
      inp.className = "rc-ctl-search";
      inp.placeholder = ctl.placeholder || ctl.label;
      inp.value = String(ctl.value ?? "");
      inp.setAttribute("aria-label", ctl.label);
      inp.addEventListener("input", () => onAction(ctl.id, inp.value));
      inp.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") onAction(ctl.id, inp.value);
      });
      barEl.appendChild(inp);
    }
  }
}

export function initResizers(
  mainEl: HTMLElement,
  leftHandle: HTMLElement,
  rightHandle: HTMLElement,
  prefs: WorkspacePreferences,
  onResizeCommit: () => void,
  onLiveResize: () => void
): void {
  const attach = (handle: HTMLElement, side: "left" | "right") => {
    handle.addEventListener("pointerdown", (startEv) => {
      startEv.preventDefault();
      handle.setPointerCapture(startEv.pointerId);
      handle.classList.add("dragging");
      const startX = startEv.clientX;
      const startWidth = side === "left" ? prefs.leftWidth : prefs.rightWidth;

      const onMove = (moveEv: PointerEvent) => {
        const delta = moveEv.clientX - startX;
        if (side === "left") {
          prefs.leftWidth = Math.min(440, Math.max(210, Math.round(startWidth + delta)));
          mainEl.style.setProperty("--left-w", `${prefs.leftWidth}px`);
        } else {
          prefs.rightWidth = Math.min(440, Math.max(240, Math.round(startWidth - delta)));
          mainEl.style.setProperty("--right-w", `${prefs.rightWidth}px`);
        }
        onLiveResize();
      };

      const onUp = () => {
        handle.classList.remove("dragging");
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        onResizeCommit();
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    });
  };

  attach(leftHandle, "left");
  attach(rightHandle, "right");
}

function isImageExt(ext: string): boolean {
  return ["PNG", "JPG", "JPEG", "WEBP", "BMP", "GIF", "ICO", "AVIF", "SVG"].includes(ext.toUpperCase());
}

function isTextComparable(item: FileSessionItem): boolean {
  if (item.signature?.isTextLikely) return true;
  return [
    "TXT", "LOG", "MD", "MDX", "JSON", "YAML", "YML", "XML", "TOML", "INI", "CSV", "TSV",
    "HTML", "HTM", "CSS", "JS", "JSX", "TS", "TSX", "PY", "C", "CPP", "H", "CS", "JAVA",
    "RS", "GO", "PHP", "SQL", "SH", "BAT", "TEX", "RST"
  ].includes(item.ext.toUpperCase());
}

async function readComparableText(item: FileSessionItem): Promise<string> {
  if (item.metadata?.extractedText) return item.metadata.extractedText;
  if (item.file) {
    const slice = item.file.size > 512 * 1024 ? item.file.slice(0, 512 * 1024) : item.file;
    return slice.text();
  }
  if (item.demoKind === "code") {
    return JSON.stringify(
      {
        application: "Slate Universal Preview",
        version: "2.0.0",
        workspace: { layout: "three-panel", preserveRetroPlayers: true }
      },
      null,
      2
    );
  }
  return item.metadata ? JSON.stringify(item.metadata.general, null, 2) : item.name;
}

export async function mountComparisonView(
  compareBody: HTMLElement,
  leftFile: FileSessionItem,
  rightFile: FileSessionItem,
  compareStyle: "side-by-side" | "diff" | "overlay",
  session: FileSessionManager,
  makeContext: (fileItem: FileSessionItem, container: HTMLElement, signal: AbortSignal, trackUrl: (u: string) => string) => RendererMountContext
): Promise<void> {
  const { signal, trackUrl } = session.beginCompareRender();
  compareBody.replaceChildren();

  if (compareStyle === "overlay") {
    if (isImageExt(leftFile.ext) && isImageExt(rightFile.ext) && leftFile.file && rightFile.file) {
      const leftUrl = trackUrl(URL.createObjectURL(leftFile.file));
      const rightUrl = trackUrl(URL.createObjectURL(rightFile.file));
      renderImageOverlayCompare(compareBody, leftUrl, rightUrl, leftFile.name, rightFile.name);
      return;
    }
    compareBody.innerHTML = `<div class="insp-empty" style="padding:24px;text-align:center">Image Overlay comparison requires two local raster or SVG image files.</div>`;
    return;
  }

  if (compareStyle === "diff" || (isTextComparable(leftFile) && isTextComparable(rightFile) && compareStyle !== "side-by-side")) {
    const [leftText, rightText] = await Promise.all([readComparableText(leftFile), readComparableText(rightFile)]);
    if (signal.aborted) return;
    const lines = computeLineDiff(leftText, rightText);
    renderDiffView(compareBody, leftFile.name, rightFile.name, lines);
    return;
  }

  const host = document.createElement("div");
  host.style.cssText = "width:100%;height:100%;position:relative;overflow:auto;display:flex;align-items:center;justify-content:center;";
  compareBody.appendChild(host);

  try {
    const desc = resolveRendererForFile(rightFile);
    const ctx = makeContext(rightFile, host, signal, trackUrl);
    const { instance } = await mountWithFallback(desc, ctx);
    if (signal.aborted) {
      instance.dispose();
      return;
    }
    session.setCompareRenderer(instance);
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") return;
    const msg = err instanceof Error ? err.message : String(err);
    compareBody.innerHTML = `<div class="insp-empty" style="padding:20px">Comparison preview error: ${escapeHTML(msg)}</div>`;
  }
}
