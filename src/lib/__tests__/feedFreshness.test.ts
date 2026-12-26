import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  evaluateHeartbeatStatus,
  INGEST_HEARTBEAT_KEY,
  readIngestHeartbeat,
  shouldPersistHeartbeat,
  writeIngestHeartbeat,
} from '../../../api/_snapshots';
import feedHandler from '../../../api/feed';
import { getFeedBannerState, hasKeyItems } from '../../components/RightIntelligencePanel';

const nowMs = Date.UTC(2026, 11, 26, 12, 0, 0);
const isoAgo = (minutes: number) => new Date(nowMs - minutes * 60_000).toISOString();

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

describe('Ingestion Heartbeat Persistence Rules', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('persists heartbeat on successful run even with 0 new items, skips on dry-run or failed runs', () => {
    // Successful run (even if 0 items returned downstream)
    expect(shouldPersistHeartbeat({ dryRun: false, okSourceCount: 100, failedCount: 5 })).toBe(true);
    // Dry run
    expect(shouldPersistHeartbeat({ dryRun: true, okSourceCount: 100, failedCount: 0 })).toBe(false);
    // All sources failed
    expect(shouldPersistHeartbeat({ dryRun: false, okSourceCount: 10, failedCount: 10 })).toBe(false);
    // >60% sources failed (abort threshold)
    expect(shouldPersistHeartbeat({ dryRun: false, okSourceCount: 10, failedCount: 7 })).toBe(false);
    // No configured sources
    expect(shouldPersistHeartbeat({ dryRun: false, okSourceCount: 0, failedCount: 0 })).toBe(false);
  });

  it('evaluates heartbeat freshness strictly at the 75-minute threshold', () => {
    expect(evaluateHeartbeatStatus(isoAgo(30), nowMs)).toEqual({
      lastSuccessfulRun: isoAgo(30),
      ageMinutes: 30,
      stale: false,
    });
    expect(evaluateHeartbeatStatus(isoAgo(75), nowMs).stale).toBe(false);
    expect(evaluateHeartbeatStatus(isoAgo(76), nowMs)).toEqual({
      lastSuccessfulRun: isoAgo(76),
      ageMinutes: 76,
      stale: true,
    });
    expect(evaluateHeartbeatStatus(null, nowMs)).toEqual({
      lastSuccessfulRun: null,
      ageMinutes: null,
      stale: false,
    });
  });

  it('writes and reads heartbeat via existing feed_snapshots storage', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        expect(body[0].key).toBe(INGEST_HEARTBEAT_KEY);
        expect(body[0].slot).toBe('current');
        expect(body[0].payload.lastSuccessfulRun).toBe(isoAgo(10));
        expect(body[0].item_count).toBe(0);
        return new Response('', { status: 201 });
      }
      if (String(url).includes(encodeURIComponent(INGEST_HEARTBEAT_KEY))) {
        return new Response(
          JSON.stringify([
            {
              generated_at: isoAgo(10),
              payload: { lastSuccessfulRun: isoAgo(10), itemsFetched: 0 },
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('[]', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const writeRes = await writeIngestHeartbeat('https://mock.supabase.co', 'mock.jwt.key', {
      lastSuccessfulRun: isoAgo(10),
      itemsFetched: 0,
      liveFeeds: 95,
      errorFeeds: 5,
      totalSources: 100,
    });
    expect(writeRes.written).toBe(true);

    const readRes = await readIngestHeartbeat('https://mock.supabase.co', 'mock.jwt.key', nowMs);
    expect(readRes.lastSuccessfulRun).toBe(isoAgo(10));
    expect(readRes.ageMinutes).toBe(10);
    expect(readRes.stale).toBe(false);
  });

  it('does not treat a missing or failed heartbeat read as fresh', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('[]', { status: 200 }))
    );
    const missing = await readIngestHeartbeat('https://mock.supabase.co', 'mock.jwt.key', nowMs);
    expect(missing).toEqual({ lastSuccessfulRun: null, ageMinutes: null, stale: false });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('error', { status: 500 }))
    );
    const failed = await readIngestHeartbeat('https://mock.supabase.co', 'mock.jwt.key', nowMs);
    expect(failed).toEqual({ lastSuccessfulRun: null, ageMinutes: null, stale: false });
  });
});

