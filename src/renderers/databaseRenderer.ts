import initSqlJs, { type Database } from "sql.js";
import type { RendererInstance, RendererMountContext, StructureNode } from "../core/types";
import { escapeHTML } from "../services/securityService";

let sqlJsPromise: ReturnType<typeof initSqlJs> | null = null;

function getSqlJs() {
  if (!sqlJsPromise) {
    sqlJsPromise = initSqlJs({
      locateFile: () => "/wasm/sql-wasm.wasm"
    });
  }
  return sqlJsPromise;
}

export async function mountDatabaseRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  const bytes = await ctx.getBytes();
  if (ctx.signal.aborted) return { dispose: () => {} };

  const SQL = await getSqlJs();
  if (ctx.signal.aborted) return { dispose: () => {} };

  const db: Database = new SQL.Database(bytes);

  const tableRows = db.exec("SELECT name, sql FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name;");
  const tables: Array<{ name: string; sql: string }> = [];
  if (tableRows.length) {
    for (const r of tableRows[0].values) {
      tables.push({ name: String(r[0]), sql: String(r[1] || "") });
    }
  }

  let activeTable = tables[0]?.name || "";
  let queryText = activeTable ? `SELECT * FROM "${activeTable.replace(/"/g, '""')}" LIMIT 100;` : "SELECT name, type FROM sqlite_master;";

  const shell = document.createElement("div");
  shell.className = "db-shell";

  const sidebar = document.createElement("div");
  sidebar.className = "db-tables";

  const main = document.createElement("div");
  main.className = "db-main";

  const queryBar = document.createElement("div");
  queryBar.className = "db-query-bar";
  queryBar.innerHTML = `<input type="text" class="db-query-input" aria-label="Read-only SQL query" value="${escapeHTML(queryText)}" /><button type="button" class="db-run-btn">Run Read-Only SQL</button>`;

  const schemaBox = document.createElement("pre");
  schemaBox.className = "db-schema";

  const gridWrap = document.createElement("div");
  gridWrap.className = "db-grid-wrap";

  main.append(queryBar, schemaBox, gridWrap);
  shell.append(sidebar, main);
  ctx.container.appendChild(shell);

  const structure: StructureNode[] = tables.map((t) => ({ label: t.name, detail: "Table" }));
  ctx.onMetadataUpdate({
    technical: {
      ...(ctx.fileItem.metadata?.technical || {}),
      "Engine": "SQLite 3 (sql.js WASM)",
      "Tables / Views": String(tables.length),
      "Access": "Read-only"
    },
    structure
  });

  function renderTablesList() {
    sidebar.innerHTML = `<div class="db-side-title">Tables (${tables.length})</div>`;
    for (const t of tables) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `db-table-btn${t.name === activeTable ? " active" : ""}`;
      btn.textContent = t.name;
      btn.onclick = () => {
        activeTable = t.name;
        queryText = `SELECT * FROM "${t.name.replace(/"/g, '""')}" LIMIT 100;`;
        const input = queryBar.querySelector<HTMLInputElement>(".db-query-input");
        if (input) input.value = queryText;
        renderTablesList();
        runQuery(queryText);
      };
      sidebar.appendChild(btn);
    }
  }

  function runQuery(sql: string) {
    const trimmed = sql.trim();
    if (!/^(SELECT|PRAGMA|EXPLAIN|WITH)\b/i.test(trimmed)) {
      gridWrap.innerHTML = `<div class="db-error">Only read-only SELECT, PRAGMA, EXPLAIN, or WITH queries are allowed.</div>`;
      return;
    }

    const activeSchema = tables.find((t) => t.name === activeTable)?.sql || "";
    schemaBox.textContent = activeSchema || "Read-only query result";

    try {
      const res = db.exec(trimmed);
      if (!res.length) {
        gridWrap.innerHTML = `<div class="db-empty">Query returned 0 rows.</div>`;
        return;
      }
      const { columns, values } = res[0];
      const ths = columns.map((c) => `<th>${escapeHTML(c)}</th>`).join("");
      const trs = values
        .slice(0, 300)
        .map((row) => `<tr>${row.map((v) => `<td>${escapeHTML(v === null ? "NULL" : String(v))}</td>`).join("")}</tr>`)
        .join("");

      gridWrap.innerHTML = `<table class="data-table tabular-nums"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;
      ctx.onStatusChange(`${values.length} row(s) · ${tables.length} tables`, "SQLite WASM Inspector");
    } catch (err) {
      gridWrap.innerHTML = `<div class="db-error">${escapeHTML(err instanceof Error ? err.message : String(err))}</div>`;
    }
  }

  queryBar.querySelector(".db-run-btn")?.addEventListener("click", () => {
    const input = queryBar.querySelector<HTMLInputElement>(".db-query-input");
    if (input) runQuery(input.value);
  });
  queryBar.querySelector<HTMLInputElement>(".db-query-input")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      runQuery((e.target as HTMLInputElement).value);
    }
  });

  renderTablesList();
  runQuery(queryText);
  ctx.onControlsChange([]);

  return {
    dispose: () => {
      db.close();
      ctx.container.replaceChildren();
    }
  };
}
