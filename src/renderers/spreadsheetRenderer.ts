import { read, utils, type WorkBook } from "xlsx";
import type { RendererInstance, RendererMountContext } from "../core/types";
import { escapeHTML } from "../services/securityService";

export function parseCSV(src: string, delim = ","): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let str = "";
  let quotes = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '"') {
      if (quotes && src[i + 1] === '"') {
        str += '"';
        i++;
      } else {
        quotes = !quotes;
      }
    } else if (c === delim && !quotes) {
      row.push(str);
      str = "";
    } else if ((c === "\n" || c === "\r") && !quotes) {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(str);
      rows.push(row);
      row = [];
      str = "";
      if (rows.length >= 2000) break;
    } else {
      str += c;
    }
  }
  if (row.length || str) {
    row.push(str);
    rows.push(row);
  }
  return rows;
}

const DEMO_SHEET_ROWS: string[][] = [
  ["ID", "MATERIAL", "CATEGORY", "FINISH", "QUANTITY", "STATUS"],
  ["M-001", "Cast-in-place concrete", "Structure", "Exposed", "245 CY", "Approved"],
  ["M-002", "Anodized aluminum", "Facade", "Champagne", "1,200 SF", "Review"],
  ["M-003", "Tempered glass", "Glazing", "Low-E clear", "860 SF", "Approved"],
  ["M-004", "Oak timber panels", "Interior", "Natural matte", "420 SF", "Pending"],
  ["M-005", "Acoustic baffles", "Ceiling", "Charcoal", "180 EA", "Approved"],
  ["M-006", "Steel framing", "Structure", "Powder coat", "8.2 T", "Approved"],
  ["M-007", "Terrazzo tile", "Flooring", "Warm gray", "910 SF", "Review"],
  ["M-008", "Perforated screen", "Facade", "Black oxide", "270 SF", "Pending"]
];

