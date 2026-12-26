import { IntelNewsItem, IntelHotspot, ConflictZoneFeature } from '../types';
import { BREAKING_INTEL_DISPATCHES } from './newsService';
import type { DataSourceKind, SnapshotStatusMeta } from './sensorAdapter';
import { INTEL_HOTSPOTS } from '../data/hotspots';

const FEED_CACHE_KEY = 'manvis_live_feed_cache_v4';
const ETAG_CACHE_KEY = 'manvis_feed_etag_v4';
const CACHE_TTL_MS = 60 * 1000; // 60 seconds

interface CachedFeedPayload {
  timestamp: number;
  timeRange: string;
  isFallback?: boolean;
  source?: DataSourceKind;
  snapshot?: SnapshotStatusMeta['snapshot'];
  stale?: boolean;
  lastSuccessfulRun?: string | null;
  heartbeatAgeMinutes?: number | null;
  hotspotsFetchFailed?: boolean;
  hasMore?: boolean;
  nextCursor?: string | null;
  totalInRange?: number | null;
  dispatches: IntelNewsItem[];
  clusters: any[];
  hotspots: any[];
}

import { clearOsintCache } from './osintFeedService';

const inMemoryByRange = new Map<string, CachedFeedPayload>();
const inFlightByRange = new Map<string, Promise<CachedFeedPayload>>();

/**
 * Invalidates client-side feed cache so subsequent requests immediately refetch fresh data from /api/feed.
 */
export function invalidateFeedCache(): void {
  inMemoryByRange.clear();
  inFlightByRange.clear();
  clearOsintCache();
  try {
    for (const r of ['1h', '6h', '24h', '7d', '30d']) {
      localStorage.removeItem(`${FEED_CACHE_KEY}_${r}`);
      localStorage.removeItem(`${ETAG_CACHE_KEY}_${r}`);
    }
    localStorage.removeItem(FEED_CACHE_KEY);
    localStorage.removeItem(ETAG_CACHE_KEY);
  } catch (e) {}
}

function formatRelativeTime(isoString?: string): string {
  if (!isoString) return 'Offline Archive';
  const ts = new Date(isoString).getTime();
  if (isNaN(ts)) return 'Offline Archive';
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}h ago`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay}d ago`;
}

function refreshDispatchTimestamps(items: IntelNewsItem[]): IntelNewsItem[] {
  return items.map((item) =>
    item.publishedAt
      ? { ...item, timeAgo: formatRelativeTime(item.publishedAt) }
      : item
  );
}

/**
 * Filter items by the active operational time-range ('1h', '6h', '24h', '7d', '30d')
 */
export function filterByTimeRange(items: IntelNewsItem[], timeRange: string = '7d'): IntelNewsItem[] {
  if (!items || items.length === 0) return [];
  const normalized = timeRange.toLowerCase();

  const limits: Record<string, number> = {
    '1h': 1 * 60 * 60 * 1000,
    '6h': 6 * 60 * 60 * 1000,
    '24h': 24 * 60 * 60 * 1000,
    '7d': 7 * 24 * 60 * 60 * 1000,
    '30d': 30 * 24 * 60 * 60 * 1000
  };

  const maxAgeMs = limits[normalized] || limits['7d'];
  const now = Date.now();

  return items.filter((item) => {
    if (!item.publishedAt) {
      // Parse relative time string fallback (e.g. "12m ago", "2h ago", "3d ago")
      const match = (item.timeAgo || '').match(/(\d+)\s*([mhd])/);
      if (match) {
        const val = parseInt(match[1], 10);
        const unit = match[2];
        const ageMs = unit === 'm' ? val * 60 * 1000 : unit === 'h' ? val * 3600 * 1000 : val * 86400 * 1000;
        return ageMs <= maxAgeMs;
      }
      return true;
    }

    const itemTime = new Date(item.publishedAt).getTime();
    if (isNaN(itemTime)) return true;
    return now - itemTime <= maxAgeMs;
  });
}

/**
 * Core cached fetcher for /api/feed with ETag and localStorage last-known-good fallback.
 */