describe('Feed Banner States (All 4 Required States)', () => {
  it('1. Heartbeat older than 75 min -> delayed message with Retry', () => {
    const state = getFeedBannerState(
      {
        source: 'live',
        isFallback: false,
        snapshot: null,
        stale: true,
        lastSuccessfulRun: isoAgo(92),
        heartbeatAgeMinutes: 92,
      },
      true,
      nowMs
    );
    expect(state).toEqual({
      text: 'Live feed delayed · last checked 92 min ago',
      tone: 'warning',
      showRetry: true,
    });
  });

  it('2. Fresh heartbeat, no key items -> neutral message, no Retry', () => {
    const state = getFeedBannerState(
      {
        source: 'live',
        isFallback: false,
        snapshot: null,
        stale: false,
        lastSuccessfulRun: isoAgo(20),
        heartbeatAgeMinutes: 20,
      },
      false,
      nowMs
    );
    expect(state).toEqual({
      text: 'Feed live · no new key items',
      tone: 'neutral',
      showRetry: false,
    });
  });

  it('3. Fresh heartbeat, with key items -> no banner', () => {
    const state = getFeedBannerState(
      {
        source: 'live',
        isFallback: false,
        snapshot: null,
        stale: false,
        lastSuccessfulRun: isoAgo(20),
        heartbeatAgeMinutes: 20,
      },
      true,
      nowMs
    );
    expect(state).toBeNull();
  });

  it('4. Heartbeat missing -> unknown message with Retry', () => {
    const state = getFeedBannerState(
      {
        source: 'live',
        isFallback: false,
        snapshot: null,
        stale: false,
        lastSuccessfulRun: null,
        heartbeatAgeMinutes: null,
      },
      true,
      nowMs
    );
    expect(state).toEqual({
      text: 'Feed status unknown',
      tone: 'warning',
      showRetry: true,
    });
  });

  it('5. Fresh heartbeat with ordinary items only (no significance >= 3 key items) -> neutral "no new key items" banner', () => {
    const ordinaryItems = [
      { significance: 1 },
      { significance: 2 },
      { significance: undefined },
    ];
    expect(hasKeyItems(ordinaryItems)).toBe(false);
    expect(hasKeyItems([...ordinaryItems, { significance: 3 }])).toBe(true);

    const state = getFeedBannerState(
      {
        source: 'live',
        isFallback: false,
        snapshot: null,
        stale: false,
        lastSuccessfulRun: isoAgo(15),
        heartbeatAgeMinutes: 15,
      },
      hasKeyItems(ordinaryItems),
      nowMs
    );
    expect(state).toEqual({
      text: 'Feed live · no new key items',
      tone: 'neutral',
      showRetry: false,
    });
  });

  it('6. Fresh heartbeat while loading -> suppresses "no new key items" banner, still shows delayed', () => {
    const freshMeta = {
      source: 'live' as const,
      isFallback: false,
      snapshot: null,
      stale: false,
      lastSuccessfulRun: isoAgo(15),
      heartbeatAgeMinutes: 15,
    };
    expect(getFeedBannerState(freshMeta, false, nowMs, true)).toBeNull();
    expect(getFeedBannerState(freshMeta, false, nowMs, false)).toEqual({
      text: 'Feed live · no new key items',
      tone: 'neutral',
      showRetry: false,
    });

    const delayedMeta = {
      ...freshMeta,
      stale: true,
      lastSuccessfulRun: isoAgo(90),
      heartbeatAgeMinutes: 90,
    };
    expect(getFeedBannerState(delayedMeta, false, nowMs, true)).toEqual({
      text: 'Live feed delayed · last checked 90 min ago',
      tone: 'warning',
      showRetry: true,
    });
  });
});

describe('/api/feed Freshness Uses Only Heartbeat', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('reports stale=false when items are 4 hours old or empty as long as heartbeat is fresh', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock.jwt.key');
    vi.stubEnv('SNAPSHOT_TEST_FORCE_OUTAGE', '0');

    const freshHeartbeat = new Date(Date.now() - 15 * 60_000).toISOString();
    const fourHoursAgo = new Date(Date.now() - 240 * 60_000).toISOString();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const u = String(url);
        if (u.includes(encodeURIComponent(INGEST_HEARTBEAT_KEY))) {
          return new Response(
            JSON.stringify([
              { generated_at: freshHeartbeat, payload: { lastSuccessfulRun: freshHeartbeat } },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (u.includes('/rest/v1/articles')) {
          return new Response(
            JSON.stringify([
              {
                id: 'old_art_1',
                title: 'Older Key Event',
                summary: 'Event published 4 hours ago.',
                published_at: fourHoursAgo,
                is_key_event: true,
                significance: 4,
                category: 'military',
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json', 'content-range': '0-0/1' } }
          );
        }
        return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
      })
    );

    const res = makeMockRes();
    await feedHandler({ method: 'GET', query: { range: '24h' }, headers: {} }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.source).toBe('live');
    expect(res.body.stale).toBe(false);
    expect(res.body.lastSuccessfulRun).toBe(freshHeartbeat);
    expect(res.body.heartbeatAgeMinutes).toBeLessThanOrEqual(16);
  });

  it('reports stale=true when heartbeat is older than 75 min even if items are brand new', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'mock.jwt.key');
    vi.stubEnv('SNAPSHOT_TEST_FORCE_OUTAGE', '0');

    const oldHeartbeat = new Date(Date.now() - 95 * 60_000).toISOString();
    const fiveMinAgo = new Date(Date.now() - 5 * 60_000).toISOString();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const u = String(url);
        if (u.includes(encodeURIComponent(INGEST_HEARTBEAT_KEY))) {
          return new Response(
            JSON.stringify([
              { generated_at: oldHeartbeat, payload: { lastSuccessfulRun: oldHeartbeat } },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (u.includes('/rest/v1/articles')) {
          return new Response(
            JSON.stringify([
              {
                id: 'new_art_1',
                title: 'Brand New Key Event',
                summary: 'Event published 5 min ago.',
                published_at: fiveMinAgo,
                is_key_event: true,
                significance: 4,
                category: 'military',
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json', 'content-range': '0-0/1' } }
          );
        }
        return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
      })
    );

    const res = makeMockRes();
    await feedHandler({ method: 'GET', query: { range: '24h' }, headers: {} }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.source).toBe('live');
    expect(res.body.stale).toBe(true);
    expect(res.body.lastSuccessfulRun).toBe(oldHeartbeat);
    expect(res.body.heartbeatAgeMinutes).toBeGreaterThanOrEqual(94);
  });
});
