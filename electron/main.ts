import { loadElectronModule } from "./electronTypes";
import { parseCliLaunchArgs, validateAndApproveFile } from "./fileHandler";
import { registerIpcHandlers } from "./ipcHandlers";
import { SlateWindowManager } from "./windowManager";

const { app, Menu } = loadElectronModule();
const windowManager = new SlateWindowManager();

app.setAppUserModelId("com.slate.universalpreview");

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", (...args: unknown[]) => {
    const argv = Array.isArray(args[1]) ? (args[1] as string[]) : [];
    const parsed = parseCliLaunchArgs(argv, app.isPackaged);
    void (async () => {
      const validated: string[] = [];
      for (const rawPath of parsed.filePaths) {
        const meta = await validateAndApproveFile(rawPath);
        if (meta.isReadable) validated.push(meta.path);
      }
      windowManager.handleOpenRequest(
        { paths: validated, mode: parsed.mode, source: "second-instance" },
        parsed.newWindow
      );
    })();
  });

  app.on("open-file", (...args: unknown[]) => {
    const event = args[0] as { preventDefault?: () => void };
    const rawPath = typeof args[1] === "string" ? args[1] : "";
    event.preventDefault?.();
    if (!rawPath) return;
    void (async () => {
      const meta = await validateAndApproveFile(rawPath);
      if (meta.isReadable) {
        windowManager.handleOpenRequest({ paths: [meta.path], mode: "workspace", source: "explorer" });
      }
    })();
  });

  void app.whenReady().then(async () => {
    const menu = Menu.buildFromTemplate([
      {
        label: "File",
        submenu: [
          {
            label: "New Workspace Window",
            accelerator: "CmdOrCtrl+Shift+N",
            click: () => windowManager.createWorkspaceWindow()
          },
          {
            label: "Open Quick Preview",
            accelerator: "CmdOrCtrl+Shift+Q",
            click: () => windowManager.createQuickPreviewWindow()
          },
          { type: "separator" },
          { role: "quit" }
        ]
      },
      {
        label: "Edit",
        submenu: [{ role: "copy" }, { role: "selectAll" }]
      },
      {
        label: "View",
        submenu: [{ role: "reload" }, { role: "togglefullscreen" }, { role: "toggleDevTools" }]
      }
    ]);
    Menu.setApplicationMenu(menu);

    registerIpcHandlers(windowManager);

    const initialLaunch = parseCliLaunchArgs(process.argv, app.isPackaged);
    const validatedPaths: string[] = [];
    for (const rawPath of initialLaunch.filePaths) {
      const meta = await validateAndApproveFile(rawPath);
      if (meta.isReadable) validatedPaths.push(meta.path);
    }

    windowManager.handleOpenRequest({
      paths: validatedPaths,
      mode: initialLaunch.mode,
      source: validatedPaths.length ? "cli" : "bridge"
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });
}
