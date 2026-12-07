import { IntelNewsItem, IntelHotspot, ConflictZoneFeature } from '../types';
import { BREAKING_INTEL_DISPATCHES } from './newsService';
import { INTEL_HOTSPOTS } from '../data/hotspots';
import { CONFLICT_ZONES } from '../data/conflicts';

const FEED_CACHE_KEY = 'manvis_live_feed_cache_v4';
const ETAG_CACHE_KEY = 'manvis_feed_etag_v4';
const CACHE_TTL_MS = 60 * 1000; // 60 seconds

interface CachedFeedPayload {
  timestamp: number;
  isFallback?: boolean;
  dispatches: IntelNewsItem[];
  clusters: any[];
  hotspots: any[];
}

import { clearOsintCache } from './osintFeedService';

let inMemoryPayload: CachedFeedPayload | null = null;
let inFlightPromise: Promise<CachedFeedPayload> | null = null;

/**
 * Invalidates client-side feed cache so subsequent requests immediately refetch fresh data from /api/feed.
 */
export function invalidateFeedCache(): void {
  inMemoryPayload = null;
  inFlightPromise = null;
  clearOsintCache();
  try {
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
async function fetchFeedPayload(): Promise<CachedFeedPayload> {
  const now = Date.now();
  if (inMemoryPayload && !inMemoryPayload.isFallback && now - inMemoryPayload.timestamp < CACHE_TTL_MS) {
    return { ...inMemoryPayload, dispatches: refreshDispatchTimestamps(inMemoryPayload.dispatches) };
  }

  if (inFlightPromise) {
    return inFlightPromise;
  }

  inFlightPromise = (async () => {
    let staleCachedPayload: CachedFeedPayload | null = null;

    // Check localStorage cache
    try {
      const raw = localStorage.getItem(FEED_CACHE_KEY);
      if (raw) {
        const parsed: CachedFeedPayload = JSON.parse(raw);
        if (parsed.dispatches && parsed.dispatches.length > 0 && !parsed.isFallback) {
          staleCachedPayload = parsed;
          if (now - parsed.timestamp < CACHE_TTL_MS) {
            inMemoryPayload = parsed;
            return { ...parsed, dispatches: refreshDispatchTimestamps(parsed.dispatches) };
          }
        }
      }
    } catch (e) {}

    const cachedBase = inMemoryPayload || staleCachedPayload;
    const headers: Record<string, string> = {
      'Accept': 'application/json'
    };
    if (cachedBase && !cachedBase.isFallback) {
      try {
        const savedEtag = localStorage.getItem(ETAG_CACHE_KEY);
        if (savedEtag) headers['If-None-Match'] = savedEtag;
      } catch (e) {}
    }

    try {
      let res = await fetch('/api/feed?timeRange=30d', { headers });

      if (res.status === 304) {
        if (cachedBase) {
          const refreshed: CachedFeedPayload = {
            ...cachedBase,
            timestamp: now,
            dispatches: refreshDispatchTimestamps(cachedBase.dispatches)
          };
          inMemoryPayload = refreshed;
          try {
            localStorage.setItem(FEED_CACHE_KEY, JSON.stringify(refreshed));
          } catch (e) {}
          return refreshed;
        }
        // Cache vanished before 304 arrived — re-fetch unconditionally without If-None-Match
        res = await fetch('/api/feed?timeRange=30d', { headers: { Accept: 'application/json' } });
      }

      if (res.ok) {
        const data = await res.json();
        const isFallback = Boolean(data.isFallback || data.dataSource === 'fallback');
        const etag = res.headers.get('ETag');
        if (etag && !isFallback) {
          try { localStorage.setItem(ETAG_CACHE_KEY, etag); } catch (e) {}
        }

        if (data.success && Array.isArray(data.dispatches) && data.dispatches.length > 0) {
          const payload: CachedFeedPayload = {
            timestamp: now,
            isFallback,
            dispatches: refreshDispatchTimestamps(data.dispatches),
            clusters: data.clusters || [],
            hotspots: data.hotspots || []
          };
          inMemoryPayload = payload;
          if (!isFallback) {
            try {
              localStorage.setItem(FEED_CACHE_KEY, JSON.stringify(payload));
            } catch (e) {}
          }
          return payload;
        }
      }
    } catch (err) {
      console.warn('[liveFeedAdapter] Remote /api/feed unreachable, using baseline:', err);
    }

    // Default Baseline Fallback
    const fallbackPayload: CachedFeedPayload = {
      timestamp: now,
      isFallback: true,
      dispatches: BREAKING_INTEL_DISPATCHES,
      clusters: [],
      hotspots: []
    };
    inMemoryPayload = fallbackPayload;
    return fallbackPayload;
  })();

  try {
    const result = await inFlightPromise;
    return result;
  } finally {
    inFlightPromise = null;
  }
}

/**
 * Returns live or cached breaking dispatches, with active time-range filtering.
 */
export async function getLiveIntelDispatches(timeRange: string = '7d'): Promise<IntelNewsItem[]> {
  const payload = await fetchFeedPayload();
  return filterByTimeRange(payload.dispatches, timeRange);
}

/**
 * Returns dynamic hotspots merged with baseline geospatial coordinates.
 */
export async function getLiveHotspots(): Promise<IntelHotspot[]> {
  const payload = await fetchFeedPayload();
  if (!payload.hotspots || payload.hotspots.length === 0) {
    return INTEL_HOTSPOTS;
  }

  // Merge dynamic scores into existing geometry
  const scoreMap = new Map<string, any>();
  payload.hotspots.forEach((hs: any) => scoreMap.set(hs.id, hs));

  return INTEL_HOTSPOTS.map((base) => {
    const dynamic = scoreMap.get(base.id);
    if (!dynamic) return base;
    return {
      ...base,
      escalationScore: dynamic.escalation_score ?? base.escalationScore,
      escalationTrend: dynamic.escalation_trend ?? base.escalationTrend,
      escalationDelta: dynamic.escalation_delta ?? base.escalationDelta,
      telemetry: dynamic.telemetry ? { ...base.telemetry, ...dynamic.telemetry } : base.telemetry
    };
  });
}

/**
 * Returns live conflict zones.
 */
export async function getLiveConflictZones(): Promise<ConflictZoneFeature[]> {
  return CONFLICT_ZONES;
}
