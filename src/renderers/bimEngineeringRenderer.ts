import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { RendererInstance, RendererMountContext, StructureNode, UnitSystem } from "../core/types";
import { distance3D, formatLength } from "../services/measurementService";
import { escapeHTML } from "../services/securityService";

interface StepEntity {
  id: string;
  type: string;
  args: string;
}

interface ParsedStepFile {
  schema: string;
  description: string;
  author: string;
  entities: StepEntity[];
  classCounts: Record<string, number>;
  points3D: number[];
  detectedUnit: string;
  detectedCrs: string;
}

function parseStepSpf(text: string): ParsedStepFile {
  const schemaMatch = text.match(/FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/i);
  const descMatch = text.match(/FILE_DESCRIPTION\s*\(\s*\(\s*'([^']*)'/i);
  const nameMatch = text.match(/FILE_NAME\s*\(\s*'([^']*)'/i);

  const entities: StepEntity[] = [];
  const classCounts: Record<string, number> = {};
  const points3D: number[] = [];
  let detectedUnit = "Unspecified";
  let detectedCrs = "Local Cartesian";

  const entityRegex = /#(\d+)\s*=\s*([A-Z0-9_]+)\s*\(([^;]*)\)\s*;/gi;
  let m: RegExpExecArray | null;
  while ((m = entityRegex.exec(text)) !== null && entities.length < 120_000) {
    const id = `#${m[1]}`;
    const type = m[2].toUpperCase();
    const args = m[3].trim();
    classCounts[type] = (classCounts[type] || 0) + 1;

    if (entities.length < 3000) {
      entities.push({ id, type, args });
    }

    if (type === "IFCSIUNIT" && /LENGTHUNIT/i.test(args)) {
      if (/MILLI/i.test(args)) detectedUnit = "Millimetres (mm)";
      else if (/METRE/i.test(args)) detectedUnit = "Metres (m)";
    } else if (type === "SI_UNIT" && /METRE/i.test(args)) {
      detectedUnit = /MILLI/i.test(args) ? "Millimetres (mm)" : "Metres (m)";
    } else if (type === "IFCPROJECTEDCRS" || type === "IFCMAPCONVERSION") {
      const crsStr = args.match(/'([^']+)'/);
      detectedCrs = crsStr?.[1] || type;
    }

    if ((type === "IFCCARTESIANPOINT" || type === "CARTESIAN_POINT") && points3D.length < 180_000) {
      const coordsMatch = args.match(/\(\s*([-+0-9.Ee]+)\s*,\s*([-+0-9.Ee]+)(?:\s*,\s*([-+0-9.Ee]+))?\s*\)/);
      if (coordsMatch) {
        const x = Number(coordsMatch[1]);
        const y = Number(coordsMatch[2]);
        const z = coordsMatch[3] !== undefined ? Number(coordsMatch[3]) : 0;
        if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
          points3D.push(x, y, z);
        }
      }
    }
  }

  return {
    schema: schemaMatch?.[1] || "ISO-10303-21",
    description: descMatch?.[1] || "—",
    author: nameMatch?.[1] || "—",
    entities,
    classCounts,
    points3D,
    detectedUnit,
    detectedCrs
  };
}

function parseIgesSummary(text: string): {
  startNotes: string;
  entityCounts: Record<string, number>;
  points3D: number[];
} {
  const lines = text.split(/\r?\n/);
  const startLines: string[] = [];
  const entityCounts: Record<string, number> = {};
  const points3D: number[] = [];

  for (const line of lines) {
    if (line.length < 73) continue;
    const sec = line[72];
    const body = line.slice(0, 72).trim();
    if (sec === "S") startLines.push(body);
    else if (sec === "D") {
      const typeCode = line.slice(0, 8).trim();
      if (typeCode) {
        const key = `IGES Type ${typeCode}`;
        entityCounts[key] = (entityCounts[key] || 0) + 1;
      }
    } else if (sec === "P" && points3D.length < 90_000) {
      if (body.startsWith("116,")) {
        const parts = body.split(",");
        const x = Number(parts[1]);
        const y = Number(parts[2]);
        const z = Number(parts[3]);
        if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
          points3D.push(x, y, z);
        }
      }
    }
  }

  return {
    startNotes: startLines.join(" ").trim() || "IGES 80-Column CAD Exchange",
    entityCounts,
    points3D
  };
}

