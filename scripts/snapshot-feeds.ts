import {
  fetchWithTimeout,
  listSnapshotStatuses,
  writeSnapshotThrough,
} from '../api/_snapshots.js';

const MAX_AGE_MINUTES = 45;
const EXTERNAL_SENSOR_KEYS = new Set(['earthquakes', 'eonet', 'weather']);
const MAX_EXTERNAL_SENSOR_AGE_MINUTES = 24 * 60; // 24h tolerance for upstream NOAA/USGS/NASA outages

interface TargetSpec {
  key: string;
  path: string;
  extractPayload: (data: any) => Record<string, any>;
}

const TARGETS: TargetSpec[] = [
  ...(['6h', '24h', '7d', '30d'] as const).map((range) => ({
    key: `feed:${range}`,
    path: `/api/feed?range=${range}`,
    extractPayload: (data: any) => ({
      articles: Array.isArray(data?.articles) ? data.articles : Array.isArray(data?.dispatches) ? data.dispatches : [],
      dispatches: Array.isArray(data?.dispatches) ? data.dispatches : Array.isArray(data?.articles) ? data.articles : [],
      clusters: Array.isArray(data?.clusters) ? data.clusters : [],
      hotspots: Array.isArray(data?.hotspots) ? data.hotspots : [],
      hotspotScores: data?.hotspotScores && typeof data.hotspotScores === 'object' ? data.hotspotScores : {},
      conflictZones: Array.isArray(data?.conflictZones) ? data.conflictZones : [],
      conflicts: Array.isArray(data?.conflicts) ? data.conflicts : [],
      totalInRange: typeof data?.totalInRange === 'number' ? data.totalInRange : null,
      hasMore: Boolean(data?.hasMore),
      nextCursor: data?.nextCursor ?? null,
      timeRange: data?.timeRange ?? range,
    }),
  })),
  {
    key: 'streams',
    path: '/api/streams',
    extractPayload: (data: any) => ({
      streams: Array.isArray(data?.streams) ? data.streams : [],
    }),
  },
  {
    key: 'earthquakes',
    path: '/api/sensors?kind=earthquakes',
    extractPayload: (data: any) => ({
      items: Array.isArray(data?.items) ? data.items : [],
    }),
  },
  {
    key: 'eonet',
    path: '/api/sensors?kind=eonet',
    extractPayload: (data: any) => ({
      items: Array.isArray(data?.items) ? data.items : [],
    }),
  },
  {
    key: 'weather',
    path: '/api/sensors?kind=weather',
    extractPayload: (data: any) => ({
      items: Array.isArray(data?.items) ? data.items : [],
    }),
  },
];

async function main() {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const baseUrl = (process.env.SNAPSHOT_BASE_URL || 'https://manvis.tech').replace(/\/+$/, '');

  if (!supabaseUrl || !serviceKey) {
    console.error('[snapshot-feeds] Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.');
    process.exit(1);
  }

  console.log(`[snapshot-feeds] Capturing ${TARGETS.length} datasets from ${baseUrl}`);

  for (const target of TARGETS) {
    const url = `${baseUrl}${target.path}`;
    try {
      const res = await fetchWithTimeout(
        url,
        {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'ManekshawVisionSnapshotBot/1.0 (+https://manvis.tech)',
          },
        },
        15000
      );

      if (!res.ok) {
        console.warn(`[snapshot-feeds] ${target.key} fetch HTTP ${res.status}`);
        continue;
      }

      const data = await res.json();
      const source = data?.source || (data?.isFallback ? 'static-sample' : 'live');
      const payload = target.extractPayload(data);

      const writeRes = await writeSnapshotThrough(
        supabaseUrl,
        serviceKey,
        target.key,
        {
          source,
          isFallback: Boolean(data?.isFallback),
          dataSource: data?.dataSource,
          payload,
        },
        { force: true, timeoutMs: 10000 }
      );

      console.log(
        `[snapshot-feeds] ${target.key}: endpoint_source=${source}, written=${writeRes.written}, reason=${writeRes.reason}` +
          (writeRes.itemCount !== undefined ? `, items=${writeRes.itemCount}, bytes=${writeRes.sizeBytes}` : '')
      );
    } catch (err: any) {
      console.warn(`[snapshot-feeds] ${target.key} error: ${err?.message || 'unknown'}`);
    }
  }

  const summary = await listSnapshotStatuses(supabaseUrl, serviceKey, Date.now(), 10000);
  console.log(
    `[snapshot-feeds] Table summary: totalBytes=${summary.totalBytes} (${(summary.totalBytes / 1024).toFixed(1)} KB)`
  );

  const currentByKey = new Map(
    summary.rows.filter((r) => r.slot === 'current').map((r) => [r.key, r])
  );
  const failures: string[] = [];

  for (const target of TARGETS) {
    const c = currentByKey.get(target.key);
    if (!c) {
      failures.push(`${target.key}: missing current snapshot`);
      console.error(`  - ${target.key}: MISSING`);
      continue;
    }

    console.log(
      `  - ${target.key}: age=${c.ageMinutes}m, items=${c.itemCount}, bytes=${c.sizeBytes}, newestItemAt=${c.newestItemAt || 'n/a'}, lastWrite=${c.lastWriteResult || 'n/a'}`
    );

    const maxAge = EXTERNAL_SENSOR_KEYS.has(target.key)
      ? MAX_EXTERNAL_SENSOR_AGE_MINUTES
      : MAX_AGE_MINUTES;

    if (c.ageMinutes > maxAge) {
      failures.push(`${target.key}: age ${c.ageMinutes}m > ${maxAge}m`);
    } else if (EXTERNAL_SENSOR_KEYS.has(target.key) && c.ageMinutes > MAX_AGE_MINUTES) {
      console.warn(
        `::warning::[snapshot-feeds] ${target.key} upstream degraded: serving snapshot age=${c.ageMinutes}m (<= ${maxAge}m)`
      );
    }
  }

  if (failures.length > 0) {
    console.error(`[snapshot-feeds] Freshness check FAILED:\n  ${failures.join('\n  ')}`);
    process.exit(1);
  }

  console.log('[snapshot-feeds] All snapshots fresh (<= 45m).');
}

main().catch((err) => {
  console.error('[snapshot-feeds] Fatal error:', err);
  process.exit(1);
});
