"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const electronTypes_1 = require("./electronTypes");
const { contextBridge, ipcRenderer } = (0, electronTypes_1.loadElectronModule)();
const ALLOWED_OPEN_EVENT_CHANNEL = "slate:open-file-event";
contextBridge.exposeInMainWorld("SlateElectronAPI", {
    version: "9.0.0",
    platform: process.platform,
    openFileDialog: (multiple) => ipcRenderer.invoke("slate:open-file-dialog", Boolean(multiple)),
    approveAndReadFileMeta: (filePath) => ipcRenderer.invoke("slate:approve-and-read-meta", filePath),
    readFileRange: (filePath, offset, length) => ipcRenderer.invoke("slate:read-file-range", filePath, offset, length),
    readApprovedFileFull: (filePath, maxBytes) => ipcRenderer.invoke("slate:read-file-full", filePath, maxBytes),
    showInFolder: (filePath) => ipcRenderer.invoke("slate:show-in-folder", filePath),
    openExternalPath: (filePath) => ipcRenderer.invoke("slate:open-external-path", filePath),
    onOpenFileEvent: (callback) => {
        const listener = (_event, payload) => callback(payload);
        ipcRenderer.on(ALLOWED_OPEN_EVENT_CHANNEL, listener);
        return () => ipcRenderer.removeListener(ALLOWED_OPEN_EVENT_CHANNEL, listener);
    },
    getPendingOpenEvents: () => ipcRenderer.invoke("slate:get-pending-opens"),
    requestNewWindow: (opts) => ipcRenderer.invoke("slate:request-new-window", opts),
    promoteToWorkspace: (filePath) => ipcRenderer.invoke("slate:promote-to-workspace", filePath),
    setAlwaysOnTop: (enabled) => ipcRenderer.invoke("slate:set-always-on-top", Boolean(enabled)),
    setAllowMultipleWindows: (enabled) => ipcRenderer.invoke("slate:set-allow-multiple-windows", Boolean(enabled)),
    getAssociationStatus: (extensions) => ipcRenderer.invoke("slate:get-associations", extensions),
    registerAssociations: (extensions) => ipcRenderer.invoke("slate:register-associations", extensions),
    removeAssociations: (extensions) => ipcRenderer.invoke("slate:remove-associations", extensions),
    openWindowsDefaultApps: () => ipcRenderer.invoke("slate:open-default-apps"),
    getContextMenuStatus: () => ipcRenderer.invoke("slate:get-context-menu"),
    setContextMenuActions: (actions) => ipcRenderer.invoke("slate:set-context-menu", actions)
});
contextBridge.exposeInMainWorld("SlateNativeHost", {
    version: "9.0.0",
    hostKind: "electron",
    detectApps: () => ipcRenderer.invoke("slate:detect-native-apps"),
    executeConversion: async (req) => {
        const bytes = new Uint8Array(await req.inputFile.arrayBuffer());
        const res = (await ipcRenderer.invoke("slate:execute-native-conversion", {
            appId: req.appId,
            command: req.command,
            args: req.args,
            fileName: req.inputFile.name,
            targetFormat: req.targetFormat,
            bytes
        }));
        if (!res.ok || !res.data) {
            return { ok: false, error: res.error || "Native execution failed" };
        }
        const blob = new Blob([res.data]);
        return {
            ok: true,
            blob,
            mime: blob.type || "application/octet-stream",
            outputFileName: res.outputFileName
        };
    }
});