function extractUtf16Strings(bytes: Uint8Array): string[] {
  const found: string[] = [];
  let cur = "";
  const limit = Math.min(bytes.length, 2 * 1024 * 1024);
  for (let i = 0; i + 1 < limit; i += 2) {
    const ch = bytes[i] | (bytes[i + 1] << 8);
    if (ch >= 32 && ch <= 126) {
      cur += String.fromCharCode(ch);
    } else {
      if (cur.length >= 6) found.push(cur);
      cur = "";
    }
  }
  if (cur.length >= 6) found.push(cur);
  return found.slice(0, 40);
}

export async function mountBimEngineeringRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  const ext = ctx.fileItem.ext.toUpperCase();
  const bytes = await ctx.getBytes();
  if (ctx.signal.aborted) return { dispose: () => {} };

  if (["RVT", "RFA", "NWD", "NWC"].includes(ext)) {
    const isOle = bytes.length >= 8 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
    const strings = extractUtf16Strings(bytes).filter((s) => /Revit|Autodesk|Version|Build|Format|Project/i.test(s));
    ctx.onMetadataUpdate({
      technical: {
        ...(ctx.fileItem.metadata?.technical || {}),
        "BIM Format": ext,
        "Container Type": isOle ? "OLE2 Compound Binary" : "Autodesk Binary Stream",
        "Detected Strings": strings.slice(0, 3).join(" | ") || "Binary header only"
      }
    });

    const host = document.createElement("div");
    host.className = "design-inspector-stage";
    host.innerHTML = `
      <div class="design-card">
        <div class="design-badge">${escapeHTML(ext)} · ${isOle ? "OLE2 Compound BIM Container" : "Binary BIM Stream"}</div>
        <h3>Proprietary BIM Package Inspected</h3>
        <div style="width:100%;text-align:left">
          ${
            strings.length
              ? strings
                  .slice(0, 8)
                  .map((s) => `<div class="data-row"><span>Metadata String</span><strong>${escapeHTML(s)}</strong></div>`)
                  .join("")
              : `<div class="insp-muted">No plain UTF-16 BasicFileInfo strings found in the first 2 MB.</div>`
          }
        </div>
        <p class="insp-muted">Export to open <strong>.IFC</strong> or <strong>.GLB</strong> (or link IfcOpenShell in Settings → External Apps) for full 3D BIM inspection in Slate.</p>
      </div>
    `;
    ctx.container.appendChild(host);
    ctx.onControlsChange([]);
    ctx.onStatusChange(`${ext} container inspected`, "BIM Container Inspector");
    return { dispose: () => ctx.container.replaceChildren() };
  }

  const text = new TextDecoder().decode(bytes);
  let schemaName = ext;
  let entities: StepEntity[] = [];
  let classCounts: Record<string, number> = {};
  let points3D: number[] = [];
  let infoBanner = "";
  let detectedUnit = "Unspecified";
  let detectedCrs = "Local Cartesian";

  if (ext === "IGES" || ext === "IGS") {
    const iges = parseIgesSummary(text);
    schemaName = "IGES (ANSI Y14.26M)";
    classCounts = iges.entityCounts;
    points3D = iges.points3D;
    infoBanner = iges.startNotes;
  } else {
    const parsed = parseStepSpf(text);
    schemaName = parsed.schema;
    entities = parsed.entities;
    classCounts = parsed.classCounts;
    points3D = parsed.points3D;
    detectedUnit = parsed.detectedUnit;
    detectedCrs = parsed.detectedCrs;
    infoBanner = `${parsed.schema} · ${parsed.description} · ${parsed.author}`;
  }

  const topClasses = Object.entries(classCounts).sort((a, b) => b[1] - a[1]);
  const totalEntities = topClasses.reduce((s, [, c]) => s + c, 0);

  const structure: StructureNode[] = topClasses.slice(0, 40).map(([cls, cnt]) => ({
    label: cls,
    detail: `${cnt.toLocaleString()} entities`
  }));

  ctx.onMetadataUpdate({
    technical: {
      ...(ctx.fileItem.metadata?.technical || {}),
      "Schema": schemaName,
      "Detected Units": detectedUnit,
      "CRS": detectedCrs,
      "Total Entities": totalEntities.toLocaleString(),
      "Unique Classes": String(topClasses.length),
      "3D Cartesian Points": (points3D.length / 3).toLocaleString()
    },
    structure
  });

  const shell = document.createElement("div");
  shell.className = "archive-shell";
  shell.innerHTML = `
    <div class="archive-head tabular-nums">
      <span><strong>${escapeHTML(schemaName)}</strong> · Units: ${escapeHTML(detectedUnit)} · CRS: ${escapeHTML(detectedCrs)} · ${(points3D.length / 3).toLocaleString()} vertices</span>
    </div>
    <div id="bimContentWrap" style="flex:1;min-height:0;display:flex;position:relative"></div>
  `;
  ctx.container.appendChild(shell);

  const contentWrap = shell.querySelector<HTMLElement>("#bimContentWrap")!;
  let viewMode: "schema" | "spatial" = "schema";
  let searchFilter = "";
  let showBbox = false;
  let measureMode = false;
  let unit: UnitSystem = ctx.measurementUnit || (detectedUnit.includes("Milli") ? "mm" : "m");
  const unitScale = ctx.measurementScale || 1;

  let cleanupThree: (() => void) | null = null;
  let threeResize: (() => void) | null = null;
  let threeSnapshot: (() => Promise<Blob | null>) | null = null;
  let toggleBboxFn: (() => void) | null = null;
  let clearMeasureFn: (() => void) | null = null;

  function renderSchemaMode() {
    if (cleanupThree) {
      cleanupThree();
      cleanupThree = null;
      threeResize = null;
      threeSnapshot = null;
      toggleBboxFn = null;
      clearMeasureFn = null;
    }

    const q = searchFilter.trim().toLowerCase();
    const filteredClasses = topClasses.filter(([k]) => !q || k.toLowerCase().includes(q));
    const filteredEntities = entities.filter((e) => !q || e.type.toLowerCase().includes(q) || e.args.toLowerCase().includes(q)).slice(0, 400);

    contentWrap.innerHTML = `
      <div class="archive-body" style="width:100%">
        <div class="archive-list">
          <table class="data-table">
            <thead><tr><th>Entity Class</th><th>Count</th></tr></thead>
            <tbody>
              ${filteredClasses
                .slice(0, 200)
                .map(([cls, cnt]) => `<tr><td>${escapeHTML(cls)}</td><td class="tabular-nums">${cnt.toLocaleString()}</td></tr>`)
                .join("")}
            </tbody>
          </table>
        </div>
        <div class="archive-preview">
          <div class="archive-preview-head"><strong>Entity Instances</strong><span>${escapeHTML(infoBanner.slice(0, 48))}</span></div>
          <div style="overflow:auto;padding:10px 12px;font:11px/1.6 var(--font-mono)">
            ${
              filteredEntities.length
                ? filteredEntities
                    .map(
                      (e) =>
                        `<div style="border-bottom:1px solid rgba(255,255,255,0.06);padding:4px 0"><strong style="color:#7dd3fc">${escapeHTML(
                          e.id
                        )} ${escapeHTML(e.type)}</strong> <span style="color:#94a3b8">${escapeHTML(e.args.slice(0, 120))}</span></div>`
                    )
                    .join("")
                : `<div class="insp-muted">No matching entities.</div>`
            }
          </div>
        </div>
      </div>
    `;
  }

  function renderSpatialMode() {
    if (points3D.length < 3) {
      contentWrap.innerHTML = `<div class="insp-empty" style="margin:auto">No 3D Cartesian vertex coordinates found in this file.</div>`;
      return;
    }

    contentWrap.replaceChildren();
    const mount = document.createElement("div");
    mount.className = "three-mount";
    contentWrap.appendChild(mount);

    const hud = document.createElement("div");
    hud.className = "measure-hud";
    hud.style.top = "14px";
    hud.style.left = "14px";
    hud.hidden = !measureMode && !showBbox;
    contentWrap.appendChild(hud);

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0d121a);

    const count = points3D.length / 3;
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < count; i++) {
      const x = points3D[i * 3];
      const y = points3D[i * 3 + 1];
      const z = points3D[i * 3 + 2];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }
    const span = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1);
    const scale = 6 / span;
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;

    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (points3D[i * 3] - cx) * scale;
      pos[i * 3 + 1] = (points3D[i * 3 + 2] - minZ) * scale;
      pos[i * 3 + 2] = -(points3D[i * 3 + 1] - cy) * scale;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geom.computeBoundingBox();
    const mat = new THREE.PointsMaterial({ color: 0x38bdf8, size: 4, sizeAttenuation: false });
    const ptsObj = new THREE.Points(geom, mat);
    scene.add(ptsObj);
    scene.add(new THREE.GridHelper(12, 24, 0x334155, 0x1e293b));

    const bbox = geom.boundingBox ? new THREE.Box3Helper(geom.boundingBox, 0xfbbf24) : null;
    if (bbox) {
      bbox.visible = showBbox;
      scene.add(bbox);
    }

    const measGroup = new THREE.Group();
    scene.add(measGroup);
    const mGeo = new THREE.SphereGeometry(0.08, 12, 12);
    const mMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
    const lMat = new THREE.LineBasicMaterial({ color: 0xfbbf24 });
    let picked: Array<{ world: THREE.Vector3; raw: { x: number; y: number; z: number } }> = [];

    const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 200);
    camera.position.set(6, 5, 6);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;

    let disposed = false;
    let rafId = 0;
    const paint = () => {
      if (disposed) return;
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        if (disposed) return;
        controls.update();
        renderer.render(scene, camera);
      });
    };
    controls.addEventListener("change", paint);

    const raycaster = new THREE.Raycaster();
    raycaster.params.Points = { threshold: 0.18 };
    let downX = 0;
    let downY = 0;
    const onDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };
    const onUp = (e: PointerEvent) => {
      if (!measureMode || Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;
      const r = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObject(ptsObj, false);
      if (!hits.length || hits[0].index === undefined) return;
      const idx = hits[0].index;
      const raw = { x: points3D[idx * 3], y: points3D[idx * 3 + 1], z: points3D[idx * 3 + 2] };
      if (picked.length >= 2) {
        picked = [];
        while (measGroup.children.length) measGroup.remove(measGroup.children[0]);
      }
      picked.push({ world: hits[0].point.clone(), raw });
      const dot = new THREE.Mesh(mGeo, mMat);
      dot.position.copy(hits[0].point);
      measGroup.add(dot);
      hud.hidden = false;
      if (picked.length === 1) {
        hud.innerHTML = `<strong>BIM Vertex #${idx}:</strong> (${raw.x.toFixed(2)}, ${raw.y.toFixed(2)}, ${raw.z.toFixed(2)}). Click 2nd vertex…`;
      } else {
        measGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([picked[0].world, picked[1].world]), lMat));
        const d = distance3D(picked[0].raw, picked[1].raw);
        hud.innerHTML = `<strong>BIM Vertex Distance:</strong> ${formatLength(d, unit, unitScale)}`;
      }
      paint();
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);

    toggleBboxFn = () => {
      if (bbox) bbox.visible = showBbox;
      if (showBbox) {
        hud.hidden = false;
        hud.innerHTML = `<strong>BIM Spatial Bounds:</strong> ${formatLength(maxX - minX, unit, unitScale)} × ${formatLength(
          maxY - minY,
          unit,
          unitScale
        )} × ${formatLength(maxZ - minZ, unit, unitScale)}`;
      } else if (!measureMode) {
        hud.hidden = true;
      }
      paint();
    };
    clearMeasureFn = () => {
      picked = [];
      while (measGroup.children.length) measGroup.remove(measGroup.children[0]);
      if (measureMode) {
        hud.hidden = false;
        hud.innerHTML = "<strong>BIM Measure:</strong> Click 2 Cartesian vertices to measure distance.";
      } else if (!showBbox) {
        hud.hidden = true;
      }
      paint();
    };

    const syncSize = () => {
      const r = mount.getBoundingClientRect();
      const w = Math.max(100, Math.round(r.width));
      const h = Math.max(100, Math.round(r.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      paint();
    };
    const ro = new ResizeObserver(syncSize);
    ro.observe(mount);
    syncSize();

    threeResize = syncSize;
    threeSnapshot = async () => {
      renderer.render(scene, camera);
      return new Promise<Blob | null>((res) => renderer.domElement.toBlob(res, "image/png"));
    };
    cleanupThree = () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      ro.disconnect();
      controls.dispose();
      mGeo.dispose();
      mMat.dispose();
      lMat.dispose();
      if (bbox) bbox.dispose();
      geom.dispose();
      mat.dispose();
      renderer.dispose();
    };
  }

  function pushControls() {
    ctx.onControlsChange([
      { id: "bim-schema", kind: "toggle", label: "Entity & Schema", active: viewMode === "schema" },
      ...(points3D.length >= 3
        ? [
            { id: "bim-spatial", kind: "toggle" as const, label: "3D Vertex Cloud", active: viewMode === "spatial" },
            ...(viewMode === "spatial"
              ? [
                  { id: "bim-measure", kind: "toggle" as const, label: "Measure Distance", active: measureMode },
                  { id: "bim-bbox", kind: "toggle" as const, label: "Bounds", active: showBbox },
                  {
                    id: "bim-unit",
                    kind: "select" as const,
                    label: "Units",
                    value: unit,
                    options: [
                      { value: "mm", label: "Units: mm" },
                      { value: "m", label: "Units: m" },
                      { value: "ft", label: "Units: ft" }
                    ]
                  }
                ]
              : [])
          ]
        : []),
      { id: "bim-search", kind: "search", label: "Filter", value: searchFilter, placeholder: "Filter IFC/STEP classes…" }
    ]);
  }

  renderSchemaMode();
  pushControls();
  ctx.onStatusChange(`${totalEntities.toLocaleString()} entities · ${detectedUnit}`, `${ext} BIM / Engineering Inspector`);

  return {
    resize: () => threeResize?.(),
    onControlAction: (id, value) => {
      if (id === "bim-schema") {
        viewMode = "schema";
        renderSchemaMode();
        pushControls();
      } else if (id === "bim-spatial") {
        viewMode = "spatial";
        renderSpatialMode();
        pushControls();
      } else if (id === "bim-measure") {
        measureMode = !measureMode;
        clearMeasureFn?.();
        pushControls();
      } else if (id === "bim-bbox") {
        showBbox = !showBbox;
        toggleBboxFn?.();
        pushControls();
      } else if (id === "bim-unit" && typeof value === "string") {
        unit = value as UnitSystem;
        clearMeasureFn?.();
        pushControls();
      } else if (id === "bim-search" && typeof value === "string") {
        searchFilter = value;
        if (viewMode === "schema") renderSchemaMode();
      }
    },
    captureScreenshot: async () => (threeSnapshot ? threeSnapshot() : null),
    dispose: () => {
      cleanupThree?.();
      ctx.container.replaceChildren();
    }
  };
}
