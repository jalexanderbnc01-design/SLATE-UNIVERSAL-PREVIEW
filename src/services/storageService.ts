import type { AnnotationRecord, BookmarkRecord, WorkspacePreferences } from "../core/types";

const PREFS_KEY = "slate_universal_preview_prefs_v1";
const DB_NAME = "slate_universal_preview_db";
const DB_VERSION = 1;

export const DEFAULT_PREFS: WorkspacePreferences = {
  leftOpen: true,
  rightOpen: true,
  leftWidth: 276,
  rightWidth: 296,
  viewMode: "list",
  sortBy: "recent",
  showGrid: false,
  highContrast: false,
  autoFit: true,
  disabledRenderers: [],
  memoryLimitMb: 256,
  collections: ["Workspace", "Review", "Reference"],
  measurementUnit: "m",
  measurementScale: 1,
  allowMultipleWindows: false,
  quickPreviewAlwaysOnTop: false
};

export function loadPreferences(): WorkspacePreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<WorkspacePreferences>;
    const validUnits = ["m", "cm", "mm", "in", "ft"];
    return {
      ...DEFAULT_PREFS,
      ...parsed,
      leftWidth: Math.min(440, Math.max(210, Number(parsed.leftWidth) || DEFAULT_PREFS.leftWidth)),
      rightWidth: Math.min(440, Math.max(240, Number(parsed.rightWidth) || DEFAULT_PREFS.rightWidth)),
      memoryLimitMb: Math.min(1024, Math.max(32, Number(parsed.memoryLimitMb) || DEFAULT_PREFS.memoryLimitMb)),
      disabledRenderers: Array.isArray(parsed.disabledRenderers) ? parsed.disabledRenderers : [],
      collections: Array.isArray(parsed.collections) && parsed.collections.length ? parsed.collections : DEFAULT_PREFS.collections,
      measurementUnit: parsed.measurementUnit && validUnits.includes(parsed.measurementUnit) ? parsed.measurementUnit : "m",
      measurementScale: Number.isFinite(Number(parsed.measurementScale)) && Number(parsed.measurementScale) > 0 ? Number(parsed.measurementScale) : 1,
      allowMultipleWindows: Boolean(parsed.allowMultipleWindows),
      quickPreviewAlwaysOnTop: Boolean(parsed.quickPreviewAlwaysOnTop)
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePreferences(prefs: WorkspacePreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

interface StoredFileMeta {
  fileKey: string;
  favorite?: boolean;
  collections?: string[];
  thumbnailDataUrl?: string;
}

class LocalIndexedStore {
  private dbPromise: Promise<IDBDatabase | null> | null = null;

  private open(): Promise<IDBDatabase | null> {
    if (this.dbPromise) return this.dbPromise;
    if (typeof indexedDB === "undefined") {
      this.dbPromise = Promise.resolve(null);
      return this.dbPromise;
    }
    this.dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("annotations")) {
            const s = db.createObjectStore("annotations", { keyPath: "id" });
            s.createIndex("by_file", "fileKey", { unique: false });
          }
          if (!db.objectStoreNames.contains("bookmarks")) {
            const s = db.createObjectStore("bookmarks", { keyPath: "id" });
            s.createIndex("by_file", "fileKey", { unique: false });
          }
          if (!db.objectStoreNames.contains("filemeta")) {
            db.createObjectStore("filemeta", { keyPath: "fileKey" });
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

  async getAnnotations(fileKey: string): Promise<AnnotationRecord[]> {
    const db = await this.open();
    if (!db) return [];
    return new Promise((resolve) => {
      const tx = db.transaction("annotations", "readonly");
      const idx = tx.objectStore("annotations").index("by_file");
      const req = idx.getAll(fileKey);
      req.onsuccess = () => resolve((req.result as AnnotationRecord[]) || []);
      req.onerror = () => resolve([]);
    });
  }

  async addAnnotation(record: AnnotationRecord): Promise<void> {
    const db = await this.open();
    if (!db) return;
    await new Promise<void>((resolve) => {
      const tx = db.transaction("annotations", "readwrite");
      tx.objectStore("annotations").put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async deleteAnnotation(id: string): Promise<void> {
    const db = await this.open();
    if (!db) return;
    await new Promise<void>((resolve) => {
      const tx = db.transaction("annotations", "readwrite");
      tx.objectStore("annotations").delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async getBookmarks(fileKey: string): Promise<BookmarkRecord[]> {
    const db = await this.open();
    if (!db) return [];
    return new Promise((resolve) => {
      const tx = db.transaction("bookmarks", "readonly");
      const idx = tx.objectStore("bookmarks").index("by_file");
      const req = idx.getAll(fileKey);
      req.onsuccess = () => resolve((req.result as BookmarkRecord[]) || []);
      req.onerror = () => resolve([]);
    });
  }

  async addBookmark(record: BookmarkRecord): Promise<void> {
    const db = await this.open();
    if (!db) return;
    await new Promise<void>((resolve) => {
      const tx = db.transaction("bookmarks", "readwrite");
      tx.objectStore("bookmarks").put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async deleteBookmark(id: string): Promise<void> {
    const db = await this.open();
    if (!db) return;
    await new Promise<void>((resolve) => {
      const tx = db.transaction("bookmarks", "readwrite");
      tx.objectStore("bookmarks").delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async getFileMeta(fileKey: string): Promise<StoredFileMeta | null> {
    const db = await this.open();
    if (!db) return null;
    return new Promise((resolve) => {
      const tx = db.transaction("filemeta", "readonly");
      const req = tx.objectStore("filemeta").get(fileKey);
      req.onsuccess = () => resolve((req.result as StoredFileMeta) || null);
      req.onerror = () => resolve(null);
    });
  }

  async upsertFileMeta(meta: StoredFileMeta): Promise<void> {
    const db = await this.open();
    if (!db) return;
    const prev = (await this.getFileMeta(meta.fileKey)) || { fileKey: meta.fileKey };
    const merged: StoredFileMeta = { ...prev, ...meta };
    await new Promise<void>((resolve) => {
      const tx = db.transaction("filemeta", "readwrite");
      tx.objectStore("filemeta").put(merged);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }
}

export const localStore = new LocalIndexedStore();
