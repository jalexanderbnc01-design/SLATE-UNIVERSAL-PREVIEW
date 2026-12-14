import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import mammoth from "mammoth";
import { marked } from "marked";
import JSZip from "jszip";
import type { RendererInstance, RendererMountContext, StructureNode } from "../core/types";
import { escapeHTML, sanitizeHtml } from "../services/securityService";

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

function renderDemoPdf(ctx: RendererMountContext): RendererInstance {
  const e = document.createElement("article");
  e.className = "pdf-page";
  e.innerHTML = `<div class="pdf-flag">SLATE / ARCHITECTURE PORTFOLIO</div><h2>Form follows intent.</h2><div style="font:12px Segoe UI,Arial,sans-serif;letter-spacing:.09em;color:#697278">DESIGN STUDIES & TECHNICAL DOCUMENTATION / 2026</div><div class="line"></div><p>Architecture is a dialogue between human experience, structure, and technology. This collection explores spatial organization, construction logic, and expressive technical representation.</p><div class="pdf-diagram"><svg viewBox="0 0 430 165" preserveAspectRatio="none"><g fill="none" stroke="#86918d" stroke-width=".8"><path d="M0 130H430M0 93H430M0 57H430M0 20H430M50 0V165M102 0V165M155 0V165M208 0V165M261 0V165M314 0V165M367 0V165" opacity=".35"/><path d="M57 118 158 41 312 67 211 145Z M57 118V62L158 17l154 26v24M211 145V92L312 67M158 41V17M57 62l154 30 101-49" stroke="#52666b" stroke-width="1.3"/><path d="M80 116V73l38-19v53m14 7V53l45 6v60m60 3V96l52-15v34" stroke="#b08045" stroke-width="1.3"/></g><text x="15" y="155" font-size="8" font-family="monospace" fill="#7c817d">FIG. 01  /  CONCEPTUAL VOLUME STUDY</text></svg></div><p style="font-size:12px">A selected study of massing, material relationships, and architectural presentation.</p><div class="pdf-foot"><span>SLATE DESIGN / PORTFOLIO</span><span>01 — 12</span></div>`;
  ctx.container.appendChild(e);
  ctx.onControlsChange([]);
  ctx.onStatusChange("Sample preview", "Document Canvas");
  return {
    setZoom: (z) => {
      e.style.transform = `scale(${z})`;
    },
    dispose: () => ctx.container.replaceChildren()
  };
}

