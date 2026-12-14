import { loadElectronModule } from "./electronTypes";

const { contextBridge, ipcRenderer } = loadElectronModule();

const ALLOWED_OPEN_EVENT_CHANNEL = "slate:open-file-event";

contextBridge.exposeInMainWorld("SlateElectronAPI", {
  version: "9.0.0",
  platform: process.platform,
  openFileDialog: (multiple: boolean) => ipcRenderer.invoke("slate:open-file-dialog", Boolean(multiple)),
  approveAndReadFileMeta: (filePath: string) => ipcRenderer.invoke("slate:approve-and-read-meta", filePath),
  readFileRange: (filePath: string, offset: number, length: number) =>
    ipcRenderer.invoke("slate:read-file-range", filePath, offset, length),
  readApprovedFileFull: (filePath: string, maxBytes: number) =>
    ipcRenderer.invoke("slate:read-file-full", filePath, maxBytes),
  showInFolder: (filePath: string) => ipcRenderer.invoke("slate:show-in-folder", filePath),
  openExternalPath: (filePath: string) => ipcRenderer.invoke("slate:open-external-path", filePath),
  onOpenFileEvent: (callback: (ev: unknown) => void) => {
    const listener = (_event: unknown, payload: unknown) => callback(payload);
    ipcRenderer.on(ALLOWED_OPEN_EVENT_CHANNEL, listener);
    return () => ipcRenderer.removeListener(ALLOWED_OPEN_EVENT_CHANNEL, listener);
  },
  getPendingOpenEvents: () => ipcRenderer.invoke("slate:get-pending-opens"),
  requestNewWindow: (opts: { mode: "workspace" | "quick"; filePath?: string }) =>
    ipcRenderer.invoke("slate:request-new-window", opts),
  promoteToWorkspace: (filePath?: string) => ipcRenderer.invoke("slate:promote-to-workspace", filePath),
  setAlwaysOnTop: (enabled: boolean) => ipcRenderer.invoke("slate:set-always-on-top", Boolean(enabled)),
  setAllowMultipleWindows: (enabled: boolean) => ipcRenderer.invoke("slate:set-allow-multiple-windows", Boolean(enabled)),
  getAssociationStatus: (extensions: string[]) => ipcRenderer.invoke("slate:get-associations", extensions),
  registerAssociations: (extensions: string[]) => ipcRenderer.invoke("slate:register-associations", extensions),
  removeAssociations: (extensions: string[]) => ipcRenderer.invoke("slate:remove-associations", extensions),
  openWindowsDefaultApps: () => ipcRenderer.invoke("slate:open-default-apps"),
  getContextMenuStatus: () => ipcRenderer.invoke("slate:get-context-menu"),
  setContextMenuActions: (actions: string[]) => ipcRenderer.invoke("slate:set-context-menu", actions)
});

contextBridge.exposeInMainWorld("SlateNativeHost", {
  version: "9.0.0",
  hostKind: "electron",
  detectApps: () => ipcRenderer.invoke("slate:detect-native-apps"),
  executeConversion: async (req: {
    appId: string;
    command: string;
    args: string[];
    inputFile: File;
    targetFormat: string;
  }) => {
    const bytes = new Uint8Array(await req.inputFile.arrayBuffer());
    const res = (await ipcRenderer.invoke("slate:execute-native-conversion", {
      appId: req.appId,
      command: req.command,
      args: req.args,
      fileName: req.inputFile.name,
      targetFormat: req.targetFormat,
      bytes
    })) as { ok: boolean; data?: Uint8Array; outputFileName?: string; error?: string };

    if (!res.ok || !res.data) {
      return { ok: false, error: res.error || "Native execution failed" };
    }
    const blob = new Blob([res.data as unknown as BlobPart]);
    return {
      ok: true,
      blob,
      mime: blob.type || "application/octet-stream",
      outputFileName: res.outputFileName
    };
  }
});
