import type { PreviewCacheEntry } from "../core/types";

const CACHE_DB_NAME = "slate_preview_cache_v1";
const CACHE_DB_VERSION = 1;
const STORE_NAME = "cache_entries";
const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const CURRENT_RENDERER_CACHE_VERSION = "8.0.0";

export interface PreviewCacheStats {
  entryCount: number;
  totalBytes: number;
  expiredCount: number;
  thumbnailCount: number;
  conversionCount: number;
}

class PreviewCacheManager {
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private memFallback = new Map<string, PreviewCacheEntry>();

  private open(): Promise<IDBDatabase | null> {
    if (this.dbPromise) return this.dbPromise;
    if (typeof indexedDB === "undefined") {
      this.dbPromise = Promise.resolve(null);
      return this.dbPromise;
    }
    this.dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(CACHE_DB_NAME, CACHE_DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            const store = db.createObjectStore(STORE_NAME, { keyPath: "cacheKey" });
            store.createIndex("by_hash", "fileHash", { unique: false });
            store.createIndex("by_expires", "expiresAt", { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return this.dbPromise;
  }

  buildKey(fileHash: string, rendererVersion: string, kind: "thumbnail" | "conversion", qualifier = ""): string {
    return `${fileHash}|${rendererVersion}|${kind}${qualifier ? `|${qualifier}` : ""}`;
  }

  async putThumbnail(
    fileHash: string,
    fileName: string,
    thumbnailDataUrl: string,
    rendererVersion = CURRENT_RENDERER_CACHE_VERSION,
    ttlMs = DEFAULT_TTL_MS
  ): Promise<PreviewCacheEntry> {
    const now = Date.now();
    const entry: PreviewCacheEntry = {
      cacheKey: this.buildKey(fileHash, rendererVersion, "thumbnail"),
      fileHash,
      fileName,
      rendererVersion,
      kind: "thumbnail",
      thumbnailDataUrl,
      sizeBytes: thumbnailDataUrl.length,
      createdAt: now,
      lastAccessedAt: now,
      expiresAt: now + ttlMs
    };
    await this.putEntry(entry);
    return entry;
  }

  async putConversionArtifact(
    fileHash: string,
    fileName: string,
    targetFormat: string,
    artifactName: string,
    artifactBlob: Blob,
    rendererVersion = CURRENT_RENDERER_CACHE_VERSION,
    ttlMs = DEFAULT_TTL_MS
  ): Promise<PreviewCacheEntry> {
    const now = Date.now();
    const entry: PreviewCacheEntry = {
      cacheKey: this.buildKey(fileHash, rendererVersion, "conversion", targetFormat.toUpperCase()),
      fileHash,
      fileName,
      rendererVersion,
      kind: "conversion",
      artifactBlob,
      artifactMime: artifactBlob.type || "application/octet-stream",
      artifactName,
      targetFormat: targetFormat.toUpperCase(),
      sizeBytes: artifactBlob.size,
      createdAt: now,
      lastAccessedAt: now,
      expiresAt: now + ttlMs
    };
    await this.putEntry(entry);
    return entry;
  }

  async putEntry(entry: PreviewCacheEntry): Promise<void> {
    this.memFallback.set(entry.cacheKey, entry);
    const db = await this.open();
    if (!db) return;
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async getEntry(
    fileHash: string,
    kind: "thumbnail" | "conversion",
    qualifier = "",
    rendererVersion = CURRENT_RENDERER_CACHE_VERSION
  ): Promise<PreviewCacheEntry | null> {
    const cacheKey = this.buildKey(fileHash, rendererVersion, kind, qualifier);
    const db = await this.open();
    let entry: PreviewCacheEntry | null = null;

    if (!db) {
      entry = this.memFallback.get(cacheKey) || null;
    } else {
      entry = await new Promise<PreviewCacheEntry | null>((resolve) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(cacheKey);
        req.onsuccess = () => resolve((req.result as PreviewCacheEntry) || null);
        req.onerror = () => resolve(null);
      });
    }

    if (!entry) return null;
    if (Date.now() > entry.expiresAt || entry.rendererVersion !== rendererVersion) {
      await this.invalidateEntry(cacheKey);
      return null;
    }

    entry.lastAccessedAt = Date.now();
    await this.putEntry(entry);
    return entry;
  }

  async listEntries(): Promise<PreviewCacheEntry[]> {
    const db = await this.open();
    if (!db) {
      return Array.from(this.memFallback.values()).sort((a, b) => b.lastAccessedAt - a.lastAccessedAt);
    }
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const all = ((req.result as PreviewCacheEntry[]) || []).sort((a, b) => b.lastAccessedAt - a.lastAccessedAt);
        resolve(all);
      };
      req.onerror = () => resolve([]);
    });
  }

  async invalidateEntry(cacheKey: string): Promise<void> {
    this.memFallback.delete(cacheKey);
    const db = await this.open();
    if (!db) return;
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(cacheKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async invalidateByHash(fileHash: string): Promise<number> {
    const entries = await this.listEntries();
    let removed = 0;
    for (const e of entries) {
      if (e.fileHash === fileHash) {
        await this.invalidateEntry(e.cacheKey);
        removed++;
      }
    }
    return removed;
  }

  async purgeExpired(): Promise<number> {
    const now = Date.now();
    const entries = await this.listEntries();
    let purged = 0;
    for (const e of entries) {
      if (now > e.expiresAt || e.rendererVersion !== CURRENT_RENDERER_CACHE_VERSION) {
        await this.invalidateEntry(e.cacheKey);
        purged++;
      }
    }
    return purged;
  }

  async clearAll(): Promise<void> {
    this.memFallback.clear();
    const db = await this.open();
    if (!db) return;
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async getStats(): Promise<PreviewCacheStats> {
    const entries = await this.listEntries();
    const now = Date.now();
    return {
      entryCount: entries.length,
      totalBytes: entries.reduce((s, e) => s + (e.sizeBytes || 0), 0),
      expiredCount: entries.filter((e) => now > e.expiresAt).length,
      thumbnailCount: entries.filter((e) => e.kind === "thumbnail").length,
      conversionCount: entries.filter((e) => e.kind === "conversion").length
    };
  }
}

export const previewCacheService = new PreviewCacheManager();