export async function mountPdfRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  if (ctx.fileItem.demo) return renderDemoPdf(ctx);

  const bytes = await ctx.getBytes();
  if (ctx.signal.aborted) return { dispose: () => {} };

  const loadingTask = getDocument({ data: bytes });
  const pdfDoc: PDFDocumentProxy = await loadingTask.promise;

  let currentPage = 1;
  let zoom = 1;
  let fitWidth = true;
  let showThumbs = false;
  let searchQuery = "";
  const pageTextCache = new Map<number, string>();

  const shell = document.createElement("div");
  shell.className = "pdf-shell";

  const thumbRail = document.createElement("div");
  thumbRail.className = "pdf-thumbs";
  thumbRail.hidden = true;

  const viewport = document.createElement("div");
  viewport.className = "pdf-viewport";

  const pageWrap = document.createElement("div");
  pageWrap.className = "pdf-canvas-wrap";

  const canvas = document.createElement("canvas");
  canvas.className = "pdf-canvas";

  const textOverlay = document.createElement("div");
  textOverlay.className = "pdf-text-overlay";

  pageWrap.append(canvas, textOverlay);
  viewport.appendChild(pageWrap);
  shell.append(thumbRail, viewport);
  ctx.container.appendChild(shell);

  // Extract metadata
  try {
    const meta = await pdfDoc.getMetadata();
    const info = (meta?.info || {}) as Record<string, unknown>;
    const outline = await pdfDoc.getOutline();
    const structure: StructureNode[] = (outline || []).slice(0, 40).map((item) => ({
      label: item.title || "Untitled Section"
    }));
    ctx.onMetadataUpdate({
      technical: {
        ...(ctx.fileItem.metadata?.technical || {}),
        "Page Count": String(pdfDoc.numPages),
        "PDF Producer": String(info.Producer || "—"),
        "Creator": String(info.Creator || "—"),
        "Title": String(info.Title || "—")
      },
      structure
    });
  } catch {
    // Ignore optional PDF metadata failures
  }

  async function extractPageText(pageNum: number): Promise<string> {
    if (pageTextCache.has(pageNum)) return pageTextCache.get(pageNum)!;
    const page = await pdfDoc.getPage(pageNum);
    const tc = await page.getTextContent();
    const str = tc.items
      .map((it) => ("str" in it ? it.str : ""))
      .join(" ");
    pageTextCache.set(pageNum, str);
    return str;
  }

  async function renderThumbs() {
    if (thumbRail.childElementCount > 0) return;
    const limit = Math.min(pdfDoc.numPages, 24);
    for (let p = 1; p <= limit; p++) {
      if (ctx.signal.aborted) return;
      const page = await pdfDoc.getPage(p);
      const vp = page.getViewport({ scale: 0.22 });
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `pdf-thumb-btn${p === currentPage ? " active" : ""}`;
      btn.dataset.page = String(p);
      const c = document.createElement("canvas");
      c.width = vp.width;
      c.height = vp.height;
      await page.render({ canvas: c, viewport: vp }).promise;
      const lbl = document.createElement("span");
      lbl.textContent = `Page ${p}`;
      btn.append(c, lbl);
      btn.onclick = () => {
        currentPage = p;
        void renderCurrentPage();
      };
      thumbRail.appendChild(btn);
    }
  }

  async function renderCurrentPage() {
    if (ctx.signal.aborted) return;
    const page = await pdfDoc.getPage(currentPage);
    const unscaled = page.getViewport({ scale: 1 });
    const availW = Math.max(320, viewport.clientWidth - 48);
    const baseScale = fitWidth ? availW / unscaled.width : 1.25;
    const scale = Math.max(0.35, Math.min(3.5, baseScale * zoom));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vp = page.getViewport({ scale });

    canvas.width = Math.round(vp.width * dpr);
    canvas.height = Math.round(vp.height * dpr);
    canvas.style.width = `${Math.round(vp.width)}px`;
    canvas.style.height = `${Math.round(vp.height)}px`;
    pageWrap.style.width = `${Math.round(vp.width)}px`;
    pageWrap.style.height = `${Math.round(vp.height)}px`;

    const c2d = canvas.getContext("2d");
    if (c2d) {
      c2d.setTransform(dpr, 0, 0, dpr, 0, 0);
      await page.render({ canvas, viewport: vp }).promise;
    }

    // Selectable text overlay
    textOverlay.replaceChildren();
    try {
      const tc = await page.getTextContent();
      const q = searchQuery.trim().toLowerCase();
      for (const item of tc.items) {
        if (!("str" in item) || !item.str.trim()) continue;
        const tx = item.transform;
        const x = tx[4] * scale;
        const y = vp.height - tx[5] * scale;
        const fontSize = Math.max(8, Math.hypot(tx[0], tx[1]) * scale);
        const span = document.createElement("span");
        span.textContent = item.str;
        span.style.left = `${x}px`;
        span.style.top = `${y - fontSize}px`;
        span.style.fontSize = `${fontSize}px`;
        if (q && item.str.toLowerCase().includes(q)) {
          span.className = "pdf-text-hit";
        }
        textOverlay.appendChild(span);
      }
    } catch {
      // Text layer optional
    }

    thumbRail.querySelectorAll(".pdf-thumb-btn").forEach((el) => {
      el.classList.toggle("active", (el as HTMLElement).dataset.page === String(currentPage));
    });
    pushControls();
    ctx.onStatusChange(`Page ${currentPage} / ${pdfDoc.numPages}`, "PDF.js Renderer");
  }

  function pushControls() {
    ctx.onControlsChange([
      { id: "pdf-prev", kind: "button", label: "Prev Page" },
      { id: "pdf-page-label", kind: "label", label: `${currentPage} / ${pdfDoc.numPages}` },
      { id: "pdf-next", kind: "button", label: "Next Page" },
      { id: "pdf-fit", kind: "toggle", label: "Fit Width", active: fitWidth },
      { id: "pdf-thumbs", kind: "toggle", label: "Thumbnails", active: showThumbs },
      { id: "pdf-search", kind: "search", label: "Find", value: searchQuery, placeholder: "Search PDF text…" }
    ]);
  }

  await renderCurrentPage();

  return {
    resize: () => {
      if (fitWidth) void renderCurrentPage();
    },
    setZoom: (z) => {
      zoom = z;
      void renderCurrentPage();
    },
    jumpToTarget: (target) => {
      const p = Number.parseInt(target, 10);
      if (Number.isFinite(p) && p >= 1 && p <= pdfDoc.numPages) {
        currentPage = p;
        void renderCurrentPage();
      }
    },
    onControlAction: async (id, value) => {
      if (id === "pdf-prev" && currentPage > 1) {
        currentPage--;
        await renderCurrentPage();
      } else if (id === "pdf-next" && currentPage < pdfDoc.numPages) {
        currentPage++;
        await renderCurrentPage();
      } else if (id === "pdf-fit") {
        fitWidth = !fitWidth;
        await renderCurrentPage();
      } else if (id === "pdf-thumbs") {
        showThumbs = !showThumbs;
        thumbRail.hidden = !showThumbs;
        if (showThumbs) await renderThumbs();
        pushControls();
      } else if (id === "pdf-search" && typeof value === "string") {
        searchQuery = value;
        if (value.trim()) {
          for (let p = 1; p <= pdfDoc.numPages; p++) {
            const text = await extractPageText(p);
            if (text.toLowerCase().includes(value.trim().toLowerCase())) {
              currentPage = p;
              break;
            }
          }
        }
        await renderCurrentPage();
      }
    },
    captureScreenshot: async () => new Promise<Blob | null>((res) => canvas.toBlob(res, "image/png")),
    extractText: async () => {
      const parts: string[] = [];
      for (let p = 1; p <= Math.min(pdfDoc.numPages, 50); p++) {
        parts.push(`--- Page ${p} ---\n${await extractPageText(p)}`);
      }
      return parts.join("\n\n");
    },
    dispose: () => {
      void loadingTask.destroy();
      ctx.container.replaceChildren();
    }
  };
}

