import type { FileSessionItem, LibraryFilter, LibrarySortBy, LibraryViewMode } from "../core/types";
import { escapeHTML } from "../services/securityService";

export interface LibraryState {
  filter: LibraryFilter;
  collectionFilter: string | null;
  search: string;
  viewMode: LibraryViewMode;
  sortBy: LibrarySortBy;
  selectedIds: Set<string>;
}

export interface LibraryCallbacks {
  onSelectFile: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onFilterChange: (filter: LibraryFilter, collection: string | null) => void;
  onViewModeChange: (mode: LibraryViewMode) => void;
  onSortChange: (sort: LibrarySortBy) => void;
  onSearchChange: (q: string) => void;
  onImportFiles: () => void;
  onImportFolder: () => void;
  onLoadSamplePack: () => void;
  onAssignCollection: (fileIds: string[], collection: string) => void;
  onAddCollection: (name: string) => void;
  onBatchProcess?: (fileIds: string[]) => void;
}

function glyphClass(item: FileSessionItem): string {
  switch (item.category) {
    case "3D models":
    case "CAD":
    case "BIM":
    case "Engineering":
    case "Point clouds":
      return "three";
    case "Documents":
    case "Presentations":
    case "Documentation":
      return "document";
    case "Video":
      return "media";
    case "Audio":
      return "audio";
    case "Spreadsheets":
    case "Databases":
      return "sheet";
    case "Images":
    case "Textures":
    case "Vector graphics":
      return "image";
    default:
      return "code";
  }
}

export function filterAndSortFiles(files: FileSessionItem[], libState: LibraryState): FileSessionItem[] {
  const q = libState.search.trim().toLowerCase();
  const filtered = files.filter((f) => {
    if (libState.collectionFilter && !f.collections.includes(libState.collectionFilter)) return false;

    const fl = libState.filter;
    let catOk = true;
    if (fl === "recent") catOk = f.lastOpenedAt > 0 || !f.demo;
    else if (fl === "favorites") catOk = f.favorite;
    else if (fl === "folders") catOk = f.relativePath.includes("/");
    else if (fl === "document") catOk = ["Documents", "Presentations", "Documentation", "Email"].includes(f.category);
    else if (fl === "media") catOk = ["Audio", "Video", "Images", "Vector graphics", "Textures"].includes(f.category);
    else if (fl === "model") catOk = ["3D models", "CAD", "BIM", "Engineering", "Design", "Point clouds"].includes(f.category);
    else if (fl === "code") catOk = ["Programming", "Web", "Archives", "Fonts", "Executables", "Project files"].includes(f.category);
    else if (fl === "data") catOk = ["Spreadsheets", "Structured data", "Databases", "GIS"].includes(f.category);

    const searchOk =
      !q ||
      f.name.toLowerCase().includes(q) ||
      f.ext.toLowerCase().includes(q) ||
      f.category.toLowerCase().includes(q) ||
      f.relativePath.toLowerCase().includes(q);
    return catOk && searchOk;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    if (libState.sortBy === "name") return a.name.localeCompare(b.name);
    if (libState.sortBy === "size") return b.sizeBytes - a.sizeBytes;
    if (libState.sortBy === "type") return a.ext.localeCompare(b.ext) || a.name.localeCompare(b.name);
    // recent: local/opened first, then by lastOpenedAt/modifiedAt
    if (a.demo !== b.demo) return a.demo ? 1 : -1;
    return (b.lastOpenedAt || b.modifiedAt) - (a.lastOpenedAt || a.modifiedAt);
  });
  return sorted;
}

