"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sanitizeExtensionToken = sanitizeExtensionToken;
exports.buildProgId = buildProgId;
exports.getWindowsAssociationStatus = getWindowsAssociationStatus;
exports.registerWindowsAssociations = registerWindowsAssociations;
exports.removeWindowsAssociations = removeWindowsAssociations;
exports.openWindowsDefaultAppsSettings = openWindowsDefaultAppsSettings;
const node_child_process_1 = require("node:child_process");
const node_util_1 = require("node:util");
const electronTypes_1 = require("./electronTypes");
const execFileAsync = (0, node_util_1.promisify)(node_child_process_1.execFile);
const VALID_EXT_RE = /^[A-Z0-9]{1,10}$/;
function sanitizeExtensionToken(ext) {
    const clean = ext.replace(/^\./, "").trim().toUpperCase();
    return VALID_EXT_RE.test(clean) ? clean : null;
}
function buildProgId(ext) {
    return `Slate.UniversalPreview.${ext}`;
}
async function queryRegValue(key, valueName) {
    try {
        const args = ["query", key];
        if (valueName)
            args.push("/v", valueName);
        else
            args.push("/ve");
        const { stdout } = await execFileAsync("reg.exe", args, { shell: false, windowsHide: true });
        const lines = stdout.split(/\r?\n/);
        for (const line of lines) {
            const m = line.match(/\sREG_[A-Z_]+\s+(.+)$/);
            if (m)
                return m[1].trim();
        }
        return null;
    }
    catch {
        return null;
    }
}
async function addRegValue(key, valueName, data) {
    const args = ["add", key];
    if (valueName)
        args.push("/v", valueName);
    else
        args.push("/ve");
    args.push("/t", "REG_SZ", "/d", data, "/f");
    await execFileAsync("reg.exe", args, { shell: false, windowsHide: true });
}
async function deleteRegKey(key) {
    try {
        await execFileAsync("reg.exe", ["delete", key, "/f"], { shell: false, windowsHide: true });
    }
    catch {
        // Ignore absent key
    }
}
async function deleteRegValue(key, valueName) {
    try {
        await execFileAsync("reg.exe", ["delete", key, "/v", valueName, "/f"], { shell: false, windowsHide: true });
    }
    catch {
        // Ignore absent value
    }
}
async function getWindowsAssociationStatus(extensions) {
    const valid = extensions.map(sanitizeExtensionToken).filter((x) => Boolean(x));
    if (process.platform !== "win32") {
        return valid.map((ext) => ({
            ext,
            progId: buildProgId(ext),
            registeredBySlate: false,
            currentDefaultProgId: null,
            statusDetail: `Host OS is ${process.platform}; Windows registry associations apply on Windows only.`
        }));
    }
    const rows = [];
    for (const ext of valid) {
        const progId = buildProgId(ext);
        const dotExt = `.${ext.toLowerCase()}`;
        const openWithHit = await queryRegValue(`HKCU\\Software\\Classes\\${dotExt}\\OpenWithProgids`, progId);
        const progIdExists = await queryRegValue(`HKCU\\Software\\Classes\\${progId}\\shell\\open\\command`);
        const userChoice = await queryRegValue(`HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\${dotExt}\\UserChoice`, "ProgId");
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
async function registerWindowsAssociations(extensions, executablePath) {
    if (process.platform !== "win32") {
        return { ok: false, message: `Association registration requires Windows (current OS: ${process.platform}).` };
    }
    const valid = extensions.map(sanitizeExtensionToken).filter((x) => Boolean(x));
    if (!valid.length)
        return { ok: false, message: "No valid extensions supplied." };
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
    }
    catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
}
async function removeWindowsAssociations(extensions) {
    if (process.platform !== "win32") {
        return { ok: false, message: `Association removal requires Windows (current OS: ${process.platform}).` };
    }
    const valid = extensions.map(sanitizeExtensionToken).filter((x) => Boolean(x));
    for (const ext of valid) {
        const progId = buildProgId(ext);
        const dotExt = `.${ext.toLowerCase()}`;
        await deleteRegValue(`HKCU\\Software\\Classes\\${dotExt}\\OpenWithProgids`, progId);
        await deleteRegKey(`HKCU\\Software\\Classes\\${progId}`);
    }
    return { ok: true, message: `Removed Slate Open With entries for ${valid.length} extension(s).` };
}
async function openWindowsDefaultAppsSettings() {
    if (process.platform !== "win32") {
        return { ok: false, message: "Windows Default Apps settings are only available on Windows." };
    }
    try {
        const { shell } = (0, electronTypes_1.loadElectronModule)();
        await shell.openExternal("ms-settings:defaultapps");
        return { ok: true, message: "Opened Windows Default Apps settings." };
    }
    catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
}
