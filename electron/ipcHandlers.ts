import {
  getWindowsAssociationStatus,
  openWindowsDefaultAppsSettings,
  registerWindowsAssociations,
  removeWindowsAssociations
} from "./associationManager";
import {
  getWindowsContextMenuStatus,
  setWindowsContextMenuActions,
  type ContextMenuActionId
} from "./contextMenuManager";
import { loadElectronModule } from "./electronTypes";
import { detectAllNativeApps, executeNativeAppConversion } from "./externalAppsBridge";
import {
  isPathApproved,
  readApprovedFileFull,
  readApprovedFileRange,
  validateAndApproveFile
} from "./fileHandler";
import type { SlateWindowManager } from "./windowManager";

export function registerIpcHandlers(windowManager: SlateWindowManager): void {
  const { app, BrowserWindow, dialog, ipcMain, shell } = loadElectronModule();

  ipcMain.handle("slate:open-file-dialog", async (event, multiple: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender) || undefined;
    const properties = ["openFile", ...(multiple ? ["multiSelections"] : [])];
    const res = await dialog.showOpenDialog(win, { properties });
    if (res.canceled || !res.filePaths.length) return [];
    const results = [];
    for (const p of res.filePaths) {
      const meta = await validateAndApproveFile(p);
      if (meta.isReadable) results.push(meta);
    }
    return results;
  });

  ipcMain.handle("slate:approve-and-read-meta", async (_event, filePath: unknown) => {
    if (typeof filePath !== "string") {
      return { path: "", name: "", sizeBytes: 0, modifiedAt: 0, isReadable: false, error: "Invalid path argument" };
    }
    return validateAndApproveFile(filePath);
  });

  ipcMain.handle("slate:read-file-range", async (_event, filePath: unknown, offset: unknown, length: unknown) => {
    if (typeof filePath !== "string") throw new Error("Invalid file path");
    return readApprovedFileRange(filePath, Number(offset) || 0, Number(length) || 0);
  });

  ipcMain.handle("slate:read-file-full", async (_event, filePath: unknown, maxBytes: unknown) => {
    if (typeof filePath !== "string") throw new Error("Invalid file path");
    return readApprovedFileFull(filePath, Number(maxBytes) || 64 * 1024 * 1024);
  });

  ipcMain.handle("slate:show-in-folder", async (_event, filePath: unknown) => {
    if (typeof filePath !== "string") return { ok: false, message: "Invalid path" };
    const approved = isPathApproved(filePath);
    if (!approved) return { ok: false, message: "Path is not approved for Explorer reveal." };
    shell.showItemInFolder(approved);
    return { ok: true, message: `Revealed ${approved}` };
  });

  ipcMain.handle("slate:open-external-path", async (_event, filePath: unknown) => {
    if (typeof filePath !== "string") return { ok: false, message: "Invalid path" };
    const approved = isPathApproved(filePath);
    if (!approved) return { ok: false, message: "Path is not approved for external opening." };
    const errMsg = await shell.openPath(approved);
    return errMsg ? { ok: false, message: errMsg } : { ok: true, message: "Opened with system default handler." };
  });

  ipcMain.handle("slate:get-pending-opens", async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return [];
    return windowManager.consumePendingEvents(win.id);
  });

  ipcMain.handle("slate:request-new-window", async (_event, opts: unknown) => {
    const payload = (opts && typeof opts === "object" ? opts : {}) as { mode?: string; filePath?: string };
    const mode = payload.mode === "quick" ? "quick" : "workspace";
    let paths: string[] = [];
    if (typeof payload.filePath === "string" && payload.filePath) {
      const meta = await validateAndApproveFile(payload.filePath);
      if (meta.isReadable) paths = [meta.path];
    }
    windowManager.handleOpenRequest({ paths, mode, source: "bridge" }, true);
    return { ok: true, message: `Opened ${mode} window.` };
  });

  ipcMain.handle("slate:promote-to-workspace", async (_event, filePath: unknown) => {
    let validPath: string | undefined;
    if (typeof filePath === "string" && filePath) {
      const approved = isPathApproved(filePath);
      validPath = approved || undefined;
    }
    windowManager.promoteQuickToWorkspace(validPath);
    return { ok: true, message: "Promoted to Full Workspace." };
  });

  ipcMain.handle("slate:set-always-on-top", async (event, enabled: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return false;
    const flag = Boolean(enabled);
    win.setAlwaysOnTop(flag, "floating");
    return win.isAlwaysOnTop();
  });

  ipcMain.handle("slate:set-allow-multiple-windows", async (_event, enabled: unknown) => {
    windowManager.setAllowMultipleWindows(Boolean(enabled));
  });

  ipcMain.handle("slate:get-associations", async (_event, extensions: unknown) => {
    if (!Array.isArray(extensions)) return [];
    return getWindowsAssociationStatus(extensions.map(String));
  });

  ipcMain.handle("slate:register-associations", async (_event, extensions: unknown) => {
    if (!Array.isArray(extensions)) return { ok: false, message: "Invalid extensions payload." };
    const exePath = app.isPackaged ? process.execPath : process.execPath;
    return registerWindowsAssociations(extensions.map(String), exePath);
  });

  ipcMain.handle("slate:remove-associations", async (_event, extensions: unknown) => {
    if (!Array.isArray(extensions)) return { ok: false, message: "Invalid extensions payload." };
    return removeWindowsAssociations(extensions.map(String));
  });

  ipcMain.handle("slate:open-default-apps", async () => {
    return openWindowsDefaultAppsSettings();
  });

  ipcMain.handle("slate:get-context-menu", async () => {
    return getWindowsContextMenuStatus();
  });

  ipcMain.handle("slate:set-context-menu", async (_event, actions: unknown) => {
    if (!Array.isArray(actions)) return { ok: false, message: "Invalid actions list." };
    const allowed: ContextMenuActionId[] = ["preview", "open", "inspect", "compare"];
    const filtered = actions.filter((a): a is ContextMenuActionId => typeof a === "string" && allowed.includes(a as ContextMenuActionId));
    return setWindowsContextMenuActions(filtered, process.execPath);
  });

  ipcMain.handle("slate:detect-native-apps", async () => {
    return detectAllNativeApps();
  });

  ipcMain.handle("slate:execute-native-conversion", async (_event, req: unknown) => {
    const obj = (req && typeof req === "object" ? req : {}) as {
      appId?: string;
      command?: string;
      args?: unknown;
      fileName?: string;
      targetFormat?: string;
      bytes?: ArrayBuffer | Uint8Array;
    };
    const rawBytes =
      obj.bytes instanceof Uint8Array
        ? obj.bytes
        : obj.bytes instanceof ArrayBuffer
          ? new Uint8Array(obj.bytes)
          : new Uint8Array(0);
    if (!rawBytes.byteLength) {
      return { ok: false, error: "Input file buffer is empty." };
    }
    return executeNativeAppConversion({
      appId: String(obj.appId || ""),
      command: String(obj.command || ""),
      args: Array.isArray(obj.args) ? obj.args.map(String) : [],
      fileName: String(obj.fileName || "input.bin"),
      targetFormat: String(obj.targetFormat || ""),
      bytes: rawBytes
    });
  });
}
