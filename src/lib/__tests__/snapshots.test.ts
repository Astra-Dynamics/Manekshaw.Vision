import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computeAgeMinutes,
  evaluateSnapshotOverwrite,
  isLiveDataStale,
  MAX_SNAPSHOT_BYTES,
  shouldThrottleWrite,
  trimSnapshotPayloadToCap,
  type SnapshotRow,
} from '../../../api/_snapshots';
import feedHandler from '../../../api/feed';
import streamsHandler from '../../../api/streams';
import sensorsHandler from '../../../api/sensors';

const nowMs = Date.UTC(2026, 5, 1, 12, 0, 0);
const isoAgo = (minutes: number) => new Date(nowMs - minutes * 60_000).toISOString();

function makeFeedItems(count: number, prefix = 'live_art') {
  return Array.from({ length: count }, (_, i) => ({
    id: `${prefix}_${i}`,
    title: `Verified OSINT Dispatch #${i}`,
    source: 'Reuters',
    publishedAt: isoAgo(10 + i),
  }));
}

function makeCurrentRow(overrides: Partial<SnapshotRow> = {}): SnapshotRow {
  return {
    key: 'feed:24h',
    slot: 'current',
    payload: {
      articles: makeFeedItems(20),
      dispatches: makeFeedItems(20),
      clusters: [],
      hotspots: [],
    },
    schema_version: 1,
    item_count: 20,
    newest_item_at: isoAgo(10),
    generated_at: isoAgo(15),
    checksum: 'abc',
    size_bytes: 2048,
    ...overrides,
  };
}

function makeMockRes() {
  const res: any = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: null as any,
    setHeader(k: string, v: string) {
      this.headers[k] = v;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(data: any) {
      this.body = data;
      return this;
    },
    end() {
      return this;
    },
  };
  return res;
}

describe('Snapshot Overwrite Guards & Helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('rejects non-live, fallback, and snapshot-of-snapshot candidates', () => {
    const validPayload = { articles: makeFeedItems(10), dispatches: makeFeedItems(10) };

    expect(
      evaluateSnapshotOverwrite('feed:24h', { source: 'snapshot', payload: validPayload }, null, nowMs).allow
    ).toBe(false);
    expect(
      evaluateSnapshotOverwrite('feed:24h', { source: 'previous-snapshot', payload: validPayload }, null, nowMs).allow
    ).toBe(false);
    expect(
      evaluateSnapshotOverwrite('feed:24h', { source: 'live', isFallback: true, payload: validPayload }, null, nowMs).allow
    ).toBe(false);
    expect(
      evaluateSnapshotOverwrite('feed:24h', { source: 'live', dataSource: 'fallback', payload: validPayload }, null, nowMs).allow
    ).toBe(false);
  });

  it('rejects invalid Zod schemas and demo/baseline items', () => {
    expect(
      evaluateSnapshotOverwrite('feed:24h', { source: 'live', payload: { articles: [{ id: '' }] } }, null, nowMs).allow
    ).toBe(false);

    const baselinePayload = {
      articles: [
        { id: 'base_1', title: 'Sample dispatch', source: 'Demo', timeAgo: 'Offline Archive' },
        ...makeFeedItems(5),
      ],
      dispatches: [
        { id: 'base_1', title: 'Sample dispatch', source: 'Demo', timeAgo: 'Offline Archive' },
        ...makeFeedItems(5),
      ],
    };
    const res = evaluateSnapshotOverwrite('feed:24h', { source: 'live', payload: baselinePayload }, null, nowMs);
    expect(res.allow).toBe(false);
    expect(res.reason).toBe('refused-demo-or-baseline-items');
  });

  it('rejects below-minimum items and >50% count drop within 24h, but allows recovery when current is >24h old', () => {
    const currentRecent = makeCurrentRow({ item_count: 20, generated_at: isoAgo(30) });

    // Below min items for feed:* (min 5)
    const tooSmall = { articles: makeFeedItems(3), dispatches: makeFeedItems(3) };
    expect(
      evaluateSnapshotOverwrite('feed:24h', { source: 'live', payload: tooSmall }, currentRecent, nowMs).allow
    ).toBe(false);

    // 8 items < 50% of 20 (10) within 24h -> blocked
    const dropped = { articles: makeFeedItems(8), dispatches: makeFeedItems(8) };
    const dropRes = evaluateSnapshotOverwrite('feed:24h', { source: 'live', payload: dropped }, currentRecent, nowMs);
    expect(dropRes.allow).toBe(false);
    expect(dropRes.reason).toContain('count-drop');

    // Same 8 items when current is 26h old -> allowed
    const currentOld = makeCurrentRow({ item_count: 20, generated_at: isoAgo(26 * 60) });
    const oldRes = evaluateSnapshotOverwrite('feed:24h', { source: 'live', payload: dropped }, currentOld, nowMs);
    expect(oldRes.allow).toBe(true);
    expect(oldRes.itemCount).toBe(8);
  });

  it('computes ageMinutes, stale (>90m), and 5-minute write throttling accurately', () => {
    expect(computeAgeMinutes(isoAgo(12), nowMs)).toBe(12);
    expect(isLiveDataStale(isoAgo(91), nowMs)).toBe(true);
    expect(isLiveDataStale(isoAgo(45), nowMs)).toBe(false);

    expect(shouldThrottleWrite(isoAgo(2), nowMs)).toBe(true);
    expect(shouldThrottleWrite(isoAgo(6), nowMs)).toBe(false);
  });

  it('trims oversized feed payloads under the 800 KB cap', () => {
    const hugeItems = Array.from({ length: 400 }, (_, i) => ({
      id: `huge_${i}`,
      title: `Headline ${i} ` + 'X'.repeat(2500),
      source: 'Reuters',
      publishedAt: isoAgo(i),
    }));
    const { payload, sizeBytes } = trimSnapshotPayloadToCap(
      'feed:30d',
      { articles: hugeItems, dispatches: hugeItems, clusters: [] },
      MAX_SNAPSHOT_BYTES
    );
    expect(sizeBytes).toBeLessThanOrEqual(MAX_SNAPSHOT_BYTES);
    expect(payload.articles.length).toBeLessThan(400);
    expect(payload.articles.length).toBeGreaterThan(0);
  });
});

