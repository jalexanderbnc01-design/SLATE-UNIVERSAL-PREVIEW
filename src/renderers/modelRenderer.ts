import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { PLYLoader } from "three/examples/jsm/loaders/PLYLoader.js";
import { ColladaLoader } from "three/examples/jsm/loaders/ColladaLoader.js";
import { ThreeMFLoader } from "three/examples/jsm/loaders/3MFLoader.js";
import type { DependencyItem, RendererInstance, RendererMountContext, StructureNode, UnitSystem } from "../core/types";
import {
  angle3DDegrees,
  computeMeshGeometryMetrics,
  distance3D,
  formatArea,
  formatLength,
  formatVolume
} from "../services/measurementService";
import { escapeHTML } from "../services/securityService";

function detectSoftwareGl(): boolean {
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2") || c.getContext("webgl");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || "");
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function buildAtriumDemoGroup(): THREE.Group {
  const group = new THREE.Group();
  group.name = "Atrium_Concept_Massing";

  const plinthMat = new THREE.MeshStandardMaterial({ color: 0x3b3d40, roughness: 0.82, metalness: 0.08 });
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x62666b, roughness: 0.72, metalness: 0.1 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x7ea2b3,
    roughness: 0.14,
    metalness: 0.25,
    transparent: true,
    opacity: 0.72
  });
  const mullionMat = new THREE.MeshStandardMaterial({ color: 0xc29864, roughness: 0.35, metalness: 0.78 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x484b50, roughness: 0.65, metalness: 0.2 });

  const plinth = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.32, 3.6), plinthMat);
  plinth.name = "Base_Plinth";
  plinth.position.set(0, 0.16, 0);
  plinth.castShadow = true;
  plinth.receiveShadow = true;

  const core = new THREE.Mesh(new THREE.BoxGeometry(4.5, 2.3, 2.9), concreteMat);
  core.name = "Main_Atrium_Volume";
  core.position.set(0, 0.32 + 1.15, 0);
  core.castShadow = true;
  core.receiveShadow = true;

  const glazing = new THREE.Mesh(new THREE.BoxGeometry(4.54, 2.15, 0.08), glassMat);
  glazing.name = "South_Curtain_Wall";
  glazing.position.set(0, 0.32 + 1.15, 1.46);

  const mullionGroup = new THREE.Group();
  mullionGroup.name = "Facade_Mullions";
  for (let i = -4; i <= 4; i++) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.04, 2.25, 0.11), mullionMat);
    post.position.set((i / 4) * 2.1, 0.32 + 1.15, 1.48);
    mullionGroup.add(post);
  }
  for (let j = 1; j <= 3; j++) {
    const transom = new THREE.Mesh(new THREE.BoxGeometry(4.52, 0.04, 0.11), mullionMat);
    transom.position.set(0, 0.32 + (j / 4) * 2.25, 1.48);
    mullionGroup.add(transom);
  }

  const upperTier = new THREE.Mesh(new THREE.BoxGeometry(3.5, 1.14, 2.2), roofMat);
  upperTier.name = "Upper_Penthouse_Tier";
  upperTier.position.set(0, 0.32 + 2.3 + 0.57, 0);
  upperTier.castShadow = true;

  const wing = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.25, 2.5), concreteMat);
  wing.name = "West_Cantilever_Wing";
  wing.position.set(-2.65, 0.32 + 0.625, 0.25);
  wing.castShadow = true;

  group.add(plinth, core, glazing, mullionGroup, upperTier, wing);
  return group;
}

