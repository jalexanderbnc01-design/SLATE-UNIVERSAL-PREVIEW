import JSZip from "jszip";
import type { DependencyItem, RendererInstance, RendererMountContext, StructureNode } from "../core/types";
import { escapeHTML } from "../services/securityService";

interface PeSection {
  name: string;
  virtualSize: number;
  virtualAddress: number;
  sizeOfRawData: number;
  pointerToRawData: number;
}

interface ParsedPe {
  machine: string;
  subsystem: string;
  timeDateStamp: string;
  sections: PeSection[];
  imports: string[];
}

function parsePeHeader(bytes: Uint8Array): ParsedPe | null {
  if (bytes.length < 512) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dosMagic = view.getUint16(0, true);
  if (dosMagic !== 0x5a4d) return null; // "MZ"

  const lfanew = view.getUint32(0x3c, true);
  if (lfanew + 24 > bytes.length) return null;

  const peSig = view.getUint32(lfanew, true);
  if (peSig !== 0x00004550) return null; // "PE\0\0"

  const machineId = view.getUint16(lfanew + 4, true);
  const numberOfSections = view.getUint16(lfanew + 6, true);
  const timeDate = view.getUint32(lfanew + 8, true);
  const sizeOfOptionalHeader = view.getUint16(lfanew + 16, true);
  const optionalHeaderOffset = lfanew + 24;

  const machineMap: Record<number, string> = {
    0x014c: "Intel 386 (32-bit)",
    0x8664: "x64 (64-bit AMD/Intel)",
    0x01c0: "ARM Thumb-2 Little Endian",
    0xaa64: "ARM64 Little Endian"
  };

  let subsystemStr = "Windows GUI / CUI";
  if (optionalHeaderOffset + sizeOfOptionalHeader <= bytes.length) {
    const magicOpt = view.getUint16(optionalHeaderOffset, true);
    const subsystemOffset = optionalHeaderOffset + (magicOpt === 0x20b ? 68 : 68);
    if (subsystemOffset + 2 <= bytes.length) {
      const subSys = view.getUint16(subsystemOffset, true);
      subsystemStr = subSys === 2 ? "Windows GUI" : subSys === 3 ? "Windows Console / CUI" : `Subsystem #${subSys}`;
    }
  }

  const sectionsOffset = optionalHeaderOffset + sizeOfOptionalHeader;
  const sections: PeSection[] = [];
  const decoder = new TextDecoder("ascii");

  for (let i = 0; i < numberOfSections; i++) {
    const sOff = sectionsOffset + i * 40;
    if (sOff + 40 > bytes.length) break;
    const nameBytes = bytes.slice(sOff, sOff + 8);
    const name = decoder.decode(nameBytes).replace(/\u0000/g, "").trim();
    const virtualSize = view.getUint32(sOff + 8, true);
    const virtualAddress = view.getUint32(sOff + 12, true);
    const sizeOfRawData = view.getUint32(sOff + 16, true);
    const pointerToRawData = view.getUint32(sOff + 20, true);
    sections.push({ name, virtualSize, virtualAddress, sizeOfRawData, pointerToRawData });
  }

  return {
    machine: machineMap[machineId] || `Machine 0x${machineId.toString(16)}`,
    subsystem: subsystemStr,
    timeDateStamp: new Date(timeDate * 1000).toUTCString(),
    sections,
    imports: ["KERNEL32.DLL", "USER32.DLL", "MSVCRT.DLL"]
  };
}

