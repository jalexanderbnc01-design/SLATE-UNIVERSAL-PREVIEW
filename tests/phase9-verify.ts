import { strict as assert } from "node:assert";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  buildProgId,
  getWindowsAssociationStatus,
  registerWindowsAssociations,
  sanitizeExtensionToken
} from "../electron/associationManager";
import {
  clearApprovedPathsForTesting,
  isPathApproved,
  isUncNetworkPath,
  normalizeSafeFilePath,
  parseCliLaunchArgs,
  readApprovedFileRange,
  validateAndApproveFile
} from "../electron/fileHandler";
import { BrowserHostAdapter } from "../src/adapters/browserHostAdapter";
import { ElectronHostAdapter, type SlateElectronBridge } from "../src/adapters/electronHostAdapter";
import { getUniversalHost, resetHostCacheForTesting } from "../src/adapters/hostFactory";
import {
  CURATED_WINDOWS_ASSOCIATIONS,
  EXCLUDED_ASSOCIATION_FORMATS,
  isCuratedWindowsAssociation
} from "../src/core/windowsAssociations";
import { isApprovedBridgeOrigin } from "../src/services/slateBridge";
import { FORMAT_REGISTRY } from "../src/core/compatibilityRegistry";
import { rendererRegistry } from "../src/core/rendererRegistry";
import { resolveRendererForFile } from "../src/core/rendererRouter";
import type { FileSessionItem } from "../src/core/types";
import { executeNativeAppConversion, validateSafeExternalArgs } from "../electron/externalAppsBridge";
import { buildSandboxedHtmlSrcDoc, sanitizeHtml, sanitizeSvg } from "../src/services/securityService";

