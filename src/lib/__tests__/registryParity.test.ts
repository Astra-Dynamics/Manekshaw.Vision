import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { VIDEO_CATALOGUE } from '../../data/videoCatalogue';
import { LIVE_METRICS } from '../../data/editorialContent';
import streamsHandler from '../../../api/streams';
import feedHandler from '../../../api/feed';

const readText = (rel: string) => fs.readFileSync(path.resolve(rel), 'utf8');

function createMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: any = null;
  return {
    headers,
    getStatus: () => statusCode,
    getBody: () => body,
    res: {
      setHeader(k: string, v: string) {
        headers[k.toLowerCase()] = String(v);
      },
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(payload: any) {
        body = payload;
        return this;
      },
      end() {
        return this;
      },
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('registry parity, copy guardrails, and API continuity', () => {
  it('matches actual layer, source, and channel registry counts in LIVE_METRICS and public docs', () => {
    const layers = JSON.parse(readText('config/layers.json'));
    const sources = JSON.parse(readText('config/news-sources.json'));
    const sourceList = Array.isArray(sources) ? sources : sources.sources;

    expect(layers.length).toBe(LIVE_METRICS.mapLayers);
    expect(sourceList.length).toBe(LIVE_METRICS.osintSources);
    expect(VIDEO_CATALOGUE.length).toBe(LIVE_METRICS.videoChannels);

    const indexHtml = readText('index.html');
    const readme = readText('README.md');
    expect(indexHtml).toContain(`${LIVE_METRICS.mapLayers} map layers`);
    expect(indexHtml).toContain(`${LIVE_METRICS.osintSources} OSINT sources`);
    expect(readme).toContain(`${LIVE_METRICS.mapLayers} validated map layers`);
    expect(readme).toContain(`${LIVE_METRICS.osintSources} curated OSINT`);
  });

  it('has unique IDs and valid required fields across all video catalogue entries', () => {
    const ids = new Set<string>();
    for (const ch of VIDEO_CATALOGUE) {
      expect(ch.id.length).toBeGreaterThan(0);
      expect(ids.has(ch.id)).toBe(false);
      ids.add(ch.id);
      expect(ch.channelId).toMatch(/^UC/);
      expect(ch.externalUrl).toMatch(/^https?:\/\//);
    }
    expect(ids.size).toBe(78);
  });

  it('keeps stale cadence, retired model names, and defense-cosplay jargon out of public surfaces', () => {
    const files = [
      'src/pages/StatusDiag.tsx',
      'src/data/editorialContent.ts',
      'src/components/LandingPage.tsx',
      'index.html',
      'README.md',
      'scripts/generate-route-html.mjs',
    ];
    for (const f of files) {
      const text = readText(f);
      expect(text, `${f} contains "Every 15 min"`).not.toMatch(/every\s+15\s+min/i);
      expect(text, `${f} contains "Gemini 1.5 Flash"`).not.toMatch(/gemini\s*1\.5\s*flash/i);
      expect(text, `${f} contains "16 layers"`).not.toMatch(/\b16\s+(?:tactical|intel|map)?\s*layers\b/i);
      expect(text, `${f} contains "tactical analyst"`).not.toMatch(/tactical analyst/i);
      expect(text, `${f} contains "command center"`).not.toMatch(/command center/i);
      expect(text, `${f} contains "unlawful kinetic operations"`).not.toMatch(/unlawful kinetic operations/i);
    }
  });

  it('/api/streams serves all 78 configured channels with accurate counts when YOUTUBE_API_KEY is unset', async () => {
    const prevYt = process.env.YOUTUBE_API_KEY;
    const prevForce = process.env.SNAPSHOT_TEST_FORCE_OUTAGE;
    delete process.env.YOUTUBE_API_KEY;
    process.env.SNAPSHOT_TEST_FORCE_OUTAGE = '1';
    try {
      const mock = createMockRes();
      await streamsHandler({ method: 'GET', headers: {} } as any, mock.res as any);
      expect(mock.getStatus()).toBe(200);
      const body = mock.getBody();
      expect(body.totalConfigured).toBe(VIDEO_CATALOGUE.length);
      expect(body.streams.length).toBe(VIDEO_CATALOGUE.length);
      expect(body.monitored).toBe(0);
      expect(body.liveCount).toBe(0);
      expect(body.standbyCount).toBe(0);
      expect(body.resolutionMode).toBe('rss-fallback');
    } finally {
      if (prevYt !== undefined) process.env.YOUTUBE_API_KEY = prevYt;
      if (prevForce !== undefined) process.env.SNAPSHOT_TEST_FORCE_OUTAGE = prevForce;
      else delete process.env.SNAPSHOT_TEST_FORCE_OUTAGE;
    }
  });

  it('/api/feed serves cached snapshot with mode="cached", HTTP 200, and X-ManVis-Degraded=1 when primary DB fails', async () => {
    const prevUrl = process.env.SUPABASE_URL;
    const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'mock.jwt.key';

    const cachedArticles = Array.from({ length: 7 }, (_, i) => ({
      id: `cached-art-${i + 1}`,
      title: `Cached headline ${i + 1}`,
      source: 'Reuters',
      brief: 'Cached brief',
      significance: 3,
      outletCount: 2,
      coordinates: null,
      publishedAt: new Date(Date.now() - (i + 1) * 60000).toISOString(),
    }));

    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes('/rest/v1/feed_snapshots')) {
        return new Response(
          JSON.stringify([
            {
              key: 'feed:7d',
              slot: 'current',
              schema_version: 1,
              generated_at: new Date(Date.now() - 5 * 60000).toISOString(),
              newest_item_at: cachedArticles[0].publishedAt,
              item_count: cachedArticles.length,
              checksum: 'chk-1',
              size_bytes: 1024,
              payload: {
                articles: cachedArticles,
                dispatches: cachedArticles,
                clusters: [],
                hotspots: [],
              },
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('upstream error', { status: 503 });
    });
    vi.stubGlobal('fetch', fetchMock);

    try {
      const mock = createMockRes();
      await feedHandler({ method: 'GET', query: { range: '7d' }, headers: {} } as any, mock.res as any);
      expect(mock.getStatus()).toBe(200);
      expect(mock.headers['x-manvis-degraded']).toBe('1');
      expect(mock.headers['cache-control']).toBe('no-store');
      const body = mock.getBody();
      expect(body.mode).toBe('cached');
      expect(body.articles.length).toBe(7);
      expect(body.articles[0].id).toBe('cached-art-1');
    } finally {
      if (prevUrl !== undefined) process.env.SUPABASE_URL = prevUrl;
      else delete process.env.SUPABASE_URL;
      if (prevKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
      else delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    }
  });
});
