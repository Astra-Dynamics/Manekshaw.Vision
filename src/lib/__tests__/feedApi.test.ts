import { afterEach, describe, expect, it, vi } from 'vitest';
import handler, { selectDigest as apiDigest, DIGEST_DEPTH_PER_DAY, DIGEST_TOTAL_CAP, eventScore, severityFromSignificance as apiSev, categoryFromEventType as apiCat, cleanExcerpt } from '../../../api/feed';
import { selectDigest, DIGEST_DEPTH_PER_DAY as SRC_DEPTH, DIGEST_TOTAL_CAP as SRC_CAP, eventScore as srcScore } from '../keyEvents';
import { severityFromSignificance, categoryFromEventType } from '../../../scripts/lib/keyEventWrite';

const now = Date.now();
const iso = (h: number) => new Date(now - h * 3600000).toISOString();

describe('API copies stay in sync with the shared modules', () => {
  it('has identical digest settings and scoring', () => {
    expect(DIGEST_DEPTH_PER_DAY).toEqual(SRC_DEPTH);
    expect(DIGEST_TOTAL_CAP).toEqual(SRC_CAP);
    for (const tier of ['official', 'wire', 'media', undefined]) {
      expect(eventScore({ significance: 4, outletCount: 3, tier })).toBe(srcScore({ significance: 4, outletCount: 3, tier }));
    }
  });
  it('selects exactly the same events, ranks and scores on random input (incl. timezone)', () => {
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
    const events = Array.from({ length: 400 }, (_, i) => ({
      id: `e${i}`, significance: 1 + Math.floor(rnd() * 5), outletCount: 1 + Math.floor(rnd() * 6),
      tier: pick(['wire', 'media', 'official', 'specialist']), region: pick(['india', 'europe', 'middle-east', 'americas', 'africa', 'indo-pacific', 'global']),
      category: pick(['military', 'geopolitical', 'cyber', 'economic', 'natural']), niches: [pick(['geopolitics', 'tech', 'emergencies', 'india_news'])],
      publishedAt: iso(rnd() * 24 * 28),
    }));
    for (const range of ['6h', '24h', '7d', '30d']) {
      for (const tz of [0, 330, -300]) {
        const a = apiDigest(events, range, tz).map((e) => [e.id, e.rankInDay, e.score]);
        const b = selectDigest(events, range, tz).map((e) => [e.id, e.rankInDay, e.score]);
        expect(a).toEqual(b);
      }
    }
  });
  it('judged-field helpers match the pipeline', () => {
    for (const s of [1, 2, 3, 4, 5]) expect(apiSev(s)).toBe(severityFromSignificance(s));
    for (const t of ['strike', 'clash', 'deployment', 'diplomacy', 'sanctions', 'cyber', 'disaster', 'incident', 'other', undefined]) {
      expect(apiCat(t as string | undefined, 'economic')).toBe(categoryFromEventType(t as string | undefined, 'economic'));
    }
  });
});

describe('cleanExcerpt (the dossier briefing)', () => {
  it('returns the excerpt when it adds information', () => {
    const out = cleanExcerpt('<p>Rescue teams worked through the night at the Chinakuri colliery. Officials said the toll could rise as more bodies are recovered from the flooded shaft.</p>', 'Death toll rises at Chinakuri mine');
    expect(out).toMatch(/^Rescue teams worked/);
    expect(out).not.toMatch(/<p>/);
  });
  it('returns nothing when it just repeats the headline, is tiny, or is empty', () => {
    expect(cleanExcerpt('Rahul Gandhi welcome to visit Asansol, but not explosion-hit Chinakuri as rescue ops on: Suvendu Adhikari', 'Rahul Gandhi welcome to visit Asansol, but not explosion-hit Chinakuri as rescue ops on: Suvendu Adhikari')).toBe('');
    expect(cleanExcerpt('Short.', 'Anything')).toBe('');
    expect(cleanExcerpt(null, 'x')).toBe('');
  });
  it('ends at the last full sentence when the excerpt was cut off', () => {
    const out = cleanExcerpt('The strike hit a power plant near the city centre. Authorities said repair crews were already at the site and that power would be restored in sever…', 'Strike hits Kharkiv');
    expect(out.endsWith('.')).toBe(true);
    expect(out).not.toMatch(/sever/);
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
    expect(a.brief).toMatch(/^Brief for a/);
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

  it('returns a ranked, newest-first pool within the window cap, with score and rankInDay', async () => {
    const rows = Array.from({ length: 80 }, (_, i) => row(`x${i}`, {
      title: `Distinct event number ${i} unique${i} word${i * 7}`, link: `https://www.aljazeera.com/news/x${i}`,
      published_at: iso(0.1 + i * 0.05), significance: 3 + (i % 3),
    }));
    mockSupabase(rows);
    const { body } = await run({ range: '6h' });
    expect(body.articles.length).toBeLessThanOrEqual(30);
    expect(body.articles[0]).toHaveProperty('rankInDay');
    expect(body.articles[0]).toHaveProperty('score');
    const times = body.articles.map((a: any) => Date.parse(a.publishedAt));
    expect([...times].sort((x, y) => y - x)).toEqual(times);
  });

  it('briefing is the article excerpt when informative, else the brief; severity and category come from the judgement', async () => {
    mockSupabase([
      row('p', { title: 'Mine blast: labour contractor surrenders', summary: 'A labour contractor surrendered to police on Tuesday in connection with the explosion at a coal mine that killed 42 workers.', brief: 'Contractor surrenders over Asansol mine blast that killed 42', event_type: 'disaster', significance: 3, severity: 'critical', category: 'military' }),
      row('q', { title: 'Russian glide bombs hit central Zaporizhzhia residential blocks', summary: 'Russian glide bombs hit central Zaporizhzhia residential blocks', brief: 'Russia hits Zaporizhzhia homes with glide bombs, officials say', event_type: 'strike', significance: 4 }),
    ]);
    const { body } = await run({ range: '24h' });
    const p = body.articles.find((a: any) => a.id === 'p');
    const q = body.articles.find((a: any) => a.id === 'q');
    expect(p.summary).toMatch(/^A labour contractor surrendered/);
    expect(p.brief).toMatch(/^Contractor surrenders/);
    expect(p.severity).toBe('medium');   // significance 3, not the stored keyword "critical"
    expect(p.category).toBe('natural');  // disaster, not the stored "military"
    expect(q.summary).toBe(q.brief);     // excerpt only repeated the headline
    expect(q.severity).toBe('high');
    expect(q.category).toBe('military');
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
