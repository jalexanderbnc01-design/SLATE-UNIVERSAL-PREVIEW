import JSZip from "jszip";
import type { RendererInstance, RendererMountContext, StructureNode, UnitSystem } from "../core/types";
import {
  formatGeographicArea,
  formatGeographicDistance,
  gisPolygonAreaSqMeters,
  haversineMeters
} from "../services/measurementService";
import { ARCHIVE_LIMITS, escapeHTML } from "../services/securityService";

interface GisFeature {
  id: number;
  name: string;
  geomType: "Point" | "LineString" | "Polygon";
  rings: Array<Array<[number, number]>>;
  props: Record<string, string>;
}

interface GisLayerData {
  features: GisFeature[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  crsLabel: string;
}

function finalizeBounds(features: GisFeature[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const f of features) {
    for (const ring of f.rings) {
      for (const [x, y] of ring) {
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (!Number.isFinite(minX)) return { minX: -180, minY: -90, maxX: 180, maxY: 90 };
  if (minX === maxX) {
    minX -= 0.05;
    maxX += 0.05;
  }
  if (minY === maxY) {
    minY -= 0.05;
    maxY += 0.05;
  }
  return { minX, minY, maxX, maxY };
}

function parseGeoJsonData(text: string): GisLayerData {
  const root = JSON.parse(text) as Record<string, unknown>;
  const features: GisFeature[] = [];
  let seq = 1;

  const crsObj = root.crs as { properties?: { name?: string } } | undefined;
  const crsLabel = crsObj?.properties?.name || "EPSG:4326 (WGS 84 / GeoJSON)";

  const pushGeom = (geom: Record<string, unknown> | null | undefined, props: Record<string, unknown>) => {
    if (!geom || typeof geom.type !== "string") return;
    const flatProps: Record<string, string> = {};
    for (const [k, v] of Object.entries(props || {})) {
      flatProps[k] = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    }
    const label = flatProps.name || flatProps.Name || flatProps.title || flatProps.id || `Feature #${seq}`;

    const coords = geom.coordinates as unknown;
    const t = geom.type;
    if (t === "Point" && Array.isArray(coords)) {
      features.push({ id: seq++, name: label, geomType: "Point", rings: [[[Number(coords[0]), Number(coords[1])]]], props: flatProps });
    } else if (t === "MultiPoint" && Array.isArray(coords)) {
      for (const pt of coords) {
        if (Array.isArray(pt)) {
          features.push({ id: seq++, name: label, geomType: "Point", rings: [[[Number(pt[0]), Number(pt[1])]]], props: flatProps });
        }
      }
    } else if (t === "LineString" && Array.isArray(coords)) {
      const pts = coords.map((p) => [Number((p as number[])[0]), Number((p as number[])[1])] as [number, number]);
      features.push({ id: seq++, name: label, geomType: "LineString", rings: [pts], props: flatProps });
    } else if (t === "MultiLineString" && Array.isArray(coords)) {
      for (const line of coords) {
        if (Array.isArray(line)) {
          const pts = line.map((p) => [Number((p as number[])[0]), Number((p as number[])[1])] as [number, number]);
          features.push({ id: seq++, name: label, geomType: "LineString", rings: [pts], props: flatProps });
        }
      }
    } else if (t === "Polygon" && Array.isArray(coords)) {
      const rings = coords.map((r) => (r as number[][]).map((p) => [Number(p[0]), Number(p[1])] as [number, number]));
      features.push({ id: seq++, name: label, geomType: "Polygon", rings, props: flatProps });
    } else if (t === "MultiPolygon" && Array.isArray(coords)) {
      for (const poly of coords) {
        if (Array.isArray(poly)) {
          const rings = poly.map((r) => (r as number[][]).map((p) => [Number(p[0]), Number(p[1])] as [number, number]));
          features.push({ id: seq++, name: label, geomType: "Polygon", rings, props: flatProps });
        }
      }
    } else if (t === "GeometryCollection" && Array.isArray(geom.geometries)) {
      for (const g of geom.geometries) {
        pushGeom(g as Record<string, unknown>, props);
      }
    }
  };

  if (root.type === "FeatureCollection" && Array.isArray(root.features)) {
    for (const f of root.features as Array<Record<string, unknown>>) {
      pushGeom(f.geometry as Record<string, unknown>, (f.properties as Record<string, unknown>) || {});
    }
  } else if (root.type === "Feature") {
    pushGeom(root.geometry as Record<string, unknown>, (root.properties as Record<string, unknown>) || {});
  } else {
    pushGeom(root, {});
  }

  return {
    features,
    bounds: finalizeBounds(features),
    crsLabel
  };
}

function parseKmlCoordString(raw: string): Array<[number, number]> {
  return raw
    .trim()
    .split(/\s+/)
    .map((tok) => {
      const [lon, lat] = tok.split(",").map(Number);
      return Number.isFinite(lon) && Number.isFinite(lat) ? ([lon, lat] as [number, number]) : null;
    })
    .filter((pt): pt is [number, number] => pt !== null);
}

function parseKmlXml(kmlText: string): GisLayerData {
  const doc = new DOMParser().parseFromString(kmlText, "application/xml");
  const placemarks = Array.from(doc.querySelectorAll("Placemark"));
  const features: GisFeature[] = [];
  let seq = 1;

  for (const pm of placemarks) {
    const name = pm.querySelector("name")?.textContent?.trim() || `Placemark #${seq}`;
    const desc = pm.querySelector("description")?.textContent?.trim() || "";
    const props: Record<string, string> = { name };
    if (desc) props.description = desc.slice(0, 200);

    const ptEl = pm.querySelector("Point coordinates");
    if (ptEl?.textContent) {
      const pts = parseKmlCoordString(ptEl.textContent);
      if (pts.length) features.push({ id: seq++, name, geomType: "Point", rings: [[pts[0]]], props });
    }
    for (const ls of Array.from(pm.querySelectorAll("LineString coordinates"))) {
      if (ls.textContent) {
        const pts = parseKmlCoordString(ls.textContent);
        if (pts.length) features.push({ id: seq++, name, geomType: "LineString", rings: [pts], props });
      }
    }
    for (const poly of Array.from(pm.querySelectorAll("Polygon"))) {
      const rings: Array<Array<[number, number]>> = [];
      for (const coordEl of Array.from(poly.querySelectorAll("coordinates"))) {
        if (coordEl.textContent) {
          const pts = parseKmlCoordString(coordEl.textContent);
          if (pts.length) rings.push(pts);
        }
      }
      if (rings.length) features.push({ id: seq++, name, geomType: "Polygon", rings, props });
    }
  }

  return {
    features,
    bounds: finalizeBounds(features),
    crsLabel: "EPSG:4326 (WGS 84 / KML)"
  };
}

function parseShapefile(bytes: Uint8Array): GisLayerData {
  if (bytes.length < 100) throw new Error("Shapefile too small (< 100 bytes).");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fileCode = view.getInt32(0, false);
  if (fileCode !== 9994) throw new Error("Invalid ESRI Shapefile signature (expected 9994).");

  const shapeType = view.getInt32(32, true);
  const minX = view.getFloat64(36, true);
  const minY = view.getFloat64(44, true);
  const maxX = view.getFloat64(52, true);
  const maxY = view.getFloat64(60, true);

  const features: GisFeature[] = [];
  let offset = 100;
  let seq = 1;

  while (offset + 8 <= bytes.length && features.length < 25_000) {
    const contentWords = view.getInt32(offset + 4, false);
    const contentBytes = contentWords * 2;
    const recStart = offset + 8;
    if (recStart + contentBytes > bytes.length || contentBytes < 4) break;
    const recType = view.getInt32(recStart, true);

    if (recType === 1 || recType === 11 || recType === 21) {
      const x = view.getFloat64(recStart + 4, true);
      const y = view.getFloat64(recStart + 12, true);
      features.push({ id: seq, name: `Point #${seq}`, geomType: "Point", rings: [[[x, y]]], props: { record: String(seq) } });
      seq++;
    } else if (recType === 3 || recType === 5 || recType === 13 || recType === 15 || recType === 23 || recType === 25) {
      const numParts = view.getInt32(recStart + 36, true);
      const numPoints = view.getInt32(recStart + 40, true);
      const partsOffset = recStart + 44;
      const pointsOffset = partsOffset + numParts * 4;
      if (pointsOffset + numPoints * 16 <= recStart + contentBytes) {
        const partStarts: number[] = [];
        for (let p = 0; p < numParts; p++) {
          partStarts.push(view.getInt32(partsOffset + p * 4, true));
        }
        const rings: Array<Array<[number, number]>> = [];
        for (let p = 0; p < numParts; p++) {
          const startIdx = partStarts[p];
          const endIdx = p + 1 < numParts ? partStarts[p + 1] : numPoints;
          const ring: Array<[number, number]> = [];
          for (let pt = startIdx; pt < endIdx; pt++) {
            const px = view.getFloat64(pointsOffset + pt * 16, true);
            const py = view.getFloat64(pointsOffset + pt * 16 + 8, true);
            ring.push([px, py]);
          }
          if (ring.length) rings.push(ring);
        }
        const isPoly = recType === 5 || recType === 15 || recType === 25;
        features.push({
          id: seq,
          name: `${isPoly ? "Polygon" : "PolyLine"} #${seq}`,
          geomType: isPoly ? "Polygon" : "LineString",
          rings,
          props: { record: String(seq), parts: String(numParts), vertices: String(numPoints) }
        });
        seq++;
      }
    }
    offset = recStart + contentBytes;
  }

  return {
    features,
    bounds: Number.isFinite(minX) && minX < maxX ? { minX, minY, maxX, maxY } : finalizeBounds(features),
    crsLabel: `ESRI Shapefile (Type ${shapeType} · Check sidecar .PRJ)`
  };
}

function parseGeoTiffTags(bytes: Uint8Array): Record<string, string> {
  const out: Record<string, string> = {};
  if (bytes.length < 16) return out;
  const endian = String.fromCharCode(bytes[0], bytes[1]);
  const le = endian === "II";
  if (!le && endian !== "MM") return { Warning: "Not a valid TIFF/GeoTIFF header" };

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint16(2, le);
  out["TIFF Byte Order"] = le ? "Little-Endian (II)" : "Big-Endian (MM)";
  out["TIFF Version"] = magic === 42 ? "Classic TIFF (42)" : magic === 43 ? "BigTIFF (43)" : String(magic);
  if (magic !== 42) return out;

  const ifdOff = view.getUint32(4, le);
  if (ifdOff + 2 > bytes.length) return out;
  const count = view.getUint16(ifdOff, le);
  for (let i = 0; i < count; i++) {
    const entry = ifdOff + 2 + i * 12;
    if (entry + 12 > bytes.length) break;
    const tag = view.getUint16(entry, le);
    const valOff = view.getUint32(entry + 8, le);
    if (tag === 256) out["Image Width"] = `${valOff} px`;
    else if (tag === 257) out["Image Height"] = `${valOff} px`;
    else if (tag === 33550) out["GeoTIFF PixelScaleTag"] = "Present (Tag 33550)";
    else if (tag === 33922) out["GeoTIFF TiepointTag"] = "Present (Tag 33922)";
    else if (tag === 34735) out["GeoTIFF GeoKeyDirectory"] = "Present (Tag 34735)";
  }
  return out;
}

export async function mountGisRenderer(ctx: RendererMountContext): Promise<RendererInstance> {
  const ext = ctx.fileItem.ext.toUpperCase();
  const bytes = await ctx.getBytes();
  if (ctx.signal.aborted) return { dispose: () => {} };

  if (ext === "GPKG") {
    const initSqlJs = (await import("sql.js")).default;
    const SQL = await initSqlJs({ locateFile: () => "/wasm/sql-wasm.wasm" });
    const db = new SQL.Database(bytes);
    const tablesRes = db.exec("SELECT table_name, data_type, identifier, srs_id FROM gpkg_contents");
    const rows = tablesRes[0]?.values || [];
    ctx.onMetadataUpdate({
      technical: {
        ...(ctx.fileItem.metadata?.technical || {}),
        "GIS Format": "OGC GeoPackage (SQLite)",
        "Feature/Tile Layers": String(rows.length)
      }
    });
    const host = document.createElement("div");
    host.className = "sheet-shell";
    host.innerHTML = `
      <div class="sheet-wrap">
        <div class="sheet-head"><strong>GeoPackage Spatial Contents (${rows.length} layers)</strong></div>
        <table class="data-table">
          <thead><tr><th>Table Name</th><th>Data Type</th><th>Identifier</th><th>SRS ID</th></tr></thead>
          <tbody>
            ${rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHTML(String(c ?? ""))}</td>`).join("")}</tr>`).join("")}
          </tbody>
        </table>
      </div>
    `;
    ctx.container.appendChild(host);
    ctx.onControlsChange([]);
    ctx.onStatusChange(`${rows.length} spatial layers`, "GeoPackage Inspector");
    return {
      dispose: () => {
        db.close();
        ctx.container.replaceChildren();
      }
    };
  }

  if (ext === "GEOTIFF") {
    const tags = parseGeoTiffTags(bytes);
    ctx.onMetadataUpdate({ technical: { ...(ctx.fileItem.metadata?.technical || {}), ...tags } });
    const host = document.createElement("div");
    host.className = "design-inspector-stage";
    host.innerHTML = `
      <div class="design-card">
        <div class="design-badge">GeoTIFF Spatial Raster Header</div>
        <h3>GeoTIFF Projection & IFD Metadata</h3>
        <div style="width:100%;text-align:left">
          ${Object.entries(tags)
            .map(([k, v]) => `<div class="data-row"><span>${escapeHTML(k)}</span><strong>${escapeHTML(v)}</strong></div>`)
            .join("")}
        </div>
        <p class="insp-muted">GeoTIFF IFD tags verified locally. Full multi-band CRS reprojection requires GDAL (Settings → External Apps).</p>
      </div>
    `;
    ctx.container.appendChild(host);
    ctx.onControlsChange([]);
    ctx.onStatusChange("GeoTIFF tags parsed", "GeoTIFF Inspector");
    return { dispose: () => ctx.container.replaceChildren() };
  }

  let layer: GisLayerData;
  if (ext === "GEOJSON") {
    layer = parseGeoJsonData(new TextDecoder().decode(bytes));
  } else if (ext === "KML") {
    layer = parseKmlXml(new TextDecoder().decode(bytes));
  } else if (ext === "KMZ") {
    const zip = await JSZip.loadAsync(bytes);
    const kmlEntry = Object.values(zip.files).find((f) => !f.dir && f.name.toLowerCase().endsWith(".kml"));
    if (!kmlEntry) throw new Error("KMZ archive does not contain a .kml document.");
    const kmlBytes = await kmlEntry.async("uint8array");
    if (kmlBytes.length > ARCHIVE_LIMITS.maxPreviewBytes * 4) {
      throw new Error("KML inside KMZ exceeds safe preview size limit.");
    }
    layer = parseKmlXml(new TextDecoder().decode(kmlBytes));
  } else if (ext === "SHP") {
    layer = parseShapefile(bytes);
  } else {
    throw new Error(`Unsupported GIS format: ${ext}`);
  }

  const structure: StructureNode[] = layer.features.slice(0, 40).map((f) => ({
    label: f.name,
    detail: f.geomType
  }));

  ctx.onMetadataUpdate({
    technical: {
      ...(ctx.fileItem.metadata?.technical || {}),
      "CRS / Format": layer.crsLabel,
      "Features": layer.features.length.toLocaleString(),
      "Bounds Lon (X)": `${layer.bounds.minX.toFixed(5)} .. ${layer.bounds.maxX.toFixed(5)}`,
      "Bounds Lat (Y)": `${layer.bounds.minY.toFixed(5)} .. ${layer.bounds.maxY.toFixed(5)}`
    },
    structure
  });

  const shell = document.createElement("div");
  shell.className = "archive-shell";
  shell.innerHTML = `
    <div class="archive-head tabular-nums">
      <span><strong>${escapeHTML(layer.crsLabel)}</strong> · ${layer.features.length.toLocaleString()} features · Drag pan · Scroll zoom</span>
    </div>
    <div class="archive-body" style="grid-template-columns:1.35fr 0.65fr">
      <div id="gisCanvasWrap" style="position:relative;overflow:hidden;background:#0a0f18;cursor:grab">
        <canvas id="gisCanvas" style="display:block;width:100%;height:100%"></canvas>
        <div class="measure-hud" id="gisHud" style="top:14px;left:14px" hidden></div>
      </div>
      <div class="archive-preview" id="gisPropsPane">
        <div class="archive-preview-head"><strong>Feature Attributes</strong><span id="gisSelCount">0 selected</span></div>
        <div id="gisPropsBody" style="overflow:auto;padding:10px 12px;font-size:11px">
          <div class="insp-muted">Select a feature row or switch to Measure Distance / Area above.</div>
          ${layer.features
            .slice(0, 120)
            .map(
              (f) =>
                `<div class="struct-item" style="cursor:pointer" data-gis-fid="${f.id}"><span class="struct-label">${escapeHTML(f.name)}</span><span class="struct-detail">${f.geomType}</span></div>`
            )
            .join("")}
        </div>
      </div>
    </div>
  `;
  ctx.container.appendChild(shell);

  const wrap = shell.querySelector<HTMLElement>("#gisCanvasWrap")!;
  const canvas = shell.querySelector<HTMLCanvasElement>("#gisCanvas")!;
  const propsBody = shell.querySelector<HTMLElement>("#gisPropsBody")!;
  const selCount = shell.querySelector<HTMLElement>("#gisSelCount")!;
  const hud = shell.querySelector<HTMLElement>("#gisHud")!;

  let panX = 0;
  let panY = 0;
  let mapZoom = 1;
  let selectedId: number | null = null;
  let showGrid = true;
  let showBbox = false;
  let gisTool: "pan" | "distance" | "area" = "pan";
  let unit: UnitSystem = ctx.measurementUnit || "m";
  const unitScale = ctx.measurementScale || 1;
  let measureCoords: Array<[number, number]> = [];
  let lastCursorGeo: [number, number] | null = null;

  function getProjectionMetrics(w: number, h: number) {
    const spanX = layer.bounds.maxX - layer.bounds.minX;
    const spanY = layer.bounds.maxY - layer.bounds.minY;
    const pad = 36;
    const scale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanY) * mapZoom;
    const midX = (layer.bounds.minX + layer.bounds.maxX) / 2;
    const midY = (layer.bounds.minY + layer.bounds.maxY) / 2;
    return { scale, midX, midY };
  }

  function updateHudDisplay() {
    const lines: string[] = [];
    if (lastCursorGeo) {
      lines.push(`Coord: ${lastCursorGeo[0].toFixed(5)}°, ${lastCursorGeo[1].toFixed(5)}°`);
    }
    if (gisTool === "distance" && measureCoords.length > 0) {
      let totalM = 0;
      for (let i = 1; i < measureCoords.length; i++) {
        totalM += haversineMeters(measureCoords[i - 1][0], measureCoords[i - 1][1], measureCoords[i][0], measureCoords[i][1]);
      }
      lines.push(
        `<strong>Geodesic Distance (${measureCoords.length} pts):</strong> ${formatGeographicDistance(totalM, unit, unitScale)}`
      );
    } else if (gisTool === "area" && measureCoords.length > 0) {
      if (measureCoords.length >= 3) {
        const sqM = gisPolygonAreaSqMeters(measureCoords);
        lines.push(`<strong>Polygon Area (${measureCoords.length} verts):</strong> ${formatGeographicArea(sqM)}`);
      } else {
        lines.push(`<strong>Area Tool:</strong> ${measureCoords.length}/3 points clicked…`);
      }
    }
    if (showBbox) {
      const widthM = haversineMeters(layer.bounds.minX, layer.bounds.minY, layer.bounds.maxX, layer.bounds.minY);
      const heightM = haversineMeters(layer.bounds.minX, layer.bounds.minY, layer.bounds.minX, layer.bounds.maxY);
      lines.push(`<strong>Layer Extent:</strong> ${formatGeographicDistance(widthM, unit, unitScale)} × ${formatGeographicDistance(heightM, unit, unitScale)}`);
    }
    hud.innerHTML = lines.join("<br>");
    hud.hidden = lines.length === 0;
  }

  function drawMap() {
    const r = wrap.getBoundingClientRect();
    const w = Math.max(200, Math.round(r.width));
    const h = Math.max(200, Math.round(r.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const c2d = canvas.getContext("2d");
    if (!c2d) return;
    c2d.setTransform(dpr, 0, 0, dpr, 0, 0);

    c2d.fillStyle = "#0a0f18";
    c2d.fillRect(0, 0, w, h);

    const { scale, midX, midY } = getProjectionMetrics(w, h);
    const toScreen = (x: number, y: number): [number, number] => [
      w / 2 + (x - midX) * scale + panX,
      h / 2 - (y - midY) * scale + panY
    ];

    if (showGrid) {
      c2d.strokeStyle = "rgba(56, 189, 248, 0.08)";
      c2d.lineWidth = 1;
      for (let gx = 0; gx < w; gx += 48) {
        c2d.beginPath();
        c2d.moveTo(gx, 0);
        c2d.lineTo(gx, h);
        c2d.stroke();
      }
      for (let gy = 0; gy < h; gy += 48) {
        c2d.beginPath();
        c2d.moveTo(0, gy);
        c2d.lineTo(w, gy);
        c2d.stroke();
      }
    }

    for (const f of layer.features) {
      const isSel = f.id === selectedId;
      if (f.geomType === "Polygon") {
        c2d.beginPath();
        for (const ring of f.rings) {
          ring.forEach(([x, y], idx) => {
            const [sx, sy] = toScreen(x, y);
            if (idx === 0) c2d.moveTo(sx, sy);
            else c2d.lineTo(sx, sy);
          });
          c2d.closePath();
        }
        c2d.fillStyle = isSel ? "rgba(56, 189, 248, 0.35)" : "rgba(56, 189, 248, 0.16)";
        c2d.strokeStyle = isSel ? "#7dd3fc" : "#38bdf8";
        c2d.lineWidth = isSel ? 2.2 : 1.2;
        c2d.fill();
        c2d.stroke();
      } else if (f.geomType === "LineString") {
        c2d.beginPath();
        for (const ring of f.rings) {
          ring.forEach(([x, y], idx) => {
            const [sx, sy] = toScreen(x, y);
            if (idx === 0) c2d.moveTo(sx, sy);
            else c2d.lineTo(sx, sy);
          });
        }
        c2d.strokeStyle = isSel ? "#fbbf24" : "#4ade80";
        c2d.lineWidth = isSel ? 2.6 : 1.6;
        c2d.stroke();
      } else if (f.geomType === "Point") {
        const [x, y] = f.rings[0][0];
        const [sx, sy] = toScreen(x, y);
        c2d.beginPath();
        c2d.arc(sx, sy, isSel ? 6 : 4, 0, Math.PI * 2);
        c2d.fillStyle = isSel ? "#fbbf24" : "#38bdf8";
        c2d.fill();
        c2d.strokeStyle = "#0a0f18";
        c2d.lineWidth = 1.5;
        c2d.stroke();
      }
    }

    if (showBbox) {
      const [x0, y0] = toScreen(layer.bounds.minX, layer.bounds.maxY);
      const [x1, y1] = toScreen(layer.bounds.maxX, layer.bounds.minY);
      c2d.save();
      c2d.strokeStyle = "#fbbf24";
      c2d.setLineDash([6, 4]);
      c2d.lineWidth = 1.4;
      c2d.strokeRect(x0, y0, x1 - x0, y1 - y0);
      c2d.restore();
    }

    if (measureCoords.length > 0) {
      c2d.save();
      c2d.beginPath();
      measureCoords.forEach(([lx, ly], idx) => {
        const [sx, sy] = toScreen(lx, ly);
        if (idx === 0) c2d.moveTo(sx, sy);
        else c2d.lineTo(sx, sy);
      });
      if (gisTool === "area" && measureCoords.length >= 3) {
        c2d.closePath();
        c2d.fillStyle = "rgba(251, 191, 36, 0.2)";
        c2d.fill();
      }
      c2d.strokeStyle = "#fbbf24";
      c2d.lineWidth = 2;
      c2d.stroke();

      measureCoords.forEach(([lx, ly]) => {
        const [sx, sy] = toScreen(lx, ly);
        c2d.beginPath();
        c2d.arc(sx, sy, 4.5, 0, Math.PI * 2);
        c2d.fillStyle = "#fbbf24";
        c2d.fill();
      });
      c2d.restore();
    }
  }

  let dragging = false;
  let downX = 0;
  let downY = 0;
  let lastX = 0;
  let lastY = 0;

  const clientToGeo = (clientX: number, clientY: number): [number, number] => {
    const r = wrap.getBoundingClientRect();
    const w = Math.max(200, Math.round(r.width));
    const h = Math.max(200, Math.round(r.height));
    const sx = clientX - r.left;
    const sy = clientY - r.top;
    const { scale, midX, midY } = getProjectionMetrics(w, h);
    return [midX + (sx - w / 2 - panX) / scale, midY - (sy - h / 2 - panY) / scale];
  };

  wrap.addEventListener("pointerdown", (e) => {
    downX = lastX = e.clientX;
    downY = lastY = e.clientY;
    if (gisTool === "pan") {
      dragging = true;
      wrap.style.cursor = "grabbing";
    }
  });

  const onPointerMove = (e: PointerEvent) => {
    const r = wrap.getBoundingClientRect();
    if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
      lastCursorGeo = clientToGeo(e.clientX, e.clientY);
      updateHudDisplay();
    }
    if (!dragging) return;
    panX += e.clientX - lastX;
    panY += e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    drawMap();
  };

  const onPointerUp = (e: PointerEvent) => {
    const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
    dragging = false;
    wrap.style.cursor = gisTool === "pan" ? "grab" : "crosshair";

    if (gisTool !== "pan" && moved <= 4) {
      const r = wrap.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
        measureCoords.push(clientToGeo(e.clientX, e.clientY));
        updateHudDisplay();
        drawMap();
      }
    }
  };

  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  wrap.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.15 : 0.87;
      mapZoom = Math.min(40, Math.max(0.25, mapZoom * factor));
      drawMap();
    },
    { passive: false }
  );

  function showFeatureDetails(fid: number) {
    selectedId = fid;
    const f = layer.features.find((item) => item.id === fid);
    if (!f) return;
    selCount.textContent = f.name;
    let extraMetric = "";
    if (f.geomType === "Polygon" && f.rings[0]?.length >= 3) {
      extraMetric = `<div class="data-row"><span>Geodesic Area</span><strong>${formatGeographicArea(gisPolygonAreaSqMeters(f.rings[0]))}</strong></div>`;
    } else if (f.geomType === "LineString" && f.rings[0]?.length >= 2) {
      let len = 0;
      for (let i = 1; i < f.rings[0].length; i++) {
        len += haversineMeters(f.rings[0][i - 1][0], f.rings[0][i - 1][1], f.rings[0][i][0], f.rings[0][i][1]);
      }
      extraMetric = `<div class="data-row"><span>Geodesic Length</span><strong>${formatGeographicDistance(len, unit, unitScale)}</strong></div>`;
    }
    const propRows = Object.entries(f.props)
      .map(([k, v]) => `<div class="data-row"><span>${escapeHTML(k)}</span><strong>${escapeHTML(v)}</strong></div>`)
      .join("");
    propsBody.innerHTML = `
      <button type="button" class="rc-ctl-btn" id="gisBackList" style="margin-bottom:8px">← Back to Feature List</button>
      <div class="data-row"><span>Geometry</span><strong>${f.geomType}</strong></div>
      ${extraMetric}
      ${propRows || '<div class="insp-muted">No attributes attached.</div>'}
    `;
    propsBody.querySelector("#gisBackList")?.addEventListener("click", () => {
      selectedId = null;
      selCount.textContent = "0 selected";
      propsBody.innerHTML = layer.features
        .slice(0, 120)
        .map(
          (feat) =>
            `<div class="struct-item" style="cursor:pointer" data-gis-fid="${feat.id}"><span class="struct-label">${escapeHTML(feat.name)}</span><span class="struct-detail">${feat.geomType}</span></div>`
        )
        .join("");
      bindFeatureList();
      drawMap();
    });
    drawMap();
  }

  function bindFeatureList() {
    propsBody.querySelectorAll<HTMLElement>("[data-gis-fid]").forEach((el) => {
      el.onclick = () => showFeatureDetails(Number(el.dataset.gisFid));
    });
  }
  bindFeatureList();

  const ro = new ResizeObserver(drawMap);
  ro.observe(wrap);
  drawMap();

  function pushControls() {
    ctx.onControlsChange([
      {
        id: "gis-tool",
        kind: "select",
        label: "Spatial Tool",
        value: gisTool,
        options: [
          { value: "pan", label: "Tool: Pan / Inspect" },
          { value: "distance", label: "Measure Geodesic Distance" },
          { value: "area", label: "Measure Polygon Area" }
        ]
      },
      {
        id: "gis-unit",
        kind: "select",
        label: "Units",
        value: unit,
        options: [
          { value: "m", label: "Units: m / km" },
          { value: "ft", label: "Units: ft" }
        ]
      },
      { id: "gis-bbox", kind: "toggle", label: "Bounds", active: showBbox },
      { id: "gis-clear", kind: "button", label: "Clear Measure" },
      { id: "gis-reset", kind: "button", label: "Fit Extent" },
      { id: "gis-grid", kind: "toggle", label: "Graticule", active: showGrid }
    ]);
  }
  pushControls();
  ctx.onStatusChange(`${layer.features.length} features · ${layer.crsLabel}`, `${ext} Spatial Map`);

  return {
    resize: drawMap,
    setZoom: (z) => {
      mapZoom = z;
      drawMap();
    },
    onControlAction: (id, value) => {
      if (id === "gis-tool" && typeof value === "string") {
        gisTool = value as typeof gisTool;
        measureCoords = [];
        wrap.style.cursor = gisTool === "pan" ? "grab" : "crosshair";
        updateHudDisplay();
        drawMap();
        pushControls();
      } else if (id === "gis-unit" && typeof value === "string") {
        unit = value as UnitSystem;
        updateHudDisplay();
        pushControls();
      } else if (id === "gis-bbox") {
        showBbox = !showBbox;
        updateHudDisplay();
        drawMap();
        pushControls();
      } else if (id === "gis-clear") {
        measureCoords = [];
        updateHudDisplay();
        drawMap();
      } else if (id === "gis-reset") {
        panX = 0;
        panY = 0;
        mapZoom = 1;
        drawMap();
      } else if (id === "gis-grid") {
        showGrid = !showGrid;
        drawMap();
        pushControls();
      }
    },
    captureScreenshot: async () => new Promise<Blob | null>((res) => canvas.toBlob(res, "image/png")),
    dispose: () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      ro.disconnect();
      ctx.container.replaceChildren();
    }
  };
}