async function fetchFeedPayload(timeRange: string = '7d'): Promise<CachedFeedPayload> {
  const range = (timeRange || '7d').toLowerCase();
  const now = Date.now();
  const mem = inMemoryByRange.get(range);
  if (mem && !mem.isFallback && now - mem.timestamp < CACHE_TTL_MS) {
    return { ...mem, dispatches: refreshDispatchTimestamps(mem.dispatches) };
  }

  const existingFlight = inFlightByRange.get(range);
  if (existingFlight) {
    return existingFlight;
  }

  const promise = (async () => {
    let staleCachedPayload: CachedFeedPayload | null = null;
    const cacheKey = `${FEED_CACHE_KEY}_${range}`;
    const etagKey = `${ETAG_CACHE_KEY}_${range}`;

    // Check localStorage cache
    try {
      const raw = localStorage.getItem(cacheKey);
      if (raw) {
        const parsed: CachedFeedPayload = JSON.parse(raw);
        if (parsed.dispatches && parsed.dispatches.length > 0 && !parsed.isFallback) {
          staleCachedPayload = parsed;
          if (now - parsed.timestamp < CACHE_TTL_MS) {
            inMemoryByRange.set(range, parsed);
            return { ...parsed, dispatches: refreshDispatchTimestamps(parsed.dispatches) };
          }
        }
      }
    } catch (e) {}

    const cachedBase = mem || staleCachedPayload;
    const headers: Record<string, string> = {
      'Accept': 'application/json'
    };
    if (cachedBase && !cachedBase.isFallback) {
      try {
        const savedEtag = localStorage.getItem(etagKey);
        if (savedEtag) headers['If-None-Match'] = savedEtag;
      } catch (e) {}
    }

    try {
      let res = await fetch(`/api/feed?range=${encodeURIComponent(range)}&tz=${-new Date().getTimezoneOffset()}`, { headers });

      if (res.status === 304) {
        if (cachedBase) {
          const refreshed: CachedFeedPayload = {
            ...cachedBase,
            timestamp: now,
            dispatches: refreshDispatchTimestamps(cachedBase.dispatches)
          };
          inMemoryByRange.set(range, refreshed);
          try {
            localStorage.setItem(cacheKey, JSON.stringify(refreshed));
          } catch (e) {}
          return refreshed;
        }
        // Cache vanished before 304 arrived — re-fetch unconditionally without If-None-Match
        res = await fetch(`/api/feed?range=${encodeURIComponent(range)}&tz=${-new Date().getTimezoneOffset()}`, { headers: { Accept: 'application/json' } });
      }

      if (res.ok) {
        const data = await res.json();
        const isFallback = Boolean(data.isFallback || data.dataSource === 'fallback');
        const source: DataSourceKind = data.source || (isFallback ? 'static-sample' : 'live');
        const snapshot = data.snapshot || null;
        const stale = Boolean(data.stale);
        const lastSuccessfulRun = typeof data.lastSuccessfulRun === 'string' ? data.lastSuccessfulRun : null;
        const heartbeatAgeMinutes = typeof data.heartbeatAgeMinutes === 'number' ? data.heartbeatAgeMinutes : null;
        const etag = res.headers.get('ETag');
        if (etag && source === 'live') {
          try { localStorage.setItem(etagKey, etag); } catch (e) {}
        }

        // An empty list from a reachable database is a real answer (nothing key happened in this window).
        const isEmptyButLive = data.success && Array.isArray(data.dispatches) && data.dispatches.length === 0 && (data.dataSource === 'supabase' || source === 'live');
        if (data.success && Array.isArray(data.dispatches) && (data.dispatches.length > 0 || isEmptyButLive)) {
          const payload: CachedFeedPayload = {
            timestamp: now,
            timeRange: range,
            isFallback,
            source,
            snapshot,
            stale,
            lastSuccessfulRun,
            heartbeatAgeMinutes,
            hotspotsFetchFailed: Boolean(data.hotspotsFetchFailed || isFallback),
            hasMore: Boolean(data.hasMore),
            nextCursor: data.nextCursor || null,
            totalInRange: typeof data.totalInRange === 'number' ? data.totalInRange : null,
            dispatches: refreshDispatchTimestamps(data.dispatches),
            clusters: data.clusters || [],
            hotspots: data.hotspots || []
          };
          inMemoryByRange.set(range, payload);
          if (source === 'live') {
            try {
              localStorage.setItem(cacheKey, JSON.stringify(payload));
            } catch (e) {}
          }
          return payload;
        }
      }
    } catch (err) {
      console.warn('[liveFeedAdapter] Remote /api/feed unreachable, using cache/baseline:', err);
    }

    if (staleCachedPayload && staleCachedPayload.dispatches.length > 0) {
      const ageMinutes = Math.max(0, Math.round((now - staleCachedPayload.timestamp) / 60000));
      const browserCachePayload: CachedFeedPayload = {
        ...staleCachedPayload,
        isFallback: false,
        source: 'browser-cache',
        stale: true,
        snapshot: {
          generatedAt: new Date(staleCachedPayload.timestamp).toISOString(),
          ageMinutes,
          newestItemAt: staleCachedPayload.snapshot?.newestItemAt ?? null,
        },
        dispatches: refreshDispatchTimestamps(staleCachedPayload.dispatches),
      };
      inMemoryByRange.set(range, browserCachePayload);
      return browserCachePayload;
    }

    // Default Baseline Fallback
    const fallbackPayload: CachedFeedPayload = {
      timestamp: now,
      timeRange: range,
      isFallback: true,
      source: 'static-sample',
      snapshot: null,
      stale: true,
      hotspotsFetchFailed: true,
      hasMore: false,
      nextCursor: null,
      totalInRange: null,
      dispatches: BREAKING_INTEL_DISPATCHES,
      clusters: [],
      hotspots: []
    };
    inMemoryByRange.set(range, fallbackPayload);
    return fallbackPayload;
  })();

  inFlightByRange.set(range, promise);
  try {
    return await promise;
  } finally {
    inFlightByRange.delete(range);
  }
}

