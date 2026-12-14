import type { RendererInstance, RendererMountContext } from "../core/types";

type ChannelMode = "rgba" | "r" | "g" | "b" | "luma";

export async function mountImageRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  const { fileItem, container } = ctx;

  if (fileItem.demo) {
    const el = document.createElement("div");
    el.className = "svg-preview";
    el.innerHTML = `<svg viewBox="0 0 860 560" width="100%" height="100%" preserveAspectRatio="xMidYMid meet"><defs><linearGradient id="bgp" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#222f3a"/><stop offset=".6" stop-color="#4a4d4a"/><stop offset="1" stop-color="#977455"/></linearGradient><linearGradient id="glassp"><stop stop-color="#c3b08a"/><stop offset=".5" stop-color="#476570"/><stop offset="1" stop-color="#182e3a"/></linearGradient></defs><rect width="860" height="560" fill="url(#bgp)"/><rect y="438" width="860" height="122" fill="#383a38"/><path d="M100 450 260 182 600 147 747 445Z" fill="#24323b"/><path d="M260 182 600 147 747 445 100 450z" fill="#122530"/><path d="M260 182 600 147 600 376 260 413z" fill="url(#glassp)"/><path d="M100 450 260 413 600 376 747 445z" fill="#ab916e"/><g stroke="#e7bb7b" stroke-width="4" fill="none"><path d="M260 182 600 147 600 376 260 413zM345 173V403M430 164V394M515 156V385M260 258l340-35M260 336l340-34"/></g><path d="M600 147 747 445 600 376z" fill="#253942"/><g stroke="#b4b6ac" opacity=".4"><path d="M0 475h860M0 508h860M0 542h860"/></g><text x="32" y="52" font-size="13" letter-spacing="3" font-family="monospace" fill="#f4cf9f">ATRIUM // ARCHITECTURAL STUDY</text><text x="32" y="76" font-size="9" letter-spacing="2" font-family="monospace" fill="#e7d5ba">VISUALIZATION · CONCEPT 03</text></svg>`;
    container.appendChild(el);
    ctx.onStatusChange("Sample preview", "Image Canvas");
    ctx.onControlsChange([
      { id: "img-rotate", kind: "button", label: "Rotate 90°", title: "Rotate 90 degrees" }
    ]);
    let rot = 0;
    return {
      setZoom: (z) => {
        el.style.transform = `scale(${z}) rotate(${rot}deg)`;
      },
      onControlAction: (id) => {
        if (id === "img-rotate") {
          rot = (rot + 90) % 360;
          el.style.transform = `rotate(${rot}deg)`;
        }
      },
      dispose: () => {
        container.replaceChildren();
      }
    };
  }

  if (!fileItem.file) {
    throw new Error("Local file handle missing");
  }

  const url = ctx.createObjectUrl(fileItem.file);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error(`Browser cannot decode ${fileItem.ext} natively.`));
    el.src = url;
  });

  if (ctx.signal.aborted) return { dispose: () => {} };

  let zoom = 1;
  let rotation = 0;
  let channel: ChannelMode = "rgba";
  let showChecker = false;
  let showHistogram = false;
  let showCrop = false;

  const wrap = document.createElement("div");
  wrap.className = "img-viewport";

  const frame = document.createElement("div");
  frame.className = "img-canvas-frame";

  const canvas = document.createElement("canvas");
  canvas.className = "preview-image-canvas";
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;

  const cropOverlay = document.createElement("div");
  cropOverlay.className = "img-crop-overlay";
  cropOverlay.hidden = true;
  cropOverlay.innerHTML = `<div class="img-crop-box"><span>Crop Region Preview (Rule of Thirds)</span></div>`;

  const histDrawer = document.createElement("div");
  histDrawer.className = "img-histogram-card";
  histDrawer.hidden = true;
  const histCanvas = document.createElement("canvas");
  histCanvas.width = 256;
  histCanvas.height = 88;
  histDrawer.innerHTML = `<div class="hist-title">RGB / Luminance Histogram</div>`;
  histDrawer.appendChild(histCanvas);

  frame.append(canvas, cropOverlay);
  wrap.append(frame, histDrawer);
  container.appendChild(wrap);

  // Extract genuine pixel buffer for channel filtering and histogram
  const offscreen = document.createElement("canvas");
  offscreen.width = img.naturalWidth;
  offscreen.height = img.naturalHeight;
  const offCtx = offscreen.getContext("2d", { willReadFrequently: true });
  let sourceImageData: ImageData | null = null;
  if (offCtx) {
    offCtx.drawImage(img, 0, 0);
    try {
      sourceImageData = offCtx.getImageData(0, 0, offscreen.width, offscreen.height);
    } catch {
      sourceImageData = null;
    }
  }

  function renderHistogram() {
    if (!sourceImageData) return;
    const hctx = histCanvas.getContext("2d");
    if (!hctx) return;
    const rBins = new Uint32Array(256);
    const gBins = new Uint32Array(256);
    const bBins = new Uint32Array(256);
    const data = sourceImageData.data;
    const step = Math.max(1, Math.floor(data.length / (4 * 40000))) * 4;
    for (let i = 0; i < data.length; i += step) {
      rBins[data[i]]++;
      gBins[data[i + 1]]++;
      bBins[data[i + 2]]++;
    }
    let maxVal = 1;
    for (let i = 0; i < 256; i++) {
      if (rBins[i] > maxVal) maxVal = rBins[i];
      if (gBins[i] > maxVal) maxVal = gBins[i];
      if (bBins[i] > maxVal) maxVal = bBins[i];
    }
    hctx.clearRect(0, 0, 256, 88);
    hctx.fillStyle = "#141416";
    hctx.fillRect(0, 0, 256, 88);
    const drawCurve = (bins: Uint32Array, color: string) => {
      hctx.beginPath();
      hctx.moveTo(0, 88);
      for (let i = 0; i < 256; i++) {
        const y = 88 - Math.round((bins[i] / maxVal) * 80);
        hctx.lineTo(i, y);
      }
      hctx.lineTo(255, 88);
      hctx.closePath();
      hctx.fillStyle = color;
      hctx.fill();
    };
    drawCurve(rBins, "rgba(235, 95, 95, 0.38)");
    drawCurve(gBins, "rgba(110, 210, 145, 0.38)");
    drawCurve(bBins, "rgba(105, 165, 240, 0.38)");
  }

  function paintCanvas() {
    const c2d = canvas.getContext("2d");
    if (!c2d) return;
    const rotated = rotation % 180 !== 0;
    const targetW = rotated ? img.naturalHeight : img.naturalWidth;
    const targetH = rotated ? img.naturalWidth : img.naturalHeight;
    canvas.width = targetW;
    canvas.height = targetH;

    c2d.save();
    c2d.clearRect(0, 0, targetW, targetH);
    c2d.translate(targetW / 2, targetH / 2);
    c2d.rotate((rotation * Math.PI) / 180);

    if (channel === "rgba" || !sourceImageData) {
      c2d.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    } else {
      const tmp = document.createElement("canvas");
      tmp.width = img.naturalWidth;
      tmp.height = img.naturalHeight;
      const tctx = tmp.getContext("2d");
      if (tctx) {
        const filtered = new ImageData(new Uint8ClampedArray(sourceImageData.data), sourceImageData.width, sourceImageData.height);
        const d = filtered.data;
        for (let i = 0; i < d.length; i += 4) {
          if (channel === "r") {
            d[i + 1] = 0;
            d[i + 2] = 0;
          } else if (channel === "g") {
            d[i] = 0;
            d[i + 2] = 0;
          } else if (channel === "b") {
            d[i] = 0;
            d[i + 1] = 0;
          } else if (channel === "luma") {
            const lum = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
            d[i] = lum;
            d[i + 1] = lum;
            d[i + 2] = lum;
          }
        }
        tctx.putImageData(filtered, 0, 0);
        c2d.drawImage(tmp, -img.naturalWidth / 2, -img.naturalHeight / 2);
      }
    }
    c2d.restore();
    frame.style.transform = `scale(${zoom})`;
  }

  function pushControls() {
    ctx.onControlsChange([
      { id: "img-rotate", kind: "button", label: `Rotate (${rotation}°)`, title: "Rotate 90° clockwise" },
      {
        id: "img-channel",
        kind: "select",
        label: "Channel",
        value: channel,
        options: [
          { value: "rgba", label: "RGB Full" },
          { value: "r", label: "Red Channel" },
          { value: "g", label: "Green Channel" },
          { value: "b", label: "Blue Channel" },
          { value: "luma", label: "Luminance" }
        ]
      },
      { id: "img-alpha", kind: "toggle", label: "Transparency", active: showChecker },
      { id: "img-hist", kind: "toggle", label: "Histogram", active: showHistogram },
      { id: "img-crop", kind: "toggle", label: "Crop Guide", active: showCrop }
    ]);
  }

  paintCanvas();
  renderHistogram();
  pushControls();

  const aspect = (img.naturalWidth / Math.max(1, img.naturalHeight)).toFixed(2);
  ctx.onMetadataUpdate({
    technical: {
      ...(fileItem.metadata?.technical || {}),
      "Dimensions": `${img.naturalWidth} × ${img.naturalHeight} px`,
      "Aspect Ratio": `${aspect}:1`,
      "Megapixels": `${((img.naturalWidth * img.naturalHeight) / 1_000_000).toFixed(2)} MP`
    }
  });
  ctx.onStatusChange(`${img.naturalWidth}×${img.naturalHeight} px`, "Native Image Renderer");

  return {
    setZoom: (z) => {
      zoom = z;
      frame.style.transform = `scale(${zoom})`;
    },
    onControlAction: (id, value) => {
      if (id === "img-rotate") {
        rotation = (rotation + 90) % 360;
        paintCanvas();
        pushControls();
      } else if (id === "img-channel" && typeof value === "string") {
        channel = value as ChannelMode;
        paintCanvas();
        pushControls();
      } else if (id === "img-alpha") {
        showChecker = !showChecker;
        frame.classList.toggle("checkerboard", showChecker);
        pushControls();
      } else if (id === "img-hist") {
        showHistogram = !showHistogram;
        histDrawer.hidden = !showHistogram;
        pushControls();
      } else if (id === "img-crop") {
        showCrop = !showCrop;
        cropOverlay.hidden = !showCrop;
        pushControls();
      }
    },
    captureScreenshot: async () => {
      return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    },
    dispose: () => {
      container.replaceChildren();
    }
  };
}
