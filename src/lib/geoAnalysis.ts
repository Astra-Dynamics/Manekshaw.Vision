export type LonLat = [number, number]; // [lon, lat] in degrees

export const EARTH_RADIUS_KM = 6371.0088;
export const KM_PER_NMI = 1.852;

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function toRadians(deg: number): number {
  return deg * DEG_TO_RAD;
}

export function toDegrees(rad: number): number {
  return rad * RAD_TO_DEG;
}

export function normalizeLon(lon: number): number {
  let l = ((lon + 180) % 360 + 360) % 360 - 180;
  if (l === -180 && lon > 0) l = 180;
  return l;
}

export function clampLat(lat: number): number {
  return Math.max(-90, Math.min(90, lat));
}

export function kmToNmi(km: number): number {
  return km / KM_PER_NMI;
}

/**
 * Great-circle distance in kilometers using the Haversine formula.
 * Handles antimeridian (+/-180) and poles (+/-90).
 */
export function greatCircleDistanceKm(a: LonLat, b: LonLat): number {
  const lat1 = toRadians(clampLat(a[1]));
  const lat2 = toRadians(clampLat(b[1]));
  const dLat = lat2 - lat1;
  const dLon = toRadians(normalizeLon(b[0] - a[0]));

  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;

  const clamped = Math.min(1, Math.max(0, h));
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(clamped));
}

/**
 * Initial great-circle bearing in degrees [0, 360) from point A to point B.
 */
export function initialBearingDeg(a: LonLat, b: LonLat): number {
  const lat1 = toRadians(clampLat(a[1]));
  const lat2 = toRadians(clampLat(b[1]));
  const dLon = toRadians(normalizeLon(b[0] - a[0]));

  // Handle poles explicitly
  if (Math.abs(a[1]) >= 89.9999) {
    return a[1] > 0 ? 180 : 0;
  }

  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  const brng = toDegrees(Math.atan2(y, x));
  return (brng + 360) % 360;
}

export function bearingToCompass(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round(((deg % 360) + 360) % 360 / 45) % 8;
  return dirs[idx];
}

type Vec3 = [number, number, number];

function toUnitVec(p: LonLat): Vec3 {
  const lat = toRadians(clampLat(p[1]));
  const lon = toRadians(normalizeLon(p[0]));
  const cosLat = Math.cos(lat);
  return [cosLat * Math.cos(lon), cosLat * Math.sin(lon), Math.sin(lat)];
}

function dot(u: Vec3, v: Vec3): number {
  return u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
}

function cross(u: Vec3, v: Vec3): Vec3 {
  return [
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  ];
}

function norm(u: Vec3): number {
  return Math.sqrt(u[0] * u[0] + u[1] * u[1] + u[2] * u[2]);
}

function vecToLonLat(v: Vec3): LonLat {
  const n = norm(v) || 1;
  const x = v[0] / n;
  const y = v[1] / n;
  const z = Math.max(-1, Math.min(1, v[2] / n));
  return [toDegrees(Math.atan2(y, x)), toDegrees(Math.asin(z))];
}

/**
 * Shortest great-circle distance (km) from point P to geodesic segment AB on the sphere.
 * Works across the antimeridian (+/-180) and near poles without planar distortion.
 */
export function pointToSegmentDistanceKm(
  p: LonLat,
  a: LonLat,
  b: LonLat
): { distanceKm: number; closestPoint: LonLat } {
  const dAB = greatCircleDistanceKm(a, b);
  if (dAB < 1e-6) {
    return { distanceKm: greatCircleDistanceKm(p, a), closestPoint: a };
  }

  const vp = toUnitVec(p);
  const va = toUnitVec(a);
  const vb = toUnitVec(b);

  // Normal to great circle containing A and B
  const nAB = cross(va, vb);
  const nLen = norm(nAB);
  if (nLen < 1e-10) {
    // Antipodal or coincident endpoints
    const da = greatCircleDistanceKm(p, a);
    const db = greatCircleDistanceKm(p, b);
    return da <= db ? { distanceKm: da, closestPoint: a } : { distanceKm: db, closestPoint: b };
  }
  const uN: Vec3 = [nAB[0] / nLen, nAB[1] / nLen, nAB[2] / nLen];

  // Orthogonal projection of vp onto the plane of AB
  const projDot = dot(vp, uN);
  const proj: Vec3 = [
    vp[0] - projDot * uN[0],
    vp[1] - projDot * uN[1],
    vp[2] - projDot * uN[2],
  ];
  const projLen = norm(proj);

  if (projLen > 1e-10) {
    const uProj: Vec3 = [proj[0] / projLen, proj[1] / projLen, proj[2] / projLen];
    // Check if uProj lies on the minor arc between va and vb:
    // cross(va, uProj) and cross(uProj, vb) align with uN
    const c1 = dot(cross(va, uProj), uN);
    const c2 = dot(cross(uProj, vb), uN);
    if (c1 >= -1e-9 && c2 >= -1e-9) {
      const closestPoint = vecToLonLat(uProj);
      return {
        distanceKm: greatCircleDistanceKm(p, closestPoint),
        closestPoint,
      };
    }
  }

  const da = greatCircleDistanceKm(p, a);
  const db = greatCircleDistanceKm(p, b);
  return da <= db ? { distanceKm: da, closestPoint: a } : { distanceKm: db, closestPoint: b };
}

