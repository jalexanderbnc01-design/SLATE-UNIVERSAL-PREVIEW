"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const electronTypes_1 = require("./electronTypes");
const fileHandler_1 = require("./fileHandler");
const ipcHandlers_1 = require("./ipcHandlers");
const windowManager_1 = require("./windowManager");
const { app, Menu } = (0, electronTypes_1.loadElectronModule)();
const windowManager = new windowManager_1.SlateWindowManager();
app.setAppUserModelId("com.slate.universalpreview");
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
    app.quit();
}
else {
    app.on("second-instance", (...args) => {
        const argv = Array.isArray(args[1]) ? args[1] : [];
        const parsed = (0, fileHandler_1.parseCliLaunchArgs)(argv, app.isPackaged);
        void (async () => {
            const validated = [];
            for (const rawPath of parsed.filePaths) {
                const meta = await (0, fileHandler_1.validateAndApproveFile)(rawPath);
                if (meta.isReadable)
                    validated.push(meta.path);
            }
            windowManager.handleOpenRequest({ paths: validated, mode: parsed.mode, source: "second-instance" }, parsed.newWindow);
        })();
    });
    app.on("open-file", (...args) => {
        const event = args[0];
        const rawPath = typeof args[1] === "string" ? args[1] : "";
        event.preventDefault?.();
        if (!rawPath)
            return;
        void (async () => {
            const meta = await (0, fileHandler_1.validateAndApproveFile)(rawPath);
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
        (0, ipcHandlers_1.registerIpcHandlers)(windowManager);
        const initialLaunch = (0, fileHandler_1.parseCliLaunchArgs)(process.argv, app.isPackaged);
        const validatedPaths = [];
        for (const rawPath of initialLaunch.filePaths) {
            const meta = await (0, fileHandler_1.validateAndApproveFile)(rawPath);
            if (meta.isReadable)
                validatedPaths.push(meta.path);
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
