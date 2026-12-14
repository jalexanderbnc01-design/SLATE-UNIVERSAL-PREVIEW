import type { FileSessionItem } from "../core/types";
import { CURRENT_RENDERER_CACHE_VERSION, previewCacheService } from "./previewCacheService";
import { localStore } from "./storageService";

export async function generateThumbnail(item: FileSessionItem): Promise<string | null> {
  if (item.thumbnailDataUrl) return item.thumbnailDataUrl;

  if (item.hashSha256) {
    const cacheHit = await previewCacheService.getEntry(
      item.hashSha256,
      "thumbnail",
      "",
      CURRENT_RENDERER_CACHE_VERSION
    );
    if (cacheHit?.thumbnailDataUrl) {
      item.thumbnailDataUrl = cacheHit.thumbnailDataUrl;
      return cacheHit.thumbnailDataUrl;
    }

    const legacyCached = await localStore.getFileMeta(item.hashSha256);
    if (legacyCached?.thumbnailDataUrl) {
      item.thumbnailDataUrl = legacyCached.thumbnailDataUrl;
      await previewCacheService.putThumbnail(
        item.hashSha256,
        item.name,
        legacyCached.thumbnailDataUrl,
        CURRENT_RENDERER_CACHE_VERSION
      );
      return legacyCached.thumbnailDataUrl;
    }
  }

  if (!item.file) return null;
  const ext = item.ext.toUpperCase();

  if (["PNG", "JPG", "JPEG", "WEBP", "BMP", "GIF", "ICO", "AVIF", "SVG"].includes(ext)) {
    const url = URL.createObjectURL(item.file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Thumbnail decode failed"));
        el.src = url;
      });
      const canvas = document.createElement("canvas");
      const maxW = 140;
      const maxH = 100;
      const ratio = Math.min(maxW / Math.max(1, img.naturalWidth), maxH / Math.max(1, img.naturalHeight), 1);
      canvas.width = Math.max(24, Math.round(img.naturalWidth * ratio));
      canvas.height = Math.max(24, Math.round(img.naturalHeight * ratio));
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/webp", 0.75);
      item.thumbnailDataUrl = dataUrl;
      if (item.hashSha256) {
        await Promise.all([
          localStore.upsertFileMeta({ fileKey: item.hashSha256, thumbnailDataUrl: dataUrl }),
          previewCacheService.putThumbnail(item.hashSha256, item.name, dataUrl, CURRENT_RENDERER_CACHE_VERSION)
        ]);
      }
      return dataUrl;
    } catch {
      return null;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  return null;
}
