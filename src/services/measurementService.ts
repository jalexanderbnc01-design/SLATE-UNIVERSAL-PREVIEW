import type { UnitSystem } from "../core/types";

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

const UNIT_FACTORS_FROM_METERS: Record<UnitSystem, number> = {
  m: 1,
  cm: 100,
  mm: 1000,
  in: 39.37007874,
  ft: 3.280839895
};

export function convertMetersToUnit(meters: number, unit: UnitSystem, scale = 1): number {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  return meters * safeScale * (UNIT_FACTORS_FROM_METERS[unit] ?? 1);
}

export function formatLength(meters: number, unit: UnitSystem, scale = 1): string {
  const val = convertMetersToUnit(meters, unit, scale);
  const decimals = unit === "mm" ? 1 : unit === "cm" ? 2 : 3;
  return `${val.toFixed(decimals)} ${unit}`;
}

export function formatArea(sqMeters: number, unit: UnitSystem, scale = 1): string {
  const factor = (Number.isFinite(scale) && scale > 0 ? scale : 1) * (UNIT_FACTORS_FROM_METERS[unit] ?? 1);
  const val = sqMeters * factor * factor;
  return `${val.toFixed(3)} ${unit}²`;
}

export function formatVolume(cubicMeters: number, unit: UnitSystem, scale = 1): string {
  const factor = (Number.isFinite(scale) && scale > 0 ? scale : 1) * (UNIT_FACTORS_FROM_METERS[unit] ?? 1);
  const val = cubicMeters * factor * factor * factor;
  return `${val.toFixed(4)} ${unit}³`;
}

export function distance3D(a: Point3D, b: Point3D): number {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

export function angle3DDegrees(a: Point3D, vertex: Point3D, b: Point3D): number {
  const u = { x: a.x - vertex.x, y: a.y - vertex.y, z: a.z - vertex.z };
  const v = { x: b.x - vertex.x, y: b.y - vertex.y, z: b.z - vertex.z };
  const magU = Math.hypot(u.x, u.y, u.z);
  const magV = Math.hypot(v.x, v.y, v.z);
  if (magU === 0 || magV === 0) return 0;
  const cosTheta = Math.min(1, Math.max(-1, (u.x * v.x + u.y * v.y + u.z * v.z) / (magU * magV)));
  return (Math.acos(cosTheta) * 180) / Math.PI;
}

export function computeMeshGeometryMetrics(positions: Float32Array, indices: Uint16Array | Uint32Array | null): {
  surfaceArea: number;
  signedVolume: number;
  triangleCount: number;
} {
  let area = 0;
  let vol = 0;
  const triCount = indices ? Math.floor(indices.length / 3) : Math.floor(positions.length / 9);

  for (let t = 0; t < triCount; t++) {
    const i0 = indices ? indices[t * 3] : t * 3;
    const i1 = indices ? indices[t * 3 + 1] : t * 3 + 1;
    const i2 = indices ? indices[t * 3 + 2] : t * 3 + 2;

    const ax = positions[i0 * 3];
    const ay = positions[i0 * 3 + 1];
    const az = positions[i0 * 3 + 2];
    const bx = positions[i1 * 3];
    const by = positions[i1 * 3 + 1];
    const bz = positions[i1 * 3 + 2];
    const cx = positions[i2 * 3];
    const cy = positions[i2 * 3 + 1];
    const cz = positions[i2 * 3 + 2];

    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = cx - ax;
    const vy = cy - ay;
    const vz = cz - az;

    const crx = uy * vz - uz * vy;
    const cry = uz * vx - ux * vz;
    const crz = ux * vy - uy * vx;
    area += 0.5 * Math.hypot(crx, cry, crz);

    // Signed tetrahedron volume with origin
    const v321 = cx * by * az;
    const v231 = bx * cy * az;
    const v312 = cx * ay * bz;
    const v132 = ax * cy * bz;
    const v213 = bx * ay * cz;
    const v123 = ax * by * cz;
    vol += (1 / 6) * (-v321 + v231 + v312 - v132 - v213 + v123);
  }

  return {
    surfaceArea: area,
    signedVolume: Math.abs(vol),
    triangleCount: triCount
  };
}

const EARTH_RADIUS_M = 6371008.8;

export function haversineMeters(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function gisPolygonAreaSqMeters(ring: Array<[number, number]>): number {
  if (ring.length < 3) return 0;
  // Geodesic spherical excess approximation (Chamberlain & Duquette 2007)
  const toRad = (d: number) => (d * Math.PI) / 180;
  let total = 0;
  for (let i = 0; i < ring.length; i++) {
    const [lon1, lat1] = ring[i];
    const [lon2, lat2] = ring[(i + 1) % ring.length];
    total += toRad(lon2 - lon1) * (2 + Math.sin(toRad(lat1)) + Math.sin(toRad(lat2)));
  }
  return Math.abs((total * EARTH_RADIUS_M * EARTH_RADIUS_M) / 2);
}

export function formatGeographicDistance(meters: number, unit: UnitSystem, scale = 1): string {
  if (unit === "m" && meters >= 1000 && scale === 1) {
    return `${(meters / 1000).toFixed(3)} km`;
  }
  return formatLength(meters, unit, scale);
}

export function formatGeographicArea(sqMeters: number): string {
  if (sqMeters >= 1_000_000) return `${(sqMeters / 1_000_000).toFixed(3)} km²`;
  if (sqMeters >= 10_000) return `${(sqMeters / 10_000).toFixed(2)} ha`;
  return `${sqMeters.toFixed(1)} m²`;
}
