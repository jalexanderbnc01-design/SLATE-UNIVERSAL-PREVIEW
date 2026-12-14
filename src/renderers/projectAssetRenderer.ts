import JSZip from "jszip";
import type { DependencyItem, RendererInstance, RendererMountContext, StructureNode } from "../core/types";
import { escapeHTML } from "../services/securityService";

interface ParsedProject {
  format: string;
  projectName: string;
  engineVersion: string;
  summaryRows: Array<[string, string]>;
  structure: StructureNode[];
  dependencies: DependencyItem[];
  rawSummaryText: string;
}

async function parseProjectFile(ext: string, bytes: Uint8Array): Promise<ParsedProject> {
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);

  if (ext === "UPROJECT") {
    const json = JSON.parse(text) as Record<string, unknown>;
    const modules = (json.Modules as Array<Record<string, unknown>>) || [];
    const plugins = (json.Plugins as Array<Record<string, unknown>>) || [];
    const summaryRows: Array<[string, string]> = [
      ["Engine Association", String(json.EngineAssociation || "—")],
      ["Category", String(json.Category || "—")],
      ["Modules Count", String(modules.length)],
      ["Plugins Count", String(plugins.length)]
    ];
    const deps: DependencyItem[] = plugins.map((p) => ({
      name: String(p.Name || "Plugin"),
      kind: p.Enabled ? "Enabled Plugin" : "Disabled Plugin",
      status: "Linked"
    }));
    const structure: StructureNode[] = [
      { label: "Modules", children: modules.map((m) => ({ label: String(m.Name || "Module"), detail: String(m.Type || "") })) },
      { label: "Plugins", children: plugins.map((p) => ({ label: String(p.Name || "Plugin") })) }
    ];
    return {
      format: "Unreal Project (.uproject)",
      projectName: "Unreal Engine Game",
      engineVersion: String(json.EngineAssociation || "Unreal 5"),
      summaryRows,
      structure,
      dependencies: deps,
      rawSummaryText: text
    };
  }

  if (ext === "UNITY") {
    const lines = text.split(/\r?\n/);
    const verLine = lines.find((l) => l.includes("m_EditorVersion")) || "Unity Project";
    return {
      format: "Unity Project Asset",
      projectName: "Unity Engine Asset",
      engineVersion: verLine.trim(),
      summaryRows: [["Asset Type", "UnityYAML / Meta Asset"], ["Line Count", String(lines.length)]],
      structure: [{ label: "Unity YAML Object", detail: `${lines.length} lines` }],
      dependencies: [],
      rawSummaryText: text
    };
  }

  if (ext === "PRPROJ" || ext === "AEP") {
    const isXml = text.trim().startsWith("<");
    let projName = "Adobe Project";
    let seqCount = "—";
    if (isXml) {
      const doc = new DOMParser().parseFromString(text, "application/xml");
      projName = doc.querySelector("Name, projecttitle")?.textContent || "Adobe Timeline Project";
      seqCount = String(doc.querySelectorAll("Sequence, composition").length);
    }
    return {
      format: ext === "PRPROJ" ? "Premiere Pro Timeline (.prproj)" : "After Effects Composition (.aep)",
      projectName: projName,
      engineVersion: "Adobe Creative Cloud",
      summaryRows: [["Format", ext], ["Sequences / Compositions", seqCount]],
      structure: [{ label: projName, detail: `${seqCount} sequences` }],
      dependencies: [],
      rawSummaryText: text
    };
  }

  if (ext === "BLEND") {
    const header = text.slice(0, 12);
    return {
      format: "Blender 3D Scene (.blend)",
      projectName: "Blender Workspace",
      engineVersion: header.includes("BLEND") ? header.trim() : "Blender 3D",
      summaryRows: [["Container", "Blender Binary DNA"], ["Header Signature", header]],
      structure: [{ label: "Blender Scene File", detail: `${bytes.length.toLocaleString()} bytes` }],
      dependencies: [],
      rawSummaryText: text
    };
  }

  // Fallback via JSZip container check
  try {
    const zip = await JSZip.loadAsync(bytes);
    const files = Object.keys(zip.files);
    return {
      format: `${ext} Package Container`,
      projectName: "Zipped Workspace Project",
      engineVersion: "Container",
      summaryRows: [["Packed Files", String(files.length)]],
      structure: [{ label: "Archive Files", children: files.slice(0, 30).map((f) => ({ label: f })) }],
      dependencies: [],
      rawSummaryText: files.join("\n")
    };
  } catch {
    return {
      format: `${ext} Project File`,
      projectName: "Project File",
      engineVersion: "Unknown",
      summaryRows: [["Size", `${bytes.length} bytes`]],
      structure: [{ label: "Project Source" }],
      dependencies: [],
      rawSummaryText: text.slice(0, 20_000)
    };
  }
}

export async function mountProjectAssetRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  const ext = ctx.fileItem.ext.toUpperCase();
  const bytes = await ctx.getBytes();
  if (ctx.signal.aborted) return { dispose: () => {} };

  const proj = await parseProjectFile(ext, bytes);

  ctx.onMetadataUpdate({
    technical: {
      ...(ctx.fileItem.metadata?.technical || {}),
      "Project Format": proj.format,
      "Engine Version": proj.engineVersion
    },
    structure: proj.structure,
    dependencies: proj.dependencies
  });

  const shell = document.createElement("div");
  shell.className = "archive-shell";
  shell.innerHTML = `
    <div class="archive-head tabular-nums">
      <span><strong>${escapeHTML(proj.format)}</strong> · ${escapeHTML(proj.engineVersion)}</span>
    </div>
    <div class="archive-body" style="grid-template-columns:1.1fr 0.9fr">
      <div class="archive-list" style="padding:16px">
        <div class="archive-preview-head" style="margin-bottom:10px"><strong>Project Parameters</strong></div>
        ${proj.summaryRows.map(([k, v]) => `<div class="data-row"><span>${escapeHTML(k)}</span><strong>${escapeHTML(v)}</strong></div>`).join("")}
        <div style="margin-top:20px">
          <div class="archive-preview-head" style="margin-bottom:10px"><strong>Linked Dependencies (${proj.dependencies.length})</strong></div>
          ${
            proj.dependencies.length
              ? proj.dependencies.map((d) => `<div class="data-row"><span>${escapeHTML(d.name)}</span><strong>${escapeHTML(d.kind)}</strong></div>`).join("")
              : `<div class="insp-muted">No external dependencies declared in header.</div>`
          }
        </div>
      </div>
      <div class="archive-preview">
        <div class="archive-preview-head"><strong>Source / JSON Manifest</strong><span>Read-Only</span></div>
        <pre class="archive-preview-pre">${escapeHTML(proj.rawSummaryText.slice(0, 25_000))}</pre>
      </div>
    </div>
  `;
  ctx.container.appendChild(shell);
  ctx.onControlsChange([]);
  ctx.onStatusChange(proj.format, "Project Asset Inspector");

  return {
    extractText: async () => proj.rawSummaryText,
    dispose: () => ctx.container.replaceChildren()
  };
}
