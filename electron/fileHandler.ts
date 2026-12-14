import * as fs from "node:fs";
import * as path from "node:path";

export type LaunchMode = "workspace" | "quick" | "inspect" | "compare";

export interface ParsedCliLaunch {
  mode: LaunchMode;
  newWindow: boolean;
  filePaths: string[];
}

export interface ValidatedFileMeta {
  path: string;
  name: string;
  sizeBytes: number;
  modifiedAt: number;
  createdAt?: number;
  isReadable: boolean;
  isNetworkPath?: boolean;
  error?: string;
}

const approvedPaths = new Set<string>();

export function parseCliLaunchArgs(argv: string[], isPackaged = true): ParsedCliLaunch {
  let mode: LaunchMode = "workspace";
  let newWindow = false;
  const filePaths: string[] = [];

  // In development (`electron . <args>`), skip argv[0] (electron) and argv[1] (script/dot).
  // In packaged app (`Slate Universal Preview.exe <args>`), skip only argv[0].
  const startIndex = isPackaged ? 1 : 2;
  for (let i = startIndex; i < argv.length; i++) {
    const raw = (argv[i] || "").trim();
    if (!raw) continue;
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
    if (cleaned) filePaths.push(cleaned);
  }

  return { mode, newWindow, filePaths };
}

export function isUncNetworkPath(p: string): boolean {
  return /^\\\\[^\\]+\\[^\\]+/.test(p) || /^\/\/[^/]+\/[^/]+/.test(p);
}

export function normalizeSafeFilePath(rawPath: string): { ok: boolean; normalized: string; error?: string } {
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
      if (/^\/[a-zA-Z]:\//.test(fsPath)) fsPath = fsPath.slice(1);
    } catch {
      return { ok: false, normalized: "", error: "Malformed file:// URI" };
    }
  }

  const normalized = path.normalize(path.resolve(fsPath));
  return { ok: true, normalized };
}

export function approveFilePath(filePath: string): string | null {
  const check = normalizeSafeFilePath(filePath);
  if (!check.ok) return null;
  approvedPaths.add(check.normalized);
  return check.normalized;
}

export function isPathApproved(filePath: string): string | null {
  const check = normalizeSafeFilePath(filePath);
  if (!check.ok) return null;
  return approvedPaths.has(check.normalized) ? check.normalized : null;
}

export async function validateAndApproveFile(rawPath: string): Promise<ValidatedFileMeta> {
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
  } catch (err) {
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

export async function readApprovedFileRange(filePath: string, offset: number, length: number): Promise<ArrayBuffer> {
  const approved = isPathApproved(filePath);
  if (!approved) {
    throw new Error(`Access denied: path has not been approved by user or OS open event.`);
  }
  const safeOffset = Math.max(0, Math.floor(offset));
  const safeLen = Math.min(64 * 1024 * 1024, Math.max(0, Math.floor(length)));
  if (safeLen === 0) return new ArrayBuffer(0);

  const handle = await fs.promises.open(approved, "r");
  try {
    const stat = await handle.stat();
    const actualLen = Math.max(0, Math.min(safeLen, stat.size - safeOffset));
    if (actualLen <= 0) return new ArrayBuffer(0);
    const buf = Buffer.allocUnsafe(actualLen);
    const { bytesRead } = await handle.read(buf, 0, actualLen, safeOffset);
    const out = new Uint8Array(bytesRead);
    out.set(buf.subarray(0, bytesRead));
    return out.buffer;
  } finally {
    await handle.close();
  }
}

export async function readApprovedFileFull(filePath: string, maxBytes: number): Promise<ArrayBuffer> {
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

export function clearApprovedPathsForTesting(): void {
  approvedPaths.clear();
}