async function load3DAsset(ext: string, buffer: ArrayBuffer, url: string): Promise<THREE.Object3D> {
  switch (ext) {
    case "GLB":
    case "GLTF": {
      const loader = new GLTFLoader();
      const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
        loader.parse(buffer, "", resolve, reject);
      });
      return gltf.scene;
    }
    case "OBJ": {
      const text = new TextDecoder().decode(buffer);
      return new OBJLoader().parse(text);
    }
    case "STL": {
      const geom = new STLLoader().parse(buffer);
      geom.computeVertexNormals();
      return new THREE.Mesh(geom, new THREE.MeshStandardMaterial({ color: 0xb8bec4, roughness: 0.48, metalness: 0.22 }));
    }
    case "FBX": {
      return new FBXLoader().parse(buffer, "");
    }
    case "PLY": {
      const geom = new PLYLoader().parse(buffer);
      geom.computeVertexNormals();
      const hasColors = Boolean(geom.getAttribute("color"));
      return new THREE.Mesh(
        geom,
        new THREE.MeshStandardMaterial({ color: hasColors ? 0xffffff : 0xb8bec4, vertexColors: hasColors, roughness: 0.55 })
      );
    }
    case "DAE": {
      const text = new TextDecoder().decode(buffer);
      const collada = new ColladaLoader().parse(text, "");
      if (!collada?.scene) throw new Error("Collada file does not contain a scene");
      return collada.scene;
    }
    case "3MF": {
      return new ThreeMFLoader().parse(buffer);
    }
    default: {
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(url);
      return gltf.scene;
    }
  }
}

