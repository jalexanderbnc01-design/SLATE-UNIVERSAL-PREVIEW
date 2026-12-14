import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { RendererInstance, RendererMountContext, StructureNode, UnitSystem } from "../core/types";
import { distance3D, formatLength } from "../services/measurementService";
import { escapeHTML } from "../services/securityService";

const ACI_COLORS: Record<number, number> = {
  1: 0xff4d4d,
  2: 0xf4e04d,
  3: 0x6cd97a,
  4: 0x62d9e6,
  5: 0x6b9eff,
  6: 0xe27be8,
  7: 0xe6e8ec,
  8: 0x8e959e,
  9: 0xc2c8d1,
  30: 0x38bdf8
};

function aciToHex(aci: number): number {
  return ACI_COLORS[Math.abs(aci)] ?? 0xd8dee6;
}

interface DxfSegment {
  layer: string;
  color: number;
  x1: number;
  y1: number;
  z1: number;
  x2: number;
  y2: number;
  z2: number;
}

interface ParsedDxf {
  layers: Map<string, number>;
  segments: DxfSegment[];
  entityCounts: Record<string, number>;
  textNotes: Array<{ layer: string; text: string; x: number; y: number }>;
  bounds: { minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number };
}

function parseDxfAscii(src: string): ParsedDxf {
  const lines = src.split(/\r?\n/);
  const layers = new Map<string, number>();
  const segments: DxfSegment[] = [];
  const entityCounts: Record<string, number> = {};
  const textNotes: Array<{ layer: string; text: string; x: number; y: number }> = [];

  let section = "";
  let inEntities = false;
  let inLayerTable = false;

  let curLayerName = "0";
  let curLayerColor = 7;

  let entType = "";
  let entLayer = "0";
  let entColor = 0;
  let x1 = 0;
  let y1 = 0;
  let z1 = 0;
  let x2 = 0;
  let y2 = 0;
  let z2 = 0;
  let radius = 0;
  let startAngle = 0;
  let endAngle = 360;
  let polyClosed = false;
  let textVal = "";
  let lwPoints: Array<{ x: number; y: number }> = [];
  let polyVerts: Array<{ x: number; y: number; z: number }> = [];
  let inPolyline = false;
  let polyLayer = "0";
  let polyColor = 0;

  const pushSeg = (layer: string, colorIdx: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
    const resolvedColor = colorIdx > 0 ? colorIdx : layers.get(layer) ?? 7;
    segments.push({ layer, color: aciToHex(resolvedColor), x1: ax, y1: ay, z1: az, x2: bx, y2: by, z2: bz });
  };

  const flushEntity = () => {
    if (!entType) return;
    entityCounts[entType] = (entityCounts[entType] || 0) + 1;

    if (entType === "LINE") {
      pushSeg(entLayer, entColor, x1, y1, z1, x2, y2, z2);
    } else if (entType === "LWPOLYLINE" && lwPoints.length >= 2) {
      for (let i = 0; i < lwPoints.length - 1; i++) {
        pushSeg(entLayer, entColor, lwPoints[i].x, lwPoints[i].y, z1, lwPoints[i + 1].x, lwPoints[i + 1].y, z1);
      }
      if (polyClosed && lwPoints.length > 2) {
        const last = lwPoints[lwPoints.length - 1];
        pushSeg(entLayer, entColor, last.x, last.y, z1, lwPoints[0].x, lwPoints[0].y, z1);
      }
    } else if ((entType === "CIRCLE" || entType === "ARC") && radius > 0) {
      const a0 = entType === "CIRCLE" ? 0 : (startAngle * Math.PI) / 180;
      let a1 = entType === "CIRCLE" ? Math.PI * 2 : (endAngle * Math.PI) / 180;
      if (a1 <= a0) a1 += Math.PI * 2;
      const steps = entType === "CIRCLE" ? 36 : Math.max(8, Math.round(((a1 - a0) / (Math.PI * 2)) * 36));
      for (let i = 0; i < steps; i++) {
        const t0 = a0 + ((a1 - a0) * i) / steps;
        const t1 = a0 + ((a1 - a0) * (i + 1)) / steps;
        pushSeg(
          entLayer,
          entColor,
          x1 + Math.cos(t0) * radius,
          y1 + Math.sin(t0) * radius,
          z1,
          x1 + Math.cos(t1) * radius,
          y1 + Math.sin(t1) * radius,
          z1
        );
      }
    } else if ((entType === "TEXT" || entType === "MTEXT") && textVal) {
      textNotes.push({ layer: entLayer, text: textVal, x: x1, y: y1 });
    }

    entType = "";
    entLayer = "0";
    entColor = 0;
    x1 = y1 = z1 = x2 = y2 = z2 = radius = 0;
    startAngle = 0;
    endAngle = 360;
    polyClosed = false;
    textVal = "";
    lwPoints = [];
  };

  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number.parseInt(lines[i].trim(), 10);
    const val = lines[i + 1].trim();
    if (Number.isNaN(code)) continue;

    if (code === 0 && val === "SECTION") {
      section = "";
      continue;
    }
    if (code === 2 && !section) {
      section = val.toUpperCase();
      inEntities = section === "ENTITIES";
      continue;
    }
    if (code === 0 && val === "ENDSEC") {
      flushEntity();
      inEntities = false;
      inLayerTable = false;
      section = "";
      continue;
    }

    if (section === "TABLES") {
      if (code === 0 && val === "TABLE") {
        curLayerName = "0";
        continue;
      }
      if (code === 2 && val === "LAYER") {
        inLayerTable = true;
        continue;
      }
      if (code === 0 && val === "ENDTAB") {
        inLayerTable = false;
        continue;
      }
      if (inLayerTable) {
        if (code === 2) curLayerName = val;
        else if (code === 62) {
          curLayerColor = Number.parseInt(val, 10) || 7;
          layers.set(curLayerName, Math.abs(curLayerColor));
        }
      }
      continue;
    }

    if (!inEntities) continue;

    if (code === 0) {
      if (inPolyline && val === "SEQEND") {
        for (let k = 0; k < polyVerts.length - 1; k++) {
          pushSeg(polyLayer, polyColor, polyVerts[k].x, polyVerts[k].y, polyVerts[k].z, polyVerts[k + 1].x, polyVerts[k + 1].y, polyVerts[k + 1].z);
        }
        inPolyline = false;
        polyVerts = [];
        entType = "";
        continue;
      }
      if (inPolyline && val === "VERTEX") {
        flushEntity();
        entType = "VERTEX";
        continue;
      }
      if (entType === "VERTEX" && inPolyline) {
        polyVerts.push({ x: x1, y: y1, z: z1 });
      }
      flushEntity();
      if (val === "POLYLINE") {
        inPolyline = true;
        polyLayer = "0";
        polyColor = 0;
        polyVerts = [];
        entityCounts["POLYLINE"] = (entityCounts["POLYLINE"] || 0) + 1;
      } else {
        entType = val.toUpperCase();
      }
      continue;
    }

    if (code === 8) {
      entLayer = val;
      if (inPolyline && entType === "") polyLayer = val;
      if (!layers.has(val)) layers.set(val, 7);
    } else if (code === 62) {
      entColor = Number.parseInt(val, 10) || 0;
      if (inPolyline && entType === "") polyColor = entColor;
    } else if (code === 10) {
      const n = Number.parseFloat(val) || 0;
      if (entType === "LWPOLYLINE") lwPoints.push({ x: n, y: 0 });
      else x1 = n;
    } else if (code === 20) {
      const n = Number.parseFloat(val) || 0;
      if (entType === "LWPOLYLINE" && lwPoints.length) lwPoints[lwPoints.length - 1].y = n;
      else y1 = n;
    } else if (code === 30) z1 = Number.parseFloat(val) || 0;
    else if (code === 11) x2 = Number.parseFloat(val) || 0;
    else if (code === 21) y2 = Number.parseFloat(val) || 0;
    else if (code === 31) z2 = Number.parseFloat(val) || 0;
    else if (code === 40) radius = Number.parseFloat(val) || 0;
    else if (code === 50) startAngle = Number.parseFloat(val) || 0;
    else if (code === 51) endAngle = Number.parseFloat(val) || 360;
    else if (code === 70) polyClosed = ((Number.parseInt(val, 10) || 0) & 1) === 1;
    else if (code === 1 && (entType === "TEXT" || entType === "MTEXT")) textVal = val;
  }
  flushEntity();

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const s of segments) {
    minX = Math.min(minX, s.x1, s.x2);
    minY = Math.min(minY, s.y1, s.y2);
    minZ = Math.min(minZ, s.z1, s.z2);
    maxX = Math.max(maxX, s.x1, s.x2);
    maxY = Math.max(maxY, s.y1, s.y2);
    maxZ = Math.max(maxZ, s.z1, s.z2);
  }
  if (!Number.isFinite(minX)) {
    minX = minY = minZ = -5;
    maxX = maxY = maxZ = 5;
  }

  return { layers, segments, entityCounts, textNotes, bounds: { minX, minY, minZ, maxX, maxY, maxZ } };
}