/**
 * Shortest great-circle distance (km) from point P to a polyline (e.g., subsea cable).
 */
export function pointToPolylineDistanceKm(
  p: LonLat,
  coords: LonLat[]
): { distanceKm: number; closestPoint: LonLat } {
  if (coords.length === 0) {
    return { distanceKm: Infinity, closestPoint: p };
  }
  if (coords.length === 1) {
    return { distanceKm: greatCircleDistanceKm(p, coords[0]), closestPoint: coords[0] };
  }

  let bestDist = Infinity;
  let bestPt = coords[0];
  for (let i = 0; i < coords.length - 1; i++) {
    const seg = pointToSegmentDistanceKm(p, coords[i], coords[i + 1]);
    if (seg.distanceKm < bestDist) {
      bestDist = seg.distanceKm;
      bestPt = seg.closestPoint;
    }
  }
  return { distanceKm: bestDist, closestPoint: bestPt };
}

/**
 * Destination point given start [lon, lat], bearing (deg), and distance (km).
 */
export function destinationPoint(start: LonLat, bearingDeg: number, distanceKm: number): LonLat {
  const lat1 = toRadians(clampLat(start[1]));
  const lon1 = toRadians(normalizeLon(start[0]));
  const brng = toRadians(bearingDeg);
  const angDist = distanceKm / EARTH_RADIUS_KM;

  const sinLat1 = Math.sin(lat1);
  const cosLat1 = Math.cos(lat1);
  const sinAng = Math.sin(angDist);
  const cosAng = Math.cos(angDist);

  const lat2 = Math.asin(
    Math.max(-1, Math.min(1, sinLat1 * cosAng + cosLat1 * sinAng * Math.cos(brng)))
  );
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(brng) * sinAng * cosLat1,
      cosAng - sinLat1 * Math.sin(lat2)
    );

  return [normalizeLon(toDegrees(lon2)), clampLat(toDegrees(lat2))];
}

/**
 * Generates a GeoJSON MultiPolygon/Polygon ring array for a geodesic circle.
 * Unwraps longitudes continuously so MapLibre does not draw artifact lines across +/-180.
 */
export function buildGeodesicCircleRings(
  center: LonLat,
  radiusKm: number,
  steps = 72
): LonLat[][] {
  const pts: LonLat[] = [];
  for (let i = 0; i <= steps; i++) {
    const bearing = (i / steps) * 360;
    pts.push(destinationPoint(center, bearing, radiusKm));
  }

  // Unwrap longitudes relative to the first point so the polygon is continuous across +/-180
  const unwrapped: LonLat[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const prevLon = unwrapped[i - 1][0];
    let lon = pts[i][0];
    while (lon - prevLon > 180) lon -= 360;
    while (lon - prevLon < -180) lon += 360;
    unwrapped.push([lon, pts[i][1]]);
  }
  unwrapped[unwrapped.length - 1] = [...unwrapped[0]];
  return [unwrapped];
}

// ============================================================================
// Data Types & Conflict Clustering + Indicative Risk Scoring
// ============================================================================

export interface AirbaseRecord {
  id: string;
  name: string;
  country?: string;
  operator?: string;
  coordinates: LonLat;
  source: string;
  sourceUrl: string;
}

export interface PortRecord {
  id: string;
  name: string;
  country?: string;
  harborSize?: string;
  coordinates: LonLat;
  source: string;
  sourceUrl: string;
}

export interface SubseaCableRecord {
  id: string;
  name: string;
  coords: LonLat[];
  source: string;
  sourceUrl: string;
}

export interface ConflictEventRecord {
  id: string;
  name: string;
  date: string; // ISO YYYY-MM-DD
  fatalities: number;
  coordinates: LonLat;
  country?: string;
  source: string;
  sourceUrl: string;
}

export interface ConflictCluster {
  id: string;
  name: string;
  centroid: LonLat;
  eventCount: number;
  totalFatalities: number;
  latestDate: string;
  earliestDate: string;
  events: ConflictEventRecord[];
}

export interface AdvisoryRecord {
  id: string;
  title: string;
  issuer: string;
  issuedAt: string;
  coordinates?: LonLat;
  region?: string;
  url: string;
}

export interface NearestEntityResult {
  id: string;
  name: string;
  distanceKm: number;
  distanceNmi: number;
  bearingDeg: number;
  bearingCompass: string;
  coordinates: LonLat;
  meta?: string;
  source?: string;
  sourceUrl?: string;
}

export interface IndicativeRiskResult {
  level: 'HIGH' | 'ELEVATED' | 'MODERATE' | 'LOW' | 'NO DATA';
  score: number | null; // 0-100 or null when no data
  eventCount: number;
  fatalities: number;
  weightedRecencySum: number;
  nearbyAdvisoryCount: number;
  formulaDescription: string;
  disclaimer: string;
  hasConflictData: boolean;
}