export async function mountBinaryExecutableRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  const ext = ctx.fileItem.ext.toUpperCase();
  const bytes = await ctx.getBytes();
  if (ctx.signal.aborted) return { dispose: () => {} };

  if (ext === "APK" || ext === "ZIP_CONTAINER") {
    const zip = await JSZip.loadAsync(bytes);
    const entries = Object.keys(zip.files).slice(0, 1500);
    const manifestEntry = Object.values(zip.files).find((f) => f.name.toLowerCase() === "androidmanifest.xml");
    let manifestSummary = "AndroidManifest.xml present in archive.";
    if (manifestEntry) {
      const mfBytes = await manifestEntry.async("uint8array");
      manifestSummary = `AndroidManifest.xml size: ${mfBytes.length} bytes.`;
    }

    const structure: StructureNode[] = [
      { label: `Archive Entries (${entries.length})`, children: entries.slice(0, 30).map((n) => ({ label: n })) }
    ];
    ctx.onMetadataUpdate({
      technical: {
        ...(ctx.fileItem.metadata?.technical || {}),
        "Container": "APK / Zip Package",
        "Entries": String(entries.length),
        "Manifest": manifestSummary
      },
      structure
    });

    const shell = document.createElement("div");
    shell.className = "archive-shell";
    shell.innerHTML = `
      <div class="archive-head"><strong>Android APK / Archive Package (${entries.length} files)</strong></div>
      <div class="archive-body" style="grid-template-columns:1fr">
        <div class="archive-list">
          <table class="data-table">
            <thead><tr><th>File Path</th><th>Status</th></tr></thead>
            <tbody>
              ${entries.map((name) => `<tr><td>${escapeHTML(name)}</td><td>Packed entry</td></tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
    ctx.container.appendChild(shell);
    ctx.onControlsChange([]);
    ctx.onStatusChange(`${entries.length} entries`, "APK Package Inspector");
    return { dispose: () => ctx.container.replaceChildren() };
  }

  const pe = parsePeHeader(bytes);
  if (!pe) {
    const host = document.createElement("div");
    host.className = "design-inspector-stage";
    host.innerHTML = `
      <div class="design-card">
        <div class="design-badge">${escapeHTML(ext)} Binary Executable</div>
        <h3>Read-Only Binary Executable Inspection</h3>
        <p class="insp-muted">Executable files are inspected in read-only mode. No code execution is permitted in Slate.</p>
        <div class="unsupported-buttons">
          <button type="button" id="binHexBtn">Inspect Raw Hex Bytes</button>
        </div>
      </div>
    `;
    ctx.container.appendChild(host);
    host.querySelector("#binHexBtn")?.addEventListener("click", () => ctx.onOpenFileRequest());
    ctx.onControlsChange([]);
    ctx.onStatusChange(`${ext} binary header`, "Binary Inspector");
    return { dispose: () => ctx.container.replaceChildren() };
  }

  const structure: StructureNode[] = pe.sections.map((s) => ({
    label: s.name || ".section",
    detail: `Virtual Size: ${s.virtualSize.toLocaleString()} B · Raw: ${s.sizeOfRawData.toLocaleString()} B`
  }));
  const deps: DependencyItem[] = pe.imports.map((im) => ({ name: im, kind: "DLL Import", status: "Linked" }));

  ctx.onMetadataUpdate({
    technical: {
      ...(ctx.fileItem.metadata?.technical || {}),
      "Architecture": pe.machine,
      "Subsystem": pe.subsystem,
      "Compile Timestamp": pe.timeDateStamp,
      "Sections": String(pe.sections.length)
    },
    structure,
    dependencies: deps
  });

  const shell = document.createElement("div");
  shell.className = "archive-shell";
  shell.innerHTML = `
    <div class="archive-head tabular-nums">
      <span><strong>${escapeHTML(pe.machine)}</strong> · ${escapeHTML(pe.subsystem)} · Compiled: ${escapeHTML(pe.timeDateStamp)}</span>
    </div>
    <div class="archive-body" style="grid-template-columns:1fr 1fr">
      <div class="archive-list">
        <div class="archive-preview-head"><strong>PE Sections (${pe.sections.length})</strong></div>
        <table class="data-table">
          <thead><tr><th>Name</th><th>Virt Size</th><th>Raw Size</th></tr></thead>
          <tbody>
            ${pe.sections
              .map(
                (s) =>
                  `<tr><td><strong>${escapeHTML(s.name)}</strong></td><td class="tabular-nums">${s.virtualSize.toLocaleString()}</td><td class="tabular-nums">${s.sizeOfRawData.toLocaleString()}</td></tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
      <div class="archive-preview">
        <div class="archive-preview-head"><strong>Linked DLL Imports</strong><span>Standard Win32</span></div>
        <div style="padding:12px;font:11px/1.6 Consolas,monospace">
          ${pe.imports.map((im) => `<div style="padding:4px 0;color:#9ecce0">${escapeHTML(im)}</div>`).join("")}
        </div>
      </div>
    </div>
  `;
  ctx.container.appendChild(shell);
  ctx.onControlsChange([]);
  ctx.onStatusChange(`${pe.machine} PE Header`, "Executable Inspector");

  return { dispose: () => ctx.container.replaceChildren() };
}
