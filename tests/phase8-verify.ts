import { strict as assert } from "node:assert";
import { FORMAT_REGISTRY, getFormatDefinition, markFormatVerification } from "../src/core/compatibilityRegistry";
import { detectFileSignature } from "../src/core/fileDetector";
import type { FileSessionItem } from "../src/core/types";
import { conversionEngine, getAvailableConversions } from "../src/services/conversionEngine";
import { dependencyResolver, isSafeRelativeDependencyPath } from "../src/services/dependencyResolver";
import { externalAppsService, validateSafeNativeArgs } from "../src/services/externalAppsService";
import {
  angle3DDegrees,
  computeMeshGeometryMetrics,
  distance3D,
  formatLength,
  gisPolygonAreaSqMeters,
  haversineMeters
} from "../src/services/measurementService";
import { CURRENT_RENDERER_CACHE_VERSION, previewCacheService } from "../src/services/previewCacheService";

export async function runTests(): Promise<void> {
  console.log("Running Phase 8 verification & security test suite…");

  // 1. External Apps: all 10 adapters start truthfully unavailable in non-host environments
  const adapters = externalAppsService.listAdapters();
  assert.equal(adapters.length, 10, "Expected 10 external native adapters");
  for (const app of adapters) {
    assert.equal(
      app.connectionStatus,
      "Unavailable (Browser Runtime)",
      `${app.name} must not falsely claim connected status in browser runtime`
    );
  }
  const nativeAttempt = await externalAppsService.executeNativeConversion({
    appId: "ffmpeg",
    command: "transcode-h264",
    args: ["--input", "clip.mkv", "--format", "mp4"],
    inputFile: new File(["dummy"], "clip.mkv"),
    targetFormat: "MP4"
  });
  assert.equal(nativeAttempt.ok, false, "Native conversion must fail truthfully when host bridge is absent");

  // 2. Command Injection Protection on native args
  assert.equal(validateSafeNativeArgs(["--input", "model.step", "--format", "glb"]).safe, true);
  for (const bad of ["foo; rm -rf /", "$(whoami)", "a && b", "../secret.txt", "file:///etc/passwd", "x | cat"]) {
    const check = validateSafeNativeArgs([bad]);
    assert.equal(check.safe, false, `Expected shell/traversal arg to be rejected: ${bad}`);
  }

  // 3. Dependency Resolver path escape & local association checks
  assert.equal(isSafeRelativeDependencyPath("textures/albedo.png").safe, true);
  assert.equal(isSafeRelativeDependencyPath("materials.mtl").safe, true);
  for (const unsafe of ["../textures/a.png", "/etc/passwd", "C:\\Windows\\System32\\cmd.exe", "javascript:alert(1)", "file:///c:/boot.ini"]) {
    assert.equal(isSafeRelativeDependencyPath(unsafe).safe, false, `Expected unsafe dependency path rejected: ${unsafe}`);
  }

  const objContent = "mtllib ../secret.mtl\nmtllib materials.mtl\nv 0 0 0\n";
  const objItem: FileSessionItem = {
    id: "obj-1",
    name: "part.obj",
    ext: "OBJ",
    category: "3D models",
    mime: "text/plain",
    sizeBytes: objContent.length,
    sizeLabel: "1 KB",
    modifiedAt: Date.now(),
    modifiedLabel: "Today",
    relativePath: "part.obj",
    sourceLabel: "Local File",
    demo: false,
    file: new File([objContent], "part.obj", { type: "text/plain" }),
    compatibilityLevel: "L5",
    supportStatus: "Library support",
    favorite: false,
    collections: [],
    lastOpenedAt: Date.now(),
    activity: []
  };
  const deps = await dependencyResolver.resolveDependenciesForFile(objItem, [objItem]);
  assert.equal(deps.length, 2);
  assert.equal(deps[0].availability, "Blocked (Unsafe Path)");
  assert.equal(deps[1].availability, "Missing");
  const assocStatus = dependencyResolver.associateLocalResource(objItem.id, "materials.mtl", new File(["newmtl wood"], "materials.mtl"));
  assert.equal(assocStatus, "Resolved Locally");
  const depsAfter = await dependencyResolver.resolveDependenciesForFile(objItem, [objItem]);
  assert.equal(depsAfter[1].availability, "Resolved Locally");

  // 4. Conversion Engine: CSV -> JSON, JSON -> YAML, YAML -> JSON, OBJ -> STL + Immutability + Cancellation
  const csvSource = new File(["name,qty\nBolt,12\nWasher,24\n"], "bom.csv", { type: "text/csv" });
  const csvItem: FileSessionItem = {
    ...objItem,
    id: "csv-1",
    name: "bom.csv",
    ext: "CSV",
    category: "Spreadsheets",
    hashSha256: "deadbeef01",
    file: csvSource
  };
  const csvRoutes = getAvailableConversions("CSV");
  const jsonRoute = csvRoutes.find((r) => r.targetFormat === "JSON");
  assert.ok(jsonRoute && jsonRoute.available, "CSV -> JSON browser route must be available");
  const csvJob = await conversionEngine.runConversion(csvItem, jsonRoute);
  assert.equal(csvJob.status, "Completed", `CSV->JSON failed: ${csvJob.error}`);
  assert.ok(csvJob.outputBlob, "Converted artifact Blob missing");
  const convertedRows = JSON.parse(await csvJob.outputBlob.text()) as Array<{ name: string; qty: number }>;
  assert.equal(convertedRows.length, 2);
  assert.equal(convertedRows[0].name, "Bolt");
  // Original file must remain unchanged
  assert.equal(await csvItem.file!.text(), "name,qty\nBolt,12\nWasher,24\n");

  const objStlRoute = getAvailableConversions("OBJ").find((r) => r.targetFormat === "STL");
  assert.ok(objStlRoute, "OBJ -> STL route must exist");
  const stlItem: FileSessionItem = {
    ...objItem,
    id: "obj-2",
    hashSha256: "objhash02",
    file: new File(["v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n"], "tri.obj")
  };
  const stlJob = await conversionEngine.runConversion(stlItem, objStlRoute);
  assert.equal(stlJob.status, "Completed", `OBJ->STL failed: ${stlJob.error}`);
  const stlOut = await stlJob.outputBlob!.text();
  assert.ok(stlOut.includes("facet normal") && stlOut.includes("endsolid"));

  // Cancellation releases job cleanly
  const cancelPromise = conversionEngine.runConversion(csvItem, jsonRoute, { quality: 0.9, bypassCache: true });
  const latestJob = conversionEngine.listJobs()[0];
  conversionEngine.cancelJob(latestJob.id);
  const cancelled = await cancelPromise;
  assert.equal(cancelled.status, "Cancelled", `Cancel failed: ${cancelled.status} (${cancelled.error})`);

  // 5. Preview Cache: store, retrieve, invalidate by hash, expiration
  await previewCacheService.clearAll();
  await previewCacheService.putThumbnail("hash-abc", "demo.png", "data:image/png;base64,AAA", CURRENT_RENDERER_CACHE_VERSION, 60_000);
  const hit = await previewCacheService.getEntry("hash-abc", "thumbnail", "", CURRENT_RENDERER_CACHE_VERSION);
  assert.ok(hit && hit.thumbnailDataUrl === "data:image/png;base64,AAA");
  const removedCount = await previewCacheService.invalidateByHash("hash-abc");
  assert.equal(removedCount, 1);
  const miss = await previewCacheService.getEntry("hash-abc", "thumbnail", "", CURRENT_RENDERER_CACHE_VERSION);
  assert.equal(miss, null);
  await previewCacheService.putThumbnail("hash-exp", "old.png", "data:image/png;base64,BBB", CURRENT_RENDERER_CACHE_VERSION, -1000);
  const purged = await previewCacheService.purgeExpired();
  assert.equal(purged, 1);

  // 6. Measurement Engine mathematical accuracy
  assert.equal(distance3D({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 0 }), 5);
  assert.ok(Math.abs(angle3DDegrees({ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }) - 90) < 1e-6);
  assert.equal(formatLength(2.5, "cm", 1), "250.00 cm");

  // 1x1x1 cube mesh (12 triangles -> surface area = 6, volume = 1)
  const cubeVerts = new Float32Array([
    0, 0, 0,  1, 0, 0,  1, 1, 0,  0, 1, 0,
    0, 0, 1,  1, 0, 1,  1, 1, 1,  0, 1, 1
  ]);
  const cubeIdx = new Uint16Array([
    0, 2, 1,  0, 3, 2, // z=0
    4, 5, 6,  4, 6, 7, // z=1
    0, 1, 5,  0, 5, 4, // y=0
    2, 3, 7,  2, 7, 6, // y=1
    0, 4, 7,  0, 7, 3, // x=0
    1, 2, 6,  1, 6, 5  // x=1
  ]);
  const meshMetrics = computeMeshGeometryMetrics(cubeVerts, cubeIdx);
  assert.ok(Math.abs(meshMetrics.surfaceArea - 6) < 1e-5, `Expected cube area 6, got ${meshMetrics.surfaceArea}`);
  assert.ok(Math.abs(meshMetrics.signedVolume - 1) < 1e-5, `Expected cube volume 1, got ${meshMetrics.signedVolume}`);

  // GIS Haversine (~111.19 km per degree latitude at equator)
  const latDegMeters = haversineMeters(0, 0, 0, 1);
  assert.ok(latDegMeters > 110_000 && latDegMeters < 112_000, `Unexpected Haversine distance: ${latDegMeters}`);
  const polyArea = gisPolygonAreaSqMeters([
    [0, 0],
    [0.01, 0],
    [0.01, 0.01],
    [0, 0.01]
  ]);
  assert.ok(polyArea > 1_200_000 && polyArea < 1_260_000, `Unexpected GIS area: ${polyArea}`);

  // 7. Compatibility Registry Audit honesty checks & signature detection
  for (const propExt of ["DWG", "RVT", "BLEND", "STEP"]) {
    const def = getFormatDefinition(propExt);
    assert.notEqual(def.supportStatus, "Native support", `${propExt} must never be falsely marked Native support`);
    assert.ok(["L1", "L2", "L3"].includes(def.compatibilityLevel), `${propExt} must not exceed L3 without full geometry`);
    assert.ok(Boolean(def.nativeSupport && def.conversionRequirement && def.knownLimitations), `${propExt} missing audit metadata`);
  }
  assert.ok(FORMAT_REGISTRY.length >= 90, "Registry should cover full extension catalog");
  markFormatVerification(["CSV"], "Passed", "verified-test");
  assert.equal(getFormatDefinition("CSV").testStatus, "Passed");

  const fakePngAsTxt = detectFileSignature(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "TXT", "text/plain");
  assert.ok(Boolean(fakePngAsTxt.mismatchWarning), "Renamed PNG masquerading as .TXT must trigger mismatchWarning");

  console.log("All Phase 8 verification & security assertions passed.");
}
