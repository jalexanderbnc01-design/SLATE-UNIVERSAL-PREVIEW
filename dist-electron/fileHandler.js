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
exports.parseCliLaunchArgs = parseCliLaunchArgs;
exports.isUncNetworkPath = isUncNetworkPath;
exports.normalizeSafeFilePath = normalizeSafeFilePath;
exports.approveFilePath = approveFilePath;
exports.isPathApproved = isPathApproved;
exports.validateAndApproveFile = validateAndApproveFile;
exports.readApprovedFileRange = readApprovedFileRange;
exports.readApprovedFileFull = readApprovedFileFull;
exports.clearApprovedPathsForTesting = clearApprovedPathsForTesting;
const fs = __importStar(require("node:fs"));
const path = __importStar(require("node:path"));
const approvedPaths = new Set();
function parseCliLaunchArgs(argv, isPackaged = true) {
    let mode = "workspace";
    let newWindow = false;
    const filePaths = [];
    // In development (`electron . <args>`), skip argv[0] (electron) and argv[1] (script/dot).
    // In packaged app (`Slate Universal Preview.exe <args>`), skip only argv[0].
    const startIndex = isPackaged ? 1 : 2;
    for (let i = startIndex; i < argv.length; i++) {
        const raw = (argv[i] || "").trim();
        if (!raw)
            continue;
        if (raw === "--quick") {
            mode = "quick";
            continue;
        }
        if (raw === "--inspect") {
            mode = "inspect";
            continue;
        }
        if (raw === "--compare") {
            mode = "compare";
            continue;
        }
        if (raw === "--workspace") {
            mode = "workspace";
            continue;
        }
        if (raw === "--new-window") {
            newWindow = true;
            continue;
        }
        if (raw.startsWith("--") || raw === ".") {
            continue;
        }
        const cleaned = raw.replace(/^["']|["']$/g, "");
        if (cleaned)
            filePaths.push(cleaned);
    }
    return { mode, newWindow, filePaths };
}
function isUncNetworkPath(p) {
    return /^\\\\[^\\]+\\[^\\]+/.test(p) || /^\/\/[^/]+\/[^/]+/.test(p);
}
function normalizeSafeFilePath(rawPath) {
    if (typeof rawPath !== "string" || !rawPath.trim()) {
        return { ok: false, normalized: "", error: "Empty file path" };
    }
    if (/[\0\r\n]/.test(rawPath)) {
        return { ok: false, normalized: "", error: "Invalid control character in path" };
    }
    const trimmed = rawPath.trim().replace(/^["']|["']$/g, "");
    if (/^(javascript|vbscript|data|http|https):/i.test(trimmed)) {
        return { ok: false, normalized: "", error: `Unsupported URI scheme in file path: ${trimmed}` };
    }
    // Handle file:/// URI safely if passed from OS shell
    let fsPath = trimmed;
    if (/^file:\/\//i.test(fsPath)) {
        try {
            const u = new URL(fsPath);
            fsPath = decodeURIComponent(u.pathname);
            if (/^\/[a-zA-Z]:\//.test(fsPath))
                fsPath = fsPath.slice(1);
        }
        catch {
            return { ok: false, normalized: "", error: "Malformed file:// URI" };
        }
    }
    const normalized = path.normalize(path.resolve(fsPath));
    return { ok: true, normalized };
}
function approveFilePath(filePath) {
    const check = normalizeSafeFilePath(filePath);
    if (!check.ok)
        return null;
    approvedPaths.add(check.normalized);
    return check.normalized;
}
function isPathApproved(filePath) {
    const check = normalizeSafeFilePath(filePath);
    if (!check.ok)
        return null;
    return approvedPaths.has(check.normalized) ? check.normalized : null;
}
async function validateAndApproveFile(rawPath) {
    const norm = normalizeSafeFilePath(rawPath);
    if (!norm.ok) {
        return {
            path: rawPath,
            name: path.basename(rawPath || "unknown"),
            sizeBytes: 0,
            modifiedAt: 0,
            isReadable: false,
            error: norm.error
        };
    }
    const target = norm.normalized;
    try {
        const stat = await fs.promises.stat(target);
        if (!stat.isFile()) {
            return {
                path: target,
                name: path.basename(target),
                sizeBytes: 0,
                modifiedAt: 0,
                isReadable: false,
                error: "Selected path is a directory or non-regular file."
            };
        }
        await fs.promises.access(target, fs.constants.R_OK);
        approvedPaths.add(target);
        return {
            path: target,
            name: path.basename(target),
            sizeBytes: stat.size,
            modifiedAt: stat.mtimeMs,
            createdAt: stat.birthtimeMs,
            isReadable: true,
            isNetworkPath: isUncNetworkPath(target)
        };
    }
    catch (err) {
        return {
            path: target,
            name: path.basename(target),
            sizeBytes: 0,
            modifiedAt: 0,
            isReadable: false,
            isNetworkPath: isUncNetworkPath(target),
            error: err instanceof Error ? err.message : String(err)
        };
    }
}
async function readApprovedFileRange(filePath, offset, length) {
    const approved = isPathApproved(filePath);
    if (!approved) {
        throw new Error(`Access denied: path has not been approved by user or OS open event.`);
    }
    const safeOffset = Math.max(0, Math.floor(offset));
    const safeLen = Math.min(64 * 1024 * 1024, Math.max(0, Math.floor(length)));
    if (safeLen === 0)
        return new ArrayBuffer(0);
    const handle = await fs.promises.open(approved, "r");
    try {
        const stat = await handle.stat();
        const actualLen = Math.max(0, Math.min(safeLen, stat.size - safeOffset));
        if (actualLen <= 0)
            return new ArrayBuffer(0);
        const buf = Buffer.allocUnsafe(actualLen);
        const { bytesRead } = await handle.read(buf, 0, actualLen, safeOffset);
        const out = new Uint8Array(bytesRead);
        out.set(buf.subarray(0, bytesRead));
        return out.buffer;
    }
    finally {
        await handle.close();
    }
}
async function readApprovedFileFull(filePath, maxBytes) {
    const approved = isPathApproved(filePath);
    if (!approved) {
        throw new Error(`Access denied: path has not been approved by user or OS open event.`);
    }
    const stat = await fs.promises.stat(approved);
    const cap = Math.min(Math.max(1024, maxBytes), 256 * 1024 * 1024);
    if (stat.size > cap) {
        return readApprovedFileRange(approved, 0, Math.min(cap, 8 * 1024 * 1024));
    }
    const raw = await fs.promises.readFile(approved);
    const out = new Uint8Array(raw.byteLength);
    out.set(raw);
    return out.buffer;
}
function clearApprovedPathsForTesting() {
    approvedPaths.clear();
}
