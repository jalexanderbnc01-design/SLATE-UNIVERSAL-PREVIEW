import { getFormatDefinition } from "./compatibilityRegistry";
import { detectFileSignature } from "./fileDetector";
import type { FileSessionItem } from "./types";
import { computeSha256, extractBinaryMetadata, formatGeneralMetadata } from "../services/metadataService";
import { localStore } from "../services/storageService";
import { generateThumbnail } from "../services/thumbnailService";

export function extFromName(name: string): string {
  const parts = name.split(".");
  return parts.length > 1 ? parts.pop()!.toUpperCase() : "FILE";
}

export function humanSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${(bytes / 1073741824).toFixed(2)} GB`;
}

export function createDemoLibrary(): FileSessionItem[] {
  const now = Date.now();
  const defs: Array<{
    id: string;
    name: string;
    ext: string;
    sizeLabel: string;
    sizeBytes: number;
    modifiedLabel: string;
    demoKind: FileSessionItem["demoKind"];
  }> = [
    { id: "concept", name: "Atrium_Concept.glb", ext: "GLB", sizeLabel: "24.8 MB", sizeBytes: 26004684, modifiedLabel: "Oct 24, 2026", demoKind: "atrium" },
    { id: "portfolio", name: "Architecture_Portfolio.pdf", ext: "PDF", sizeLabel: "8.2 MB", sizeBytes: 8598323, modifiedLabel: "Oct 23, 2026", demoKind: "portfolio" },
    { id: "video", name: "Mountain_Reel.mp4", ext: "MP4", sizeLabel: "186 MB", sizeBytes: 195035136, modifiedLabel: "Oct 21, 2026", demoKind: "video" },
    { id: "audio", name: "Slate_Test_Tone.mp3", ext: "MP3", sizeLabel: "Synthetic sample", sizeBytes: 348160, modifiedLabel: "Oct 21, 2026", demoKind: "audio" },
    { id: "schedule", name: "Material_Schedule.xlsx", ext: "XLSX", sizeLabel: "234 KB", sizeBytes: 239616, modifiedLabel: "Oct 18, 2026", demoKind: "schedule" },
    { id: "code", name: "preview.config.json", ext: "JSON", sizeLabel: "12 KB", sizeBytes: 12288, modifiedLabel: "Oct 17, 2026", demoKind: "code" },
    { id: "render", name: "Atrium_Render.webp", ext: "WEBP", sizeLabel: "3.1 MB", sizeBytes: 3250585, modifiedLabel: "Oct 16, 2026", demoKind: "render" }
  ];

  return defs.map((d, idx) => {
    const fmt = getFormatDefinition(d.ext);
    const item: FileSessionItem = {
      id: d.id,
      name: d.name,
      ext: d.ext,
      category: fmt.category,
      mime: "application/octet-stream",
      sizeBytes: d.sizeBytes,
      sizeLabel: d.sizeLabel,
      modifiedAt: now - idx * 86400_000,
      modifiedLabel: d.modifiedLabel,
      relativePath: `Demo Library/${d.name}`,
      sourceLabel: "Demo Library",
      demo: true,
      demoKind: d.demoKind,
      compatibilityLevel: fmt.compatibilityLevel,
      supportStatus: fmt.supportStatus,
      favorite: false,
      collections: ["Workspace"],
      lastOpenedAt: 0,
      activity: [{ timestamp: new Date().toLocaleTimeString(), event: "Registered", detail: "Built-in demo item", level: "info" }]
    };
    item.metadata = {
      general: formatGeneralMetadata(item),
      technical: {
        "Sample Type": "Procedural / Illustrative",
        "Renderer Target": fmt.library
      },
      structure: [],
      dependencies: []
    };
    return item;
  });
}

export async function ingestLocalFiles(
  fileList: FileList | File[],
  existingItems: FileSessionItem[],
  sourceLabel: FileSessionItem["sourceLabel"] = "Local File",
  collectionTag?: string
): Promise<{ added: FileSessionItem[]; skipped: number }> {
  const existingKeys = new Set(existingItems.filter((f) => !f.demo).map((f) => `${f.name}|${f.sizeBytes}`));
  const added: FileSessionItem[] = [];
  let skipped = 0;

  for (const file of Array.from(fileList)) {
    const key = `${file.name}|${file.size}`;
    if (existingKeys.has(key)) {
      skipped++;
      continue;
    }
    existingKeys.add(key);

    const ext = extFromName(file.name);
    const fmt = getFormatDefinition(ext);
    const headBuf = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
    const signature = detectFileSignature(headBuf, ext, file.type);

    const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    const item: FileSessionItem = {
      id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: file.name,
      ext,
      category: fmt.category,
      mime: file.type || "application/octet-stream",
      sizeBytes: file.size,
      sizeLabel: humanSize(file.size),
      modifiedAt: file.lastModified || Date.now(),
      modifiedLabel: new Date(file.lastModified || Date.now()).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric"
      }),
      relativePath: relPath,
      sourceLabel,
      demo: false,
      file,
      signature,
      compatibilityLevel: fmt.compatibilityLevel,
      supportStatus: fmt.supportStatus,
      favorite: false,
      collections: collectionTag ? [collectionTag] : [],
      lastOpenedAt: Date.now(),
      activity: [
        {
          timestamp: new Date().toLocaleTimeString(),
          event: "Imported",
          detail: `${humanSize(file.size)} · Signature: ${signature.detectedType}`,
          level: signature.mismatchWarning ? "warn" : "info"
        }
      ]
    };

    // Compute SHA-256 asynchronously for files <= 64MB and restore persisted IndexedDB metadata
    try {
      const hashInput = file.size <= 32 * 1024 * 1024 ? new Uint8Array(await file.arrayBuffer()) : headBuf;
      item.hashSha256 = await computeSha256(hashInput);
      const persisted = await localStore.getFileMeta(item.hashSha256);
      if (persisted) {
        if (typeof persisted.favorite === "boolean") item.favorite = persisted.favorite;
        if (Array.isArray(persisted.collections)) item.collections = persisted.collections;
        if (persisted.thumbnailDataUrl) item.thumbnailDataUrl = persisted.thumbnailDataUrl;
      }
      const binMeta = extractBinaryMetadata(item, hashInput);
      item.metadata = {
        general: formatGeneralMetadata(item),
        technical: binMeta.technical || {},
        structure: binMeta.structure || [],
        dependencies: binMeta.dependencies || []
      };
    } catch {
      item.metadata = {
        general: formatGeneralMetadata(item),
        technical: {},
        structure: [],
        dependencies: []
      };
    }

    if (signature.mismatchWarning) {
      item.activity.push({
        timestamp: new Date().toLocaleTimeString(),
        event: "Signature mismatch",
        detail: signature.mismatchWarning,
        level: "warn"
      });
    }

    void generateThumbnail(item);
    added.push(item);
  }

  return { added, skipped };
}

export async function ingestHostOpenedFiles(
  opened: Array<{ file: File; localPath?: string; sourceLabel?: FileSessionItem["sourceLabel"] }>,
  existingItems: FileSessionItem[],
  collectionTag?: string
): Promise<{ added: FileSessionItem[]; skipped: number }> {
  const pathByKey = new Map<string, { localPath?: string; sourceLabel?: FileSessionItem["sourceLabel"] }>();
  const filesToIngest: File[] = [];
  for (const entry of opened) {
    filesToIngest.push(entry.file);
    pathByKey.set(`${entry.file.name}|${entry.file.size}`, {
      localPath: entry.localPath,
      sourceLabel: entry.sourceLabel
    });
  }
  const result = await ingestLocalFiles(filesToIngest, existingItems, opened[0]?.sourceLabel || "Windows Explorer", collectionTag);
  for (const item of result.added) {
    const extra = pathByKey.get(`${item.name}|${item.sizeBytes}`);
    if (extra?.localPath) {
      item.localPath = extra.localPath;
      item.relativePath = extra.localPath;
      if (item.metadata) item.metadata.general["Local Path"] = extra.localPath;
    }
    if (extra?.sourceLabel) {
      item.sourceLabel = extra.sourceLabel;
      if (item.metadata) item.metadata.general["Source"] = extra.sourceLabel;
    }
  }
  return result;
}

export async function loadSampleFileFromPublic(samplePath: string, fileName: string): Promise<File | null> {
  try {
    const res = await fetch(samplePath);
    if (!res.ok) return null;
    const blob = await res.blob();
    return new File([blob], fileName, { type: blob.type || "application/octet-stream", lastModified: Date.now() });
  } catch {
    return null;
  }
}
