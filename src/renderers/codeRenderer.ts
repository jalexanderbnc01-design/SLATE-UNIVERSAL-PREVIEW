import type { RendererInstance, RendererMountContext } from "../core/types";
import { createSandboxedIframe, escapeHTML } from "../services/securityService";

function highlightLine(rawLine: string, ext: string): string {
  const escaped = escapeHTML(rawLine);
  if (ext === "JSON") {
    return escaped
      .replace(/(&quot;[^&]*?&quot;)(?=\s*:)/g, '<span class="code-key">$1</span>')
      .replace(/(:\s*)(&quot;.*?&quot;|\btrue\b|\bfalse\b|\bnull\b|-?\b\d+(?:\.\d+)?\b)/g, '$1<span class="code-literal">$2</span>');
  }
  // Safe token highlighting for code languages
  return escaped
    .replace(/(\/\/.*$|#.*$)/g, '<span class="code-comment">$1</span>')
    .replace(/(&quot;.*?&quot;|&#39;.*?&#39;)/g, '<span class="code-literal">$1</span>')
    .replace(/\b(const|let|var|function|return|import|export|from|class|interface|type|if|else|for|while|switch|case|break|async|await|def|struct|impl|pub|fn|SELECT|FROM|WHERE|CREATE|TABLE|INSERT|JOIN|ORDER|BY|GROUP)\b/g, '<span class="code-kw">$1</span>')
    .replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="code-num">$1</span>');
}

export async function mountCodeRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  const ext = ctx.fileItem.ext.toUpperCase();
  const isHtml = ext === "HTML" || ext === "HTM";
  const src = await ctx.getText(6 * 1024 * 1024);
  if (ctx.signal.aborted) return { dispose: () => {} };

  const lines = src.split(/\r?\n/);
  let searchQuery = "";
  let wrapLines = false;
  let foldBlocks = false;
  let showSandboxedPreview = isHtml;
  let fontSize = 12;

  const shell = document.createElement("div");
  shell.className = "code-shell";

  const codeView = document.createElement("div");
  codeView.className = "code-view";

  const sandboxHost = document.createElement("div");
  sandboxHost.className = "sandbox-host";

  if (isHtml) {
    const banner = document.createElement("div");
    banner.className = "sandbox-banner";
    banner.textContent = "Sandboxed HTML Preview · Scripts & network execution disabled by default";
    const iframe = createSandboxedIframe(src, ctx.fileItem.name);
    sandboxHost.append(banner, iframe);
  }

  shell.append(codeView, sandboxHost);
  ctx.container.appendChild(shell);

  function renderCode() {
    codeView.hidden = isHtml && showSandboxedPreview;
    sandboxHost.hidden = !(isHtml && showSandboxedPreview);

    if (!codeView.hidden) {
      const grid = document.createElement("div");
      grid.className = `code-lines tabular-nums${wrapLines ? " wrap" : ""}`;
      grid.style.fontSize = `${fontSize}px`;

      const q = searchQuery.trim().toLowerCase();
      let depth = 0;
      let skipDepth = -1;
      let hits = 0;
      const maxRender = Math.min(lines.length, 6000);

      for (let i = 0; i < maxRender; i++) {
        const line = lines[i];
        const trimmed = line.trim();
        const opens = (trimmed.match(/\{/g) || []).length;
        const closes = (trimmed.match(/\}/g) || []).length;

        if (foldBlocks && skipDepth >= 0) {
          depth += opens - closes;
          if (depth <= skipDepth) skipDepth = -1;
          else continue;
        } else {
          if (foldBlocks && opens > closes && depth >= 1 && skipDepth === -1) {
            skipDepth = depth;
          }
          depth += opens - closes;
        }

        const n = document.createElement("span");
        n.className = "line-num";
        n.textContent = String(i + 1);

        const codeSpan = document.createElement("span");
        const isHit = Boolean(q && line.toLowerCase().includes(q));
        if (isHit) hits++;
        codeSpan.className = isHit ? "code-line-hit" : "";
        codeSpan.innerHTML = highlightLine(line, ext) || " ";

        grid.append(n, codeSpan);
      }

      codeView.replaceChildren(grid);
      ctx.onStatusChange(
        q ? `${hits} matches · ${lines.length} lines` : `${lines.length.toLocaleString()} lines`,
        isHtml ? "Code & Sandbox Engine" : "Slate Code Inspector"
      );
    } else {
      ctx.onStatusChange("Sandboxed HTML (scripts blocked)", "Sandboxed HTML Viewer");
    }
  }

  function pushControls() {
    const controls = [
      ...(isHtml ? [{ id: "code-sandbox", kind: "toggle" as const, label: "Sandboxed Preview", active: showSandboxedPreview }] : []),
      { id: "code-wrap", kind: "toggle" as const, label: "Wrap", active: wrapLines },
      { id: "code-fold", kind: "toggle" as const, label: "Fold Blocks", active: foldBlocks },
      { id: "code-search", kind: "search" as const, label: "Find", value: searchQuery, placeholder: "Find in file…" }
    ];
    ctx.onControlsChange(controls);
  }

  ctx.onMetadataUpdate({
    technical: {
      ...(ctx.fileItem.metadata?.technical || {}),
      "Lines": lines.length.toLocaleString(),
      "Characters": src.length.toLocaleString(),
      "Language": ext
    },
    extractedText: src
  });

  renderCode();
  pushControls();

  return {
    setZoom: (z) => {
      fontSize = Math.round(12 * z);
      const grid = codeView.querySelector<HTMLElement>(".code-lines");
      if (grid) grid.style.fontSize = `${fontSize}px`;
    },
    onControlAction: (id, value) => {
      if (id === "code-sandbox") {
        showSandboxedPreview = !showSandboxedPreview;
        renderCode();
        pushControls();
      } else if (id === "code-wrap") {
        wrapLines = !wrapLines;
        renderCode();
        pushControls();
      } else if (id === "code-fold") {
        foldBlocks = !foldBlocks;
        renderCode();
        pushControls();
      } else if (id === "code-search" && typeof value === "string") {
        searchQuery = value;
        renderCode();
      }
    },
    extractText: async () => src,
    dispose: () => ctx.container.replaceChildren()
  };
}
