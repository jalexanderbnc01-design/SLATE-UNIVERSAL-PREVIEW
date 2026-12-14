import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { RendererInstance, RendererMountContext, UnitSystem } from "../core/types";
import { distance3D, formatLength } from "../services/measurementService";
import { escapeHTML } from "../services/securityService";

interface ParsedPointCloud {
  positions: Float32Array;
  colors: Float32Array | null;
  intensities: Float32Array | null;
  pointCount: number;
  totalSourcePoints: number;
  bounds: { minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number };
  formatInfo: Record<string, string>;
}

const MAX_DISPLAY_POINTS = 250_000;

function computeBounds(positions: Float32Array, count: number) {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < count; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  if (!Number.isFinite(minX)) {
    return { minX: -1, minY: -1, minZ: -1, maxX: 1, maxY: 1, maxZ: 1 };
  }
  return { minX, minY, minZ, maxX, maxY, maxZ };
}

function parseAsciiXyz(text: string): ParsedPointCloud {
  const lines = text.split(/\r?\n/);
  const stride = Math.max(1, Math.ceil(lines.length / MAX_DISPLAY_POINTS));
  const rawPos: number[] = [];
  const rawCol: number[] = [];
  const rawInt: number[] = [];
  let hasRgb = false;
  let totalValid = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith("#") || line.startsWith("//")) continue;
    const parts = line.split(/[\s,;]+/);
    if (parts.length < 3) continue;
    const x = Number(parts[0]);
    const y = Number(parts[1]);
    const z = Number(parts[2]);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    totalValid++;
    if (totalValid % stride !== 0 && rawPos.length >= 300) continue;
    if (rawPos.length / 3 >= MAX_DISPLAY_POINTS) continue;

    rawPos.push(x, y, z);
    if (parts.length >= 6) {
      hasRgb = true;
      const r = Number(parts[3]);
      const g = Number(parts[4]);
      const b = Number(parts[5]);
      const norm = r > 1 || g > 1 || b > 1 ? 255 : 1;
      rawCol.push(Math.min(1, Math.max(0, r / norm)), Math.min(1, Math.max(0, g / norm)), Math.min(1, Math.max(0, b / norm)));
      rawInt.push(parts[6] ? Number(parts[6]) || 0.5 : 0.5);
    } else if (parts.length >= 4) {
      const inten = Number(parts[3]);
      rawInt.push(Number.isFinite(inten) ? (inten > 1 ? inten / 255 : inten) : 0.5);
    } else {
      rawInt.push(0.5);
    }
  }

  const positions = new Float32Array(rawPos);
  const count = positions.length / 3;
  return {
    positions,
    colors: hasRgb ? new Float32Array(rawCol) : null,
    intensities: rawInt.length === count ? new Float32Array(rawInt) : null,
    pointCount: count,
    totalSourcePoints: totalValid,
    bounds: computeBounds(positions, count),
    formatInfo: {
      "Cloud Format": "ASCII XYZ",
      "Total Points": totalValid.toLocaleString(),
      "Rendered Points": count.toLocaleString(),
      "Color Channels": hasRgb ? "RGB" : "Elevation / Intensity"
    }
  };
}