export function renderLibraryPanel(
  root: HTMLElement,
  files: FileSessionItem[],
  activeFileId: string | null,
  libState: LibraryState,
  collections: string[],
  cb: LibraryCallbacks
): void {
  const countEl = root.querySelector<HTMLElement>("#fileCount");
  if (countEl) countEl.textContent = String(files.length).padStart(2, "0");

  const list = root.querySelector<HTMLElement>("#filesList");
  if (!list) return;

  const visible = filterAndSortFiles(files, libState);
  list.className = `files-scroll view-${libState.viewMode}`;
  list.replaceChildren();

  // Render collections bar if present
  const colRow = root.querySelector<HTMLElement>("#collectionsRow");
  if (colRow) {
    colRow.replaceChildren();
    const allChip = document.createElement("button");
    allChip.type = "button";
    allChip.className = `col-btn${libState.collectionFilter === null ? " active" : ""}`;
    allChip.textContent = "All Collections";
    allChip.onclick = () => cb.onFilterChange(libState.filter, null);
    colRow.appendChild(allChip);

    for (const col of collections) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `col-btn${libState.collectionFilter === col ? " active" : ""}`;
      btn.textContent = col;
      btn.onclick = () => cb.onFilterChange(libState.filter, libState.collectionFilter === col ? null : col);
      colRow.appendChild(btn);
    }

    const addColBtn = document.createElement("button");
    addColBtn.type = "button";
    addColBtn.className = "col-btn";
    addColBtn.textContent = "+ New";
    addColBtn.title = "Create custom collection";
    addColBtn.onclick = () => {
      const name = prompt("Enter new collection name:");
      if (name && name.trim()) cb.onAddCollection(name.trim());
    };
    colRow.appendChild(addColBtn);
  }

  // Batch selection bar
  const batchBar = root.querySelector<HTMLElement>("#batchBar");
  if (batchBar) {
    if (libState.selectedIds.size > 0) {
      batchBar.hidden = false;
      batchBar.innerHTML = `<span>${libState.selectedIds.size} selected</span><button type="button" id="batchFavBtn">Favorite</button><button type="button" id="batchColBtn">+ Collection</button><button type="button" id="batchProcessBtn">Batch Process</button>`;
      batchBar.querySelector("#batchFavBtn")?.addEventListener("click", () => {
        libState.selectedIds.forEach((id) => cb.onToggleFavorite(id));
      });
      batchBar.querySelector("#batchColBtn")?.addEventListener("click", () => {
        const col = collections[0] || "Workspace";
        cb.onAssignCollection(Array.from(libState.selectedIds), col);
      });
      batchBar.querySelector("#batchProcessBtn")?.addEventListener("click", () => {
        cb.onBatchProcess?.(Array.from(libState.selectedIds));
      });
    } else {
      batchBar.hidden = true;
    }
  }

  if (!visible.length) {
    list.innerHTML = `<div class="lib-empty">No files match the current filter.</div>`;
    return;
  }

  const localFiles = visible.filter((f) => !f.demo);
  const demoFiles = visible.filter((f) => f.demo);

  const addSection = (title: string, items: FileSessionItem[]) => {
    if (!items.length) return;
    if (libState.viewMode === "list") {
      const lbl = document.createElement("div");
      lbl.className = "group-label";
      lbl.textContent = title;
      list.appendChild(lbl);
    }

    for (const f of items) {
      const card = document.createElement("div");
      card.className = `file-card${f.id === activeFileId ? " selected" : ""}`;
      card.setAttribute("role", "button");
      card.setAttribute("tabindex", "0");
      card.title = `${f.name} (${f.compatibilityLevel} · ${f.supportStatus})`;

      const thumbHtml =
        libState.viewMode === "thumbs" && f.thumbnailDataUrl
          ? `<img class="file-thumb-img" src="${f.thumbnailDataUrl}" alt="${escapeHTML(f.name)}" />`
          : `<div class="file-glyph ${glyphClass(f)}">${escapeHTML(f.ext)}</div>`;

      card.innerHTML = `
        <input type="checkbox" class="file-multi-cb" aria-label="Select ${escapeHTML(f.name)}" ${libState.selectedIds.has(f.id) ? "checked" : ""} />
        ${thumbHtml}
        <div class="file-meta">
          <div class="file-title">${escapeHTML(f.name)}</div>
          <div class="file-sub tabular-nums">${escapeHTML(f.sizeLabel)} · ${escapeHTML(f.compatibilityLevel)}${f.demo ? " · Demo" : ""}</div>
        </div>
        <button type="button" class="fav-mini-btn${f.favorite ? " active" : ""}" title="Toggle favorite" aria-label="Favorite ${escapeHTML(f.name)}">★</button>
      `;

      const cbInput = card.querySelector<HTMLInputElement>(".file-multi-cb")!;
      cbInput.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (cbInput.checked) libState.selectedIds.add(f.id);
        else libState.selectedIds.delete(f.id);
        renderLibraryPanel(root, files, activeFileId, libState, collections, cb);
      });

      const favBtn = card.querySelector<HTMLButtonElement>(".fav-mini-btn")!;
      favBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        cb.onToggleFavorite(f.id);
      });

      card.addEventListener("click", () => cb.onSelectFile(f.id));
      card.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          cb.onSelectFile(f.id);
        }
      });

      list.appendChild(card);
    }
  };

  addSection("OPENED FILES", localFiles);
  addSection("DEMO LIBRARY", demoFiles);
}