export const CONFLICT_CLUSTERING_RULE =
  'Single-linkage clustering of events within 100 km great-circle distance and 30 days.';

/**
 * Clusters recent conflict events using single-linkage within maxDistanceKm (default 100 km)
 * and maxDaysApart (default 30 days).
 */
export function clusterConflictEvents(
  events: ConflictEventRecord[],
  maxDistanceKm = 100,
  maxDaysApart = 30
): ConflictCluster[] {
  if (!events || events.length === 0) return [];
  const n = events.length;
  const visited = new Array<boolean>(n).fill(false);
  const timestamps = events.map((e) => Date.parse(e.date) || 0);
  const maxMs = maxDaysApart * 86400 * 1000;
  const clusters: ConflictCluster[] = [];

  for (let i = 0; i < n; i++) {
    if (visited[i]) continue;
    visited[i] = true;
    const queue = [i];
    const group: ConflictEventRecord[] = [];

    while (queue.length > 0) {
      const curr = queue.shift()!;
      group.push(events[curr]);
      for (let j = 0; j < n; j++) {
        if (visited[j]) continue;
        if (Math.abs(timestamps[curr] - timestamps[j]) > maxMs) continue;
        if (greatCircleDistanceKm(events[curr].coordinates, events[j].coordinates) <= maxDistanceKm) {
          visited[j] = true;
          queue.push(j);
        }
      }
    }

    // Compute centroid & stats
    let sumLon = 0;
    let sumLat = 0;
    let totalFatalities = 0;
    let latestDate = group[0].date;
    let earliestDate = group[0].date;
    for (const ev of group) {
      sumLon += ev.coordinates[0];
      sumLat += ev.coordinates[1];
      totalFatalities += ev.fatalities || 0;
      if (ev.date > latestDate) latestDate = ev.date;
      if (ev.date < earliestDate) earliestDate = ev.date;
    }
    const centroid: LonLat = [sumLon / group.length, sumLat / group.length];
    const lead = [...group].sort((a, b) => (b.fatalities || 0) - (a.fatalities || 0))[0];

    clusters.push({
      id: `cluster_${lead.id}`,
      name: group.length > 1 ? `${lead.country || lead.name} (${group.length} events)` : lead.name,
      centroid,
      eventCount: group.length,
      totalFatalities,
      latestDate,
      earliestDate,
      events: group,
    });
  }

  return clusters.sort((a, b) => b.eventCount - a.eventCount || b.totalFatalities - a.totalFatalities);
}

/**
 * Computes an indicative risk level from events and advisories inside the geodesic radius.
 * Never returns "LOW" when conflict dataset is unavailable (returns "NO DATA" instead).
 */
export function computeIndicativeRisk(opts: {
  center: LonLat;
  radiusKm: number;
  events: ConflictEventRecord[];
  advisories: AdvisoryRecord[];
  hasConflictData: boolean;
  nowMs?: number;
}): IndicativeRiskResult {
  const disclaimer = 'Indicative, not operational guidance';
  const formulaDescription =
    'Score = min(100, round(sum(recencyWeight * (1 + ln(1 + fatalities))) * 8 + nearbyAdvisories * 15)), where recencyWeight = exp(-ageDays / 30).';

  if (!opts.hasConflictData) {
    return {
      level: 'NO DATA',
      score: null,
      eventCount: 0,
      fatalities: 0,
      weightedRecencySum: 0,
      nearbyAdvisoryCount: 0,
      formulaDescription,
      disclaimer,
      hasConflictData: false,
    };
  }

  const now = opts.nowMs ?? Date.now();
  let eventCount = 0;
  let fatalities = 0;
  let weightedRecencySum = 0;

  for (const ev of opts.events) {
    if (greatCircleDistanceKm(opts.center, ev.coordinates) <= opts.radiusKm) {
      eventCount++;
      const fat = Math.max(0, ev.fatalities || 0);
      fatalities += fat;
      const ts = Date.parse(ev.date);
      const ageDays = Number.isNaN(ts) ? 90 : Math.max(0, (now - ts) / 86400000);
      const recencyWeight = Math.exp(-ageDays / 30);
      weightedRecencySum += recencyWeight * (1 + Math.log1p(fat));
    }
  }

  let nearbyAdvisoryCount = 0;
  for (const adv of opts.advisories) {
    if (adv.coordinates && greatCircleDistanceKm(opts.center, adv.coordinates) <= opts.radiusKm) {
      nearbyAdvisoryCount++;
    }
  }

  const rawScore = Math.min(100, Math.round(weightedRecencySum * 8 + nearbyAdvisoryCount * 15));
  let level: IndicativeRiskResult['level'] = 'LOW';
  if (rawScore >= 70) level = 'HIGH';
  else if (rawScore >= 40) level = 'ELEVATED';
  else if (rawScore >= 15) level = 'MODERATE';

  return {
    level,
    score: rawScore,
    eventCount,
    fatalities,
    weightedRecencySum: Number(weightedRecencySum.toFixed(2)),
    nearbyAdvisoryCount,
    formulaDescription,
    disclaimer,
    hasConflictData: true,
  };
}