function parsePcd(bytes: Uint8Array): ParsedPointCloud {
  const maxHeader = Math.min(bytes.length, 8192);
  const headStr = new TextDecoder("ascii").decode(bytes.slice(0, maxHeader));
  const lines = headStr.split(/\r?\n/);
  let dataMode = "ascii";
  let fields: string[] = [];
  let sizes: number[] = [];
  let types: string[] = [];
  let totalPoints = 0;
  let headerBytes = 0;

  let offsetCursor = 0;
  for (const rawLine of lines) {
    const lineLen = rawLine.length + (headStr[offsetCursor + rawLine.length] === "\r" ? 2 : 1);
    offsetCursor += lineLen;
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const [key, ...rest] = line.split(/\s+/);
    const k = key.toUpperCase();
    if (k === "FIELDS") fields = rest.map((f) => f.toLowerCase());
    else if (k === "SIZE") sizes = rest.map((s) => Number(s) || 4);
    else if (k === "TYPE") types = rest.map((t) => t.toUpperCase());
    else if (k === "POINTS") totalPoints = Number(rest[0]) || 0;
    else if (k === "DATA") {
      dataMode = (rest[0] || "ascii").toLowerCase();
      headerBytes = offsetCursor;
      break;
    }
  }

  const xi = fields.indexOf("x");
  const yi = fields.indexOf("y");
  const zi = fields.indexOf("z");
  if (xi === -1 || yi === -1 || zi === -1) {
    throw new Error("PCD header missing x/y/z fields.");
  }

  if (dataMode === "ascii") {
    const body = new TextDecoder().decode(bytes.slice(headerBytes));
    const bodyLines = body.split(/\r?\n/);
    const stride = Math.max(1, Math.ceil((totalPoints || bodyLines.length) / MAX_DISPLAY_POINTS));
    const rgbi = fields.indexOf("rgb");
    const rawPos: number[] = [];
    const rawCol: number[] = [];
    let valid = 0;
    for (const l of bodyLines) {
      const t = l.trim();
      if (!t) continue;
      const p = t.split(/\s+/);
      const x = Number(p[xi]);
      const y = Number(p[yi]);
      const z = Number(p[zi]);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      valid++;
      if (valid % stride !== 0 && rawPos.length >= 300) continue;
      if (rawPos.length / 3 >= MAX_DISPLAY_POINTS) break;
      rawPos.push(x, y, z);
      if (rgbi !== -1 && p[rgbi] !== undefined) {
        const packed = Number(p[rgbi]) >>> 0;
        rawCol.push(((packed >> 16) & 255) / 255, ((packed >> 8) & 255) / 255, (packed & 255) / 255);
      }
    }
    const positions = new Float32Array(rawPos);
    const count = positions.length / 3;
    return {
      positions,
      colors: rgbi !== -1 && rawCol.length === count * 3 ? new Float32Array(rawCol) : null,
      intensities: null,
      pointCount: count,
      totalSourcePoints: valid,
      bounds: computeBounds(positions, count),
      formatInfo: {
        "Cloud Format": "PCD (ASCII)",
        "Fields": fields.join(", "),
        "Total Points": valid.toLocaleString(),
        "Rendered Points": count.toLocaleString()
      }
    };
  }

  if (dataMode === "binary") {
    const pointStride = sizes.reduce((a, b) => a + b, 0);
    if (pointStride <= 0) throw new Error("Invalid PCD binary point stride.");
    const availPoints = Math.floor((bytes.length - headerBytes) / pointStride);
    const countTotal = totalPoints > 0 ? Math.min(totalPoints, availPoints) : availPoints;
    const step = Math.max(1, Math.ceil(countTotal / MAX_DISPLAY_POINTS));
    const outCount = Math.min(MAX_DISPLAY_POINTS, Math.ceil(countTotal / step));

    const offsets: number[] = [];
    let acc = 0;
    for (const sz of sizes) {
      offsets.push(acc);
      acc += sz;
    }

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const readVal = (base: number, fieldIdx: number): number => {
      const off = base + offsets[fieldIdx];
      const tp = types[fieldIdx] || "F";
      const sz = sizes[fieldIdx] || 4;
      if (tp === "F" && sz === 4) return view.getFloat32(off, true);
      if (tp === "F" && sz === 8) return view.getFloat64(off, true);
      if (tp === "U" && sz === 4) return view.getUint32(off, true);
      if (tp === "U" && sz === 1) return view.getUint8(off);
      return 0;
    };

    const positions = new Float32Array(outCount * 3);
    let written = 0;
    for (let i = 0; i < countTotal && written < outCount; i += step) {
      const base = headerBytes + i * pointStride;
      const x = readVal(base, xi);
      const y = readVal(base, yi);
      const z = readVal(base, zi);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      positions[written * 3] = x;
      positions[written * 3 + 1] = y;
      positions[written * 3 + 2] = z;
      written++;
    }
    const trimmed = positions.subarray(0, written * 3);
    return {
      positions: trimmed,
      colors: null,
      intensities: null,
      pointCount: written,
      totalSourcePoints: countTotal,
      bounds: computeBounds(trimmed, written),
      formatInfo: {
        "Cloud Format": "PCD (Binary)",
        "Fields": fields.join(", "),
        "Total Points": countTotal.toLocaleString(),
        "Rendered Points": written.toLocaleString()
      }
    };
  }

  throw new Error(`PCD DATA ${dataMode} requires external decompression.`);
}

