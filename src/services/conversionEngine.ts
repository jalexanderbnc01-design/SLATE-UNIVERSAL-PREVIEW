import { marked } from "marked";
import * as yaml from "js-yaml";
import type { ConversionJob, ConversionSettings, ExternalAppId, FileSessionItem } from "../core/types";
import { externalAppsService } from "./externalAppsService";
import { CURRENT_RENDERER_CACHE_VERSION, previewCacheService } from "./previewCacheService";
import { sanitizeHtml } from "./securityService";

export interface ConversionRouteOption {
  targetFormat: string;
  providerId: string;
  providerLabel: string;
  available: boolean;
  requiresNativeApp?: ExternalAppId;
  reasonIfUnavailable?: string;
}

function encodeWavFromAudioBuffer(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = length * blockAlign;
  const out = new ArrayBuffer(44 + dataSize);
  const view = new DataView(out);

  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) channels.push(buffer.getChannelData(c));
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([out], { type: "audio/wav" });
}

function convertObjToAsciiStl(objText: string, solidName: string): string {
  const verts: Array<[number, number, number]> = [];
  const faces: Array<[number, number, number]> = [];

  for (const raw of objText.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("v ")) {
      const p = line.split(/\s+/);
      if (p.length >= 4) verts.push([Number(p[1]) || 0, Number(p[2]) || 0, Number(p[3]) || 0]);
    } else if (line.startsWith("f ")) {
      const tokens = line.slice(2).trim().split(/\s+/);
      const idxs = tokens
        .map((t) => {
          const vi = Number.parseInt(t.split("/")[0], 10);
          return vi < 0 ? verts.length + vi : vi - 1;
        })
        .filter((i) => i >= 0 && i < verts.length);
      for (let i = 1; i + 1 < idxs.length; i++) {
        faces.push([idxs[0], idxs[i], idxs[i + 1]]);
      }
    }
  }

  const lines = [`solid ${solidName.replace(/[^a-zA-Z0-9_-]/g, "_")}`];
  for (const [a, b, c] of faces) {
    const va = verts[a];
    const vb = verts[b];
    const vc = verts[c];
    const ux = vb[0] - va[0];
    const uy = vb[1] - va[1];
    const uz = vb[2] - va[2];
    const vx = vc[0] - va[0];
    const vy = vc[1] - va[1];
    const vz = vc[2] - va[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    lines.push(
      `  facet normal ${nx.toExponential(5)} ${ny.toExponential(5)} ${nz.toExponential(5)}`,
      "    outer loop",
      `      vertex ${va[0]} ${va[1]} ${va[2]}`,
      `      vertex ${vb[0]} ${vb[1]} ${vb[2]}`,
      `      vertex ${vc[0]} ${vc[1]} ${vc[2]}`,
      "    endloop",
      "  endfacet"
    );
  }
  lines.push(`endsolid ${solidName.replace(/[^a-zA-Z0-9_-]/g, "_")}`);
  return lines.join("\n");
}

