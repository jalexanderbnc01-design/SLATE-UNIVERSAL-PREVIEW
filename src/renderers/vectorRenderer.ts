import type { RendererInstance, RendererMountContext } from "../core/types";
import { escapeHTML, sanitizeSvg } from "../services/securityService";

export async function mountVectorRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  const raw = await ctx.getText(2 * 1024 * 1024);
  if (ctx.signal.aborted) return { dispose: () => {} };

  const cleanSvg = sanitizeSvg(raw);
  let zoom = 1;
  let showSource = false;
  let showAlpha = false;

  const wrap = document.createElement("div");
  wrap.className = "vector-stage-wrap";

  const svgHost = document.createElement("div");
  svgHost.className = "svg-preview vector-host";
  svgHost.innerHTML = cleanSvg;

  const sourceHost = document.createElement("pre");
  sourceHost.className = "code-view vector-source";
  sourceHost.hidden = true;
  sourceHost.innerHTML = `<code>${escapeHTML(raw)}</code>`;

  wrap.append(svgHost, sourceHost);
  ctx.container.appendChild(wrap);

  const svgEl = svgHost.querySelector("svg");
  const viewBox = svgEl?.getAttribute("viewBox") || "—";
  const widthAttr = svgEl?.getAttribute("width") || "Auto";
  const heightAttr = svgEl?.getAttribute("height") || "Auto";
  const pathCount = svgHost.querySelectorAll("path, circle, rect, polygon, polyline, ellipse, line").length;

  ctx.onMetadataUpdate({
    technical: {
      ...(ctx.fileItem.metadata?.technical || {}),
      "ViewBox": viewBox,
      "Declared Size": `${widthAttr} × ${heightAttr}`,
      "Vector Primitives": String(pathCount),
      "Sanitization": "DOMPurify SVG profile (scripts stripped)"
    }
  });

  function pushControls() {
    ctx.onControlsChange([
      { id: "vec-source", kind: "toggle", label: "XML Source", active: showSource },
      { id: "vec-alpha", kind: "toggle", label: "Transparency", active: showAlpha }
    ]);
  }
  pushControls();
  ctx.onStatusChange(`${pathCount} primitives`, "Vector Graphics Renderer");

  return {
    setZoom: (z) => {
      zoom = z;
      svgHost.style.transform = `scale(${zoom})`;
    },
    onControlAction: (id) => {
      if (id === "vec-source") {
        showSource = !showSource;
        svgHost.hidden = showSource;
        sourceHost.hidden = !showSource;
        pushControls();
      } else if (id === "vec-alpha") {
        showAlpha = !showAlpha;
        svgHost.classList.toggle("checkerboard", showAlpha);
        pushControls();
      }
    },
    extractText: async () => raw,
    dispose: () => {
      ctx.container.replaceChildren();
    }
  };
}
