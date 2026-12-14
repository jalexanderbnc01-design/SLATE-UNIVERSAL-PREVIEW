import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { loadElectronModule } from "./electronTypes";

const execFileAsync = promisify(execFile);

export interface AssociationStatusRow {
  ext: string;
  progId: string;
  registeredBySlate: boolean;
  currentDefaultProgId: string | null;
  statusDetail: string;
}

const VALID_EXT_RE = /^[A-Z0-9]{1,10}$/;

export function sanitizeExtensionToken(ext: string): string | null {
  const clean = ext.replace(/^\./, "").trim().toUpperCase();
  return VALID_EXT_RE.test(clean) ? clean : null;
}

export function buildProgId(ext: string): string {
  return `Slate.UniversalPreview.${ext}`;
}

async function queryRegValue(key: string, valueName?: string): Promise<string | null> {
  try {
    const args = ["query", key];
    if (valueName) args.push("/v", valueName);
    else args.push("/ve");
    const { stdout } = await execFileAsync("reg.exe", args, { shell: false, windowsHide: true });
    const lines = stdout.split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/\sREG_[A-Z_]+\s+(.+)$/);
      if (m) return m[1].trim();
    }
    return null;
  } catch {
    return null;
  }
}

async function addRegValue(key: string, valueName: string | null, data: string): Promise<void> {
  const args = ["add", key];
  if (valueName) args.push("/v", valueName);
  else args.push("/ve");
  args.push("/t", "REG_SZ", "/d", data, "/f");
  await execFileAsync("reg.exe", args, { shell: false, windowsHide: true });
}

async function deleteRegKey(key: string): Promise<void> {
  try {
    await execFileAsync("reg.exe", ["delete", key, "/f"], { shell: false, windowsHide: true });
  } catch {
    // Ignore absent key
  }
}

async function deleteRegValue(key: string, valueName: string): Promise<void> {
  try {
    await execFileAsync("reg.exe", ["delete", key, "/v", valueName, "/f"], { shell: false, windowsHide: true });
  } catch {
    // Ignore absent value
  }
}

export async function getWindowsAssociationStatus(extensions: string[]): Promise<AssociationStatusRow[]> {
  const valid = extensions.map(sanitizeExtensionToken).filter((x): x is string => Boolean(x));
  if (process.platform !== "win32") {
    return valid.map((ext) => ({
      ext,
      progId: buildProgId(ext),
      registeredBySlate: false,
      currentDefaultProgId: null,
      statusDetail: `Host OS is ${process.platform}; Windows registry associations apply on Windows only.`
    }));
  }

  const rows: AssociationStatusRow[] = [];
  for (const ext of valid) {
    const progId = buildProgId(ext);
    const dotExt = `.${ext.toLowerCase()}`;
    const openWithHit = await queryRegValue(`HKCU\\Software\\Classes\\${dotExt}\\OpenWithProgids`, progId);
    const progIdExists = await queryRegValue(`HKCU\\Software\\Classes\\${progId}\\shell\\open\\command`);
    const userChoice = await queryRegValue(
      `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\${dotExt}\\UserChoice`,
      "ProgId"
    );
    const fallbackDefault = userChoice || (await queryRegValue(`HKCR\\${dotExt}`));
    const registeredBySlate = Boolean(openWithHit !== null || progIdExists);

    rows.push({
      ext,
      progId,
      registeredBySlate,
      currentDefaultProgId: fallbackDefault,
      statusDetail: registeredBySlate
        ? userChoice === progId
          ? "Default handler is Slate Universal Preview"
          : "Registered in Windows Open With (non-intrusive)"
        : "Not registered by Slate"
    });
  }
  return rows;
}

export async function registerWindowsAssociations(
  extensions: string[],
  executablePath: string
): Promise<{ ok: boolean; message: string }> {
  if (process.platform !== "win32") {
    return { ok: false, message: `Association registration requires Windows (current OS: ${process.platform}).` };
  }

  const valid = extensions.map(sanitizeExtensionToken).filter((x): x is string => Boolean(x));
  if (!valid.length) return { ok: false, message: "No valid extensions supplied." };

  const commandLine = `"${executablePath}" "%1"`;
  try {
    for (const ext of valid) {
      const progId = buildProgId(ext);
      const dotExt = `.${ext.toLowerCase()}`;
      await addRegValue(`HKCU\\Software\\Classes\\${progId}`, null, `Slate Universal Preview (${ext})`);
      await addRegValue(`HKCU\\Software\\Classes\\${progId}\\DefaultIcon`, null, `"${executablePath}",0`);
      await addRegValue(`HKCU\\Software\\Classes\\${progId}\\shell\\open\\command`, null, commandLine);
      // Register strictly under OpenWithProgids so existing UserChoice defaults are NEVER silently overwritten
      await addRegValue(`HKCU\\Software\\Classes\\${dotExt}\\OpenWithProgids`, progId, "");
    }
    return {
      ok: true,
      message: `Registered ${valid.length} Open With associations under HKCU without altering existing defaults.`
    };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

export async function removeWindowsAssociations(extensions: string[]): Promise<{ ok: boolean; message: string }> {
  if (process.platform !== "win32") {
    return { ok: false, message: `Association removal requires Windows (current OS: ${process.platform}).` };
  }
  const valid = extensions.map(sanitizeExtensionToken).filter((x): x is string => Boolean(x));
  for (const ext of valid) {
    const progId = buildProgId(ext);
    const dotExt = `.${ext.toLowerCase()}`;
    await deleteRegValue(`HKCU\\Software\\Classes\\${dotExt}\\OpenWithProgids`, progId);
    await deleteRegKey(`HKCU\\Software\\Classes\\${progId}`);
  }
  return { ok: true, message: `Removed Slate Open With entries for ${valid.length} extension(s).` };
}

export async function openWindowsDefaultAppsSettings(): Promise<{ ok: boolean; message: string }> {
  if (process.platform !== "win32") {
    return { ok: false, message: "Windows Default Apps settings are only available on Windows." };
  }
  try {
    const { shell } = loadElectronModule();
    await shell.openExternal("ms-settings:defaultapps");
    return { ok: true, message: "Opened Windows Default Apps settings." };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}
