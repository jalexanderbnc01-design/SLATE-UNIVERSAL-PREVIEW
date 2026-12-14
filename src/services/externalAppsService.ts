import type { ExternalAppAdapter, ExternalAppId } from "../core/types";

export interface NativeExecutionRequest {
  appId: ExternalAppId;
  command: string;
  args: string[];
  inputFile: File;
  targetFormat: string;
  signal?: AbortSignal;
}

export interface NativeExecutionResult {
  ok: boolean;
  blob?: Blob;
  mime?: string;
  outputFileName?: string;
  stdout?: string;
  error?: string;
}

export interface SlateNativeHost {
  version: string;
  hostKind: "electron" | "slate-desktop";
  detectApps: () => Promise<
    Partial<
      Record<
        ExternalAppId,
        {
          installedVersion: string;
          executablePath: string;
          connected: boolean;
        }
      >
    >
  >;
  executeConversion: (req: NativeExecutionRequest) => Promise<NativeExecutionResult>;
}

declare global {
  interface Window {
    SlateNativeHost?: SlateNativeHost;
  }
}

const SHELL_METACHARS = /[;&|$`<>!\r\n\0]/;

export function validateSafeNativeArgs(args: string[]): { safe: boolean; reason?: string } {
  if (!Array.isArray(args)) return { safe: false, reason: "Command arguments must be a parameterized array." };
  for (const arg of args) {
    if (typeof arg !== "string") return { safe: false, reason: "Non-string argument rejected." };
    if (SHELL_METACHARS.test(arg)) {
      return { safe: false, reason: `Unsafe shell character detected in argument: ${arg}` };
    }
    if (/(^|[\\/])\.\.([\\/]|$)/.test(arg)) {
      return { safe: false, reason: `Path traversal sequence (..) rejected in argument: ${arg}` };
    }
    if (/^(file|javascript|vbscript):/i.test(arg.trim())) {
      return { safe: false, reason: `Blocked URI scheme in argument: ${arg}` };
    }
  }
  return { safe: true };
}

const initialAdapters: ExternalAppAdapter[] = [
  {
    id: "ffmpeg",
    name: "FFmpeg",
    installedVersion: "Not detected (Browser-only mode)",
    executablePath: "Unavailable — requires Slate Desktop / Electron Host",
    supportedFormats: ["MP4", "MKV", "AVI", "WMV", "MOV", "MP3", "WAV", "FLAC", "OPUS", "OGG"],
    availableCommands: ["transcode-h264", "extract-wav", "remux-mp4", "probe-streams"],
    connectionStatus: "Unavailable (Browser Runtime)",
    capabilities: ["Hardware-accelerated transcoding", "Container remuxing", "Audio stream extraction", "Frame-accurate thumbnails"],
    permissions: ["Read approved input artifact", "Write isolated preview output"],
    lastExecution: null,
    lastError: null
  },
  {
    id: "libreoffice",
    name: "LibreOffice (soffice headless)",
    installedVersion: "Not detected (Browser-only mode)",
    executablePath: "Unavailable — requires Slate Desktop / Electron Host",
    supportedFormats: ["DOC", "DOCX", "ODT", "RTF", "PPT", "PPTX", "ODP", "XLS", "XLSX", "ODS"],
    availableCommands: ["--headless --convert-to pdf", "--headless --convert-to html", "--headless --convert-to csv"],
    connectionStatus: "Unavailable (Browser Runtime)",
    capabilities: ["Fidelity PDF export for Office documents", "Legacy .doc / .ppt conversion", "Headless slide rasterization"],
    permissions: ["Sandboxed headless profile", "No outbound macro network access"],
    lastExecution: null,
    lastError: null
  },
  {
    id: "blender",
    name: "Blender",
    installedVersion: "Not detected (Browser-only mode)",
    executablePath: "Unavailable — requires Slate Desktop / Electron Host",
    supportedFormats: ["BLEND", "FBX", "OBJ", "GLB", "GLTF", "DAE", "STL", "PLY"],
    availableCommands: ["--background --python export_glb.py", "render-preview-png"],
    connectionStatus: "Unavailable (Browser Runtime)",
    capabilities: ["Proprietary .blend scene export to GLB", "Shader baking & Cycles thumbnail renders"],
    permissions: ["Disable Python auto-run scripts (--disable-autoexec)", "Read-only asset directory"],
    lastExecution: null,
    lastError: null
  },
  {
    id: "freecad",
    name: "FreeCAD",
    installedVersion: "Not detected (Browser-only mode)",
    executablePath: "Unavailable — requires Slate Desktop / Electron Host",
    supportedFormats: ["STEP", "STP", "IGES", "IGS", "BREP", "DXF", "DWG", "FCSTD"],
    availableCommands: ["freecadcmd tessellate-step", "export-gltf", "export-stl"],
    connectionStatus: "Unavailable (Browser Runtime)",
    capabilities: ["B-Rep CAD tessellation to GLB/STL", "Engineering solid volume & mass properties"],
    permissions: ["Read approved CAD bundle", "Write separate mesh artifact"],
    lastExecution: null,
    lastError: null
  },
  {
    id: "opencascade",
    name: "Open Cascade (OCCT)",
    installedVersion: "Not detected (Browser-only mode)",
    executablePath: "Unavailable — requires Slate Desktop / Electron Host",
    supportedFormats: ["STEP", "STP", "IGES", "IGS", "BREP"],
    availableCommands: ["occt-tessellate", "occt-validate-brep"],
    connectionStatus: "Unavailable (Browser Runtime)",
    capabilities: ["Exact NURBS/B-Rep topological validation", "STEP AP214/AP242 mesh export"],
    permissions: ["Read approved STEP/IGES file", "Memory-bounded tessellation"],
    lastExecution: null,
    lastError: null
  },
  {
    id: "ifcopenshell",
    name: "IfcOpenShell",
    installedVersion: "Not detected (Browser-only mode)",
    executablePath: "Unavailable — requires Slate Desktop / Electron Host",
    supportedFormats: ["IFC", "IFCZIP"],
    availableCommands: ["IfcConvert --use-element-guids", "extract-quantities"],
    connectionStatus: "Unavailable (Browser Runtime)",
    capabilities: ["Full IFC2x3 / IFC4 geometry meshing to GLB", "BIM property set & quantity takeoff extraction"],
    permissions: ["Read approved IFC model", "Write derived GLB + JSON properties"],
    lastExecution: null,
    lastError: null
  },
  {
    id: "gdal",
    name: "GDAL / OGR",
    installedVersion: "Not detected (Browser-only mode)",
    executablePath: "Unavailable — requires Slate Desktop / Electron Host",
    supportedFormats: ["GEOTIFF", "GPKG", "SHP", "KML", "KMZ", "GEOJSON"],
    availableCommands: ["ogr2ogr -f GeoJSON", "gdal_translate -of PNG", "gdalinfo -json"],
    connectionStatus: "Unavailable (Browser Runtime)",
    capabilities: ["GeoTIFF CRS reprojection & COG preview", "Vector format translation to WGS84 GeoJSON"],
    permissions: ["Read approved geospatial layers", "Sidecar .dbf/.prj read scope"],
    lastExecution: null,
    lastError: null
  },
  {
    id: "pdal",
    name: "PDAL",
    installedVersion: "Not detected (Browser-only mode)",
    executablePath: "Unavailable — requires Slate Desktop / Electron Host",
    supportedFormats: ["LAS", "LAZ", "E57", "PCD", "PLY", "XYZ"],
    availableCommands: ["pdal translate --writers.las", "pdal info --summary"],
    connectionStatus: "Unavailable (Browser Runtime)",
    capabilities: ["LAZ / E57 point cloud decompression", "Spatial decimation & CRS transformation"],
    permissions: ["Read approved point cloud", "Write uncompressed preview subset"],
    lastExecution: null,
    lastError: null
  },
  {
    id: "imagemagick",
    name: "ImageMagick",
    installedVersion: "Not detected (Browser-only mode)",
    executablePath: "Unavailable — requires Slate Desktop / Electron Host",
    supportedFormats: ["PSD", "PSB", "TIFF", "HEIC", "EXR", "HDR", "DDS", "TGA", "EPS", "PNG", "WEBP"],
    availableCommands: ["magick convert", "magick identify -json"],
    connectionStatus: "Unavailable (Browser Runtime)",
    capabilities: ["PSD composite flatten to PNG", "CMYK/ICC color-managed raster conversion", "DDS/HEIC transcode"],
    permissions: ["Disable PostScript/delegate policy escapes", "Bounded memory/disk resource policy"],
    lastExecution: null,
    lastError: null
  },
  {
    id: "inkscape",
    name: "Inkscape",
    installedVersion: "Not detected (Browser-only mode)",
    executablePath: "Unavailable — requires Slate Desktop / Electron Host",
    supportedFormats: ["SVG", "EPS", "AI", "PDF"],
    availableCommands: ["inkscape --export-type=png", "inkscape --export-plain-svg"],
    connectionStatus: "Unavailable (Browser Runtime)",
    capabilities: ["Illustrator .AI / .EPS vector export to Plain SVG", "High-DPI technical vector rasterization"],
    permissions: ["Read approved vector input", "Write isolated preview SVG/PNG"],
    lastExecution: null,
    lastError: null
  }
];

class ExternalAppsManager {
  private adapters: ExternalAppAdapter[] = initialAdapters.map((a) => ({ ...a }));

  listAdapters(): ExternalAppAdapter[] {
    return this.adapters.map((a) => ({ ...a }));
  }

  getAdapter(id: ExternalAppId): ExternalAppAdapter | undefined {
    return this.adapters.find((a) => a.id === id);
  }

  findAdapterForConversion(sourceExt: string): ExternalAppAdapter | undefined {
    const up = sourceExt.toUpperCase();
    return this.adapters.find((a) => a.supportedFormats.includes(up));
  }

  hasNativeHost(): boolean {
    return typeof window !== "undefined" && Boolean(window.SlateNativeHost);
  }

  async refreshStatus(): Promise<ExternalAppAdapter[]> {
    const host = typeof window !== "undefined" ? window.SlateNativeHost : undefined;
    if (!host) {
      this.adapters.forEach((a) => {
        a.connectionStatus = "Unavailable (Browser Runtime)";
      });
      return this.listAdapters();
    }
    try {
      const detected = await host.detectApps();
      for (const app of this.adapters) {
        const info = detected[app.id];
        if (info && info.connected) {
          app.installedVersion = info.installedVersion;
          app.executablePath = info.executablePath;
          app.connectionStatus = "Connected (Verified)";
          app.lastError = null;
        } else {
          app.connectionStatus = "Disconnected";
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      for (const app of this.adapters) {
        app.connectionStatus = "Error";
        app.lastError = msg;
      }
    }
    return this.listAdapters();
  }

  async executeNativeConversion(req: NativeExecutionRequest): Promise<NativeExecutionResult> {
    const app = this.getAdapter(req.appId);
    if (!app) {
      return { ok: false, error: `Unknown external adapter: ${req.appId}` };
    }

    const argCheck = validateSafeNativeArgs([req.command, req.targetFormat, ...req.args]);
    if (!argCheck.safe) {
      app.lastError = argCheck.reason || "Command rejected by parameter sanitizer";
      return { ok: false, error: app.lastError };
    }

    const host = typeof window !== "undefined" ? window.SlateNativeHost : undefined;
    if (!host) {
      const msg = `${app.name} is unavailable in browser-only runtime. Connect a verified Slate Desktop / Electron host to execute native conversions.`;
      app.lastError = msg;
      return { ok: false, error: msg };
    }

    if (app.connectionStatus !== "Connected (Verified)") {
      const msg = `${app.name} is not connected or verified on this host.`;
      app.lastError = msg;
      return { ok: false, error: msg };
    }

    try {
      const result = await host.executeConversion(req);
      app.lastExecution = new Date().toLocaleTimeString();
      app.lastError = result.ok ? null : result.error || "Unknown native execution failure";
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      app.lastExecution = new Date().toLocaleTimeString();
      app.lastError = msg;
      return { ok: false, error: msg };
    }
  }
}

export const externalAppsService = new ExternalAppsManager();
