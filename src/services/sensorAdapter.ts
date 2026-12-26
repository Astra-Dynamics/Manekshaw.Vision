import { MapFeatureItem } from '../types';

export type DataSourceKind =
  | 'live'
  | 'snapshot'
  | 'previous-snapshot'
  | 'browser-cache'
  | 'static-sample';

export interface SnapshotStatusMeta {
  source: DataSourceKind;
  snapshot: {
    generatedAt: string;
    ageMinutes: number;
    newestItemAt: string | null;
  } | null;
  stale: boolean;
  lastSuccessfulRun?: string | null;
  heartbeatAgeMinutes?: number | null;
}

export type SensorKind = 'earthquakes' | 'eonet' | 'weather';

const SENSOR_CACHE_PREFIX = 'manvis_sensor_cache_v1_';
const statusByKind = new Map<SensorKind, SnapshotStatusMeta>();

interface CachedSensorPayload {
  timestamp: number;
  items: MapFeatureItem[];
  newestItemAt: string | null;
}

export function getSensorStatusMeta(kind: SensorKind): SnapshotStatusMeta | null {
  return statusByKind.get(kind) ?? null;
}

export async function fetchSensorDataset(kind: SensorKind): Promise<MapFeatureItem[]> {
  const cacheKey = `${SENSOR_CACHE_PREFIX}${kind}`;
  const now = Date.now();

  let cached: CachedSensorPayload | null = null;
  try {
    const raw = localStorage.getItem(cacheKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.items) && typeof parsed.timestamp === 'number') {
        cached = parsed;
      }
    }
  } catch {
    // ignore storage errors
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 7500);
    const res = await fetch(`/api/sensors?kind=${encodeURIComponent(kind)}`, {
      cache: 'no-store',
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      const items: MapFeatureItem[] = Array.isArray(data?.items) ? data.items : [];
      const source: DataSourceKind = data?.source || 'live';
      const snapshot = data?.snapshot || null;
      const stale = Boolean(data?.stale);

      if (items.length > 0 || source === 'live') {
        statusByKind.set(kind, { source, snapshot, stale });
        if (source === 'live' && items.length > 0) {
          try {
            const payload: CachedSensorPayload = {
              timestamp: now,
              items,
              newestItemAt: snapshot?.newestItemAt ?? null,
            };
            localStorage.setItem(cacheKey, JSON.stringify(payload));
          } catch {
            // ignore quota errors
          }
        }
        return items;
      }
    }
  } catch (err) {
    console.warn(`[sensorAdapter] /api/sensors?kind=${kind} failed:`, err);
  }

  if (cached && cached.items.length > 0) {
    const ageMinutes = Math.max(0, Math.round((now - cached.timestamp) / 60000));
    statusByKind.set(kind, {
      source: 'browser-cache',
      snapshot: {
        generatedAt: new Date(cached.timestamp).toISOString(),
        ageMinutes,
        newestItemAt: cached.newestItemAt ?? null,
      },
      stale: true,
    });
    return cached.items;
  }

  statusByKind.set(kind, {
    source: 'static-sample',
    snapshot: null,
    stale: true,
  });
  return [];
}
