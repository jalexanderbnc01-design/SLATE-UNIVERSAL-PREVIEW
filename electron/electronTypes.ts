export interface ElectronWebContents {
  send: (channel: string, ...args: unknown[]) => void;
  setWindowOpenHandler: (handler: (details: { url: string }) => { action: "deny" | "allow" }) => void;
  on: (event: string, listener: (...args: unknown[]) => void) => void;
}

export interface ElectronBrowserWindow {
  id: number;
  webContents: ElectronWebContents;
  isDestroyed: () => boolean;
  isMinimized: () => boolean;
  restore: () => void;
  focus: () => void;
  show: () => void;
  close: () => void;
  setAlwaysOnTop: (flag: boolean, level?: string) => void;
  isAlwaysOnTop: () => boolean;
  loadFile: (filePath: string, options?: { query?: Record<string, string> }) => Promise<void>;
  loadURL: (url: string) => Promise<void>;
  on: (event: string, listener: (...args: unknown[]) => void) => void;
}

export interface ElectronRuntimeModule {
  app: {
    isPackaged: boolean;
    requestSingleInstanceLock: () => boolean;
    quit: () => void;
    exit: (code?: number) => void;
    setAppUserModelId: (id: string) => void;
    whenReady: () => Promise<void>;
    on: (event: string, listener: (...args: unknown[]) => void) => void;
    getAppPath: () => string;
  };
  BrowserWindow: {
    new (options: Record<string, unknown>): ElectronBrowserWindow;
    getAllWindows: () => ElectronBrowserWindow[];
    fromWebContents: (wc: ElectronWebContents) => ElectronBrowserWindow | null;
  };
  ipcMain: {
    handle: (channel: string, listener: (event: { sender: ElectronWebContents }, ...args: unknown[]) => unknown) => void;
  };
  dialog: {
    showOpenDialog: (
      win: ElectronBrowserWindow | undefined,
      options: Record<string, unknown>
    ) => Promise<{ canceled: boolean; filePaths: string[] }>;
  };
  shell: {
    showItemInFolder: (fullPath: string) => void;
    openPath: (fullPath: string) => Promise<string>;
    openExternal: (url: string) => Promise<void>;
  };
  Menu: {
    buildFromTemplate: (template: unknown[]) => unknown;
    setApplicationMenu: (menu: unknown | null) => void;
  };
  contextBridge: {
    exposeInMainWorld: (apiKey: string, api: unknown) => void;
  };
  ipcRenderer: {
    invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
    on: (channel: string, listener: (event: unknown, ...args: unknown[]) => void) => void;
    removeListener: (channel: string, listener: (event: unknown, ...args: unknown[]) => void) => void;
  };
}

export function loadElectronModule(): ElectronRuntimeModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("electron") as ElectronRuntimeModule;
}