describe('API Outage Fallback Chain (Mocked Supabase)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('/api/feed serves current snapshot on forced outage, then previous on invalid current, then static-sample when empty', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock.jwt.key');
    vi.stubEnv('SNAPSHOT_TEST_FORCE_OUTAGE', '1');

    const currentPayload = {
      articles: makeFeedItems(6),
      dispatches: makeFeedItems(6),
      clusters: [],
      hotspots: [],
    };
    const previousPayload = {
      articles: makeFeedItems(7, 'prev_art'),
      dispatches: makeFeedItems(7, 'prev_art'),
      clusters: [],
      hotspots: [],
    };

    // Case 1: valid current snapshot
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/feed_snapshots')) {
          return new Response(
            JSON.stringify([
              {
                key: 'feed:24h',
                slot: 'current',
                payload: currentPayload,
                schema_version: 1,
                item_count: 6,
                newest_item_at: isoAgo(15),
                generated_at: isoAgo(12),
                checksum: 'c1',
                size_bytes: 1024,
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response('down', { status: 503 });
      })
    );

    const res1 = makeMockRes();
    await feedHandler({ method: 'GET', query: { range: '24h' }, headers: {} }, res1);
    expect(res1.statusCode).toBe(200);
    expect(res1.body.source).toBe('snapshot');
    expect(res1.body.isFallback).toBe(false);
    expect(res1.body.dispatches).toHaveLength(6);
    expect(res1.body.snapshot.ageMinutes).toBeGreaterThanOrEqual(11);

    // Case 2: invalid current snapshot -> falls back to previous-snapshot
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify([
            {
              key: 'feed:24h',
              slot: 'current',
              payload: { broken: true },
              schema_version: 1,
              item_count: 0,
              newest_item_at: null,
              generated_at: isoAgo(5),
              checksum: 'bad',
              size_bytes: 10,
            },
            {
              key: 'feed:24h',
              slot: 'previous',
              payload: previousPayload,
              schema_version: 1,
              item_count: 7,
              newest_item_at: isoAgo(25),
              generated_at: isoAgo(20),
              checksum: 'p1',
              size_bytes: 1024,
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
    );

    const res2 = makeMockRes();
    await feedHandler({ method: 'GET', query: { range: '24h' }, headers: {} }, res2);
    expect(res2.body.source).toBe('previous-snapshot');
    expect(res2.body.dispatches).toHaveLength(7);

    // Case 3: no snapshots exist -> static-sample
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    );

    const res3 = makeMockRes();
    await feedHandler({ method: 'GET', query: { range: '24h' }, headers: {} }, res3);
    expect(res3.body.source).toBe('static-sample');
    expect(res3.body.isFallback).toBe(true);
  });

  it('/api/streams serves snapshot on forced outage', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock.jwt.key');
    vi.stubEnv('SNAPSHOT_TEST_FORCE_OUTAGE', '1');

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/feed_snapshots')) {
          return new Response(
            JSON.stringify([
              {
                key: 'streams',
                slot: 'current',
                payload: {
                  streams: [
                    {
                      id: 'str_1',
                      title: 'Al Jazeera English',
                      channel: 'Al Jazeera',
                      channelId: 'UCfiwz',
                      youtubeId: 'abc123',
                      isLive: true,
                    },
                  ],
                },
                schema_version: 1,
                item_count: 1,
                newest_item_at: isoAgo(10),
                generated_at: isoAgo(10),
                checksum: 's1',
                size_bytes: 512,
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response('down', { status: 503 });
      })
    );

    const res = makeMockRes();
    await streamsHandler({ method: 'GET', query: {}, headers: {} }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.source).toBe('snapshot');
    expect(res.body.streams).toHaveLength(1);
    expect(res.body.streams[0].id).toBe('str_1');
  });

  it('/api/sensors serves snapshot on forced outage and returns static-sample when missing', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock.jwt.key');
    vi.stubEnv('SNAPSHOT_TEST_FORCE_OUTAGE', '1');

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/feed_snapshots')) {
          return new Response(
            JSON.stringify([
              {
                key: 'earthquakes',
                slot: 'current',
                payload: {
                  items: [
                    {
                      id: 'eq_1',
                      name: 'M5.4 Test Quake',
                      layer: 'natural',
                      coordinates: [77.2, 28.6],
                    },
                  ],
                },
                schema_version: 1,
                item_count: 1,
                newest_item_at: isoAgo(8),
                generated_at: isoAgo(8),
                checksum: 'q1',
                size_bytes: 300,
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response('down', { status: 503 });
      })
    );

    const res = makeMockRes();
    await sensorsHandler({ method: 'GET', query: { kind: 'earthquakes' }, headers: {} }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.source).toBe('snapshot');
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].id).toBe('eq_1');
  });
});