function decodeDwgVersion(bytes: Uint8Array): { version: string; detail: string } {
  const magic = new TextDecoder("ascii").decode(bytes.slice(0, 6));
  const map: Record<string, string> = {
    AC1012: "AutoCAD R13",
    AC1014: "AutoCAD R14",
    AC1015: "AutoCAD 2000/2000i/2002",
    AC1018: "AutoCAD 2004/2005/2006",
    AC1021: "AutoCAD 2007/2008/2009",
    AC1024: "AutoCAD 2010/2011/2012",
    AC1027: "AutoCAD 2013–2017",
    AC1032: "AutoCAD 2018–2025"
  };
  return {
    version: magic || "Unknown",
    detail: map[magic] || "Binary CAD container"
  };
}

export async function mountCadRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  const ext = ctx.fileItem.ext.toUpperCase();
  const bytes = await ctx.getBytes();
  if (ctx.signal.aborted) return { dispose: () => {} };

  const headText = new TextDecoder("ascii").decode(bytes.slice(0, 64));
  const isAsciiDxf = ext === "DXF" && !headText.startsWith("AutoCAD Binary DXF");

  if (!isAsciiDxf) {
    const dwgInfo = ext === "DWG" ? decodeDwgVersion(bytes) : { version: ext, detail: "Proprietary binary CAD format" };
    ctx.onMetadataUpdate({
      technical: {
        ...(ctx.fileItem.metadata?.technical || {}),
        "CAD Format": ext,
        "Container Version": `${dwgInfo.version} (${dwgInfo.detail})`,
        "Conversion Path": "Convert to ASCII DXF or glTF via FreeCAD / ODA File Converter"
      }
    });

    const host = document.createElement("div");
    host.className = "design-inspector-stage";
    host.innerHTML = `
      <div class="design-card">
        <div class="design-badge">${escapeHTML(ext)} · ${escapeHTML(dwgInfo.version)} (${escapeHTML(dwgInfo.detail)})</div>
        <h3>Binary CAD Vector Geometry Requires External Conversion</h3>
        <p class="insp-muted">Proprietary ${escapeHTML(ext)} binary streams cannot be accurately decoded natively in browser JS without risking missing blocks/XREFs. Export to ASCII <strong>.DXF</strong> or <strong>.GLB</strong> (or connect FreeCAD in Settings → External Apps) for full vector inspection.</p>
        <div class="unsupported-buttons">
          <button type="button" id="cadOpenHexBtn">Inspect Raw Hex Bytes</button>
          <button type="button" id="cadOpenExtBtn">Download / Open Externally</button>
        </div>
      </div>
    `;
    ctx.container.appendChild(host);
    host.querySelector("#cadOpenHexBtn")?.addEventListener("click", () => {
      ctx.onToast("Use Details -> Inspect raw Hex bytes to view raw binary offsets.");
    });
    host.querySelector("#cadOpenExtBtn")?.addEventListener("click", () => ctx.onOpenExternalRequest());
    ctx.onControlsChange([]);
    ctx.onStatusChange(`${dwgInfo.version} metadata`, "CAD Container Inspector");
    return { dispose: () => ctx.container.replaceChildren() };
  }

  const text = new TextDecoder().decode(bytes);
  const parsed = parseDxfAscii(text);

  const structure: StructureNode[] = Array.from(parsed.layers.entries())
    .slice(0, 50)
    .map(([layer, color]) => ({ label: `Layer: ${layer}`, detail: `ACI #${color}` }));
  if (parsed.textNotes.length) {
    structure.push({
      label: `Annotations (${parsed.textNotes.length})`,
      children: parsed.textNotes.slice(0, 20).map((t) => ({ label: t.text, detail: t.layer }))
    });
  }

  const rawWidth = parsed.bounds.maxX - parsed.bounds.minX;
  const rawHeight = parsed.bounds.maxY - parsed.bounds.minY;
  let unit: UnitSystem = ctx.measurementUnit || "mm";
  const unitScale = ctx.measurementScale || 1;

  ctx.onMetadataUpdate({
    technical: {
      ...(ctx.fileItem.metadata?.technical || {}),
      "Layers": String(parsed.layers.size),
      "Vector Segments": parsed.segments.length.toLocaleString(),
      "Entities": Object.entries(parsed.entityCounts)
        .map(([k, v]) => `${k}: ${v}`)
        .join(", ") || "None",
      "Drawing Bounds": `${formatLength(rawWidth, unit, unitScale)} × ${formatLength(rawHeight, unit, unitScale)}`
    },
    structure
  });

  const mount = document.createElement("div");
  mount.className = "three-mount";
  ctx.container.appendChild(mount);

  const tag = document.createElement("div");
  tag.className = "model-tag";
  tag.innerHTML = `<b>CAD</b> / ${escapeHTML(ctx.fileItem.name)} · ${parsed.segments.length.toLocaleString()} segments · ${parsed.layers.size} layers`;
  ctx.stageEl.appendChild(tag);

  const hud = document.createElement("div");
  hud.className = "measure-hud";
  hud.hidden = true;
  ctx.stageEl.appendChild(hud);

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  mount.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  let darkBg = true;
  scene.background = new THREE.Color(0x0d121a);

  const cx = (parsed.bounds.minX + parsed.bounds.maxX) / 2;
  const cy = (parsed.bounds.minY + parsed.bounds.maxY) / 2;
  const cz = (parsed.bounds.minZ + parsed.bounds.maxZ) / 2;
  const span = Math.max(rawWidth, rawHeight, parsed.bounds.maxZ - parsed.bounds.minZ, 1);
  const scale = 8 / span;

  const gridHelper = new THREE.GridHelper(12, 24, 0x334155, 0x1e293b);
  gridHelper.rotation.x = Math.PI / 2;
  scene.add(gridHelper);

  let lineObj: THREE.LineSegments | null = null;
  let bboxHelper: THREE.Box3Helper | null = null;
  let showBbox = false;
  let selectedLayer = "__ALL__";
  let cadTool: "orbit" | "distance" | "coords" = "orbit";

  function buildGeometry() {
    if (lineObj) {
      scene.remove(lineObj);
      lineObj.geometry.dispose();
      (lineObj.material as THREE.Material).dispose();
    }
    if (bboxHelper) {
      scene.remove(bboxHelper);
      bboxHelper.dispose();
    }
    const segs =
      selectedLayer === "__ALL__" ? parsed.segments : parsed.segments.filter((s) => s.layer === selectedLayer);
    const pos = new Float32Array(segs.length * 6);
    const col = new Float32Array(segs.length * 6);
    const tmpColor = new THREE.Color();

    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const o = i * 6;
      pos[o] = (s.x1 - cx) * scale;
      pos[o + 1] = (s.y1 - cy) * scale;
      pos[o + 2] = (s.z1 - cz) * scale;
      pos[o + 3] = (s.x2 - cx) * scale;
      pos[o + 4] = (s.y2 - cy) * scale;
      pos[o + 5] = (s.z2 - cz) * scale;

      tmpColor.setHex(s.color);
      col[o] = col[o + 3] = tmpColor.r;
      col[o + 1] = col[o + 4] = tmpColor.g;
      col[o + 2] = col[o + 5] = tmpColor.b;
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geom.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geom.computeBoundingBox();
    const mat = new THREE.LineBasicMaterial({ vertexColors: true });
    lineObj = new THREE.LineSegments(geom, mat);
    scene.add(lineObj);

    if (geom.boundingBox) {
      bboxHelper = new THREE.Box3Helper(geom.boundingBox, 0x38bdf8);
      bboxHelper.visible = showBbox;
      scene.add(bboxHelper);
    }
  }
  buildGeometry();

  const camera = new THREE.OrthographicCamera(-6, 6, 6, -6, -100, 100);
  camera.position.set(0, 0, 15);
  camera.up.set(0, 1, 0);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.target.set(0, 0, 0);

  const measureGroup = new THREE.Group();
  scene.add(measureGroup);
  const markerGeo = new THREE.SphereGeometry(0.08, 12, 12);
  const markerMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const measLineMat = new THREE.LineBasicMaterial({ color: 0x38bdf8 });
  let measurePts: THREE.Vector3[] = [];

  function sceneToRaw(pt: THREE.Vector3): { x: number; y: number; z: number } {
    return { x: pt.x / scale + cx, y: pt.y / scale + cy, z: pt.z / scale + cz };
  }

  function clearMeasure() {
    measurePts = [];
    while (measureGroup.children.length) {
      const ch = measureGroup.children[0];
      measureGroup.remove(ch);
      if (ch instanceof THREE.Line) ch.geometry.dispose();
    }
  }

  let disposed = false;
  let rafId = 0;
  function paint() {
    if (disposed) return;
    cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      if (disposed) return;
      controls.update();
      renderer.render(scene, camera);
    });
  }
  controls.addEventListener("change", paint);

  const raycaster = new THREE.Raycaster();
  const xyPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  let downX = 0;
  let downY = 0;

  const getPlanePoint = (e: PointerEvent): THREE.Vector3 | null => {
    const rect = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const out = new THREE.Vector3();
    return raycaster.ray.intersectPlane(xyPlane, out);
  };

  const onPointerDown = (e: PointerEvent) => {
    downX = e.clientX;
    downY = e.clientY;
  };
  const onPointerMove = (e: PointerEvent) => {
    if (cadTool !== "coords") return;
    const hit = getPlanePoint(e);
    if (!hit) return;
    const raw = sceneToRaw(hit);
    hud.hidden = false;
    hud.innerHTML = `<strong>CAD Cursor:</strong> X ${raw.x.toFixed(3)} · Y ${raw.y.toFixed(3)} (${unit})`;
  };
  const onPointerUp = (e: PointerEvent) => {
    if (cadTool !== "distance") return;
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;
    const pt = getPlanePoint(e);
    if (!pt) return;

    if (measurePts.length >= 2) clearMeasure();
    measurePts.push(pt);
    const dot = new THREE.Mesh(markerGeo, markerMat);
    dot.position.copy(pt);
    measureGroup.add(dot);

    if (measurePts.length === 1) {
      const r = sceneToRaw(pt);
      hud.hidden = false;
      hud.innerHTML = `<strong>CAD Measure:</strong> P1 (${r.x.toFixed(2)}, ${r.y.toFixed(2)}). Click P2…`;
    } else {
      const lGeo = new THREE.BufferGeometry().setFromPoints([measurePts[0], measurePts[1]]);
      measureGroup.add(new THREE.Line(lGeo, measLineMat));
      const a = sceneToRaw(measurePts[0]);
      const b = sceneToRaw(measurePts[1]);
      const dist = distance3D(a, b);
      hud.hidden = false;
      hud.innerHTML =
        `<strong>CAD Distance:</strong> ${formatLength(dist, unit, unitScale)}<br>` +
        `ΔX: ${formatLength(Math.abs(b.x - a.x), unit, unitScale)} · ΔY: ${formatLength(Math.abs(b.y - a.y), unit, unitScale)}`;
    }
    paint();
  };

  renderer.domElement.addEventListener("pointerdown", onPointerDown);
  renderer.domElement.addEventListener("pointermove", onPointerMove);
  renderer.domElement.addEventListener("pointerup", onPointerUp);

  function syncSize() {
    const r = mount.getBoundingClientRect();
    const w = Math.max(100, Math.round(r.width));
    const h = Math.max(100, Math.round(r.height));
    const aspect = w / h;
    camera.left = -5.5 * aspect;
    camera.right = 5.5 * aspect;
    camera.top = 5.5;
    camera.bottom = -5.5;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    paint();
  }

  const ro = new ResizeObserver(syncSize);
  ro.observe(mount);
  syncSize();

  function pushControls() {
    const layerOpts = [
      { value: "__ALL__", label: `All Layers (${parsed.layers.size})` },
      ...Array.from(parsed.layers.keys()).map((l) => ({ value: l, label: l }))
    ];
    ctx.onControlsChange([
      { id: "cad-layer", kind: "select", label: "Layer", value: selectedLayer, options: layerOpts },
      {
        id: "cad-tool",
        kind: "select",
        label: "Inspect",
        value: cadTool,
        options: [
          { value: "orbit", label: "Tool: Pan/Orbit" },
          { value: "distance", label: "Measure CAD Distance" },
          { value: "coords", label: "Inspect XY Coords" }
        ]
      },
      {
        id: "cad-unit",
        kind: "select",
        label: "Units",
        value: unit,
        options: [
          { value: "mm", label: "Units: mm" },
          { value: "cm", label: "Units: cm" },
          { value: "m", label: "Units: m" },
          { value: "in", label: "Units: in" },
          { value: "ft", label: "Units: ft" }
        ]
      },
      { id: "cad-bbox", kind: "toggle", label: "Bounds", active: showBbox },
      { id: "cad-top", kind: "button", label: "Plan (XY)" },
      { id: "cad-iso", kind: "button", label: "Iso 3D" },
      { id: "cad-grid", kind: "toggle", label: "Grid", active: gridHelper.visible },
      { id: "cad-bg", kind: "toggle", label: darkBg ? "Dark Sheet" : "Paper Sheet", active: !darkBg }
    ]);
  }
  pushControls();
  ctx.onStatusChange(`${parsed.segments.length.toLocaleString()} segments · ${parsed.layers.size} layers`, "DXF CAD Viewport");

  return {
    resize: syncSize,
    setZoom: (z) => {
      camera.zoom = z;
      camera.updateProjectionMatrix();
      paint();
    },
    onControlAction: (id, value) => {
      if (id === "cad-layer" && typeof value === "string") {
        selectedLayer = value;
        buildGeometry();
        paint();
        pushControls();
      } else if (id === "cad-tool" && typeof value === "string") {
        cadTool = value as typeof cadTool;
        clearMeasure();
        if (cadTool === "orbit") hud.hidden = true;
        else if (cadTool === "distance") {
          hud.hidden = false;
          hud.innerHTML = "<strong>CAD Measure:</strong> Click 2 points on drawing plane.";
        } else {
          hud.hidden = false;
          hud.innerHTML = "<strong>CAD Cursor:</strong> Move over drawing to read XY coordinates.";
        }
        pushControls();
      } else if (id === "cad-unit" && typeof value === "string") {
        unit = value as UnitSystem;
        clearMeasure();
        pushControls();
      } else if (id === "cad-bbox") {
        showBbox = !showBbox;
        if (bboxHelper) bboxHelper.visible = showBbox;
        if (showBbox) {
          hud.hidden = false;
          hud.innerHTML = `<strong>CAD Bounds:</strong> ${formatLength(rawWidth, unit, unitScale)} × ${formatLength(rawHeight, unit, unitScale)}`;
        } else if (cadTool === "orbit") {
          hud.hidden = true;
        }
        paint();
        pushControls();
      } else if (id === "cad-top") {
        camera.position.set(0, 0, 15);
        camera.up.set(0, 1, 0);
        controls.target.set(0, 0, 0);
        controls.update();
        paint();
      } else if (id === "cad-iso") {
        camera.position.set(9, -9, 9);
        camera.up.set(0, 0, 1);
        controls.target.set(0, 0, 0);
        controls.update();
        paint();
      } else if (id === "cad-grid") {
        gridHelper.visible = !gridHelper.visible;
        paint();
        pushControls();
      } else if (id === "cad-bg") {
        darkBg = !darkBg;
        scene.background = new THREE.Color(darkBg ? 0x0d121a : 0xf4f3ef);
        paint();
        pushControls();
      }
    },
    captureScreenshot: async () => {
      renderer.render(scene, camera);
      return new Promise<Blob | null>((res) => renderer.domElement.toBlob(res, "image/png"));
    },
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      ro.disconnect();
      controls.dispose();
      clearMeasure();
      markerGeo.dispose();
      markerMat.dispose();
      measLineMat.dispose();
      if (bboxHelper) bboxHelper.dispose();
      if (lineObj) {
        lineObj.geometry.dispose();
        (lineObj.material as THREE.Material).dispose();
      }
      renderer.dispose();
      ctx.stageEl.querySelectorAll(".model-tag, .measure-hud").forEach((el) => el.remove());
      ctx.container.replaceChildren();
    }
  };
}