export async function mountDocxRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  const bytes = await ctx.getBytes();
  if (ctx.signal.aborted) return { dispose: () => {} };

  const buf = bytes.slice().buffer as ArrayBuffer;
  const result = await mammoth.convertToHtml({ arrayBuffer: buf });
  const rawTextRes = await mammoth.extractRawText({ arrayBuffer: buf });
  const cleanHtml = sanitizeHtml(result.value);

  const docWrap = document.createElement("div");
  docWrap.className = "prose-document";
  docWrap.innerHTML = `<div class="prose-paper">${cleanHtml || "<p>Empty DOCX document.</p>"}</div>`;
  ctx.container.appendChild(docWrap);

  const headings = Array.from(docWrap.querySelectorAll("h1, h2, h3")).map((h) => ({
    label: h.textContent?.trim() || "Heading",
    detail: h.tagName
  }));
  const words = rawTextRes.value.trim().split(/\s+/).filter(Boolean).length;

  ctx.onMetadataUpdate({
    technical: {
      ...(ctx.fileItem.metadata?.technical || {}),
      "Word Count": words.toLocaleString(),
      "Headings": String(headings.length),
      "Sanitization": "DOMPurify HTML profile"
    },
    structure: headings,
    extractedText: rawTextRes.value
  });

  let zoom = 1;
  ctx.onControlsChange([
    { id: "doc-search", kind: "search", label: "Search", value: "", placeholder: "Find in document…" }
  ]);
  ctx.onStatusChange(`${words.toLocaleString()} words`, "Mammoth DOCX Renderer");

  return {
    setZoom: (z) => {
      zoom = z;
      const paper = docWrap.querySelector<HTMLElement>(".prose-paper");
      if (paper) paper.style.fontSize = `${14 * zoom}px`;
    },
    onControlAction: (id, value) => {
      if (id === "doc-search" && typeof value === "string") {
        const q = value.trim().toLowerCase();
        docWrap.querySelectorAll("p, li, h1, h2, h3, h4, td").forEach((el) => {
          const hit = Boolean(q && el.textContent?.toLowerCase().includes(q));
          el.classList.toggle("doc-search-hit", hit);
        });
      }
    },
    extractText: async () => rawTextRes.value,
    dispose: () => ctx.container.replaceChildren()
  };
}

