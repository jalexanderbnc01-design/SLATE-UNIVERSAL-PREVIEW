import * as yaml from "js-yaml";
import JSZip from "jszip";
import type { RendererInstance, RendererMountContext, StructureNode } from "../core/types";
import { escapeHTML } from "../services/securityService";

const DEMO_JSON = `{
  "schemaVersion": "2.0",
  "name": "Slate Universal Preview",
  "module": "slate-file-preview",
  "mode": "read-only",
  "theme": {
    "surface": "graphite",
    "accent": "#EDAA58",
    "density": "compact"
  },
  "renderers": [
    "image", "vector", "pdf", "docx", "spreadsheet",
    "presentation", "media", "code", "structured",
    "database", "archive", "font", "model", "texture", "hex"
  ],
  "security": {
    "allowScripts": false,
    "sandboxPreviews": true
  },
  "runtime": "local-first"
}`;

function parseIniOrToml(src: string): Record<string, Record<string, string> | string> {
  const result: Record<string, Record<string, string> | string> = {};
  let section = "";
  for (const rawLine of src.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || line.startsWith(";")) continue;
    const secMatch = line.match(/^\[([^\]]+)\]$/);
    if (secMatch) {
      section = secMatch[1].trim();
      if (!result[section]) result[section] = {};
      continue;
    }
    const eq = line.indexOf("=");
    if (eq > 0) {
      const k = line.slice(0, eq).trim();
      const v = line.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      if (section && typeof result[section] === "object") {
        (result[section] as Record<string, string>)[k] = v;
      } else {
        result[k] = v;
      }
    }
  }
  return result;
}

function xmlToObj(node: Element): unknown {
  const children = Array.from(node.children);
  const attrs: Record<string, string> = {};
  for (const attr of Array.from(node.attributes)) {
    attrs[`@${attr.name}`] = attr.value;
  }
  if (!children.length) {
    const txt = node.textContent?.trim() || "";
    return Object.keys(attrs).length ? { ...attrs, "#text": txt } : txt;
  }
  const obj: Record<string, unknown> = { ...attrs };
  for (const child of children) {
    const val = xmlToObj(child);
    if (child.tagName in obj) {
      const existing = obj[child.tagName];
      if (Array.isArray(existing)) existing.push(val);
      else obj[child.tagName] = [existing, val];
    } else {
      obj[child.tagName] = val;
    }
  }
  return obj;
}

function buildTreeHtml(val: unknown, keyName?: string, depth = 0): string {
  if (depth > 8) return `<div class="tree-leaf">… (max depth reached)</div>`;
  const keyHtml = keyName !== undefined ? `<span class="tree-key">${escapeHTML(keyName)}</span>: ` : "";

  if (val === null || typeof val !== "object") {
    const cls = typeof val === "number" ? "tree-num" : typeof val === "boolean" ? "tree-bool" : "tree-str";
    return `<div class="tree-leaf">${keyHtml}<span class="${cls}">${escapeHTML(JSON.stringify(val))}</span></div>`;
  }

  const isArr = Array.isArray(val);
  const entries = isArr ? val.map((v, i) => [String(i), v] as const) : Object.entries(val as Record<string, unknown>);
  const summary = `${keyHtml}<span class="tree-meta">${isArr ? `Array(${entries.length})` : `Object{${entries.length}}`}</span>`;

  if (entries.length === 0) {
    return `<div class="tree-leaf">${summary}</div>`;
  }

  const childrenHtml = entries
    .slice(0, 200)
    .map(([k, v]) => buildTreeHtml(v, k, depth + 1))
    .join("");

  return `<details class="tree-node"${depth < 2 ? " open" : ""}><summary>${summary}</summary><div class="tree-children">${childrenHtml}${
    entries.length > 200 ? `<div class="tree-leaf">… ${entries.length - 200} more items</div>` : ""
  }</div></details>`;
}

