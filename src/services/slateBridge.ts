import { getUniversalHost } from "../adapters/hostFactory";
import { FORMAT_REGISTRY } from "../core/compatibilityRegistry";
import { rendererRegistry } from "../core/rendererRegistry";
import type { ExtractedMetadata, FileSessionItem, SlateBridgeAPI, SlateOpenOptions } from "../core/types";

export interface SlateHostCallbacks {
  openFile: (file: File, options?: SlateOpenOptions) => Promise<string>;
  openFilePath: (filePath: string, options?: SlateOpenOptions) => Promise<string>;
  switchRenderer: (rendererId: string) => Promise<boolean>;
  getSelectedFile: () => FileSessionItem | null;
  getFileById: (id: string) => FileSessionItem | null;
  getExtractedText: () => Promise<string | null>;
}

declare global {
  interface Window {
    SlatePreviewBridge?: SlateBridgeAPI;
  }
}

export function isApprovedBridgeOrigin(origin: string, currentOrigin: string): boolean {
  if (!origin || origin === "null") return currentOrigin === "file://" || currentOrigin === "null";
  if (origin === currentOrigin) return true;
  if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin)) return true;
  if (/^https:\/\/[a-z0-9-]+\.run\.app$/i.test(origin)) return true;
  return false;
}

export function installSlateBridge(callbacks: SlateHostCallbacks): SlateBridgeAPI {
  const api: SlateBridgeAPI = {
    version: "9.0.0",
    openFile: (file, options) => callbacks.openFile(file, options),
    openFilePath: (filePath, options) => callbacks.openFilePath(filePath, options),
    openFiles: async (entries, options) => {
      const ids: string[] = [];
      for (const item of entries) {
        if (typeof item === "string") {
          const id = await callbacks.openFilePath(item, options);
          if (id) ids.push(id);
        } else {
          const id = await callbacks.openFile(item, options);
          if (id) ids.push(id);
        }
      }
      return ids;
    },
    switchRenderer: callbacks.switchRenderer,
    getMetadata: async (fileId?: string): Promise<ExtractedMetadata | null> => {
      const target = fileId ? callbacks.getFileById(fileId) : callbacks.getSelectedFile();
      return target?.metadata || null;
    },
    getThumbnail: async (fileId?: string): Promise<string | null> => {
      const target = fileId ? callbacks.getFileById(fileId) : callbacks.getSelectedFile();
      return target?.thumbnailDataUrl || null;
    },
    getExtractedText: async (): Promise<string | null> => {
      return callbacks.getExtractedText();
    },
    listSupportedFormats: () => [...FORMAT_REGISTRY],
    registerRendererPlugin: (descriptor) => rendererRegistry.register(descriptor),
    getRuntimeHost: () => {
      const info = getUniversalHost().getRuntimeInfo();
      return { runtime: info.kind, version: info.version };
    }
  };

  window.SlatePreviewBridge = api;

  // Listen for authorized Slate module postMessage commands (File Browser, Evidence, Notes, Asset Manager, Workspace, AI)
  window.addEventListener("message", async (event) => {
    if (!event.data || typeof event.data !== "object") return;
    const allowedOrigin = window.location.origin;
    if (!isApprovedBridgeOrigin(event.origin, allowedOrigin)) {
      return;
    }

    const msg = event.data as {
      type?: string;
      file?: File;
      filePath?: string;
      rendererId?: string;
      requestId?: string;
      options?: SlateOpenOptions;
    };

    if (msg.type === "SLATE_PREVIEW_OPEN_FILE" && msg.file instanceof File) {
      const id = await api.openFile(msg.file, { ...msg.options, rendererId: msg.rendererId || msg.options?.rendererId });
      event.source?.postMessage(
        { type: "SLATE_PREVIEW_OPENED", requestId: msg.requestId, fileId: id },
        { targetOrigin: event.origin && event.origin !== "null" ? event.origin : "*" }
      );
    } else if (msg.type === "SLATE_PREVIEW_OPEN_PATH" && typeof msg.filePath === "string") {
      const id = await api.openFilePath(msg.filePath, { ...msg.options, rendererId: msg.rendererId || msg.options?.rendererId });
      event.source?.postMessage(
        { type: "SLATE_PREVIEW_OPENED", requestId: msg.requestId, fileId: id },
        { targetOrigin: event.origin && event.origin !== "null" ? event.origin : "*" }
      );
    } else if (msg.type === "SLATE_PREVIEW_SET_RENDERER" && typeof msg.rendererId === "string") {
      const ok = await api.switchRenderer(msg.rendererId);
      event.source?.postMessage(
        { type: "SLATE_PREVIEW_RENDERER_SET", requestId: msg.requestId, ok },
        { targetOrigin: event.origin && event.origin !== "null" ? event.origin : "*" }
      );
    }
  });

  return api;
}
