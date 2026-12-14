"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerIpcHandlers = registerIpcHandlers;
const associationManager_1 = require("./associationManager");
const contextMenuManager_1 = require("./contextMenuManager");
const electronTypes_1 = require("./electronTypes");
const externalAppsBridge_1 = require("./externalAppsBridge");
const fileHandler_1 = require("./fileHandler");
function registerIpcHandlers(windowManager) {
    const { app, BrowserWindow, dialog, ipcMain, shell } = (0, electronTypes_1.loadElectronModule)();
    ipcMain.handle("slate:open-file-dialog", async (event, multiple) => {
        const win = BrowserWindow.fromWebContents(event.sender) || undefined;
        const properties = ["openFile", ...(multiple ? ["multiSelections"] : [])];
        const res = await dialog.showOpenDialog(win, { properties });
        if (res.canceled || !res.filePaths.length)
            return [];
        const results = [];
        for (const p of res.filePaths) {
            const meta = await (0, fileHandler_1.validateAndApproveFile)(p);
            if (meta.isReadable)
                results.push(meta);
        }
        return results;
    });
    ipcMain.handle("slate:approve-and-read-meta", async (_event, filePath) => {
        if (typeof filePath !== "string") {
            return { path: "", name: "", sizeBytes: 0, modifiedAt: 0, isReadable: false, error: "Invalid path argument" };
        }
        return (0, fileHandler_1.validateAndApproveFile)(filePath);
    });
    ipcMain.handle("slate:read-file-range", async (_event, filePath, offset, length) => {
        if (typeof filePath !== "string")
            throw new Error("Invalid file path");
        return (0, fileHandler_1.readApprovedFileRange)(filePath, Number(offset) || 0, Number(length) || 0);
    });
    ipcMain.handle("slate:read-file-full", async (_event, filePath, maxBytes) => {
        if (typeof filePath !== "string")
            throw new Error("Invalid file path");
        return (0, fileHandler_1.readApprovedFileFull)(filePath, Number(maxBytes) || 64 * 1024 * 1024);
    });
    ipcMain.handle("slate:show-in-folder", async (_event, filePath) => {
        if (typeof filePath !== "string")
            return { ok: false, message: "Invalid path" };
        const approved = (0, fileHandler_1.isPathApproved)(filePath);
        if (!approved)
            return { ok: false, message: "Path is not approved for Explorer reveal." };
        shell.showItemInFolder(approved);
        return { ok: true, message: `Revealed ${approved}` };
    });
    ipcMain.handle("slate:open-external-path", async (_event, filePath) => {
        if (typeof filePath !== "string")
            return { ok: false, message: "Invalid path" };
        const approved = (0, fileHandler_1.isPathApproved)(filePath);
        if (!approved)
            return { ok: false, message: "Path is not approved for external opening." };
        const errMsg = await shell.openPath(approved);
        return errMsg ? { ok: false, message: errMsg } : { ok: true, message: "Opened with system default handler." };
    });
    ipcMain.handle("slate:get-pending-opens", async (event) => {
        const win = BrowserWindow.fromWebContents(event.sender);
        if (!win)
            return [];
        return windowManager.consumePendingEvents(win.id);
    });
    ipcMain.handle("slate:request-new-window", async (_event, opts) => {
        const payload = (opts && typeof opts === "object" ? opts : {});
        const mode = payload.mode === "quick" ? "quick" : "workspace";
        let paths = [];
        if (typeof payload.filePath === "string" && payload.filePath) {
            const meta = await (0, fileHandler_1.validateAndApproveFile)(payload.filePath);
            if (meta.isReadable)
                paths = [meta.path];
        }
        windowManager.handleOpenRequest({ paths, mode, source: "bridge" }, true);
        return { ok: true, message: `Opened ${mode} window.` };
    });
    ipcMain.handle("slate:promote-to-workspace", async (_event, filePath) => {
        let validPath;
        if (typeof filePath === "string" && filePath) {
            const approved = (0, fileHandler_1.isPathApproved)(filePath);
            validPath = approved || undefined;
        }
        windowManager.promoteQuickToWorkspace(validPath);
        return { ok: true, message: "Promoted to Full Workspace." };
    });
    ipcMain.handle("slate:set-always-on-top", async (event, enabled) => {
        const win = BrowserWindow.fromWebContents(event.sender);
        if (!win)
            return false;
        const flag = Boolean(enabled);
        win.setAlwaysOnTop(flag, "floating");
        return win.isAlwaysOnTop();
    });
    ipcMain.handle("slate:set-allow-multiple-windows", async (_event, enabled) => {
        windowManager.setAllowMultipleWindows(Boolean(enabled));
    });
    ipcMain.handle("slate:get-associations", async (_event, extensions) => {
        if (!Array.isArray(extensions))
            return [];
        return (0, associationManager_1.getWindowsAssociationStatus)(extensions.map(String));
    });
    ipcMain.handle("slate:register-associations", async (_event, extensions) => {
        if (!Array.isArray(extensions))
            return { ok: false, message: "Invalid extensions payload." };
        const exePath = app.isPackaged ? process.execPath : process.execPath;
        return (0, associationManager_1.registerWindowsAssociations)(extensions.map(String), exePath);
    });
    ipcMain.handle("slate:remove-associations", async (_event, extensions) => {
        if (!Array.isArray(extensions))
            return { ok: false, message: "Invalid extensions payload." };
        return (0, associationManager_1.removeWindowsAssociations)(extensions.map(String));
    });
    ipcMain.handle("slate:open-default-apps", async () => {
        return (0, associationManager_1.openWindowsDefaultAppsSettings)();
    });
    ipcMain.handle("slate:get-context-menu", async () => {
        return (0, contextMenuManager_1.getWindowsContextMenuStatus)();
    });
    ipcMain.handle("slate:set-context-menu", async (_event, actions) => {
        if (!Array.isArray(actions))
            return { ok: false, message: "Invalid actions list." };
        const allowed = ["preview", "open", "inspect", "compare"];
        const filtered = actions.filter((a) => typeof a === "string" && allowed.includes(a));
        return (0, contextMenuManager_1.setWindowsContextMenuActions)(filtered, process.execPath);
    });
    ipcMain.handle("slate:detect-native-apps", async () => {
        return (0, externalAppsBridge_1.detectAllNativeApps)();
    });
    ipcMain.handle("slate:execute-native-conversion", async (_event, req) => {
        const obj = (req && typeof req === "object" ? req : {});
        const rawBytes = obj.bytes instanceof Uint8Array
            ? obj.bytes
            : obj.bytes instanceof ArrayBuffer
                ? new Uint8Array(obj.bytes)
                : new Uint8Array(0);
        if (!rawBytes.byteLength) {
            return { ok: false, error: "Input file buffer is empty." };
        }
        return (0, externalAppsBridge_1.executeNativeAppConversion)({
            appId: String(obj.appId || ""),
            command: String(obj.command || ""),
            args: Array.isArray(obj.args) ? obj.args.map(String) : [],
            fileName: String(obj.fileName || "input.bin"),
            targetFormat: String(obj.targetFormat || ""),
            bytes: rawBytes
        });
    });
}