export function getAvailableConversions(ext: string): ConversionRouteOption[] {
  const up = ext.toUpperCase();
  const options: ConversionRouteOption[] = [];

  if (["PNG", "JPG", "JPEG", "WEBP", "BMP", "GIF", "AVIF"].includes(up)) {
    for (const fmt of ["PNG", "WEBP", "JPG"]) {
      if (fmt !== up) {
        options.push({
          targetFormat: fmt,
          providerId: "browser-canvas2d",
          providerLabel: "Browser Canvas2D Encoder",
          available: true
        });
      }
    }
  }
  if (up === "SVG") {
    options.push({
      targetFormat: "PNG",
      providerId: "browser-canvas2d",
      providerLabel: "Browser SVG -> Canvas2D Rasterizer",
      available: true
    });
  }
  if (["CSV", "TSV"].includes(up)) {
    options.push({ targetFormat: "JSON", providerId: "browser-sheetjs", providerLabel: "SheetJS Local Converter", available: true });
  }
  if (["XLSX", "XLS", "ODS"].includes(up)) {
    options.push(
      { targetFormat: "CSV", providerId: "browser-sheetjs", providerLabel: "SheetJS Local Converter", available: true },
      { targetFormat: "JSON", providerId: "browser-sheetjs", providerLabel: "SheetJS Local Converter", available: true }
    );
  }
  if (up === "JSON") {
    options.push(
      { targetFormat: "CSV", providerId: "browser-sheetjs", providerLabel: "SheetJS Array -> CSV", available: true },
      { targetFormat: "YAML", providerId: "browser-jsyaml", providerLabel: "js-yaml Formatter", available: true }
    );
  }
  if (up === "YAML" || up === "YML") {
    options.push({ targetFormat: "JSON", providerId: "browser-jsyaml", providerLabel: "js-yaml -> JSON", available: true });
  }
  if (up === "MD" || up === "MDX") {
    options.push({ targetFormat: "HTML", providerId: "browser-marked", providerLabel: "Marked + DOMPurify Safe HTML", available: true });
  }
  if (["MP3", "OGG", "M4A", "AAC", "WEBM", "FLAC"].includes(up)) {
    options.push({ targetFormat: "WAV", providerId: "browser-webaudio", providerLabel: "Web Audio PCM WAV Encoder", available: true });
  }
  if (up === "OBJ") {
    options.push({ targetFormat: "STL", providerId: "browser-mesh", providerLabel: "Slate Mesh OBJ -> ASCII STL", available: true });
  }
  if (up === "GEOJSON") {
    options.push({ targetFormat: "CSV", providerId: "browser-gis", providerLabel: "Slate GIS Attributes -> CSV", available: true });
  }

  // Native Desktop Adapter routes (truthfully marked unavailable unless verified)
  const nativeRoutes: Array<{ exts: string[]; target: string; app: ExternalAppId }> = [
    { exts: ["DWG", "DGN"], target: "DXF", app: "freecad" },
    { exts: ["STEP", "STP", "IGES", "IGS", "BREP"], target: "GLB", app: "opencascade" },
    { exts: ["IFC", "RVT", "RFA"], target: "GLB", app: "ifcopenshell" },
    { exts: ["BLEND"], target: "GLB", app: "blender" },
    { exts: ["DOC", "ODT", "PPT", "ODP", "DOCX", "PPTX"], target: "PDF", app: "libreoffice" },
    { exts: ["MKV", "AVI", "WMV", "MOV", "MP4"], target: "MP4", app: "ffmpeg" },
    { exts: ["LAZ", "E57"], target: "LAS", app: "pdal" },
    { exts: ["GEOTIFF", "SHP"], target: "GEOJSON", app: "gdal" },
    { exts: ["PSD", "PSB", "TIFF", "HEIC"], target: "PNG", app: "imagemagick" },
    { exts: ["EPS", "AI"], target: "SVG", app: "inkscape" }
  ];

  for (const r of nativeRoutes) {
    if (r.exts.includes(up)) {
      const adapter = externalAppsService.getAdapter(r.app);
      const connected = adapter?.connectionStatus === "Connected (Verified)";
      options.push({
        targetFormat: r.target,
        providerId: `native:${r.app}`,
        providerLabel: `${adapter?.name || r.app} (Desktop Adapter)`,
        available: connected,
        requiresNativeApp: r.app,
        reasonIfUnavailable: connected
          ? undefined
          : `${adapter?.name || r.app} is disconnected (Browser-only runtime). Requires Slate Desktop / Electron host.`
      });
    }
  }

  return options;
}

class UniversalConversionManager {
  private jobs: ConversionJob[] = [];
  private controllers = new Map<string, AbortController>();
  private listeners = new Set<() => void>();

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  listJobs(): ConversionJob[] {
    return this.jobs.map((j) => ({ ...j }));
  }

  clearCompleted(): void {
    this.jobs = this.jobs.filter((j) => j.status === "Queued" || j.status === "Processing");
    this.emit();
  }

  cancelJob(jobId: string): boolean {
    const job = this.jobs.find((j) => j.id === jobId);
    if (!job) return false;
    const ac = this.controllers.get(jobId);
    ac?.abort();
    if (job.status === "Queued" || job.status === "Processing") {
      job.status = "Cancelled";
      job.error = "Cancelled by user";
      job.completedAt = new Date().toLocaleTimeString();
      this.controllers.delete(jobId);
      this.emit();
      return true;
    }
    return false;
  }

