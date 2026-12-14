import * as path from "node:path";
import { loadElectronModule, type ElectronBrowserWindow } from "./electronTypes";
import type { LaunchMode } from "./fileHandler";

export interface QueuedOpenEvent {
  paths: string[];
  mode: LaunchMode;
  source: "cli" | "second-instance" | "explorer" | "open-with" | "bridge";
}

export class SlateWindowManager {
  private primaryWorkspace: ElectronBrowserWindow | null = null;
  private quickWindow: ElectronBrowserWindow | null = null;
  private allowMultipleWindows = false;
  private pendingEventsByWebContentsId = new Map<number, QueuedOpenEvent[]>();
  private loadedWindows = new Set<number>();

  setAllowMultipleWindows(enabled: boolean): void {
    this.allowMultipleWindows = enabled;
  }

  getAllowMultipleWindows(): boolean {
    return this.allowMultipleWindows;
  }

  private getPreloadPath(): string {
    return path.join(__dirname, "preload.js");
  }

  private getIconPath(): string | undefined {
    const iconCandidate = path.resolve(__dirname, "..", "build", "icons", "icon.png");
    return iconCandidate;
  }

  private attachSecurityGuards(win: ElectronBrowserWindow, devServerUrl?: string): void {
    const allowedPrefix = devServerUrl || "file://";
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (...args: unknown[]) => {
      const event = args[0] as { preventDefault?: () => void };
      const navUrl = typeof args[1] === "string" ? args[1] : "";
      if (!navUrl.startsWith(allowedPrefix)) {
        event.preventDefault?.();
      }
    });
  }

  private loadWindowEntry(win: ElectronBrowserWindow, query: Record<string, string>): void {
    const { app } = loadElectronModule();
    const devUrl = process.env.SLATE_DEV_URL;
    this.attachSecurityGuards(win, devUrl);

    const winId = win.id;
    win.webContents.on("did-finish-load", () => {
      this.loadedWindows.add(winId);
      const queued = this.pendingEventsByWebContentsId.get(winId);
      if (queued && queued.length && !win.isDestroyed()) {
        for (const ev of queued) {
          win.webContents.send("slate:open-file-event", ev);
        }
        this.pendingEventsByWebContentsId.delete(winId);
      }
    });

    win.on("closed", () => {
      this.loadedWindows.delete(winId);
      this.pendingEventsByWebContentsId.delete(winId);
      if (win === this.primaryWorkspace) this.primaryWorkspace = null;
      if (win === this.quickWindow) this.quickWindow = null;
    });

    if (devUrl) {
      const u = new URL(devUrl);
      for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
      void win.loadURL(u.toString());
    } else {
      const htmlPath = path.resolve(app.getAppPath(), "dist", "index.html");
      void win.loadFile(htmlPath, { query });
    }
  }

  focusOrRestore(win: ElectronBrowserWindow): void {
    if (win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }

  queueOrSendOpen(win: ElectronBrowserWindow, ev: QueuedOpenEvent): void {
    const winId = win.id;
    if (this.loadedWindows.has(winId) && !win.isDestroyed()) {
      win.webContents.send("slate:open-file-event", ev);
    } else {
      const list = this.pendingEventsByWebContentsId.get(winId) || [];
      list.push(ev);
      this.pendingEventsByWebContentsId.set(winId, list);
    }
  }

  consumePendingEvents(senderId: number): QueuedOpenEvent[] {
    const list = this.pendingEventsByWebContentsId.get(senderId) || [];
    this.pendingEventsByWebContentsId.delete(senderId);
    return list;
  }

  createWorkspaceWindow(initialEvent?: QueuedOpenEvent): ElectronBrowserWindow {
    const { BrowserWindow } = loadElectronModule();
    const win = new BrowserWindow({
      width: 1420,
      height: 880,
      minWidth: 980,
      minHeight: 620,
      backgroundColor: "#0d1117",
      title: "Slate Universal Preview",
      icon: this.getIconPath(),
      webPreferences: {
        preload: this.getPreloadPath(),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true
      }
    });

    if (!this.primaryWorkspace || this.primaryWorkspace.isDestroyed()) {
      this.primaryWorkspace = win;
    }

    const query: Record<string, string> = { mode: "workspace" };
    if (initialEvent && initialEvent.paths.length > 0) {
      query.external = "1";
      this.queueOrSendOpen(win, initialEvent);
    }
    this.loadWindowEntry(win, query);
    return win;
  }

  createQuickPreviewWindow(initialEvent?: QueuedOpenEvent): ElectronBrowserWindow {
    const { BrowserWindow } = loadElectronModule();
    if (this.quickWindow && !this.quickWindow.isDestroyed()) {
      if (initialEvent) this.queueOrSendOpen(this.quickWindow, initialEvent);
      this.focusOrRestore(this.quickWindow);
      return this.quickWindow;
    }

    const win = new BrowserWindow({
      width: 960,
      height: 680,
      minWidth: 580,
      minHeight: 420,
      backgroundColor: "#0d1117",
      title: "Slate Quick Preview",
      icon: this.getIconPath(),
      webPreferences: {
        preload: this.getPreloadPath(),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true
      }
    });

    this.quickWindow = win;
    const query: Record<string, string> = { mode: "quick", external: "1" };
    if (initialEvent) this.queueOrSendOpen(win, initialEvent);
    this.loadWindowEntry(win, query);
    return win;
  }

  handleOpenRequest(ev: QueuedOpenEvent, forceNewWindow = false): void {
    if (ev.mode === "quick") {
      this.createQuickPreviewWindow(ev);
      return;
    }

    if ((forceNewWindow || this.allowMultipleWindows) && this.primaryWorkspace && !this.primaryWorkspace.isDestroyed()) {
      this.createWorkspaceWindow(ev);
      return;
    }

    if (this.primaryWorkspace && !this.primaryWorkspace.isDestroyed()) {
      this.focusOrRestore(this.primaryWorkspace);
      if (ev.paths.length > 0) {
        this.queueOrSendOpen(this.primaryWorkspace, ev);
      }
    } else {
      this.createWorkspaceWindow(ev);
    }
  }

  promoteQuickToWorkspace(filePath?: string): void {
    const ev: QueuedOpenEvent | undefined = filePath
      ? { paths: [filePath], mode: "workspace", source: "bridge" }
      : undefined;

    if (this.primaryWorkspace && !this.primaryWorkspace.isDestroyed()) {
      this.focusOrRestore(this.primaryWorkspace);
      if (ev) this.queueOrSendOpen(this.primaryWorkspace, ev);
    } else {
      this.createWorkspaceWindow(ev);
    }

    if (this.quickWindow && !this.quickWindow.isDestroyed()) {
      this.quickWindow.close();
    }
  }

  getPrimaryWorkspace(): ElectronBrowserWindow | null {
    return this.primaryWorkspace;
  }
}
