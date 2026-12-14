import * as THREE from "three";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import { EXRLoader } from "three/examples/jsm/loaders/EXRLoader.js";
import { TGALoader } from "three/examples/jsm/loaders/TGALoader.js";
import type { RendererInstance, RendererMountContext } from "../core/types";

export async function mountTextureRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  const ext = ctx.fileItem.ext.toUpperCase();
  const bytes = await ctx.getBytes();
  if (ctx.signal.aborted) return { dispose: () => {} };

  const buf = bytes.slice().buffer as ArrayBuffer;
  let texture: THREE.DataTexture;

  if (ext === "HDR") {
    const data = new RGBELoader().parse(buf);
    texture = new THREE.DataTexture(data.data, data.width, data.height, THREE.RGBAFormat, data.type);
    texture.needsUpdate = true;
  } else if (ext === "EXR") {
    const data = new EXRLoader().parse(buf);
    texture = new THREE.DataTexture(data.data, data.width, data.height, data.format, data.type);
    texture.needsUpdate = true;
  } else if (ext === "TGA") {
    const data = new TGALoader().parse(buf);
    texture = new THREE.DataTexture(data.data, data.width, data.height, THREE.RGBAFormat);
    texture.flipY = true;
    texture.needsUpdate = true;
  } else {
    throw new Error(`Unsupported texture format: ${ext}`);
  }

  const mount = document.createElement("div");
  mount.className = "three-mount";
  ctx.container.appendChild(mount);

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  let exposure = 1.0;
  renderer.toneMappingExposure = exposure;
  mount.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x16171a);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;

  const imgW = (texture.image as { width?: number })?.width || 512;
  const imgH = (texture.image as { height?: number })?.height || 512;
  const texAspect = imgW / Math.max(1, imgH);

  const geom = new THREE.PlaneGeometry(2, 2 / texAspect);
  const mat = new THREE.MeshBasicMaterial({ map: texture });
  const mesh = new THREE.Mesh(geom, mat);
  scene.add(mesh);

  let zoom = 1;
  function paint() {
    const r = mount.getBoundingClientRect();
    const w = Math.max(100, Math.round(r.width));
    const h = Math.max(100, Math.round(r.height));
    const viewAspect = w / h;
    camera.left = (-viewAspect * 1.2) / zoom;
    camera.right = (viewAspect * 1.2) / zoom;
    camera.top = 1.2 / zoom;
    camera.bottom = -1.2 / zoom;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    renderer.toneMappingExposure = exposure;
    renderer.render(scene, camera);
  }

  const ro = new ResizeObserver(paint);
  ro.observe(mount);
  paint();

  ctx.onMetadataUpdate({
    technical: {
      ...(ctx.fileItem.metadata?.technical || {}),
      "Dimensions": `${imgW} × ${imgH} px`,
      "Texture Format": ext,
      "Tone Mapping": "ACES Filmic"
    }
  });

  function pushControls() {
    ctx.onControlsChange([
      { id: "tex-exp", kind: "range", label: `Exposure (${exposure.toFixed(2)})`, value: exposure, min: 0.2, max: 4, step: 0.1 }
    ]);
  }
  pushControls();
  ctx.onStatusChange(`${imgW}×${imgH} px`, `${ext} HDR/Texture Viewport`);

  return {
    resize: paint,
    setZoom: (z) => {
      zoom = z;
      paint();
    },
    onControlAction: (id, value) => {
      if (id === "tex-exp") {
        exposure = Number(value) || 1;
        paint();
        pushControls();
      }
    },
    captureScreenshot: async () => {
      paint();
      return new Promise<Blob | null>((res) => renderer.domElement.toBlob(res, "image/png"));
    },
    dispose: () => {
      ro.disconnect();
      geom.dispose();
      mat.dispose();
      texture.dispose();
      renderer.dispose();
      ctx.container.replaceChildren();
    }
  };
}
