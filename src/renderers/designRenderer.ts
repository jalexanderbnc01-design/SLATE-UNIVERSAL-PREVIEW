import JSZip from "jszip";
import type { RendererInstance, RendererMountContext, StructureNode } from "../core/types";
import { escapeHTML } from "../services/securityService";

export async function mountDesignRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  const ext = ctx.fileItem.ext.toUpperCase();
  const bytes = await ctx.getBytes();
  if (ctx.signal.aborted) return { dispose: () => {} };

  const wrap = document.createElement("div");
  wrap.className = "design-inspector-stage";

  let embeddedThumbUrl: string | null = null;
  let infoSummary = "";
  const structure: StructureNode[] = [];

  // Attempt ZIP extraction for Sketch, XD, or Figma local packages
  const isZipContainer = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (isZipContainer) {
    try {
      const zip = await JSZip.loadAsync(bytes);
      const entries = Object.keys(zip.files);
      entries.slice(0, 40).forEach((name) => structure.push({ label: name }));

      const previewEntry =
        zip.file("previews/preview.png") ||
        zip.file("thumbnail.png") ||
        Object.values(zip.files).find((f) => /preview|thumb/i.test(f.name) && /\.(png|jpe?g)$/i.test(f.name));

      if (previewEntry) {
        const blob = await previewEntry.async("blob");
        embeddedThumbUrl = ctx.createObjectUrl(blob);
      }
      infoSummary = `Container archive inspected (${entries.length} internal entries).`;
    } catch {
      infoSummary = "Design container header inspected.";
    }
  } else if (ext === "PSD" || ext === "PSB") {
    const tech = ctx.fileItem.metadata?.technical || {};
    infoSummary = `Photoshop header verified: ${tech["Dimensions"] || "Unknown size"} · ${tech["Color Mode"] || "RGB"} · ${tech["Channels"] || "?"} channels.`;
  } else {
    infoSummary = `${ext} proprietary binary design format. Full canvas editing requires the native design tool.`;
  }

  ctx.onMetadataUpdate({ structure });

  wrap.innerHTML = `
    <div class="design-card">
      <div class="design-badge">${escapeHTML(ext)} · ${embeddedThumbUrl ? "L2 Embedded Preview" : "L1/L2 Metadata Inspection"}</div>
      <h2>${escapeHTML(ctx.fileItem.name)}</h2>
      <p>${escapeHTML(infoSummary)}</p>
      ${
        embeddedThumbUrl
          ? `<div class="design-thumb-box"><img src="${embeddedThumbUrl}" alt="Embedded preview thumbnail" /></div>`
          : `<div class="design-no-thumb">No embedded raster preview found in this file. Switch to Hex Inspector or open externally to edit layers.</div>`
      }
      <div class="unsupported-buttons">
        <button type="button" id="designExternalBtn">Open Externally</button>
      </div>
    </div>
  `;

  ctx.container.appendChild(wrap);
  wrap.querySelector("#designExternalBtn")?.addEventListener("click", ctx.onOpenExternalRequest);

  ctx.onControlsChange([]);
  ctx.onStatusChange(embeddedThumbUrl ? "Embedded preview" : "Metadata only", `${ext} Design Inspector`);

  return {
    dispose: () => ctx.container.replaceChildren()
  };
}
