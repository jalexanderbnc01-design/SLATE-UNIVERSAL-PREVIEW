"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateSafeExternalArgs = validateSafeExternalArgs;
exports.detectSingleNativeApp = detectSingleNativeApp;
exports.detectAllNativeApps = detectAllNativeApps;
exports.executeNativeAppConversion = executeNativeAppConversion;
const node_child_process_1 = require("node:child_process");
const fs = __importStar(require("node:fs"));
const os = __importStar(require("node:os"));
const path = __importStar(require("node:path"));
const node_util_1 = require("node:util");
const execFileAsync = (0, node_util_1.promisify)(node_child_process_1.execFile);
const TOOL_SPECS = {
    ffmpeg: { binaries: ["ffmpeg"], versionArg: "-version" },
    libreoffice: { binaries: ["soffice", "libreoffice"], versionArg: "--version" },
    blender: { binaries: ["blender"], versionArg: "--version" },
    freecad: { binaries: ["freecadcmd", "FreeCADCmd"], versionArg: "--version" },
    opencascade: { binaries: ["DRAWEXE"], versionArg: "-v" },
    ifcopenshell: { binaries: ["IfcConvert"], versionArg: "--version" },
    gdal: { binaries: ["gdalinfo"], versionArg: "--version" },
    pdal: { binaries: ["pdal"], versionArg: "--version" },
    imagemagick: { binaries: ["magick", "convert"], versionArg: "-version" },
    inkscape: { binaries: ["inkscape"], versionArg: "--version" }
};
const SHELL_METACHARS = /[;&|$`<>!\r\n\0]/;
function validateSafeExternalArgs(args) {
    if (!Array.isArray(args))
        return { safe: false, reason: "Arguments must be a string array." };
    for (const arg of args) {
        if (typeof arg !== "string")
            return { safe: false, reason: "Non-string argument rejected." };
        if (SHELL_METACHARS.test(arg)) {
            return { safe: false, reason: `Unsafe shell metacharacter rejected: ${arg}` };
        }
        if (/(^|[\\/])\.\.([\\/]|$)/.test(arg)) {
            return { safe: false, reason: `Path traversal sequence (..) rejected: ${arg}` };
        }
        if (/^(file|javascript|vbscript):/i.test(arg.trim())) {
            return { safe: false, reason: `Disallowed URI scheme rejected: ${arg}` };
        }
    }
    return { safe: true };
}
async function resolveBinaryPath(binName) {
    const locator = process.platform === "win32" ? "where.exe" : "which";
    try {
        const { stdout } = await execFileAsync(locator, [binName], {
            shell: false,
            windowsHide: true,
            timeout: 1500
        });
        const firstLine = stdout
            .split(/\r?\n/)
            .map((l) => l.trim())
            .find(Boolean);
        return firstLine || null;
    }
    catch {
        return null;
    }
}
async function detectSingleNativeApp(id) {
    const spec = TOOL_SPECS[id];
    if (!spec)
        return null;
    for (const bin of spec.binaries) {
        const exePath = await resolveBinaryPath(bin);
        if (!exePath)
            continue;
        try {
            const { stdout, stderr } = await execFileAsync(exePath, [spec.versionArg], {
                shell: false,
                windowsHide: true,
                timeout: 2000
            });
            const firstLine = `${stdout || ""}\n${stderr || ""}`
                .split(/\r?\n/)
                .map((l) => l.trim())
                .find(Boolean);
            if (firstLine) {
                return {
                    installedVersion: firstLine.slice(0, 96),
                    executablePath: exePath,
                    connected: true
                };
            }
        }
        catch {
            // Tool not runnable or exited non-zero — do not fake connected
        }
    }
    return null;
}
async function detectAllNativeApps() {
    const entries = await Promise.all(Object.keys(TOOL_SPECS).map(async (id) => {
        const res = await detectSingleNativeApp(id);
        return [id, res];
    }));
    const out = {};
    for (const [id, rec] of entries) {
        if (rec)
            out[id] = rec;
    }
    return out;
}
async function executeNativeAppConversion(payload) {
    const id = payload.appId;
    if (!Object.prototype.hasOwnProperty.call(TOOL_SPECS, id)) {
        return { ok: false, error: `Unknown external adapter: ${payload.appId}` };
    }
    const argCheck = validateSafeExternalArgs([payload.command, payload.targetFormat, ...payload.args]);
    if (!argCheck.safe) {
        return { ok: false, error: argCheck.reason || "Rejected unsafe command argument." };
    }
    const safeTarget = payload.targetFormat.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
    if (!safeTarget || safeTarget.length > 8) {
        return { ok: false, error: "Invalid target format." };
    }
    const detected = await detectSingleNativeApp(id);
    if (!detected || !detected.connected) {
        return { ok: false, error: `${id} executable was not detected on this system.` };
    }
    const safeInputName = path.basename(payload.fileName || "input.bin").replace(/[^a-zA-Z0-9._-]/g, "_");
    const baseOutName = `${safeInputName.replace(/\.[^.]+$/, "")}_converted.${safeTarget}`;
    const workDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "slate-conv-"));
    const inPath = path.join(workDir, safeInputName);
    const outPath = path.join(workDir, baseOutName);
    try {
        await fs.promises.writeFile(inPath, payload.bytes);
        let cmdArgs = null;
        if (id === "ffmpeg") {
            cmdArgs = ["-y", "-i", inPath, outPath];
        }
        else if (id === "imagemagick") {
            cmdArgs = [inPath, outPath];
        }
        else if (id === "inkscape") {
            cmdArgs = [inPath, `--export-type=${safeTarget}`, `--export-filename=${outPath}`];
        }
        else if (id === "libreoffice") {
            cmdArgs = ["--headless", "--norestore", "--convert-to", safeTarget, "--outdir", workDir, inPath];
        }
        else if (id === "ifcopenshell") {
            cmdArgs = ["--use-element-guids", inPath, outPath];
        }
        else if (id === "gdal" && safeTarget === "geojson") {
            cmdArgs = ["-f", "GeoJSON", outPath, inPath];
        }
        if (!cmdArgs) {
            return {
                ok: false,
                error: `${id} was detected (${detected.installedVersion}), but direct automated conversion for -> ${safeTarget.toUpperCase()} requires manual CLI workflow.`
            };
        }
        await execFileAsync(detected.executablePath, cmdArgs, {
            shell: false,
            windowsHide: true,
            timeout: 30000
        });
        const expectedOut = id === "libreoffice"
            ? path.join(workDir, `${safeInputName.replace(/\.[^.]+$/, "")}.${safeTarget}`)
            : outPath;
        if (!fs.existsSync(expectedOut)) {
            return { ok: false, error: `${id} finished without writing expected artifact ${baseOutName}.` };
        }
        const outBytes = new Uint8Array(await fs.promises.readFile(expectedOut));
        return {
            ok: true,
            data: outBytes,
            outputFileName: baseOutName
        };
    }
    catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
    finally {
        await fs.promises.rm(workDir, { recursive: true, force: true }).catch(() => { });
    }
}