export async function mountMarkdownRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  const raw = await ctx.getText(4 * 1024 * 1024);
  if (ctx.signal.aborted) return { dispose: () => {} };

  const renderedHtml = sanitizeHtml(await marked.parse(raw));
  let showRaw = false;

  const wrap = document.createElement("div");
  wrap.className = "prose-document";

  const paper = document.createElement("div");
  paper.className = "prose-paper markdown-body";
  paper.innerHTML = renderedHtml;

  const rawView = document.createElement("pre");
  rawView.className = "code-view";
  rawView.hidden = true;
  rawView.innerHTML = `<code>${escapeHTML(raw)}</code>`;

  wrap.append(paper, rawView);
  ctx.container.appendChild(wrap);

  const headings = Array.from(paper.querySelectorAll("h1, h2, h3")).map((h) => ({
    label: h.textContent?.trim() || "Section",
    detail: h.tagName
  }));

  ctx.onMetadataUpdate({
    technical: {
      ...(ctx.fileItem.metadata?.technical || {}),
      "Lines": String(raw.split(/\r?\n/).length),
      "Headings": String(headings.length)
    },
    structure: headings,
    extractedText: raw
  });

  function pushControls() {
    ctx.onControlsChange([
      { id: "md-raw", kind: "toggle", label: "Markdown Source", active: showRaw }
    ]);
  }
  pushControls();
  ctx.onStatusChange(`${headings.length} sections`, "Marked + DOMPurify");

  return {
    setZoom: (z) => {
      paper.style.fontSize = `${14 * z}px`;
    },
    onControlAction: (id) => {
      if (id === "md-raw") {
        showRaw = !showRaw;
        paper.hidden = showRaw;
        rawView.hidden = !showRaw;
        pushControls();
      }
    },
    extractText: async () => raw,
    dispose: () => ctx.container.replaceChildren()
  };
}

export async function mountTextExtractRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  const ext = ctx.fileItem.ext.toUpperCase();
  const bytes = await ctx.getBytes();
  if (ctx.signal.aborted) return { dispose: () => {} };

  let extracted = "";
  if (ext === "ODT") {
    const zip = await JSZip.loadAsync(bytes);
    const contentFile = zip.file("content.xml");
    if (contentFile) {
      const xmlText = await contentFile.async("string");
      const doc = new DOMParser().parseFromString(xmlText, "application/xml");
      extracted = doc.documentElement.textContent?.replace(/\s{2,}/g, "\n") || "";
    }
  } else if (ext === "RTF") {
    const raw = new TextDecoder("latin1").decode(bytes);
    extracted = raw
      .replace(/\\par[d]?/g, "\n")
      .replace(/\\'[0-9a-fA-F]{2}/g, " ")
      .replace(/\\[a-zA-Z]+-?\d* ?/g, "")
      .replace(/[{}]/g, "")
      .trim();
  } else {
    // Legacy DOC binary: safely extract printable ASCII runs without executing macros
    const raw = new TextDecoder("latin1").decode(bytes);
    const runs = raw.match(/[\x20-\x7e\r\n\t]{6,}/g) || [];
    extracted = runs.join("\n");
  }

  const pre = document.createElement("div");
  pre.className = "prose-document";
  pre.innerHTML = `<div class="prose-paper"><div class="extract-banner">Read-only extracted text (${escapeHTML(ext)} · scripts/macros stripped)</div><pre class="extract-pre">${escapeHTML(extracted.slice(0, 200000) || "No readable text runs found.")}</pre></div>`;
  ctx.container.appendChild(pre);

  ctx.onControlsChange([]);
  ctx.onStatusChange("Extracted text", "Local Text Extractor");
  return {
    extractText: async () => extracted,
    dispose: () => ctx.container.replaceChildren()
  };
}