export async function runPhase9Tests(): Promise<void> {
  console.log("Running Phase 9 native desktop host & Windows file association tests…");

  // 1. CLI argument parsing (packaged & dev, spaces, Unicode, UNC paths, modes)
  const spacedPath = "C:\\Documents\\My Building Plan.pdf";
  const unicodePath = "C:\\Docs\\建築図面_Ünicode.pdf";
  const uncPath = "\\\\fileserver\\share\\Spec 01.docx";

  const packagedLaunch = parseCliLaunchArgs(
    ["Slate Universal Preview.exe", "--quick", spacedPath, unicodePath, uncPath],
    true
  );
  assert.equal(packagedLaunch.mode, "quick");
  assert.deepEqual(packagedLaunch.filePaths, [spacedPath, unicodePath, uncPath]);
  assert.equal(isUncNetworkPath(uncPath), true);

  const devLaunch = parseCliLaunchArgs(
    ["electron.exe", ".", "--inspect", "--new-window", spacedPath],
    false
  );
  assert.equal(devLaunch.mode, "inspect");
  assert.equal(devLaunch.newWindow, true);
  assert.deepEqual(devLaunch.filePaths, [spacedPath]);

  // 2. Path normalization & security rejections
  assert.equal(normalizeSafeFilePath("").ok, false);
  assert.equal(normalizeSafeFilePath("C:\\bad\0path.txt").ok, false);
  assert.equal(normalizeSafeFilePath("javascript:alert(1)").ok, false);
  assert.equal(normalizeSafeFilePath("https://evil.example/a.pdf").ok, false);
  assert.equal(normalizeSafeFilePath("file:///C:/Temp/My%20File.pdf").ok, true);

  // 3. Approved-path allowlist & bounded range read enforcement
  clearApprovedPathsForTesting();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "slate-p9-"));
  const testFile = path.join(tmpDir, "Sample Plan 建築.txt");
  const unapprovedFile = path.join(tmpDir, "unapproved.txt");
  try {
    fs.writeFileSync(testFile, "SLATE_PHASE9_HEADER_PAYLOAD_OK", "utf8");
    fs.writeFileSync(unapprovedFile, "SECRET_UNAPPROVED", "utf8");

    assert.equal(isPathApproved(unapprovedFile), null);
    await assert.rejects(
      () => readApprovedFileRange(unapprovedFile, 0, 16),
      /Access denied/,
      "Unapproved local path must not be readable through IPC range helper"
    );

    const meta = await validateAndApproveFile(testFile);
    assert.equal(meta.isReadable, true);
    assert.equal(meta.name, "Sample Plan 建築.txt");
    assert.ok(isPathApproved(testFile) !== null);

    const sliceBuf = await readApprovedFileRange(testFile, 6, 13);
    const decoded = new TextDecoder().decode(sliceBuf);
    assert.equal(decoded, "PHASE9_HEADER");
  } finally {
    clearApprovedPathsForTesting();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 4. Registry extension sanitization & non-Windows truthful behavior
  assert.equal(sanitizeExtensionToken(".pdf"), "PDF");
  assert.equal(sanitizeExtensionToken("geojson"), "GEOJSON");
  assert.equal(sanitizeExtensionToken("PDF\\shell"), null);
  assert.equal(sanitizeExtensionToken("PDF & calc.exe"), null);
  assert.equal(buildProgId("PDF"), "Slate.UniversalPreview.PDF");

  if (process.platform !== "win32") {
    const regAttempt = await registerWindowsAssociations(["PDF", "PNG"], "/fake/Slate.exe");
    assert.equal(regAttempt.ok, false, "Association registration must not fake success on non-Windows OS");
    const statusRows = await getWindowsAssociationStatus(["PDF", "PNG"]);
    assert.equal(statusRows.length, 2);
    assert.equal(statusRows[0].registeredBySlate, false);
  }

  // 5. Curated Windows associations exclude proprietary/unverified/executable types
  for (const required of ["PDF", "PNG", "MP3", "MP4", "OBJ", "DXF", "IFC", "GEOJSON"]) {
    assert.equal(isCuratedWindowsAssociation(required), true, `Expected ${required} in curated Windows associations`);
  }
  for (const excluded of ["EXE", "DLL", "DWG", "RVT", "BLEND"]) {
    assert.equal(
      isCuratedWindowsAssociation(excluded),
      false,
      `Proprietary/unsafe format ${excluded} must not be registered with Windows`
    );
    assert.ok(
      EXCLUDED_ASSOCIATION_FORMATS.some((f) => f.ext === excluded),
      `Expected ${excluded} documented in EXCLUDED_ASSOCIATION_FORMATS`
    );
  }
  assert.ok(CURATED_WINDOWS_ASSOCIATIONS.length >= 25);

  // 6. UniversalPreviewHost browser vs Electron adapter selection & truthful capabilities
  resetHostCacheForTesting();
  const prevWindow = (globalThis as { window?: unknown }).window;
  try {
    (globalThis as { window?: unknown }).window = {};
    const browserHost = getUniversalHost();
    assert.ok(browserHost instanceof BrowserHostAdapter);
    assert.equal(browserHost.getRuntimeInfo().supportsAssociations, false);
    const browserAssocRes = await browserHost.registerSupportedFileAssociations(["PDF"]);
    assert.equal(browserAssocRes.ok, false);
    assert.equal(browserAssocRes.unsupportedInBrowser, true);

    resetHostCacheForTesting();
    const stubBridge: SlateElectronBridge = {
      version: "9.0.0-desktop",
      platform: "win32",
      openFileDialog: async () => [],
      approveAndReadFileMeta: async (p) => ({
        path: p,
        name: "test.txt",
        sizeBytes: 4,
        modifiedAt: Date.now(),
        isReadable: true
      }),
      readFileRange: async () => new ArrayBuffer(0),
      readApprovedFileFull: async () => new TextEncoder().encode("test").buffer,
      showInFolder: async () => ({ ok: true, message: "ok" }),
      openExternalPath: async () => ({ ok: true, message: "ok" }),
      onOpenFileEvent: () => () => {},
      getPendingOpenEvents: async () => [],
      requestNewWindow: async () => ({ ok: true, message: "ok" }),
      promoteToWorkspace: async () => ({ ok: true, message: "ok" }),
      setAlwaysOnTop: async (v) => v,
      setAllowMultipleWindows: async () => {},
      getAssociationStatus: async () => [],
      registerAssociations: async () => ({ ok: true, message: "ok" }),
      removeAssociations: async () => ({ ok: true, message: "ok" }),
      openWindowsDefaultApps: async () => ({ ok: true, message: "ok" }),
      getContextMenuStatus: async () => ({ supported: true, platform: "win32", enabledActions: [] }),
      setContextMenuActions: async () => ({ ok: true, message: "ok" })
    };
    (globalThis as { window?: { SlateElectronAPI?: SlateElectronBridge } }).window = { SlateElectronAPI: stubBridge };
    const electronHost = getUniversalHost();
    assert.ok(electronHost instanceof ElectronHostAdapter);
    assert.equal(electronHost.getRuntimeInfo().kind, "electron");
    assert.equal(electronHost.getRuntimeInfo().supportsAssociations, true);
  } finally {
    resetHostCacheForTesting();
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }

  // 7. Bridge origin enforcement
  assert.equal(isApprovedBridgeOrigin("http://localhost:3000", "http://localhost:3000"), true);
  assert.equal(isApprovedBridgeOrigin("https://slate-app.run.app", "https://slate-app.run.app"), true);
  assert.equal(isApprovedBridgeOrigin("null", "file://"), true);
  assert.equal(isApprovedBridgeOrigin("https://evil.example", "http://localhost:3000"), false);

  // 8. Plugin SDK registration & router dispatch
  rendererRegistry.register({
    id: "test-custom-plugin",
    name: "Test Custom Plugin",
    category: "Other",
    extensions: [".SLATECUSTOM"],
    library: "Unit Test SDK",
    version: "1.0.0",
    compatibilityLevel: "L4",
    supportStatus: "Library support",
    description: "Dynamic plugin test",
    dependencies: [],
    enabled: true,
    lastLoadMs: null,
    lastError: null,
    load: async () => () => ({ dispose: () => {} })
  });
  try {
    const dummyItem: FileSessionItem = {
      id: "custom-1",
      name: "demo.slatecustom",
      ext: "SLATECUSTOM",
      category: "Other",
      mime: "application/octet-stream",
      sizeBytes: 12,
      sizeLabel: "12 B",
      modifiedAt: Date.now(),
      modifiedLabel: "Today",
      relativePath: "demo.slatecustom",
      sourceLabel: "Local File",
      demo: false,
      compatibilityLevel: "L4",
      supportStatus: "Library support",
      favorite: false,
      collections: [],
      lastOpenedAt: Date.now(),
      activity: []
    };
    const routed = resolveRendererForFile(dummyItem);
    assert.equal(routed.id, "test-custom-plugin", "Router must dispatch extensions claimed by custom Plugin SDK renderers");
  } finally {
    assert.equal(rendererRegistry.unregister("test-custom-plugin"), true);
    assert.equal(rendererRegistry.unregister("hex"), false, "Built-in hex renderer cannot be unregistered");
  }

  // 9. Format Registry audit integrity & proprietary format honesty
  for (const def of FORMAT_REGISTRY) {
    assert.ok(rendererRegistry.get(def.rendererId), `Missing renderer "${def.rendererId}" for .${def.ext}`);
  }
  for (const propExt of ["DWG", "RVT", "BLEND", "STEP"]) {
    const def = FORMAT_REGISTRY.find((f) => f.ext === propExt);
    assert.ok(def, `Expected ${propExt} in FORMAT_REGISTRY`);
    assert.notEqual(def!.compatibilityLevel, "L5");
    assert.notEqual(def!.compatibilityLevel, "L6");
    assert.notEqual(def!.supportStatus, "Native support");
  }

  // 10. Electron external apps bridge arg sanitization & HTML/SVG isolation
  assert.equal(validateSafeExternalArgs(["--input", "plan.dxf"]).safe, true);
  assert.equal(validateSafeExternalArgs(["bad;rm -rf /"]).safe, false);
  const badExec = await executeNativeAppConversion({
    appId: "ffmpeg",
    command: "transcode;calc.exe",
    args: [],
    fileName: "a.mp4",
    targetFormat: "mp4",
    bytes: new Uint8Array([1, 2, 3])
  });
  assert.equal(badExec.ok, false);

  if (typeof window !== "undefined") {
    const cleanHtml = sanitizeHtml(`<p>ok</p><script>alert(1)</script><img src=x onerror=alert(1)>`);
    assert.ok(!cleanHtml.includes("<script") && !cleanHtml.includes("onerror"));
    const cleanSvg = sanitizeSvg(`<svg><script>alert(1)</script><foreignObject></foreignObject><circle r="3"/></svg>`);
    assert.ok(!cleanSvg.includes("<script") && !cleanSvg.includes("foreignObject"));
    const doc = buildSandboxedHtmlSrcDoc(`<html><body onload="alert(1)"><script>x=1</script><p>hi</p></body></html>`);
    assert.ok(!doc.includes("<script") && !doc.includes("onload"));
  }

  console.log("Phase 9 desktop & Windows association tests passed.");
}
