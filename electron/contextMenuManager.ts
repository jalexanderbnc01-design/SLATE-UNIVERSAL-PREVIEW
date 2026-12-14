import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type ContextMenuActionId = "preview" | "open" | "inspect" | "compare";

export interface ContextMenuState {
  supported: boolean;
  platform: string;
  enabledActions: ContextMenuActionId[];
  error?: string;
}

const ACTION_DEFS: Record<ContextMenuActionId, { keyName: string; label: string; flag: string }> = {
  preview: { keyName: "SlateUniversalPreview.Quick", label: "Preview with Slate", flag: "--quick" },
  open: { keyName: "SlateUniversalPreview.Open", label: "Open in Slate Universal Preview", flag: "--workspace" },
  inspect: { keyName: "SlateUniversalPreview.Inspect", label: "Inspect with Slate", flag: "--inspect" },
  compare: { keyName: "SlateUniversalPreview.Compare", label: "Compare with Slate", flag: "--compare" }
};

async function keyExists(key: string): Promise<boolean> {
  try {
    await execFileAsync("reg.exe", ["query", key], { shell: false, windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

export async function getWindowsContextMenuStatus(): Promise<ContextMenuState> {
  if (process.platform !== "win32") {
    return {
      supported: false,
      platform: process.platform,
      enabledActions: [],
      error: `Windows Explorer context menu integration is only available on Windows (current OS: ${process.platform}).`
    };
  }

  const enabledActions: ContextMenuActionId[] = [];
  for (const id of Object.keys(ACTION_DEFS) as ContextMenuActionId[]) {
    const def = ACTION_DEFS[id];
    if (await keyExists(`HKCU\\Software\\Classes\\*\\shell\\${def.keyName}`)) {
      enabledActions.push(id);
    }
  }
  return {
    supported: true,
    platform: "win32",
    enabledActions
  };
}

export async function setWindowsContextMenuActions(
  actions: ContextMenuActionId[],
  executablePath: string
): Promise<{ ok: boolean; message: string }> {
  if (process.platform !== "win32") {
    return { ok: false, message: `Windows Explorer context menu requires Windows (current OS: ${process.platform}).` };
  }

  const desired = new Set(actions);
  try {
    for (const id of Object.keys(ACTION_DEFS) as ContextMenuActionId[]) {
      const def = ACTION_DEFS[id];
      const baseKey = `HKCU\\Software\\Classes\\*\\shell\\${def.keyName}`;
      if (desired.has(id)) {
        await execFileAsync("reg.exe", ["add", baseKey, "/ve", "/t", "REG_SZ", "/d", def.label, "/f"], {
          shell: false,
          windowsHide: true
        });
        await execFileAsync(
          "reg.exe",
          ["add", baseKey, "/v", "Icon", "/t", "REG_SZ", "/d", `"${executablePath}",0`, "/f"],
          { shell: false, windowsHide: true }
        );
        await execFileAsync(
          "reg.exe",
          ["add", `${baseKey}\\command`, "/ve", "/t", "REG_SZ", "/d", `"${executablePath}" ${def.flag} "%1"`, "/f"],
          { shell: false, windowsHide: true }
        );
      } else {
        try {
          await execFileAsync("reg.exe", ["delete", baseKey, "/f"], { shell: false, windowsHide: true });
        } catch {
          // Ignore absent key
        }
      }
    }
    return {
      ok: true,
      message: desired.size
        ? `Updated Windows Explorer context menu (${desired.size} action(s) enabled).`
        : "Removed all Slate Universal Preview context menu actions."
    };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}
