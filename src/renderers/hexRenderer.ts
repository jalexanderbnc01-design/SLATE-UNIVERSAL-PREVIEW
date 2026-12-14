import type { RendererInstance, RendererMountContext } from "../core/types";
import { escapeHTML } from "../services/securityService";

export async function mountHexRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  const file = ctx.fileItem.file;
  const maxInspectBytes = 256 * 1024;
  let bytes: Uint8Array;

  if (file) {
    const slice = file.slice(0, maxInspectBytes);
    bytes = new Uint8Array(await slice.arrayBuffer());
  } else {
    bytes = await ctx.getBytes();
  }

  if (ctx.signal.aborted) return { dispose: () => {} };

  const bytesPerRow = 16;
  const pageSize = 4096;
  let pageOffset = 0;
  let searchQuery = "";

  const shell = document.createElement("div");
  shell.className = "hex-shell";

  const banner = document.createElement("div");
  banner.className = "hex-banner";
  banner.innerHTML = `<strong>Read-Only Hex & Binary Inspector</strong> · <span>Showing first ${bytes.length.toLocaleString()} bytes of ${ctx.fileItem.sizeLabel} · ${escapeHTML(
    ctx.fileItem.signature?.detectedType || "Raw stream"
  )}</span>`;

  const tableHost = document.createElement("div");
  tableHost.className = "hex-table-host tabular-nums";

  shell.append(banner, tableHost);
  ctx.container.appendChild(shell);

  function renderPage() {
    const end = Math.min(bytes.length, pageOffset + pageSize);
    const q = searchQuery.trim().toLowerCase();
    const rows: string[] = [];

    for (let off = pageOffset; off < end; off += bytesPerRow) {
      const slice = bytes.subarray(off, Math.min(end, off + bytesPerRow));
      const offsetHex = off.toString(16).padStart(8, "0").toUpperCase();
      const hexCells: string[] = [];
      let ascii = "";

      for (let i = 0; i < bytesPerRow; i++) {
        if (i < slice.length) {
          const b = slice[i];
          hexCells.push(b.toString(16).padStart(2, "0").toUpperCase());
          ascii += b >= 32 && b <= 126 ? String.fromCharCode(b) : ".";
        } else {
          hexCells.push("  ");
          ascii += " ";
        }
      }

      const hexLeft = hexCells.slice(0, 8).join(" ");
      const hexRight = hexCells.slice(8).join(" ");
      const hit = Boolean(q && (ascii.toLowerCase().includes(q) || hexCells.join(" ").toLowerCase().includes(q)));
      rows.push(
        `<div class="hex-row${hit ? " hit" : ""}"><span class="hex-off">0x${offsetHex}</span><span class="hex-bytes">${hexLeft}  ${hexRight}</span><span class="hex-ascii">${escapeHTML(ascii)}</span></div>`
      );
    }

    tableHost.innerHTML = `<div class="hex-head-row"><span>OFFSET</span><span>00 01 02 03 04 05 06 07  08 09 0A 0B 0C 0D 0E 0F</span><span>ASCII</span></div>${rows.join("")}`;

    ctx.onControlsChange([
      { id: "hex-prev", kind: "button", label: "Prev 4KB" },
      { id: "hex-range", kind: "label", label: `0x${pageOffset.toString(16).toUpperCase()}` },
      { id: "hex-next", kind: "button", label: "Next 4KB" },
      { id: "hex-search", kind: "search", label: "Find", value: searchQuery, placeholder: "Search ASCII or hex…" }
    ]);
    ctx.onStatusChange(`0x${pageOffset.toString(16).toUpperCase()}–0x${end.toString(16).toUpperCase()}`, "Hex & Binary Inspector");
  }

  renderPage();

  return {
    onControlAction: (id, value) => {
      if (id === "hex-prev" && pageOffset >= pageSize) {
        pageOffset -= pageSize;
        renderPage();
      } else if (id === "hex-next" && pageOffset + pageSize < bytes.length) {
        pageOffset += pageSize;
        renderPage();
      } else if (id === "hex-search" && typeof value === "string") {
        searchQuery = value;
        renderPage();
      }
    },
    dispose: () => ctx.container.replaceChildren()
  };
}
