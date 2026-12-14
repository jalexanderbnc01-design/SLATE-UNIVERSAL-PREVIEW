import type { PreviewTab, RendererInstance } from "./types";

export class FileSessionManager {
  tabs: PreviewTab[] = [];
  activeTabId: string | null = null;
  compareMode: "off" | "split" | "overlay" = "off";
  compareFileId: string | null = null;

  private activeController: AbortController | null = null;
  private activeUrls: string[] = [];
  private activeRenderer: RendererInstance | null = null;

  private compareController: AbortController | null = null;
  private compareUrls: string[] = [];
  private compareRenderer: RendererInstance | null = null;

  openOrActivateTab(fileId: string, rendererId: string): PreviewTab {
    const existing = this.tabs.find((t) => t.fileId === fileId);
    if (existing) {
      if (rendererId) existing.rendererId = rendererId;
      this.activeTabId = existing.tabId;
      return existing;
    }
    const tab: PreviewTab = {
      tabId: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      fileId,
      rendererId,
      zoom: 1,
      activeControlState: {}
    };
    this.tabs.push(tab);
    this.activeTabId = tab.tabId;
    return tab;
  }

  closeTab(tabId: string): string | null {
    const idx = this.tabs.findIndex((t) => t.tabId === tabId);
    if (idx === -1) return this.getActiveFileId();
    this.tabs.splice(idx, 1);
    if (this.activeTabId === tabId) {
      const next = this.tabs[Math.max(0, idx - 1)] || this.tabs[0] || null;
      this.activeTabId = next ? next.tabId : null;
    }
    return this.getActiveFileId();
  }

  getActiveTab(): PreviewTab | null {
    return this.tabs.find((t) => t.tabId === this.activeTabId) || null;
  }

  getActiveFileId(): string | null {
    return this.getActiveTab()?.fileId || null;
  }

  beginPrimaryRender(): { signal: AbortSignal; trackUrl: (url: string) => string } {
    this.disposePrimary();
    this.activeController = new AbortController();
    return {
      signal: this.activeController.signal,
      trackUrl: (url: string) => {
        this.activeUrls.push(url);
        return url;
      }
    };
  }

  setPrimaryRenderer(instance: RendererInstance | null): void {
    this.activeRenderer = instance;
  }

  getPrimaryRenderer(): RendererInstance | null {
    return this.activeRenderer;
  }

  disposePrimary(): void {
    if (this.activeController) {
      this.activeController.abort();
      this.activeController = null;
    }
    if (this.activeRenderer) {
      try {
        this.activeRenderer.dispose();
      } catch {
        // Ignore cleanup errors
      }
      this.activeRenderer = null;
    }
    for (const u of this.activeUrls) {
      URL.revokeObjectURL(u);
    }
    this.activeUrls = [];
  }

  beginCompareRender(): { signal: AbortSignal; trackUrl: (url: string) => string } {
    this.disposeCompare();
    this.compareController = new AbortController();
    return {
      signal: this.compareController.signal,
      trackUrl: (url: string) => {
        this.compareUrls.push(url);
        return url;
      }
    };
  }

  setCompareRenderer(instance: RendererInstance | null): void {
    this.compareRenderer = instance;
  }

  disposeCompare(): void {
    if (this.compareController) {
      this.compareController.abort();
      this.compareController = null;
    }
    if (this.compareRenderer) {
      try {
        this.compareRenderer.dispose();
      } catch {
        // Ignore cleanup errors
      }
      this.compareRenderer = null;
    }
    for (const u of this.compareUrls) {
      URL.revokeObjectURL(u);
    }
    this.compareUrls = [];
  }
}
