import {
  bearingToCompass,
  clusterConflictEvents,
  computeIndicativeRisk,
  greatCircleDistanceKm,
  initialBearingDeg,
  kmToNmi,
  pointToPolylineDistanceKm,
  type AdvisoryRecord,
  type AirbaseRecord,
  type ConflictCluster,
  type ConflictEventRecord,
  type IndicativeRiskResult,
  type LonLat,
  type NearestEntityResult,
  type PortRecord,
  type SubseaCableRecord,
} from '../lib/geoAnalysis';

export interface GlobeAnalysisDatasetManifest {
  generatedAt: string;
  datasets: Record<
    string,
    {
      source: string;
      sourceUrl: string;
      licence: string;
      asOfDate: string | null;
      recordCount: number;
      status: 'ok' | 'no-data';
      note?: string;
    }
  >;
}

export interface GlobeAnalysisResponse {
  center: LonLat;
  radiusKm: number;
  nearestAirbase: NearestEntityResult | null;
  nearestPort: NearestEntityResult | null;
  nearestCable: NearestEntityResult | null;
  nearestConflictZone: (NearestEntityResult & { eventCount: number; fatalities: number; latestDate: string }) | null;
  risk: IndicativeRiskResult;
  nearbyAdvisories: AdvisoryRecord[];
  manifest: GlobeAnalysisDatasetManifest | null;
}

let loaded = false;
let loadPromise: Promise<void> | null = null;
let airbases: AirbaseRecord[] = [];
let ports: PortRecord[] = [];
let cables: SubseaCableRecord[] = [];
let conflicts: ConflictEventRecord[] = [];
let conflictClusters: ConflictCluster[] = [];
let advisories: AdvisoryRecord[] = [];
let manifest: GlobeAnalysisDatasetManifest | null = null;

async function fetchJsonSafe<T>(url: string, fallback: T): Promise<T> {
  try {
    const res = await fetch(url);
    if (!res.ok) return fallback;
    return (await res.json()) as T;
  } catch {
    return fallback;
  }
}

async function ensureDataLoaded(): Promise<void> {
  if (loaded) return;
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    const [ab, pt, cb, cf, adv, man] = await Promise.all([
      fetchJsonSafe<AirbaseRecord[]>('/data/globe-analysis/airbases.json', []),
      fetchJsonSafe<PortRecord[]>('/data/globe-analysis/ports.json', []),
      fetchJsonSafe<SubseaCableRecord[]>('/data/globe-analysis/cables.json', []),
      fetchJsonSafe<ConflictEventRecord[]>('/data/globe-analysis/conflicts.json', []),
      fetchJsonSafe<AdvisoryRecord[]>('/data/globe-analysis/advisories.json', []),
      fetchJsonSafe<GlobeAnalysisDatasetManifest | null>('/data/globe-analysis/manifest.json', null),
    ]);
    airbases = ab;
    ports = pt;
    cables = cb;
    conflicts = cf;
    conflictClusters = clusterConflictEvents(cf, 100, 30);
    advisories = adv;
    manifest = man;
    loaded = true;
  })();
  return loadPromise;
}

function findNearestPoint<T extends { id: string; name: string; coordinates: LonLat; source?: string; sourceUrl?: string }>(
  center: LonLat,
  items: T[],
  metaFn?: (item: T) => string
): NearestEntityResult | null {
  if (!items || items.length === 0) return null;
  let best: T | null = null;
  let bestDist = Infinity;
  for (const item of items) {
    const d = greatCircleDistanceKm(center, item.coordinates);
    if (d < bestDist) {
      bestDist = d;
      best = item;
    }
  }
  if (!best) return null;
  const brng = initialBearingDeg(center, best.coordinates);
  return {
    id: best.id,
    name: best.name,
    distanceKm: Number(bestDist.toFixed(1)),
    distanceNmi: Number(kmToNmi(bestDist).toFixed(1)),
    bearingDeg: Math.round(brng),
    bearingCompass: bearingToCompass(brng),
    coordinates: best.coordinates,
    meta: metaFn ? metaFn(best) : undefined,
    source: best.source,
    sourceUrl: best.sourceUrl,
  };
}

function findNearestCable(center: LonLat): NearestEntityResult | null {
  if (!cables || cables.length === 0) return null;
  let bestCable: SubseaCableRecord | null = null;
  let bestDist = Infinity;
  let bestPt: LonLat = center;

  for (const cable of cables) {
    const res = pointToPolylineDistanceKm(center, cable.coords);
    if (res.distanceKm < bestDist) {
      bestDist = res.distanceKm;
      bestCable = cable;
      bestPt = res.closestPoint;
    }
  }
  if (!bestCable) return null;
  const brng = initialBearingDeg(center, bestPt);
  return {
    id: bestCable.id,
    name: bestCable.name,
    distanceKm: Number(bestDist.toFixed(1)),
    distanceNmi: Number(kmToNmi(bestDist).toFixed(1)),
    bearingDeg: Math.round(brng),
    bearingCompass: bearingToCompass(brng),
    coordinates: bestPt,
    meta: 'Coverage incomplete (OpenStreetMap ODbL)',
    source: bestCable.source,
    sourceUrl: bestCable.sourceUrl,
  };
}

function findNearestConflictCluster(center: LonLat) {
  if (!conflictClusters || conflictClusters.length === 0) return null;
  let best: ConflictCluster | null = null;
  let bestDist = Infinity;
  for (const cls of conflictClusters) {
    const d = greatCircleDistanceKm(center, cls.centroid);
    if (d < bestDist) {
      bestDist = d;
      best = cls;
    }
  }
  if (!best) return null;
  const brng = initialBearingDeg(center, best.centroid);
  return {
    id: best.id,
    name: best.name,
    distanceKm: Number(bestDist.toFixed(1)),
    distanceNmi: Number(kmToNmi(bestDist).toFixed(1)),
    bearingDeg: Math.round(brng),
    bearingCompass: bearingToCompass(brng),
    coordinates: best.centroid,
    eventCount: best.eventCount,
    fatalities: best.totalFatalities,
    latestDate: best.latestDate,
  };
}

self.onmessage = async (event: MessageEvent<{ requestId: number; center: LonLat; radiusKm: number }>) => {
  const { requestId, center, radiusKm } = event.data;
  await ensureDataLoaded();

  const hasConflictData =
    conflicts.length > 0 || manifest?.datasets?.conflicts?.status === 'ok';

  const nearbyAdvisories = advisories.filter(
    (adv) => adv.coordinates && greatCircleDistanceKm(center, adv.coordinates) <= radiusKm
  );

  const response: GlobeAnalysisResponse = {
    center,
    radiusKm,
    nearestAirbase: findNearestPoint(center, airbases, (a) => a.country || a.operator || ''),
    nearestPort: findNearestPoint(center, ports, (p) => p.country || ''),
    nearestCable: findNearestCable(center),
    nearestConflictZone: findNearestConflictCluster(center),
    risk: computeIndicativeRisk({
      center,
      radiusKm,
      events: conflicts,
      advisories,
      hasConflictData,
    }),
    nearbyAdvisories,
    manifest,
  };

  self.postMessage({ requestId, result: response });
};
