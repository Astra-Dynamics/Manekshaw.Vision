import { afterEach, describe, expect, it, vi } from 'vitest';
import handler, { selectKeyEventsInline, WINDOW_CAPS, eventScore } from '../../../api/feed';
import { selectKeyEvents, WINDOW_CAPS as SRC_CAPS, eventScore as srcScore } from '../keyEvents';

const now = Date.now();
const iso = (h: number) => new Date(now - h * 3600000).toISOString();

describe('API selector stays in sync with src/lib/keyEvents.ts', () => {
  it('has identical caps and scoring', () => {
    expect(WINDOW_CAPS).toEqual(SRC_CAPS);
    for (const tier of ['official', 'wire', 'media', undefined]) {
      expect(eventScore({ significance: 4, outletCount: 3, tier })).toBe(srcScore({ significance: 4, outletCount: 3, tier }));
    }
  });
  it('picks the same events on random input', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const events = Array.from({ length: 300 }, (_, i) => ({
      id: `e${i}`,
      significance: 1 + Math.floor(rnd() * 5),
      outletCount: 1 + Math.floor(rnd() * 6),
      tier: ['wire', 'media', 'official', 'specialist'][Math.floor(rnd() * 4)],
      publishedAt: iso(rnd() * 24 * 28),
    }));
    for (const range of ['6h', '24h', '7d', '30d']) {
      const a = selectKeyEventsInline(events, range).map((e) => e.id);
      const b = selectKeyEvents(events, range).map((e) => e.id);
      expect(a).toEqual(b);
    }
  });
});

function mockSupabase(articles: any[], hotspots: any[] = []) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const u = String(url);
    if (u.includes('/articles?')) {
      expect(u).toContain('is_key_event=eq.true');
      return new Response(JSON.stringify(articles), { status: 200 });
    }
    if (u.includes('/hotspot_scores')) return new Response(JSON.stringify(hotspots), { status: 200 });
    return new Response('[]', { status: 200 });
  }));
}

function run(query: Record<string, string>) {
  return new Promise<any>((resolve) => {
    const res: any = {
      headers: {} as Record<string, string>,
      setHeader(k: string, v: string) { this.headers[k] = v; return this; },
      status(code: number) { this.code = code; return this; },
      json(body: any) { resolve({ code: this.code, body }); return this; },
      end() { resolve({ code: this.code, body: null }); return this; },
    };
    handler({ method: 'GET', headers: {}, query } as any, res);
  });
}

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id, title: `Headline ${id}`, summary: 'Long RSS excerpt that should not be what the feed leads with.',
  brief: `Brief for ${id} describing a concrete development`, significance: 4, place: 'Zaporizhzhia, Ukraine',
  event_type: 'strike', source_name: 'Al Jazeera', link: `https://www.aljazeera.com/news/${id}`,
  published_at: iso(2), tier: 'media', category: 'military', severity: 'high', coordinates: [35.1, 47.8],
  country_code: 'UA', region: 'europe', also_reported_by: [{ sourceId: 'bbc', sourceName: 'BBC', tier: 'media', link: 'https://bbc.com/x' }],
  ...over,
});

describe('/api/feed key-event output', () => {
  afterEach(() => vi.unstubAllGlobals());
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';

  it('returns briefs, outlet counts, and null geo as no coordinates (never the Bihar default)', async () => {
    mockSupabase([
      row('a', { title: 'Russian glide bombs hit central Zaporizhzhia residential blocks' }),
      row('b', { title: 'Indian navy escorts tanker through Gulf of Aden after piracy alert', link: 'https://www.aljazeera.com/news/b', coordinates: null, country_code: null, place: null, also_reported_by: [] }),
    ]);
    const { body } = await run({ range: '24h' });
    expect(body.dataSource).toBe('supabase');
    const a = body.articles.find((x: any) => x.id === 'a');
    const b = body.articles.find((x: any) => x.id === 'b');
    expect(a.summary).toMatch(/^Brief for a/);
    expect(a.outletCount).toBe(2);
    expect(b.coordinates).toBeUndefined();
    expect(b.countryCode).toBeUndefined();
    expect(JSON.stringify(body.articles)).not.toContain('86.35');
  });

  it('an empty window is an empty answer, not demo data', async () => {
    mockSupabase([]);
    const { body } = await run({ range: '6h' });
    expect(body.dataSource).toBe('supabase');
    expect(body.isFallback).toBe(false);
    expect(body.articles).toEqual([]);
  });

  it('caps the 6h window at 15 and returns newest first', async () => {
    const rows = Array.from({ length: 40 }, (_, i) => row(`x${i}`, {
      title: `Distinct event number ${i} unique${i} word${i * 7}`, link: `https://www.aljazeera.com/news/x${i}`,
      published_at: iso(0.1 + i * 0.1), significance: 3 + (i % 3),
    }));
    mockSupabase(rows);
    const { body } = await run({ range: '6h' });
    expect(body.articles.length).toBeLessThanOrEqual(15);
    const times = body.articles.map((a: any) => Date.parse(a.publishedAt));
    expect([...times].sort((x, y) => y - x)).toEqual(times);
  });

  it('serves every scored hotspot, with scores from the database', async () => {
    mockSupabase([], [
      { id: 'taiwan_strait', name: 'Taiwan Strait', escalation_score: 37, escalation_trend: 'de-escalating', escalation_delta: '▼ -6', coordinates: [119.5, 24.2], updated_at: iso(0.1) },
      { id: 'korean_dmz', name: 'Korean DMZ', escalation_score: 20, escalation_trend: 'stable', escalation_delta: '— 0', coordinates: [127, 38], updated_at: iso(0.1) },
    ]);
    const { body } = await run({ range: '24h' });
    expect(body.hotspots.map((h: any) => h.id).sort()).toEqual(['korean_dmz', 'taiwan_strait']);
    expect(body.hotspots.find((h: any) => h.id === 'taiwan_strait').escalationScore).toBe(37);
  });
});