export async function fetchNextFeedPage(
  timeRange: string,
  beforeCursor: string
): Promise<{ dispatches: IntelNewsItem[]; hasMore: boolean; nextCursor: string | null }> {
  const range = (timeRange || '7d').toLowerCase();
  const res = await fetch(
    `/api/feed?range=${encodeURIComponent(range)}&before=${encodeURIComponent(beforeCursor)}`,
    { headers: { Accept: 'application/json' } }
  );
  if (!res.ok) {
    throw new Error(`Feed pagination HTTP ${res.status}`);
  }
  const data = await res.json();
  return {
    dispatches: refreshDispatchTimestamps(data.dispatches || []),
    hasMore: Boolean(data.hasMore),
    nextCursor: data.nextCursor || null,
  };
}

export function getLiveFeedPaginationMeta(timeRange: string = '7d'): {
  hasMore: boolean;
  nextCursor: string | null;
  totalInRange: number | null;
} {
  const mem = inMemoryByRange.get((timeRange || '7d').toLowerCase());
  return {
    hasMore: Boolean(mem?.hasMore),
    nextCursor: mem?.nextCursor || null,
    totalInRange: mem?.totalInRange ?? null,
  };
}

export function getFeedStatusMeta(timeRange: string = '7d'): SnapshotStatusMeta & { isFallback: boolean } {
  const mem = inMemoryByRange.get((timeRange || '7d').toLowerCase());
  return {
    source: mem?.source ?? 'live',
    snapshot: mem?.snapshot ?? null,
    stale: Boolean(mem?.stale),
    lastSuccessfulRun: mem?.lastSuccessfulRun ?? null,
    heartbeatAgeMinutes: mem?.heartbeatAgeMinutes ?? null,
    isFallback: Boolean(mem?.isFallback),
  };
}

/**
 * Returns live or cached breaking dispatches, with active time-range filtering.
 */
export async function getLiveIntelDispatches(timeRange: string = '7d'): Promise<IntelNewsItem[]> {
  const payload = await fetchFeedPayload(timeRange);
  return filterByTimeRange(payload.dispatches, timeRange);
}

/**
 * Returns dynamic hotspots merged with baseline geospatial coordinates + fetch status.
 */
export async function getLiveHotspotsWithMeta(
  timeRange: string = '7d'
): Promise<{ hotspots: IntelHotspot[]; fetchFailed: boolean }> {
  const payload = await fetchFeedPayload(timeRange);
  if (!payload.hotspots || payload.hotspots.length === 0) {
    return { hotspots: INTEL_HOTSPOTS, fetchFailed: true };
  }

  const scoreMap = new Map<string, any>();
  payload.hotspots.forEach((hs: any) => scoreMap.set(hs.id, hs));

  const hotspots = INTEL_HOTSPOTS.map((base) => {
    const dynamic = scoreMap.get(base.id);
    if (!dynamic) return base;
    return {
      ...base,
      escalationScore: dynamic.escalation_score ?? dynamic.escalationScore ?? base.escalationScore,
      escalationTrend: dynamic.escalation_trend ?? dynamic.escalationTrend ?? base.escalationTrend,
      escalationDelta: dynamic.escalation_delta ?? dynamic.escalationDelta ?? base.escalationDelta,
      telemetry: dynamic.telemetry ? { ...base.telemetry, ...dynamic.telemetry } : base.telemetry,
      updatedAt: dynamic.updated_at || dynamic.updatedAt || (base as any).updatedAt
    };
  });

  return {
    hotspots,
    fetchFailed: Boolean(payload.hotspotsFetchFailed),
  };
}

/**
 * Returns dynamic hotspots merged with baseline geospatial coordinates.
 */
export async function getLiveHotspots(): Promise<IntelHotspot[]> {
  const res = await getLiveHotspotsWithMeta();
  return res.hotspots;
}

/**
 * Returns live conflict zones.
 */
export async function getLiveConflictZones(): Promise<ConflictZoneFeature[]> {
  return [];
}