function parseLasHeaderAndPoints(bytes: Uint8Array, ext: string): ParsedPointCloud | { compressedHeader: Record<string, string> } {
  const sig = new TextDecoder("ascii").decode(bytes.slice(0, 4));
  if (sig !== "LASF") {
    throw new Error(`Invalid ${ext} header signature.`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const verMajor = view.getUint8(24);
  const verMinor = view.getUint8(25);
  const offsetToPointData = view.getUint32(96, true);
  const rawFormat = view.getUint8(104);
  const isCompressed = ext === "LAZ" || (rawFormat & 0x80) !== 0;
  const pointFormat = rawFormat & 0x3f;
  const recordLen = view.getUint16(105, true);
  const legacyCount = view.getUint32(107, true);
  const xScale = view.getFloat64(131, true) || 0.001;
  const yScale = view.getFloat64(139, true) || 0.001;
  const zScale = view.getFloat64(147, true) || 0.001;
  const xOff = view.getFloat64(155, true) || 0;
  const yOff = view.getFloat64(163, true) || 0;
  const zOff = view.getFloat64(171, true) || 0;
  const maxX = view.getFloat64(179, true);
  const minX = view.getFloat64(187, true);
  const maxY = view.getFloat64(195, true);
  const minY = view.getFloat64(203, true);
  const maxZ = view.getFloat64(211, true);
  const minZ = view.getFloat64(219, true);

  const headerMeta: Record<string, string> = {
    "LAS Version": `${verMajor}.${verMinor}`,
    "Point Data Format": String(pointFormat),
    "Compression": isCompressed ? "LAZ Compressed" : "Uncompressed LAS",
    "Header Point Count": legacyCount.toLocaleString(),
    "Bounds X": `${minX.toFixed(2)} .. ${maxX.toFixed(2)}`,
    "Bounds Y": `${minY.toFixed(2)} .. ${maxY.toFixed(2)}`,
    "Bounds Z": `${minZ.toFixed(2)} .. ${maxZ.toFixed(2)}`
  };

  if (isCompressed) {
    return { compressedHeader: headerMeta };
  }

  const avail = Math.floor((bytes.length - offsetToPointData) / Math.max(20, recordLen));
  const total = legacyCount > 0 ? Math.min(legacyCount, avail) : avail;
  const step = Math.max(1, Math.ceil(total / MAX_DISPLAY_POINTS));
  const outCount = Math.min(MAX_DISPLAY_POINTS, Math.ceil(total / step));

  const positions = new Float32Array(outCount * 3);
  const intensities = new Float32Array(outCount);
  const hasRgb = pointFormat === 2 || pointFormat === 3 || pointFormat === 5 || pointFormat === 7 || pointFormat === 8;
  const colors = hasRgb ? new Float32Array(outCount * 3) : null;
  const rgbOffset = pointFormat === 2 ? 20 : pointFormat === 3 || pointFormat === 5 ? 28 : pointFormat === 7 || pointFormat === 8 ? 30 : -1;

  let written = 0;
  for (let i = 0; i < total && written < outCount; i += step) {
    const base = offsetToPointData + i * recordLen;
    if (base + 20 > bytes.length) break;
    const x = view.getInt32(base, true) * xScale + xOff;
    const y = view.getInt32(base + 4, true) * yScale + yOff;
    const z = view.getInt32(base + 8, true) * zScale + zOff;
    const inten = view.getUint16(base + 12, true) / 65535;
    positions[written * 3] = x;
    positions[written * 3 + 1] = y;
    positions[written * 3 + 2] = z;
    intensities[written] = inten;

    if (colors && rgbOffset >= 0 && base + rgbOffset + 6 <= bytes.length) {
      const r = view.getUint16(base + rgbOffset, true);
      const g = view.getUint16(base + rgbOffset + 2, true);
      const b = view.getUint16(base + rgbOffset + 4, true);
      const div = r > 255 || g > 255 || b > 255 ? 65535 : 255;
      colors[written * 3] = r / div;
      colors[written * 3 + 1] = g / div;
      colors[written * 3 + 2] = b / div;
    }
    written++;
  }

  const trimmedPos = positions.subarray(0, written * 3);
  return {
    positions: trimmedPos,
    colors: colors ? colors.subarray(0, written * 3) : null,
    intensities: intensities.subarray(0, written),
    pointCount: written,
    totalSourcePoints: total,
    bounds: computeBounds(trimmedPos, written),
    formatInfo: {
      ...headerMeta,
      "Rendered Points": written.toLocaleString()
    }
  };
}

export async function mountPointCloudRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  const ext = ctx.fileItem.ext.toUpperCase();
  const bytes = await ctx.getBytes();
  if (ctx.signal.aborted) return { dispose: () => {} };

  let cloud: ParsedPointCloud | null = null;
  let containerMeta: Record<string, string> | null = null;

  if (ext === "XYZ" || ext === "PTS" || ext === "ASC") {
    cloud = parseAsciiXyz(new TextDecoder().decode(bytes));
  } else if (ext === "PCD") {
    cloud = parsePcd(bytes);
  } else if (ext === "LAS" || ext === "LAZ") {
    const res = parseLasHeaderAndPoints(bytes, ext);
    if ("compressedHeader" in res) containerMeta = res.compressedHeader;
    else cloud = res;
  } else if (ext === "E57") {
    const magic = new TextDecoder("ascii").decode(bytes.slice(0, 8));
    containerMeta = {
      "Container Signature": magic,
      "Format": "ASTM E57 LiDAR Container",
      "Status": "Compressed E57 binary packets require PDAL / CloudCompare conversion to LAS/PCD/XYZ"
    };
  }

  if (containerMeta || !cloud || cloud.pointCount === 0) {
    const info = containerMeta || cloud?.formatInfo || { Format: ext, Note: "No points decoded" };
    ctx.onMetadataUpdate({ technical: { ...(ctx.fileItem.metadata?.technical || {}), ...info } });
    const host = document.createElement("div");
    host.className = "design-inspector-stage";
    host.innerHTML = `
      <div class="design-card">
        <div class="design-badge">${escapeHTML(ext)} Point Cloud Container</div>
        <h3>Compressed Point Cloud Container Inspected</h3>
        <div style="width:100%;text-align:left">
          ${Object.entries(info)
            .map(([k, v]) => `<div class="data-row"><span>${escapeHTML(k)}</span><strong>${escapeHTML(v)}</strong></div>`)
            .join("")}
        </div>
        <p class="insp-muted">Convert compressed LAZ or E57 archives via <strong>PDAL</strong> (Settings → External Apps) to uncompressed <strong>.LAS</strong>, <strong>.PCD</strong>, or <strong>.XYZ</strong> for interactive 3D point cloud inspection.</p>
      </div>
    `;
    ctx.container.appendChild(host);
    ctx.onControlsChange([]);
    ctx.onStatusChange(`${ext} header inspected`, "Point Cloud Inspector");
    return { dispose: () => ctx.container.replaceChildren() };
  }

  ctx.onMetadataUpdate({
    technical: {
      ...(ctx.fileItem.metadata?.technical || {}),
      ...cloud.formatInfo,
      "Bounds X": `${cloud.bounds.minX.toFixed(2)} .. ${cloud.bounds.maxX.toFixed(2)}`,
      "Bounds Y": `${cloud.bounds.minY.toFixed(2)} .. ${cloud.bounds.maxY.toFixed(2)}`,
      "Bounds Z": `${cloud.bounds.minZ.toFixed(2)} .. ${cloud.bounds.maxZ.toFixed(2)}`
    }
  });

  const mount = document.createElement("div");
  mount.className = "three-mount";
  ctx.container.appendChild(mount);

  const tag = document.createElement("div");
  tag.className = "model-tag";
  tag.innerHTML = `<b>POINTS</b> / ${escapeHTML(ctx.fileItem.name)} · ${cloud.pointCount.toLocaleString()} pts`;
  ctx.stageEl.appendChild(tag);

  const hud = document.createElement("div");
  hud.className = "measure-hud";
  hud.hidden = true;
  ctx.stageEl.appendChild(hud);

  const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  mount.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0d121a);

  const cx = (cloud.bounds.minX + cloud.bounds.maxX) / 2;
  const cy = (cloud.bounds.minY + cloud.bounds.maxY) / 2;
  const span = Math.max(
    cloud.bounds.maxX - cloud.bounds.minX,
    cloud.bounds.maxY - cloud.bounds.minY,
    cloud.bounds.maxZ - cloud.bounds.minZ,
    0.001
  );
  const scale = 6 / span;

  const normPos = new Float32Array(cloud.pointCount * 3);
  const elevColors = new Float32Array(cloud.pointCount * 3);
  const intenColors = new Float32Array(cloud.pointCount * 3);
  const zSpan = Math.max(0.001, cloud.bounds.maxZ - cloud.bounds.minZ);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < cloud.pointCount; i++) {
    const wx = cloud.positions[i * 3];
    const wy = cloud.positions[i * 3 + 1];
    const wz = cloud.positions[i * 3 + 2];
    normPos[i * 3] = (wx - cx) * scale;
    normPos[i * 3 + 1] = (wz - cloud.bounds.minZ) * scale;
    normPos[i * 3 + 2] = -(wy - cy) * scale;

    const t = Math.min(1, Math.max(0, (wz - cloud.bounds.minZ) / zSpan));
    tmpColor.setHSL(0.62 - t * 0.52, 0.78, 0.54);
    elevColors[i * 3] = tmpColor.r;
    elevColors[i * 3 + 1] = tmpColor.g;
    elevColors[i * 3 + 2] = tmpColor.b;

    const iv = cloud.intensities ? Math.min(1, Math.max(0.15, cloud.intensities[i])) : 0.75;
    intenColors[i * 3] = intenColors[i * 3 + 1] = intenColors[i * 3 + 2] = iv;
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(normPos, 3));
  geom.computeBoundingBox();
  let colorMode: "rgb" | "elevation" | "intensity" = cloud.colors ? "rgb" : "elevation";
  const colorAttr = new THREE.BufferAttribute(cloud.colors || elevColors, 3);
  geom.setAttribute("color", colorAttr);

  let pointSize = 2.0;
  const mat = new THREE.PointsMaterial({ size: pointSize, sizeAttenuation: false, vertexColors: true });
  const pointsObj = new THREE.Points(geom, mat);
  scene.add(pointsObj);

  const gridHelper = new THREE.GridHelper(12, 24, 0x334155, 0x1e293b);
  scene.add(gridHelper);

  const bboxHelper = geom.boundingBox ? new THREE.Box3Helper(geom.boundingBox, 0x38bdf8) : null;
  if (bboxHelper) {
    bboxHelper.visible = false;
    scene.add(bboxHelper);
  }

  let unit: UnitSystem = ctx.measurementUnit || "m";
  const unitScale = ctx.measurementScale || 1;
  let pcTool: "orbit" | "inspect" | "distance" = "orbit";
  let showBbox = false;

  const measureGroup = new THREE.Group();
  scene.add(measureGroup);
  const markerGeo = new THREE.SphereGeometry(0.075, 12, 12);
  const markerMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const measLineMat = new THREE.LineBasicMaterial({ color: 0x38bdf8 });
  let pickedPts: Array<{ world: THREE.Vector3; raw: { x: number; y: number; z: number } }> = [];

  function clearMeasure() {
    pickedPts = [];
    while (measureGroup.children.length) {
      const ch = measureGroup.children[0];
      measureGroup.remove(ch);
      if (ch instanceof THREE.Line) ch.geometry.dispose();
    }
  }

  const camera = new THREE.PerspectiveCamera(48, 1, 0.05, 200);
  camera.position.set(6, 4.5, 6);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.target.set(0, 1.0, 0);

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
  raycaster.params.Points = { threshold: 0.16 };
  let downX = 0;
  let downY = 0;

  const onPointerDown = (e: PointerEvent) => {
    downX = e.clientX;
    downY = e.clientY;
  };
  const onPointerUp = (e: PointerEvent) => {
    if (pcTool === "orbit") return;
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;
    const rect = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObject(pointsObj, false);
    if (!hits.length || hits[0].index === undefined) return;
    const idx = hits[0].index;
    const raw = {
      x: cloud!.positions[idx * 3],
      y: cloud!.positions[idx * 3 + 1],
      z: cloud!.positions[idx * 3 + 2]
    };

    if (pcTool === "inspect") {
      hud.hidden = false;
      hud.innerHTML =
        `<strong>Point #${idx.toLocaleString()}:</strong><br>` +
        `X: ${raw.x.toFixed(3)} · Y: ${raw.y.toFixed(3)} · Z: ${raw.z.toFixed(3)}` +
        (cloud!.intensities ? `<br>Intensity: ${(cloud!.intensities[idx] * 100).toFixed(1)}%` : "");
      return;
    }

    if (pickedPts.length >= 2) clearMeasure();
    pickedPts.push({ world: hits[0].point.clone(), raw });
    const dot = new THREE.Mesh(markerGeo, markerMat);
    dot.position.copy(hits[0].point);
    measureGroup.add(dot);

    if (pickedPts.length === 1) {
      hud.hidden = false;
      hud.innerHTML = `<strong>Cloud Measure:</strong> P1 (${raw.x.toFixed(2)}, ${raw.y.toFixed(2)}, ${raw.z.toFixed(2)}). Click P2…`;
    } else {
      const lGeo = new THREE.BufferGeometry().setFromPoints([pickedPts[0].world, pickedPts[1].world]);
      measureGroup.add(new THREE.Line(lGeo, measLineMat));
      const a = pickedPts[0].raw;
      const b = pickedPts[1].raw;
      const dist = distance3D(a, b);
      hud.hidden = false;
      hud.innerHTML =
        `<strong>Point-to-Point Distance:</strong> ${formatLength(dist, unit, unitScale)}<br>` +
        `ΔZ (Elevation): ${formatLength(b.z - a.z, unit, unitScale)}`;
    }
    paint();
  };

  renderer.domElement.addEventListener("pointerdown", onPointerDown);
  renderer.domElement.addEventListener("pointerup", onPointerUp);

  function syncSize() {
    const r = mount.getBoundingClientRect();
    const w = Math.max(100, Math.round(r.width));
    const h = Math.max(100, Math.round(r.height));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    paint();
  }
  const ro = new ResizeObserver(syncSize);
  ro.observe(mount);
  syncSize();

  function pushControls() {
    const opts = [
      ...(cloud?.colors ? [{ value: "rgb", label: "Original RGB" }] : []),
      { value: "elevation", label: "Elevation Ramp" },
      { value: "intensity", label: "Intensity" }
    ];
    ctx.onControlsChange([
      {
        id: "pc-tool",
        kind: "select",
        label: "Tool",
        value: pcTool,
        options: [
          { value: "orbit", label: "Tool: Orbit" },
          { value: "inspect", label: "Inspect Point XYZ" },
          { value: "distance", label: "Measure Distance" }
        ]
      },
      {
        id: "pc-unit",
        kind: "select",
        label: "Units",
        value: unit,
        options: [
          { value: "m", label: "Units: m" },
          { value: "cm", label: "Units: cm" },
          { value: "mm", label: "Units: mm" },
          { value: "ft", label: "Units: ft" }
        ]
      },
      { id: "pc-bbox", kind: "toggle", label: "Bounds", active: showBbox },
      { id: "pc-color", kind: "select", label: "Color", value: colorMode, options: opts },
      { id: "pc-size", kind: "range", label: `Size (${pointSize.toFixed(1)}px)`, value: pointSize, min: 1, max: 8, step: 0.5 },
      { id: "pc-grid", kind: "toggle", label: "Grid", active: gridHelper.visible }
    ]);
  }
  pushControls();
  ctx.onStatusChange(`${cloud.pointCount.toLocaleString()} points`, `${ext} Point Cloud Viewport`);

  return {
    resize: syncSize,
    setZoom: (z) => {
      camera.zoom = z;
      camera.updateProjectionMatrix();
      paint();
    },
    onControlAction: (id, value) => {
      if (id === "pc-tool" && typeof value === "string") {
        pcTool = value as typeof pcTool;
        clearMeasure();
        if (pcTool === "orbit") hud.hidden = true;
        else {
          hud.hidden = false;
          hud.innerHTML =
            pcTool === "inspect"
              ? "<strong>Inspect Point:</strong> Click any point to read exact source XYZ."
              : "<strong>Cloud Measure:</strong> Click 2 points to measure distance & ΔZ.";
        }
        pushControls();
      } else if (id === "pc-unit" && typeof value === "string") {
        unit = value as UnitSystem;
        clearMeasure();
        pushControls();
      } else if (id === "pc-bbox") {
        showBbox = !showBbox;
        if (bboxHelper) bboxHelper.visible = showBbox;
        if (showBbox && cloud) {
          hud.hidden = false;
          hud.innerHTML =
            `<strong>Cloud Bounds:</strong> ${formatLength(cloud.bounds.maxX - cloud.bounds.minX, unit, unitScale)} × ` +
            `${formatLength(cloud.bounds.maxY - cloud.bounds.minY, unit, unitScale)} × ` +
            `${formatLength(cloud.bounds.maxZ - cloud.bounds.minZ, unit, unitScale)}`;
        } else if (pcTool === "orbit") {
          hud.hidden = true;
        }
        paint();
        pushControls();
      } else if (id === "pc-color" && typeof value === "string") {
        colorMode = value as typeof colorMode;
        const arr = colorMode === "rgb" && cloud?.colors ? cloud.colors : colorMode === "intensity" ? intenColors : elevColors;
        geom.setAttribute("color", new THREE.BufferAttribute(arr, 3));
        paint();
        pushControls();
      } else if (id === "pc-size") {
        pointSize = Number(value) || 2;
        mat.size = pointSize;
        paint();
        pushControls();
      } else if (id === "pc-grid") {
        gridHelper.visible = !gridHelper.visible;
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
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      ro.disconnect();
      controls.dispose();
      clearMeasure();
      markerGeo.dispose();
      markerMat.dispose();
      measLineMat.dispose();
      if (bboxHelper) bboxHelper.dispose();
      geom.dispose();
      mat.dispose();
      renderer.dispose();
      ctx.stageEl.querySelectorAll(".model-tag, .measure-hud").forEach((el) => el.remove());
      ctx.container.replaceChildren();
    }
  };
}
