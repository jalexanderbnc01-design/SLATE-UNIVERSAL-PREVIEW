"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.SlateWindowManager = void 0;
const path = __importStar(require("node:path"));
const electronTypes_1 = require("./electronTypes");
class SlateWindowManager {
    primaryWorkspace = null;
    quickWindow = null;
    allowMultipleWindows = false;
    pendingEventsByWebContentsId = new Map();
    loadedWindows = new Set();
    setAllowMultipleWindows(enabled) {
        this.allowMultipleWindows = enabled;
    }
    getAllowMultipleWindows() {
        return this.allowMultipleWindows;
    }
    getPreloadPath() {
        return path.join(__dirname, "preload.js");
    }
    getIconPath() {
        const iconCandidate = path.resolve(__dirname, "..", "build", "icons", "icon.png");
        return iconCandidate;
    }
    attachSecurityGuards(win, devServerUrl) {
        const allowedPrefix = devServerUrl || "file://";
        win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
        win.webContents.on("will-navigate", (...args) => {
            const event = args[0];
            const navUrl = typeof args[1] === "string" ? args[1] : "";
            if (!navUrl.startsWith(allowedPrefix)) {
                event.preventDefault?.();
            }
        });
    }
    loadWindowEntry(win, query) {
        const { app } = (0, electronTypes_1.loadElectronModule)();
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
            if (win === this.primaryWorkspace)
                this.primaryWorkspace = null;
            if (win === this.quickWindow)
                this.quickWindow = null;
        });
        if (devUrl) {
            const u = new URL(devUrl);
            for (const [k, v] of Object.entries(query))
                u.searchParams.set(k, v);
            void win.loadURL(u.toString());
        }
        else {
            const htmlPath = path.resolve(app.getAppPath(), "dist", "index.html");
            void win.loadFile(htmlPath, { query });
        }
    }
    focusOrRestore(win) {
        if (win.isDestroyed())
            return;
        if (win.isMinimized())
            win.restore();
        win.show();
        win.focus();
    }
    queueOrSendOpen(win, ev) {
        const winId = win.id;
        if (this.loadedWindows.has(winId) && !win.isDestroyed()) {
            win.webContents.send("slate:open-file-event", ev);
        }
        else {
            const list = this.pendingEventsByWebContentsId.get(winId) || [];
            list.push(ev);
            this.pendingEventsByWebContentsId.set(winId, list);
        }
    }
    consumePendingEvents(senderId) {
        const list = this.pendingEventsByWebContentsId.get(senderId) || [];
        this.pendingEventsByWebContentsId.delete(senderId);
        return list;
    }
    createWorkspaceWindow(initialEvent) {
        const { BrowserWindow } = (0, electronTypes_1.loadElectronModule)();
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
        const query = { mode: "workspace" };
        if (initialEvent && initialEvent.paths.length > 0) {
            query.external = "1";
            this.queueOrSendOpen(win, initialEvent);
        }
        this.loadWindowEntry(win, query);
        return win;
    }
    createQuickPreviewWindow(initialEvent) {
        const { BrowserWindow } = (0, electronTypes_1.loadElectronModule)();
        if (this.quickWindow && !this.quickWindow.isDestroyed()) {
            if (initialEvent)
                this.queueOrSendOpen(this.quickWindow, initialEvent);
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
        const query = { mode: "quick", external: "1" };
        if (initialEvent)
            this.queueOrSendOpen(win, initialEvent);
        this.loadWindowEntry(win, query);
        return win;
    }
    handleOpenRequest(ev, forceNewWindow = false) {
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
        }
        else {
            this.createWorkspaceWindow(ev);
        }
    }
    promoteQuickToWorkspace(filePath) {
        const ev = filePath
            ? { paths: [filePath], mode: "workspace", source: "bridge" }
            : undefined;
        if (this.primaryWorkspace && !this.primaryWorkspace.isDestroyed()) {
            this.focusOrRestore(this.primaryWorkspace);
            if (ev)
                this.queueOrSendOpen(this.primaryWorkspace, ev);
        }
        else {
            this.createWorkspaceWindow(ev);
        }
        if (this.quickWindow && !this.quickWindow.isDestroyed()) {
            this.quickWindow.close();
        }
    }
    getPrimaryWorkspace() {
        return this.primaryWorkspace;
    }
}
exports.SlateWindowManager = SlateWindowManager;