export async function mountModelRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  const { fileItem, container, stageEl } = ctx;
  const isSoftwareGl = detectSoftwareGl();

  const mount = document.createElement("div");
  mount.className = "three-mount";
  container.appendChild(mount);

  const tag = document.createElement("div");
  tag.className = "model-tag";
  tag.innerHTML = `<b>3D</b> / ${escapeHTML(fileItem.name.toUpperCase())} · ORBIT · INSPECT · MEASURE · SECTION`;
  stageEl.appendChild(tag);

  const hud = document.createElement("div");
  hud.className = "measure-hud";
  hud.hidden = true;
  stageEl.appendChild(hud);

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true
    });
  } catch {
    throw new Error("WebGL context unavailable in this browser.");
  }

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.localClippingEnabled = true;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  mount.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0d121a);
  scene.fog = new THREE.FogExp2(0x0d121a, 0.028);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envTarget.texture;
  pmrem.dispose();

  const hemi = new THREE.HemisphereLight(0xbcd0e0, 0x2a2724, 0.65);
  const key = new THREE.DirectionalLight(0xfff1dc, 1.45);
  key.position.set(6, 10, 7);
  key.castShadow = !isSoftwareGl;
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.02;
  const rim = new THREE.DirectionalLight(0x38bdf8, 0.55);
  rim.position.set(-7, 4, -6);
  scene.add(hemi, key, rim);

  const gridHelper = new THREE.GridHelper(12, 24, 0x334155, 0x1e293b);
  const axesHelper = new THREE.AxesHelper(1.8);
  scene.add(gridHelper, axesHelper);

  let loadedRoot: THREE.Object3D;
  if (fileItem.demo) {
    loadedRoot = buildAtriumDemoGroup();
  } else {
    const bytes = await ctx.getBytes();
    if (ctx.signal.aborted) {
      envTarget.dispose();
      renderer.dispose();
      return { dispose: () => {} };
    }
    const url = fileItem.file ? ctx.createObjectUrl(fileItem.file) : "";
    const buf = bytes.slice().buffer as ArrayBuffer;
    loadedRoot = await load3DAsset(fileItem.ext.toUpperCase(), buf, url);
  }

  if (ctx.signal.aborted) {
    envTarget.dispose();
    renderer.dispose();
    return { dispose: () => {} };
  }

  // Normalize display scale while preserving exact unnormalized coordinate inverse
  const rawBox = new THREE.Box3().setFromObject(loadedRoot);
  const rawSize = rawBox.getSize(new THREE.Vector3());
  const rawCenter = rawBox.getCenter(new THREE.Vector3());
  const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z, 0.001);
  const normScale = 4.5 / maxDim;
  loadedRoot.scale.multiplyScalar(normScale);
  loadedRoot.position.set(-rawCenter.x * normScale, -rawBox.min.y * normScale, -rawCenter.z * normScale);
  scene.add(loadedRoot);

  const normBox = new THREE.Box3().setFromObject(loadedRoot);
  const normBoxHelper = new THREE.Box3Helper(normBox, 0x38bdf8);
  normBoxHelper.visible = false;
  scene.add(normBoxHelper);

  const sectionPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), normBox.max.y + 0.5);
  let sectionPercent = 100;

  let unit: UnitSystem = ctx.measurementUnit || "m";
  const unitScale = ctx.measurementScale || 1;

  const worldToRawPoint = (wp: THREE.Vector3): THREE.Vector3 => {
    return new THREE.Vector3(
      (wp.x - loadedRoot.position.x) / normScale,
      (wp.y - loadedRoot.position.y) / normScale,
      (wp.z - loadedRoot.position.z) / normScale
    );
  };

  // Collect genuine geometry stats & original materials
  let meshCount = 0;
  let vertexCount = 0;
  let triangleCount = 0;
  let totalSurfaceArea = 0;
  let totalVolume = 0;
  const structure: StructureNode[] = [];
  const originalMats = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  const materialNames = new Set<string>();
  const meshList: THREE.Mesh[] = [];

  loadedRoot.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      meshCount++;
      meshList.push(obj);
      const pos = obj.geometry.getAttribute("position");
      if (pos) vertexCount += pos.count;
      const idx = obj.geometry.getIndex();
      triangleCount += idx ? idx.count / 3 : pos ? pos.count / 3 : 0;

      if (pos) {
        const metrics = computeMeshGeometryMetrics(
          pos.array as Float32Array,
          idx ? (idx.array as Uint16Array | Uint32Array) : null
        );
        // Scale local geometry metrics by world mesh matrix / normScale
        const objWorldScale = new THREE.Vector3();
        obj.getWorldScale(objWorldScale);
        const rawMeshScale = ((Math.abs(objWorldScale.x) + Math.abs(objWorldScale.y) + Math.abs(objWorldScale.z)) / 3) / normScale;
        totalSurfaceArea += metrics.surfaceArea * rawMeshScale * rawMeshScale;
        totalVolume += metrics.signedVolume * rawMeshScale * rawMeshScale * rawMeshScale;
      }

      originalMats.set(obj, obj.material);
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m) => {
        materialNames.add(m.name || m.type);
        m.clippingPlanes = sectionPercent < 100 ? [sectionPlane] : [];
      });
      if (structure.length < 40) {
        structure.push({
          label: obj.name || `Mesh #${meshCount}`,
          detail: `${pos ? pos.count.toLocaleString() : 0} verts`
        });
      }
    }
  });

  const deps: DependencyItem[] = Array.from(materialNames).map((m) => ({
    name: m,
    kind: "Material",
    status: "Embedded"
  }));

  ctx.onMetadataUpdate({
    technical: {
      ...(fileItem.metadata?.technical || {}),
      "Meshes": String(meshCount),
      "Vertices": vertexCount.toLocaleString(),
      "Triangles": Math.round(triangleCount).toLocaleString(),
      "Source Bounds": `${formatLength(rawSize.x, unit, unitScale)} × ${formatLength(rawSize.y, unit, unitScale)} × ${formatLength(rawSize.z, unit, unitScale)}`,
      "Surface Area": formatArea(totalSurfaceArea, unit, unitScale),
      "Est. Closed Volume": formatVolume(totalVolume, unit, unitScale),
      "WebGL Mode": isSoftwareGl ? "Software WebGL (paced)" : "Hardware WebGL2"
    },
    structure,
    dependencies: deps
  });

  const perspCamera = new THREE.PerspectiveCamera(45, 1, 0.05, 200);
  perspCamera.position.set(5.2, 3.6, 5.8);

  const orthoFrustum = 6;
  const orthoCamera = new THREE.OrthographicCamera(-orthoFrustum, orthoFrustum, orthoFrustum, -orthoFrustum, -50, 200);
  orthoCamera.position.copy(perspCamera.position);

  let useOrtho = false;
  let wireframe = false;
  let showGrid = true;
  let showBbox = false;
  let matMode: "original" | "clay" | "normals" = "original";
  let inspectTool: "orbit" | "select" | "distance" | "angle" = "orbit";

  const clayMaterial = new THREE.MeshStandardMaterial({ color: 0xc2c5ca, roughness: 0.78, metalness: 0.05 });
  const normalMaterial = new THREE.MeshNormalMaterial();
  const selectHighlightMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    roughness: 0.35,
    metalness: 0.2,
    emissive: 0x075985,
    emissiveIntensity: 0.45
  });
  let selectedMesh: THREE.Mesh | null = null;

  const activeCamera = (): THREE.Camera => (useOrtho ? orthoCamera : perspCamera);
  let controls = new OrbitControls(activeCamera(), renderer.domElement);
  controls.enableDamping = !isSoftwareGl;
  controls.dampingFactor = 0.08;
  controls.target.set(0, 1.1, 0);

  // Measurement overlays
  const measureGroup = new THREE.Group();
  scene.add(measureGroup);
  let pickedWorldPts: THREE.Vector3[] = [];
  const markerMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const lineMat = new THREE.LineBasicMaterial({ color: 0x38bdf8 });
  const markerGeo = new THREE.SphereGeometry(0.065, 14, 14);

  function clearMeasurements() {
    pickedWorldPts = [];
    while (measureGroup.children.length) {
      const ch = measureGroup.children[0];
      measureGroup.remove(ch);
      if (ch instanceof THREE.Line) ch.geometry.dispose();
    }
  }

  function updateHud(html: string) {
    hud.innerHTML = html;
    hud.hidden = !html;
  }

  let frameId = 0;
  let renderBusy = false;
  let renderDirty = false;
  let disposed = false;

  function afterDraw(cb: () => void) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== "function") {
      frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (disposed) return;
      const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (st === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  }

  function requestRender() {
    if (disposed) return;
    if (renderBusy) {
      renderDirty = true;
      return;
    }
    renderBusy = true;
    frameId = requestAnimationFrame(() => {
      if (disposed) return;
      renderDirty = false;
      controls.update();
      renderer.render(scene, activeCamera());
      const done = () => {
        renderBusy = false;
        if (renderDirty && !disposed) requestRender();
      };
      if (isSoftwareGl) afterDraw(done);
      else done();
    });
  }

  controls.addEventListener("change", requestRender);

  function applyMaterialMode() {
    loadedRoot.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (obj === selectedMesh) {
          obj.material = selectHighlightMat;
        } else if (matMode === "original") {
          obj.material = originalMats.get(obj) || clayMaterial;
        } else if (matMode === "clay") {
          obj.material = clayMaterial;
        } else {
          obj.material = normalMaterial;
        }
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => {
          if ("wireframe" in m) (m as THREE.MeshStandardMaterial).wireframe = wireframe;
          m.clippingPlanes = sectionPercent < 100 ? [sectionPlane] : [];
        });
      }
    });
    requestRender();
  }

  // Click raycast handling for Inspection & Measurement
  const raycaster = new THREE.Raycaster();
  let downX = 0;
  let downY = 0;

  const onPointerDown = (e: PointerEvent) => {
    downX = e.clientX;
    downY = e.clientY;
  };

  const onPointerUp = (e: PointerEvent) => {
    if (inspectTool === "orbit") return;
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;

    const rect = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    raycaster.setFromCamera(ndc, activeCamera());
    const hits = raycaster.intersectObjects(meshList, false);
    if (!hits.length) return;

    const hit = hits[0];
    const hitMesh = hit.object as THREE.Mesh;
    const rawPt = worldToRawPoint(hit.point);

    if (inspectTool === "select") {
      selectedMesh = hitMesh;
      applyMaterialMode();
      const origMat = originalMats.get(hitMesh);
      const firstMat = Array.isArray(origMat) ? origMat[0] : origMat;
      const matName = firstMat?.name || firstMat?.type || "Standard";
      const pos = hitMesh.geometry.getAttribute("position");
      const idx = hitMesh.geometry.getIndex();
      const mBox = new THREE.Box3().setFromObject(hitMesh).getSize(new THREE.Vector3()).divideScalar(normScale);
      const metrics = pos
        ? computeMeshGeometryMetrics(pos.array as Float32Array, idx ? (idx.array as Uint16Array | Uint32Array) : null)
        : { surfaceArea: 0, signedVolume: 0, triangleCount: 0 };
      const ws = new THREE.Vector3();
      hitMesh.getWorldScale(ws);
      const rawMeshScale = ((Math.abs(ws.x) + Math.abs(ws.y) + Math.abs(ws.z)) / 3) / normScale;

      updateHud(
        `<strong>Selected Mesh:</strong> ${escapeHTML(hitMesh.name || "Unnamed")}<br>` +
          `Material: ${escapeHTML(matName)}<br>` +
          `Hit Coord: (${rawPt.x.toFixed(3)}, ${rawPt.y.toFixed(3)}, ${rawPt.z.toFixed(3)})<br>` +
          `Bounds: ${formatLength(mBox.x, unit, unitScale)} × ${formatLength(mBox.y, unit, unitScale)} × ${formatLength(mBox.z, unit, unitScale)}<br>` +
          `Area: ${formatArea(metrics.surfaceArea * rawMeshScale * rawMeshScale, unit, unitScale)} · Vol: ${formatVolume(
            metrics.signedVolume * rawMeshScale * rawMeshScale * rawMeshScale,
            unit,
            unitScale
          )}`
      );
      return;
    }

    if (inspectTool === "distance") {
      if (pickedWorldPts.length >= 2) clearMeasurements();
      pickedWorldPts.push(hit.point.clone());
      const dot = new THREE.Mesh(markerGeo, markerMat);
      dot.position.copy(hit.point);
      measureGroup.add(dot);

      if (pickedWorldPts.length === 1) {
        updateHud(`<strong>Distance Tool:</strong> Point A at (${rawPt.x.toFixed(3)}, ${rawPt.y.toFixed(3)}, ${rawPt.z.toFixed(3)}). Click Point B…`);
      } else {
        const lineGeo = new THREE.BufferGeometry().setFromPoints([pickedWorldPts[0], pickedWorldPts[1]]);
        measureGroup.add(new THREE.Line(lineGeo, lineMat));
        const rawA = worldToRawPoint(pickedWorldPts[0]);
        const rawB = worldToRawPoint(pickedWorldPts[1]);
        const d = distance3D(rawA, rawB);
        updateHud(
          `<strong>Measured Distance:</strong> ${formatLength(d, unit, unitScale)}<br>` +
            `ΔX: ${formatLength(Math.abs(rawB.x - rawA.x), unit, unitScale)} · ΔY: ${formatLength(Math.abs(rawB.y - rawA.y), unit, unitScale)} · ΔZ: ${formatLength(
              Math.abs(rawB.z - rawA.z),
              unit,
              unitScale
            )}`
        );
      }
      requestRender();
    } else if (inspectTool === "angle") {
      if (pickedWorldPts.length >= 3) clearMeasurements();
      pickedWorldPts.push(hit.point.clone());
      const dot = new THREE.Mesh(markerGeo, markerMat);
      dot.position.copy(hit.point);
      measureGroup.add(dot);

      if (pickedWorldPts.length === 1) {
        updateHud("<strong>Angle Tool:</strong> Point A set. Click Vertex point B…");
      } else if (pickedWorldPts.length === 2) {
        const lineGeo = new THREE.BufferGeometry().setFromPoints([pickedWorldPts[0], pickedWorldPts[1]]);
        measureGroup.add(new THREE.Line(lineGeo, lineMat));
        updateHud("<strong>Angle Tool:</strong> Vertex B set. Click end Point C…");
      } else {
        const lineGeo = new THREE.BufferGeometry().setFromPoints([pickedWorldPts[1], pickedWorldPts[2]]);
        measureGroup.add(new THREE.Line(lineGeo, lineMat));
        const rawA = worldToRawPoint(pickedWorldPts[0]);
        const rawV = worldToRawPoint(pickedWorldPts[1]);
        const rawB = worldToRawPoint(pickedWorldPts[2]);
        const deg = angle3DDegrees(rawA, rawV, rawB);
        updateHud(
          `<strong>Measured Angle:</strong> ${deg.toFixed(2)}°<br>` +
            `Leg AB: ${formatLength(distance3D(rawA, rawV), unit, unitScale)} · Leg BC: ${formatLength(distance3D(rawV, rawB), unit, unitScale)}`
        );
      }
      requestRender();
    }
  };

  renderer.domElement.addEventListener("pointerdown", onPointerDown);
  renderer.domElement.addEventListener("pointerup", onPointerUp);

  function syncSize() {
    const r = mount.getBoundingClientRect();
    const w = Math.max(100, Math.round(r.width));
    const h = Math.max(100, Math.round(r.height));
    const aspect = w / h;
    perspCamera.aspect = aspect;
    perspCamera.updateProjectionMatrix();

    orthoCamera.left = (-orthoFrustum * aspect) / 2;
    orthoCamera.right = (orthoFrustum * aspect) / 2;
    orthoCamera.top = orthoFrustum / 2;
    orthoCamera.bottom = -orthoFrustum / 2;
    orthoCamera.updateProjectionMatrix();

    renderer.setSize(w, h, false);
    requestRender();
  }

  const ro = new ResizeObserver(syncSize);
  ro.observe(mount);
  syncSize();

  function setViewPreset(preset: "iso" | "top" | "front") {
    const target = new THREE.Vector3(0, 1.1, 0);
    const cam = activeCamera();
    if (preset === "iso") cam.position.set(5.2, 3.6, 5.8);
    else if (preset === "top") cam.position.set(0, 8.5, 0.01);
    else cam.position.set(0, 1.4, 7.2);
    controls.target.copy(target);
    controls.update();
    requestRender();
  }

  function pushControls() {
    ctx.onControlsChange([
      {
        id: "3d-tool",
        kind: "select",
        label: "Inspect Tool",
        value: inspectTool,
        options: [
          { value: "orbit", label: "Tool: Orbit" },
          { value: "select", label: "Inspect Mesh & Coords" },
          { value: "distance", label: "Measure Distance" },
          { value: "angle", label: "Measure Angle (3-pt)" }
        ]
      },
      {
        id: "3d-unit",
        kind: "select",
        label: "Units",
        value: unit,
        options: [
          { value: "m", label: "Units: m" },
          { value: "cm", label: "Units: cm" },
          { value: "mm", label: "Units: mm" },
          { value: "in", label: "Units: in" },
          { value: "ft", label: "Units: ft" }
        ]
      },
      { id: "3d-bbox", kind: "toggle", label: "Bounding Box", active: showBbox },
      { id: "3d-section", kind: "range", label: `Section ${sectionPercent}%`, value: sectionPercent, min: 5, max: 100, step: 1 },
      { id: "3d-iso", kind: "button", label: "Iso" },
      { id: "3d-top", kind: "button", label: "Top" },
      { id: "3d-front", kind: "button", label: "Front" },
      { id: "3d-ortho", kind: "toggle", label: "Ortho", active: useOrtho },
      { id: "3d-wire", kind: "toggle", label: "Wire", active: wireframe },
      { id: "3d-grid", kind: "toggle", label: "Grid", active: showGrid },
      {
        id: "3d-mat",
        kind: "select",
        label: "Material",
        value: matMode,
        options: [
          { value: "original", label: "Original PBR" },
          { value: "clay", label: "Clay Matte" },
          { value: "normals", label: "Surface Normals" }
        ]
      }
    ]);
  }

  pushControls();
  ctx.onStatusChange(`${meshCount} meshes · ${Math.round(triangleCount).toLocaleString()} tris`, fileItem.demo ? "Three.js Demo Viewport" : "Three.js 3D Renderer");

  return {
    resize: syncSize,
    setZoom: (z) => {
      const cam = activeCamera();
      if (cam instanceof THREE.PerspectiveCamera || cam instanceof THREE.OrthographicCamera) {
        cam.zoom = z;
        cam.updateProjectionMatrix();
      }
      requestRender();
    },
    onControlAction: (id, value) => {
      if (id === "3d-iso") setViewPreset("iso");
      else if (id === "3d-top") setViewPreset("top");
      else if (id === "3d-front") setViewPreset("front");
      else if (id === "3d-tool" && typeof value === "string") {
        inspectTool = value as typeof inspectTool;
        if (inspectTool === "orbit") {
          selectedMesh = null;
          clearMeasurements();
          updateHud("");
          applyMaterialMode();
        } else if (inspectTool === "select") {
          clearMeasurements();
          updateHud("<strong>Inspect Mode:</strong> Click any mesh face to inspect material, bounds & volume.");
        } else if (inspectTool === "distance") {
          selectedMesh = null;
          clearMeasurements();
          applyMaterialMode();
          updateHud("<strong>Distance Tool:</strong> Click 2 points on model surface.");
        } else {
          selectedMesh = null;
          clearMeasurements();
          applyMaterialMode();
          updateHud("<strong>Angle Tool:</strong> Click 3 points (A -> Vertex -> C).");
        }
        pushControls();
      } else if (id === "3d-unit" && typeof value === "string") {
        unit = value as UnitSystem;
        clearMeasurements();
        updateHud("");
        pushControls();
      } else if (id === "3d-bbox") {
        showBbox = !showBbox;
        normBoxHelper.visible = showBbox;
        if (showBbox) {
          updateHud(
            `<strong>Bounding Box:</strong> ${formatLength(rawSize.x, unit, unitScale)} × ${formatLength(rawSize.y, unit, unitScale)} × ${formatLength(
              rawSize.z,
              unit,
              unitScale
            )}<br>Surface: ${formatArea(totalSurfaceArea, unit, unitScale)} · Vol: ${formatVolume(totalVolume, unit, unitScale)}`
          );
        } else if (inspectTool === "orbit") {
          updateHud("");
        }
        requestRender();
        pushControls();
      } else if (id === "3d-section") {
        sectionPercent = Number(value) || 100;
        const cutY = normBox.min.y + ((normBox.max.y - normBox.min.y + 0.05) * sectionPercent) / 100;
        sectionPlane.constant = cutY;
        applyMaterialMode();
        pushControls();
      } else if (id === "3d-ortho") {
        useOrtho = !useOrtho;
        const prevPos = controls.object.position.clone();
        const prevTarget = controls.target.clone();
        controls.dispose();
        const cam = activeCamera();
        cam.position.copy(prevPos);
        controls = new OrbitControls(cam, renderer.domElement);
        controls.enableDamping = !isSoftwareGl;
        controls.target.copy(prevTarget);
        controls.addEventListener("change", requestRender);
        syncSize();
        pushControls();
      } else if (id === "3d-wire") {
        wireframe = !wireframe;
        applyMaterialMode();
        pushControls();
      } else if (id === "3d-grid") {
        showGrid = !showGrid;
        gridHelper.visible = showGrid;
        axesHelper.visible = showGrid;
        requestRender();
        pushControls();
      } else if (id === "3d-mat" && typeof value === "string") {
        matMode = value as typeof matMode;
        applyMaterialMode();
        pushControls();
      }
    },
    captureScreenshot: async () => {
      renderer.render(scene, activeCamera());
      return new Promise<Blob | null>((res) => renderer.domElement.toBlob(res, "image/png"));
    },
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      ro.disconnect();
      controls.dispose();
      clearMeasurements();
      markerGeo.dispose();
      markerMat.dispose();
      lineMat.dispose();
      normBoxHelper.dispose();
      loadedRoot.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => m.dispose());
        }
      });
      clayMaterial.dispose();
      normalMaterial.dispose();
      selectHighlightMat.dispose();
      envTarget.dispose();
      renderer.dispose();
      stageEl.querySelectorAll(".model-tag, .measure-hud").forEach((el) => el.remove());
      container.replaceChildren();
    }
  };
}