function colIndexToLetter(idx: number): string {
  let n = idx + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export async function mountSpreadsheetRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  const ext = ctx.fileItem.ext.toUpperCase();
  let sheetsData: Record<string, { rows: string[][]; formulas: Record<string, string> }> = {};
  let sheetNames: string[] = [];

  if (ctx.fileItem.demo) {
    sheetNames = ["MATERIALS / SHEET 01"];
    sheetsData[sheetNames[0]] = { rows: DEMO_SHEET_ROWS, formulas: {} };
  } else if (ext === "CSV" || ext === "TSV") {
    const text = await ctx.getText(8 * 1024 * 1024);
    if (ctx.signal.aborted) return { dispose: () => {} };
    const rows = parseCSV(text, ext === "TSV" ? "\t" : ",");
    const name = ext === "TSV" ? "TSV Data" : "CSV Data";
    sheetNames = [name];
    sheetsData[name] = { rows, formulas: {} };
  } else {
    const bytes = await ctx.getBytes();
    if (ctx.signal.aborted) return { dispose: () => {} };
    const wb: WorkBook = read(bytes, { type: "array", cellFormula: true });
    sheetNames = wb.SheetNames.length ? wb.SheetNames : ["Sheet1"];
    for (const sName of sheetNames) {
      const ws = wb.Sheets[sName];
      const rows = (utils.sheet_to_json(ws, { header: 1, defval: "" }) as unknown[][])
        .slice(0, 1500)
        .map((r) => r.map((c) => String(c ?? "")));
      const formulas: Record<string, string> = {};
      for (const [addr, cell] of Object.entries(ws)) {
        if (!addr.startsWith("!") && cell && typeof cell === "object" && "f" in cell && cell.f) {
          formulas[addr] = `=${String(cell.f)}`;
        }
      }
      sheetsData[sName] = { rows, formulas };
    }
  }

  let activeSheet = sheetNames[0];
  let filterQuery = "";
  let selectedCellText = "Click any cell to inspect coordinates & value";

  const shell = document.createElement("div");
  shell.className = "sheet-shell";

  const tabsBar = document.createElement("div");
  tabsBar.className = "sheet-tabs-bar";

  const formulaBar = document.createElement("div");
  formulaBar.className = "sheet-cell-bar";
  formulaBar.textContent = selectedCellText;

  const wrap = document.createElement("div");
  wrap.className = "sheet-wrap";

  shell.append(tabsBar, formulaBar, wrap);
  ctx.container.appendChild(shell);

  ctx.onMetadataUpdate({
    technical: {
      ...(ctx.fileItem.metadata?.technical || {}),
      "Sheets": String(sheetNames.length),
      "Active Rows": String((sheetsData[activeSheet]?.rows.length || 0))
    },
    structure: sheetNames.map((n) => ({
      label: n,
      detail: `${sheetsData[n].rows.length} rows`
    }))
  });

  function renderTabs() {
    tabsBar.replaceChildren();
    if (sheetNames.length <= 1) {
      tabsBar.hidden = true;
      return;
    }
    tabsBar.hidden = false;
    for (const name of sheetNames) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `sheet-tab-btn${name === activeSheet ? " active" : ""}`;
      btn.textContent = name;
      btn.onclick = () => {
        activeSheet = name;
        renderSheet();
        renderTabs();
      };
      tabsBar.appendChild(btn);
    }
  }

  function renderSheet() {
    const data = sheetsData[activeSheet] || { rows: [], formulas: {} };
    const allRows = data.rows;
    const headerRow = allRows[0] || [];
    const q = filterQuery.trim().toLowerCase();
    const bodyRows = allRows.slice(1).filter((r) => !q || r.some((cell) => cell.toLowerCase().includes(q)));
    const maxCols = Math.max(headerRow.length, ...bodyRows.slice(0, 50).map((r) => r.length), 1);

    wrap.replaceChildren();
    const head = document.createElement("div");
    head.className = "sheet-head";
    head.innerHTML = `<strong>${escapeHTML(activeSheet)}</strong><small class="tabular-nums">${bodyRows.length} rows · ${maxCols} cols</small>`;
    wrap.appendChild(head);

    const table = document.createElement("table");
    table.className = "data-table tabular-nums";

    const thead = document.createElement("thead");
    const hr = document.createElement("tr");
    const corner = document.createElement("th");
    corner.className = "row-idx-col";
    corner.textContent = "#";
    hr.appendChild(corner);

    for (let c = 0; c < maxCols; c++) {
      const th = document.createElement("th");
      th.textContent = headerRow[c] || colIndexToLetter(c);
      hr.appendChild(th);
    }
    thead.appendChild(hr);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    const limit = Math.min(bodyRows.length, 400);
    for (let r = 0; r < limit; r++) {
      const row = bodyRows[r];
      const tr = document.createElement("tr");
      const rIdx = document.createElement("td");
      rIdx.className = "row-idx-col";
      rIdx.textContent = String(r + 2);
      tr.appendChild(rIdx);

      for (let c = 0; c < maxCols; c++) {
        const td = document.createElement("td");
        const val = row[c] ?? "";
        td.textContent = val;
        const cellAddr = `${colIndexToLetter(c)}${r + 2}`;
        td.onclick = () => {
          const formula = data.formulas[cellAddr];
          formulaBar.textContent = formula ? `${cellAddr}  |  Formula: ${formula}  |  Value: ${val}` : `${cellAddr}  |  Value: ${val || "(empty)"}`;
        };
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    ctx.onStatusChange(`${bodyRows.length} rows · ${sheetNames.length} sheet(s)`, ctx.fileItem.demo ? "Spreadsheet Demo" : "SheetJS Renderer");
  }

  function pushControls() {
    const controls = [
      { id: "sheet-filter", kind: "search" as const, label: "Filter", value: filterQuery, placeholder: "Filter rows…" }
    ];
    if (sheetNames.length > 1) {
      controls.unshift({
        id: "sheet-select",
        kind: "select",
        label: "Sheet",
        value: activeSheet,
        options: sheetNames.map((s) => ({ value: s, label: s }))
      } as never);
    }
    ctx.onControlsChange(controls);
  }

  renderTabs();
  renderSheet();
  pushControls();

  return {
    onControlAction: (id, value) => {
      if (id === "sheet-filter" && typeof value === "string") {
        filterQuery = value;
        renderSheet();
      } else if (id === "sheet-select" && typeof value === "string") {
        activeSheet = value;
        renderTabs();
        renderSheet();
      }
    },
    extractText: async () => {
      const data = sheetsData[activeSheet];
      return data ? data.rows.map((r) => r.join("\t")).join("\n") : "";
    },
    dispose: () => ctx.container.replaceChildren()
  };
}