  async runConversion(
    item: FileSessionItem,
    route: ConversionRouteOption,
    settings: ConversionSettings = { quality: 0.92 }
  ): Promise<ConversionJob> {
    const id = `conv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const controller = new AbortController();
    this.controllers.set(id, controller);

    const job: ConversionJob = {
      id,
      sourceFileId: item.id,
      sourceName: item.name,
      sourceFormat: item.ext.toUpperCase(),
      targetFormat: route.targetFormat.toUpperCase(),
      providerId: route.providerId,
      providerLabel: route.providerLabel,
      providerAvailable: route.available,
      settings,
      status: "Queued",
      progress: 0,
      createdAt: new Date().toLocaleTimeString()
    };

    this.jobs.unshift(job);
    this.emit();

    const checkCancelled = () => {
      if (controller.signal.aborted) {
        throw new DOMException("Conversion cancelled", "AbortError");
      }
    };

    try {
      job.status = "Processing";
      job.progress = 12;
      this.emit();

      // Check preview cache unless bypassed
      if (item.hashSha256 && !settings.bypassCache) {
        const cached = await previewCacheService.getEntry(
          item.hashSha256,
          "conversion",
          job.targetFormat,
          CURRENT_RENDERER_CACHE_VERSION
        );
        if (cached?.artifactBlob) {
          checkCancelled();
          job.status = "Completed";
          job.progress = 100;
          job.cachedHit = true;
          job.outputBlob = cached.artifactBlob;
          job.outputMime = cached.artifactMime || cached.artifactBlob.type;
          job.outputSizeBytes = cached.artifactBlob.size;
          job.outputFileName = cached.artifactName || `${item.name}.${job.targetFormat.toLowerCase()}`;
          job.completedAt = new Date().toLocaleTimeString();
          this.controllers.delete(id);
          this.emit();
          return { ...job };
        }
      }

      if (route.requiresNativeApp) {
        if (!item.file) {
          throw new Error("Native adapter requires a real local file (not a procedural demo item).");
        }
        const nativeRes = await externalAppsService.executeNativeConversion({
          appId: route.requiresNativeApp,
          command: `convert-${job.targetFormat.toLowerCase()}`,
          args: ["--input", item.name, "--format", job.targetFormat.toLowerCase()],
          inputFile: item.file,
          targetFormat: job.targetFormat,
          signal: controller.signal
        });
        if (!nativeRes.ok || !nativeRes.blob) {
          throw new Error(nativeRes.error || `${route.providerLabel} unavailable.`);
        }
        job.outputBlob = nativeRes.blob;
        job.outputMime = nativeRes.mime || nativeRes.blob.type;
        job.outputFileName = nativeRes.outputFileName || `${item.name}.${job.targetFormat.toLowerCase()}`;
      } else {
        job.progress = 38;
        this.emit();
        checkCancelled();

        const blob = await this.executeLocalBrowserProvider(item, job.targetFormat, settings, controller.signal);
        checkCancelled();
        job.outputBlob = blob;
        job.outputMime = blob.type;
        const baseName = item.name.replace(/\.[^.]+$/, "");
        job.outputFileName = `${baseName}_converted.${job.targetFormat.toLowerCase()}`;
      }

      job.progress = 88;
      this.emit();
      checkCancelled();

      if (item.hashSha256 && job.outputBlob && job.outputFileName) {
        await previewCacheService.putConversionArtifact(
          item.hashSha256,
          item.name,
          job.targetFormat,
          job.outputFileName,
          job.outputBlob,
          CURRENT_RENDERER_CACHE_VERSION
        );
      }

      job.status = "Completed";
      job.progress = 100;
      job.outputSizeBytes = job.outputBlob.size;
      job.completedAt = new Date().toLocaleTimeString();
      item.activity.push({
        timestamp: job.completedAt,
        event: "Converted",
        detail: `${job.sourceFormat} -> ${job.targetFormat} via ${job.providerLabel} (original untouched)`,
        level: "info"
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        job.status = "Cancelled";
        job.error = "Cancelled and resources released.";
      } else {
        job.status = "Failed";
        job.error = err instanceof Error ? err.message : String(err);
      }
      job.completedAt = new Date().toLocaleTimeString();
    } finally {
      this.controllers.delete(id);
      this.emit();
    }

    return { ...job };
  }

  private async executeLocalBrowserProvider(
    item: FileSessionItem,
    target: string,
    settings: ConversionSettings,
    signal: AbortSignal
  ): Promise<Blob> {
    const ext = item.ext.toUpperCase();
    const readText = async () => {
      if (item.metadata?.extractedText) return item.metadata.extractedText;
      if (item.file) return item.file.text();
      throw new Error("No readable local source buffer.");
    };

    if ((ext === "CSV" || ext === "TSV") && target === "JSON") {
      const { read, utils } = await import("xlsx");
      const wb = read(await readText(), { type: "string" });
      const rows = utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
      return new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" });
    }

    if (["XLSX", "XLS", "ODS"].includes(ext) && (target === "CSV" || target === "JSON")) {
      if (!item.file) throw new Error("Spreadsheet file buffer unavailable.");
      const { read, utils } = await import("xlsx");
      const wb = read(await item.file.arrayBuffer(), { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      if (target === "CSV") {
        return new Blob([utils.sheet_to_csv(ws)], { type: "text/csv;charset=utf-8" });
      }
      return new Blob([JSON.stringify(utils.sheet_to_json(ws), null, 2)], { type: "application/json" });
    }

    if (ext === "JSON" && target === "CSV") {
      const parsed = JSON.parse(await readText());
      if (!Array.isArray(parsed)) throw new Error("JSON root must be an array of objects to export CSV.");
      const { utils } = await import("xlsx");
      return new Blob([utils.sheet_to_csv(utils.json_to_sheet(parsed))], { type: "text/csv;charset=utf-8" });
    }

    if (ext === "JSON" && target === "YAML") {
      const parsed = JSON.parse(await readText());
      return new Blob([yaml.dump(parsed)], { type: "text/yaml;charset=utf-8" });
    }

    if ((ext === "YAML" || ext === "YML") && target === "JSON") {
      const parsed = yaml.load(await readText());
      return new Blob([JSON.stringify(parsed, null, 2)], { type: "application/json" });
    }

    if ((ext === "MD" || ext === "MDX") && target === "HTML") {
      const html = sanitizeHtml(await marked.parse(await readText()));
      const doc = `<!doctype html><html><head><meta charset="utf-8"><title>${item.name}</title></head><body>${html}</body></html>`;
      return new Blob([doc], { type: "text/html;charset=utf-8" });
    }

    if (ext === "OBJ" && target === "STL") {
      const stlText = convertObjToAsciiStl(await readText(), item.name);
      return new Blob([stlText], { type: "model/stl" });
    }

    if (ext === "GEOJSON" && target === "CSV") {
      const root = JSON.parse(await readText()) as { features?: Array<{ properties?: Record<string, unknown>; geometry?: { type?: string } }> };
      const rows = (root.features || []).map((f, idx) => ({
        index: idx + 1,
        geometry_type: f.geometry?.type || "Unknown",
        ...(f.properties || {})
      }));
      const { utils } = await import("xlsx");
      return new Blob([utils.sheet_to_csv(utils.json_to_sheet(rows))], { type: "text/csv;charset=utf-8" });
    }

    if (["MP3", "OGG", "M4A", "AAC", "WEBM", "FLAC"].includes(ext) && target === "WAV") {
      if (!item.file) throw new Error("Audio binary buffer unavailable.");
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) throw new Error("Web Audio API unavailable.");
      const ctx = new AC();
      try {
        const buf = await item.file.arrayBuffer();
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
        const decoded = await ctx.decodeAudioData(buf);
        return encodeWavFromAudioBuffer(decoded);
      } finally {
        void ctx.close().catch(() => {});
      }
    }

    if (["PNG", "JPG", "JPEG", "WEBP", "BMP", "GIF", "AVIF", "SVG"].includes(ext) && ["PNG", "WEBP", "JPG"].includes(target)) {
      if (!item.file) throw new Error("Raster/SVG source file unavailable.");
      const url = URL.createObjectURL(item.file);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error("Browser failed to decode image."));
          el.src = url;
        });
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");

        let w = img.naturalWidth || 800;
        let h = img.naturalHeight || 600;
        if (settings.maxDimension && Math.max(w, h) > settings.maxDimension) {
          const scale = settings.maxDimension / Math.max(w, h);
          w = Math.round(w * scale);
          h = Math.round(h * scale);
        }

        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const c2d = canvas.getContext("2d");
        if (!c2d) throw new Error("Canvas2D unavailable.");
        if (target === "JPG" || settings.backgroundFill === "white") {
          c2d.fillStyle = "#ffffff";
          c2d.fillRect(0, 0, w, h);
        } else if (settings.backgroundFill === "dark") {
          c2d.fillStyle = "#0d1117";
          c2d.fillRect(0, 0, w, h);
        }
        c2d.drawImage(img, 0, 0, w, h);
        const mime = target === "PNG" ? "image/png" : target === "WEBP" ? "image/webp" : "image/jpeg";
        const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, mime, settings.quality ?? 0.92));
        if (!blob) throw new Error("Encoder returned empty artifact.");
        return blob;
      } finally {
        URL.revokeObjectURL(url);
      }
    }

    throw new Error(`No conversion provider available for ${ext} -> ${target}.`);
  }
}

export const conversionEngine = new UniversalConversionManager();