export async function mountStructuredDataRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  const ext = ctx.fileItem.ext.toUpperCase();
  let raw = "";

  if (ctx.fileItem.demo) {
    raw = DEMO_JSON;
  } else if (ext === "KMZ") {
    const bytes = await ctx.getBytes();
    const zip = await JSZip.loadAsync(bytes);
    const kmlEntry = Object.values(zip.files).find((f) => f.name.toLowerCase().endsWith(".kml"));
    raw = kmlEntry ? await kmlEntry.async("string") : "<error>No KML file found in KMZ</error>";
  } else {
    raw = await ctx.getText(6 * 1024 * 1024);
  }

  if (ctx.signal.aborted) return { dispose: () => {} };

  let parsed: unknown = null;
  let parseStatus = "Valid";
  try {
    if (ext === "JSON" || ext === "GEOJSON") {
      parsed = JSON.parse(raw);
    } else if (ext === "YAML" || ext === "YML") {
      parsed = yaml.load(raw);
    } else if (ext === "XML" || ext === "KML" || ext === "KMZ") {
      const doc = new DOMParser().parseFromString(raw, "application/xml");
      const err = doc.querySelector("parsererror");
      if (err) throw new Error(err.textContent || "XML parse error");
      parsed = { [doc.documentElement.tagName]: xmlToObj(doc.documentElement) };
    } else {
      parsed = parseIniOrToml(raw);
    }
  } catch (err) {
    parseStatus = `Syntax error: ${err instanceof Error ? err.message : String(err)}`;
    parsed = { parseError: parseStatus, preview: raw.slice(0, 1000) };
  }

  let viewMode: "tree" | "raw" = "tree";

  const shell = document.createElement("div");
  shell.className = "structured-shell";

  const banner = document.createElement("div");
  banner.className = "structured-banner";
  banner.innerHTML = `<strong>${escapeHTML(ext)} Inspector</strong> · <span>${escapeHTML(parseStatus)}</span>`;

  const treeWrap = document.createElement("div");
  treeWrap.className = "structured-tree";
  treeWrap.innerHTML = buildTreeHtml(parsed);

  const rawWrap = document.createElement("pre");
  rawWrap.className = "code-view";
  rawWrap.hidden = true;
  rawWrap.innerHTML = `<code>${escapeHTML(
    typeof parsed === "object" && parseStatus === "Valid" && (ext === "JSON" || ext === "GEOJSON")
      ? JSON.stringify(parsed, null, 2)
      : raw
  )}</code>`;

  shell.append(banner, treeWrap, rawWrap);
  ctx.container.appendChild(shell);

  const structure: StructureNode[] =
    parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? Object.keys(parsed as Record<string, unknown>)
          .slice(0, 40)
          .map((k) => ({ label: k }))
      : [];

  ctx.onMetadataUpdate({
    technical: {
      ...(ctx.fileItem.metadata?.technical || {}),
      "Validation": parseStatus,
      "Top-level Entries": String(
        parsed && typeof parsed === "object" ? Object.keys(parsed as Record<string, unknown>).length : 1
      )
    },
    structure,
    extractedText: raw
  });

  function pushControls() {
    ctx.onControlsChange([
      {
        id: "struct-mode",
        kind: "select",
        label: "View",
        value: viewMode,
        options: [
          { value: "tree", label: "Interactive Tree" },
          { value: "raw", label: "Formatted Source" }
        ]
      }
    ]);
  }

  pushControls();
  ctx.onStatusChange(parseStatus, `${ext} Data Inspector`);

  return {
    onControlAction: (id, value) => {
      if (id === "struct-mode" && typeof value === "string") {
        viewMode = value as "tree" | "raw";
        treeWrap.hidden = viewMode !== "tree";
        rawWrap.hidden = viewMode !== "raw";
        pushControls();
      }
    },
    extractText: async () => raw,
    dispose: () => ctx.container.replaceChildren()
  };
}
