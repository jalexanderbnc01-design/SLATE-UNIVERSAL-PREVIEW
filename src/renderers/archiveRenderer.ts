import JSZip from "jszip";
import { humanSize } from "../core/fileLoader";
import type { RendererInstance, RendererMountContext, StructureNode } from "../core/types";
import { ARCHIVE_LIMITS, escapeHTML } from "../services/securityService";

interface ArchiveEntry {
  name: string;
  dir: boolean;
  size: number;
  compressedSize: number;
  previewText?: () => Promise<string>;
  extractBlob?: () => Promise<Blob>;
}

function parseTarHeaders(bytes: Uint8Array): ArchiveEntry[] {
  const entries: ArchiveEntry[] = [];
  let offset = 0;
  const dec = new TextDecoder("utf-8", { fatal: false });
  while (offset + 512 <= bytes.length && entries.length < ARCHIVE_LIMITS.maxEntries) {
    const header = bytes.subarray(offset, offset + 512);
    const empty = header.every((b) => b === 0);
    if (empty) break;

    const name = dec.decode(header.subarray(0, 100)).replace(/\0.*$/, "").trim();
    const sizeOct = dec.decode(header.subarray(124, 136)).replace(/\0.*$/, "").trim();
    const typeFlag = header[156];
    const size = Number.parseInt(sizeOct, 8) || 0;
    const isDir = typeFlag === 53 || name.endsWith("/");

    if (name) {
      const dataStart = offset + 512;
      const dataEnd = Math.min(bytes.length, dataStart + size);
      entries.push({
        name,
        dir: isDir,
        size,
        compressedSize: size,
        previewText: !isDir && size <= 1024 * 1024 ? async () => dec.decode(bytes.subarray(dataStart, dataEnd)) : undefined,
        extractBlob: !isDir ? async () => new Blob([bytes.slice(dataStart, dataEnd)]) : undefined
      });
    }
    const blocks = Math.ceil(size / 512);
    offset += 512 + blocks * 512;
  }
  return entries;
}

export async function mountArchiveRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  const ext = ctx.fileItem.ext.toUpperCase();
  const bytes = await ctx.getBytes();
  if (ctx.signal.aborted) return { dispose: () => {} };

  let entries: ArchiveEntry[] = [];
  let containerNote = "";

  if (ext === "ZIP" || ext === "APK" || ext === "KMZ") {
    const zip = await JSZip.loadAsync(bytes);
    const keys = Object.keys(zip.files);
    if (keys.length > ARCHIVE_LIMITS.maxEntries) {
      throw new Error(`Archive exceeds entry safety cap (${ARCHIVE_LIMITS.maxEntries} entries).`);
    }
    let totalUncompressed = 0;
    for (const k of keys) {
      const entry = zip.files[k];
      const internal = entry as unknown as { _data?: { uncompressedSize?: number; compressedSize?: number } };
      const uSize = internal._data?.uncompressedSize ?? 0;
      const cSize = internal._data?.compressedSize ?? 0;
      totalUncompressed += uSize;
      if (totalUncompressed > ARCHIVE_LIMITS.maxTotalUncompressedBytes) {
        throw new Error("Archive expansion limit exceeded (zip-bomb protection triggered).");
      }
      entries.push({
        name: entry.name,
        dir: entry.dir,
        size: uSize,
        compressedSize: cSize,
        previewText: !entry.dir
          ? async () => {
              const raw = await entry.async("uint8array");
              if (raw.byteLength > 2 * 1024 * 1024) return "(Entry too large for inline text preview)";
              return new TextDecoder("utf-8", { fatal: false }).decode(raw);
            }
          : undefined,
        extractBlob: !entry.dir ? async () => entry.async("blob") : undefined
      });
    }
    containerNote = `ZIP Archive · ${entries.length} entries · ${humanSize(totalUncompressed)} uncompressed`;
  } else if (ext === "TAR") {
    entries = parseTarHeaders(bytes);
    containerNote = `POSIX TAR Archive · ${entries.length} entries`;
  } else {
    throw new Error(`${ext} requires native decompression tooling; ZIP and TAR are supported locally in browser.`);
  }

  let filterText = "";
  const shell = document.createElement("div");
  shell.className = "archive-shell";

  const head = document.createElement("div");
  head.className = "archive-head";
  head.textContent = containerNote;

  const body = document.createElement("div");
  body.className = "archive-body";

  const listWrap = document.createElement("div");
  listWrap.className = "archive-list";

  const previewPane = document.createElement("div");
  previewPane.className = "archive-preview";
  previewPane.innerHTML = `<div class="archive-empty">Select a file inside the archive to inspect text safely (read-only).</div>`;

  body.append(listWrap, previewPane);
  shell.append(head, body);
  ctx.container.appendChild(shell);

  const structure: StructureNode[] = entries.slice(0, 50).map((e) => ({
    label: e.name,
    detail: e.dir ? "Folder" : humanSize(e.size)
  }));
  ctx.onMetadataUpdate({
    technical: {
      ...(ctx.fileItem.metadata?.technical || {}),
      "Archive Entries": String(entries.length),
      "Expansion Limit": `${Math.round(ARCHIVE_LIMITS.maxTotalUncompressedBytes / 1048576)} MB`
    },
    structure
  });

  function renderEntries() {
    const q = filterText.trim().toLowerCase();
    const visible = entries.filter((e) => !q || e.name.toLowerCase().includes(q));
    const rowsHtml = visible
      .map((e, idx) => {
        const ratio = e.size > 0 ? `${Math.max(0, Math.round((1 - e.compressedSize / e.size) * 100))}%` : "—";
        return `<tr data-idx="${idx}" class="${e.dir ? "arch-dir" : "arch-file"}">
          <td>${escapeHTML(e.name)}</td>
          <td>${e.dir ? "DIR" : humanSize(e.size)}</td>
          <td>${e.dir ? "—" : ratio}</td>
        </tr>`;
      })
      .join("");

    listWrap.innerHTML = `<table class="data-table tabular-nums"><thead><tr><th>Path</th><th>Size</th><th>Saved</th></tr></thead><tbody>${rowsHtml}</tbody></table>`;

    listWrap.querySelectorAll<HTMLTableRowElement>("tbody tr.arch-file").forEach((tr) => {
      tr.onclick = async () => {
        const entry = visible[Number(tr.dataset.idx)];
        if (!entry) return;
        listWrap.querySelectorAll("tr").forEach((r) => r.classList.remove("selected"));
        tr.classList.add("selected");
        if (entry.previewText) {
          const text = await entry.previewText();
          previewPane.innerHTML = `<div class="archive-preview-head"><strong>${escapeHTML(entry.name)}</strong><span>${humanSize(entry.size)}</span></div><pre class="archive-preview-pre">${escapeHTML(text.slice(0, 120000))}</pre>`;
        } else {
          previewPane.innerHTML = `<div class="archive-empty">Binary or oversized archive entry (${humanSize(entry.size)}).</div>`;
        }
      };
    });
  }

  renderEntries();
  ctx.onControlsChange([
    { id: "arch-search", kind: "search", label: "Filter", value: filterText, placeholder: "Filter archive paths…" }
  ]);
  ctx.onStatusChange(`${entries.length} entries`, `${ext} Archive Inspector`);

  return {
    onControlAction: (id, value) => {
      if (id === "arch-search" && typeof value === "string") {
        filterText = value;
        renderEntries();
      }
    },
    dispose: () => ctx.container.replaceChildren()
  };
}
