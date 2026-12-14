import type { FileSessionItem } from "../core/types";
import { marked } from "marked";
import { sanitizeHtml } from "./securityService";

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function exportMetadataJson(item: FileSessionItem): void {
  const payload = {
    name: item.name,
    ext: item.ext,
    category: item.category,
    mime: item.mime,
    sizeBytes: item.sizeBytes,
    modifiedAt: new Date(item.modifiedAt).toISOString(),
    hashSha256: item.hashSha256,
    compatibilityLevel: item.compatibilityLevel,
    supportStatus: item.supportStatus,
    signature: item.signature,
    metadata: item.metadata
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  downloadBlob(blob, `${item.name}.metadata.json`);
}

export function exportExtractedText(item: FileSessionItem, text: string): void {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  downloadBlob(blob, `${item.name}.extracted.txt`);
}

export async function convertFileLocally(
  item: FileSessionItem,
  targetFormat: "json" | "csv" | "html" | "png" | "webp" | "jpg",
  getText: () => Promise<string>
): Promise<{ ok: boolean; message: string }> {
  const ext = item.ext.toUpperCase();

  if ((ext === "CSV" || ext === "TSV") && targetFormat === "json") {
    const { read, utils } = await import("xlsx");
    const raw = await getText();
    const wb = read(raw, { type: "string" });
    const first = wb.Sheets[wb.SheetNames[0]];
    const rows = utils.sheet_to_json(first);
    downloadBlob(new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" }), `${item.name}.json`);
    return { ok: true, message: "Converted CSV/TSV to JSON locally." };
  }

  if ((ext === "XLSX" || ext === "XLS" || ext === "ODS") && (targetFormat === "csv" || targetFormat === "json") && item.file) {
    const { read, utils } = await import("xlsx");
    const buf = await item.file.arrayBuffer();
    const wb = read(buf, { type: "array" });
    const first = wb.Sheets[wb.SheetNames[0]];
    if (targetFormat === "csv") {
      const csv = utils.sheet_to_csv(first);
      downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), `${item.name}.csv`);
      return { ok: true, message: "Exported first sheet as CSV." };
    }
    const json = utils.sheet_to_json(first);
    downloadBlob(new Blob([JSON.stringify(json, null, 2)], { type: "application/json" }), `${item.name}.json`);
    return { ok: true, message: "Exported first sheet as JSON." };
  }

  if (ext === "JSON" && targetFormat === "csv") {
    const raw = await getText();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return { ok: false, message: "JSON root must be an array of objects to export CSV." };
    }
    const { utils } = await import("xlsx");
    const ws = utils.json_to_sheet(parsed);
    const csv = utils.sheet_to_csv(ws);
    downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), `${item.name}.csv`);
    return { ok: true, message: "Converted JSON array to CSV." };
  }

  if ((ext === "MD" || ext === "MDX") && targetFormat === "html") {
    const raw = await getText();
    const html = sanitizeHtml(await marked.parse(raw));
    const doc = `<!doctype html><html><head><meta charset="utf-8"><title>${item.name}</title></head><body>${html}</body></html>`;
    downloadBlob(new Blob([doc], { type: "text/html;charset=utf-8" }), `${item.name}.html`);
    return { ok: true, message: "Converted Markdown to sanitized HTML." };
  }

  if (["PNG", "JPG", "JPEG", "WEBP", "BMP"].includes(ext) && ["png", "webp", "jpg"].includes(targetFormat) && item.file) {
    const url = URL.createObjectURL(item.file);
    try {
      const img = await new Promise<HTMLImageElement>((res, rej) => {
        const el = new Image();
        el.onload = () => res(el);
        el.onerror = () => rej(new Error("Image decode error"));
        el.src = url;
      });
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) return { ok: false, message: "Canvas 2D unavailable." };
      if (targetFormat === "jpg") {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(img, 0, 0);
      const mime = targetFormat === "png" ? "image/png" : targetFormat === "webp" ? "image/webp" : "image/jpeg";
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, mime, 0.92));
      if (!blob) return { ok: false, message: "Conversion failed." };
      downloadBlob(blob, `${item.name}.${targetFormat}`);
      return { ok: true, message: `Converted image to ${targetFormat.toUpperCase()}.` };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  return { ok: false, message: `Local conversion from ${ext} to ${targetFormat.toUpperCase()} is not supported.` };
}
