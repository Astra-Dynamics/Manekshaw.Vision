/**
 * Geofence geometry for "Draw a Zone". Pure and dependency-free so the browser (drawing, validation, preview)
 * and the alert runner (matching) use exactly the same rules.
 *
 * Coordinates are [lon, lat] in degrees. Polygon edges are straight lines in lon/lat space, which is accurate
 * for zones up to a few thousand km across (the size limits below keep zones in that range).
 */

export type LonLat = [number, number];

export type ZoneShape =
  | { type: 'circle'; center: LonLat; radiusKm: number }
  | { type: 'polygon'; ring: LonLat[] }; // open ring: the last vertex is NOT repeated

export const ZONE_LIMITS = {
  maxZonesPerUser: 10,
  circleMinKm: 1,
  circleMaxKm: 2000,
  polygonMinVertices: 3,
  polygonMaxVertices: 50,
  maxAreaKm2: 8_000_000, // about the size of Australia; keeps zones regional
  minAreaKm2: 1,
} as const;

const EARTH_RADIUS_KM = 6371.0088;
const toRad = (d: number) => (d * Math.PI) / 180;
const toDeg = (r: number) => (r * 180) / Math.PI;

export function haversineKm(a: LonLat, b: LonLat): number {
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Longitudes of a ring made continuous (so a ring crossing 180 degrees does not jump by 360). */
export function unwrapRing(ring: LonLat[]): LonLat[] {
  if (ring.length === 0) return [];
  const out: LonLat[] = [[ring[0][0], ring[0][1]]];
  for (let i = 1; i < ring.length; i++) {
    let lon = ring[i][0];
    const prev = out[i - 1][0];
    while (lon - prev > 180) lon -= 360;
    while (lon - prev < -180) lon += 360;
    out.push([lon, ring[i][1]]);
  }
  return out;
}

function pointInRing(lon: number, lat: number, ring: LonLat[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function pointInZone(point: LonLat, shape: ZoneShape): boolean {
  if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) return false;
  if (shape.type === 'circle') return haversineKm(point, shape.center) <= shape.radiusKm;
  const ring = unwrapRing(shape.ring);
  // The point may be written 360 degrees away from the (unwrapped) ring: test all three copies.
  return [0, -360, 360].some((shift) => pointInRing(point[0] + shift, point[1], ring));
}

/** [minLon, minLat, maxLon, maxLat]. Longitudes may exceed +-180 for zones crossing the antimeridian (unwrapped). */
export function zoneBBox(shape: ZoneShape): [number, number, number, number] {
  if (shape.type === 'circle') {
    const [lon, lat] = shape.center;
    const dLat = toDeg(shape.radiusKm / EARTH_RADIUS_KM);
    const cos = Math.max(0.01, Math.cos(toRad(Math.min(89.9, Math.abs(lat) + dLat))));
    const dLon = Math.min(180, dLat / cos);
    return [lon - dLon, Math.max(-90, lat - dLat), lon + dLon, Math.min(90, lat + dLat)];
  }
  const ring = unwrapRing(shape.ring);
  const lons = ring.map((p) => p[0]);
  const lats = ring.map((p) => p[1]);
  return [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
}

/** Approximate area in km2 (equirectangular shoelace with cos(lat) scaling). Good to a few percent at zone sizes. */
export function zoneAreaKm2(shape: ZoneShape): number {
  if (shape.type === 'circle') return Math.PI * shape.radiusKm ** 2;
  const ring = unwrapRing(shape.ring);
  const meanLat = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  const kx = (Math.PI / 180) * EARTH_RADIUS_KM * Math.cos(toRad(meanLat));
  const ky = (Math.PI / 180) * EARTH_RADIUS_KM;
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += ring[j][0] * kx * (ring[i][1] * ky) - ring[i][0] * kx * (ring[j][1] * ky);
  }
  return Math.abs(a) / 2;
}

function segmentsIntersect(p1: LonLat, p2: LonLat, p3: LonLat, p4: LonLat): boolean {
  const d = (a: LonLat, b: LonLat, c: LonLat) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const d1 = d(p3, p4, p1), d2 = d(p3, p4, p2), d3 = d(p1, p2, p3), d4 = d(p1, p2, p4);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

export function ringSelfIntersects(ringIn: LonLat[]): boolean {
  const ring = unwrapRing(ringIn);
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a1 = ring[i], a2 = ring[(i + 1) % n];
    for (let j = i + 1; j < n; j++) {
      if (j === i || (j + 1) % n === i || (i + 1) % n === j) continue; // adjacent edges share a vertex
      if (segmentsIntersect(a1, a2, ring[j], ring[(j + 1) % n])) return true;
    }
  }
  return false;
}

export type ShapeCheck = { ok: true } | { ok: false; error: string };

const validLonLat = (p: unknown): p is LonLat =>
  Array.isArray(p) && p.length === 2 && typeof p[0] === 'number' && typeof p[1] === 'number' &&
  Number.isFinite(p[0]) && Number.isFinite(p[1]) && p[0] >= -180 && p[0] <= 180 && p[1] >= -90 && p[1] <= 90;

/** The same rules are enforced again in the database (see supabase/migrations/014_alert_zones.sql). */
export function validateShape(shape: unknown): ShapeCheck {
  const s = shape as ZoneShape | null;
  if (!s || typeof s !== 'object') return { ok: false, error: 'No shape.' };
  if (s.type === 'circle') {
    if (!validLonLat(s.center)) return { ok: false, error: 'Circle centre is not a valid position.' };
    if (typeof s.radiusKm !== 'number' || !Number.isFinite(s.radiusKm)) return { ok: false, error: 'Circle radius is not a number.' };
    if (s.radiusKm < ZONE_LIMITS.circleMinKm) return { ok: false, error: `Circle radius must be at least ${ZONE_LIMITS.circleMinKm} km.` };
    if (s.radiusKm > ZONE_LIMITS.circleMaxKm) return { ok: false, error: `Circle radius can be at most ${ZONE_LIMITS.circleMaxKm} km.` };
    return { ok: true };
  }
  if (s.type === 'polygon') {
    if (!Array.isArray(s.ring) || !s.ring.every(validLonLat)) return { ok: false, error: 'Polygon has an invalid vertex.' };
    if (s.ring.length < ZONE_LIMITS.polygonMinVertices) return { ok: false, error: `A polygon needs at least ${ZONE_LIMITS.polygonMinVertices} points.` };
    if (s.ring.length > ZONE_LIMITS.polygonMaxVertices) return { ok: false, error: `A polygon can have at most ${ZONE_LIMITS.polygonMaxVertices} points.` };
    if (ringSelfIntersects(s.ring)) return { ok: false, error: 'The outline crosses itself. Redraw it without crossing lines.' };
    const area = zoneAreaKm2(s);
    if (area < ZONE_LIMITS.minAreaKm2) return { ok: false, error: 'The zone is too small.' };
    if (area > ZONE_LIMITS.maxAreaKm2) return { ok: false, error: 'The zone is too large. Zones can cover up to about 8 million km2.' };
    return { ok: true };
  }
  return { ok: false, error: 'Unknown shape type.' };
}

/** Geodesic circle as a polygon ring (closed), for drawing on the map. */
export function circleToRing(center: LonLat, radiusKm: number, steps = 64): LonLat[] {
  const [lon, lat] = center;
  const d = radiusKm / EARTH_RADIUS_KM;
  const lat1 = toRad(lat), lon1 = toRad(lon);
  const ring: LonLat[] = [];
  for (let i = 0; i <= steps; i++) {
    const brng = (2 * Math.PI * i) / steps;
    const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(brng));
    const lon2 = lon1 + Math.atan2(Math.sin(brng) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
    ring.push([((toDeg(lon2) + 540) % 360) - 180, toDeg(lat2)]);
  }
  return ring;
}

/** GeoJSON polygon coordinates for a shape (closed ring) for map rendering. */
export function shapeToGeoJsonRing(shape: ZoneShape): LonLat[] {
  // Continuous longitudes (may exceed +-180) so shapes crossing the antimeridian draw as one piece, not a world-wide spike.
  const ring = shape.type === 'circle' ? circleToRing(shape.center, shape.radiusKm) : [...shape.ring, shape.ring[0]];
  return unwrapRing(ring);
}

export function describeShape(shape: ZoneShape): string {
  if (shape.type === 'circle') return `Circle · ${Math.round(shape.radiusKm)} km radius`;
  return `Polygon · ${shape.ring.length} points · ${Math.round(zoneAreaKm2(shape)).toLocaleString('en-US')} km²`;
}

export function shapeCentroid(shape: ZoneShape): LonLat {
  if (shape.type === 'circle') return shape.center;
  const ring = unwrapRing(shape.ring);
  const lon = ring.reduce((s, p) => s + p[0], 0) / ring.length;
  const lat = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  return [((lon + 540) % 360) - 180, lat];
}
