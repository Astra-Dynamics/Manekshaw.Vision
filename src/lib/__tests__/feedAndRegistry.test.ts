import { describe, expect, it } from 'vitest';
import {
  NEWS_SOURCES,
  sourceForUrl,
  validateNewsSources,
} from '../newsSources';
import {
  canonicalizeUrl,
  clusterFeedItems,
  normalizePublishedDate,
  sanitizeSnippet,
  selectPrimaryByTier,
  type ClusterableItem,
} from '../feedUtils';
import {
  ArticleDbPayloadSchema,
  persistIngestRecords,
  mapPibMinistrySource,
  type IngestRecordInput,
  type SupabaseWriteClient,
  type ArticleDbPayload,
} from '../../../scripts/lib/supabaseWrite';
import {
  INTEL_NICHE_IDS,
  resolveItemNiches,
} from '../../config/niches';
import type { IntelNiche } from '../../types';
import {
  canonicalizePibUrl,
  isMostlyLatinTitle,
  parsePibPostedOn,
} from '../../../scripts/ingest-feeds';
import { applyStickyDiscoveryPolicy } from '../../../scripts/discover-feeds';

describe('newsSources registry', () => {
  it('loads all 129 curated sources and validates schema', () => {
    expect(NEWS_SOURCES.length).toBe(129);
    expect(NEWS_SOURCES.some((s) => s.id === 'pib')).toBe(true);
    expect(NEWS_SOURCES.some((s) => s.id === 'jpost')).toBe(true);
  });

  it('rejects duplicate ids and duplicate domains', () => {
    const sample = NEWS_SOURCES.slice(0, 2);
    expect(() =>
      validateNewsSources([sample[0], { ...sample[1], id: sample[0].id }])
    ).toThrow(/Duplicate news source id/);

    expect(() =>
      validateNewsSources([
        sample[0],
        { ...sample[1], domains: [sample[0].domains[0]] },
      ])
    ).toThrow(/Duplicate domain/);
  });

  it('resolves exact and subdomain hostnames ignoring www.', () => {
    expect(sourceForUrl('https://www.aljazeera.com/news/2026/test')?.id).toBe(
      'aljazeera'
    );
    expect(sourceForUrl('https://www.bbc.co.uk/news/world-123')?.id).toBe('bbc');
    expect(sourceForUrl('https://news.bbc.co.uk/2/hi/default.stm')?.id).toBe(
      'bbc'
    );
    expect(
      sourceForUrl('https://pib.gov.in/PressReleasePage.aspx?PRID=12345')?.id
    ).toBe('pib');
    expect(sourceForUrl('https://unknown-example-domain.invalid/x')).toBeUndefined();
  });
});

describe('URL canonicalization & snippet sanitization', () => {
  it('strips tracking parameters and preserves article params', () => {
    const cleaned = canonicalizeUrl(
      'https://pib.gov.in/PressReleasePage.aspx?PRID=2100001&utm_source=x&fbclid=abc&gclid=xyz'
    );
    expect(cleaned).toBe(
      'https://pib.gov.in/PressReleasePage.aspx?PRID=2100001'
    );
  });

  it('rejects non-http(s), Google News, search, and raw media URLs', () => {
    expect(canonicalizeUrl('javascript:alert(1)')).toBeNull();
    expect(
      canonicalizeUrl('https://news.google.com/rss/articles/CBMiTest')
    ).toBeNull();
    expect(
      canonicalizeUrl('https://www.google.com/search?q=defence+news')
    ).toBeNull();
    expect(canonicalizeUrl('https://i.imgur.com/test.jpg')).toBeNull();
  });

  it('sanitizes HTML tags, scripts, entities and enforces 280 char max', () => {
    const raw =
      '<script>alert(1)</script><p>CENTCOM &amp; allies intercepted <b>ballistic</b> missiles &mdash; ' +
      'A'.repeat(300) +
      '</p>';
    const snippet = sanitizeSnippet(raw, 280);
    expect(snippet).not.toContain('<');
    expect(snippet).not.toContain('alert(1)');
    expect(snippet).toContain('CENTCOM & allies intercepted ballistic missiles —');
    expect(snippet.length).toBeLessThanOrEqual(280);
    expect(snippet.endsWith('...')).toBe(true);
  });
});

describe('Date normalization', () => {
  const fixedNow = Date.parse('2026-12-20T00:00:00.000Z');

  it('normalizes valid dates to UTC ISO', () => {
    const res = normalizePublishedDate('Sun, 20 Dec 2026 00:00:00 GMT', fixedNow);
    expect(res.iso).toBe('2026-12-20T00:00:00.000Z');
    expect(res.fromFallback).toBe(false);
    expect(res.rejectedFuture).toBe(false);
  });

  it('falls back to fetch time when missing or invalid', () => {
    const res = normalizePublishedDate('not-a-date', fixedNow);
    expect(res.iso).toBe('2026-12-20T00:00:00.000Z');
    expect(res.fromFallback).toBe(true);
  });

  it('rejects dates more than 1 day in the future', () => {
    const res = normalizePublishedDate('2026-12-25T12:00:00.000Z', fixedNow);
    expect(res.rejectedFuture).toBe(true);
    expect(res.fromFallback).toBe(true);
    expect(res.iso).toBe('2026-12-20T00:00:00.000Z');
  });
});

describe('Dedupe clustering & tier priority', () => {
  it('selects primary item by tier priority: official > wire > specialist > media > analysis > think-tank > state-media', () => {
    const base = {
      canonicalUrl: 'https://example.com/1',
      title: 'Naval exercise begins in Arabian Sea',
      publishedAt: '2026-12-20T01:00:00.000Z',
    };
    const items: ClusterableItem[] = [
      { ...base, id: '1', canonicalUrl: 'https://state.example/1', sourceId: 's1', sourceName: 'State', tier: 'state-media' },
      { ...base, id: '2', canonicalUrl: 'https://media.example/1', sourceId: 's2', sourceName: 'Media', tier: 'media' },
      { ...base, id: '3', canonicalUrl: 'https://official.example/1', sourceId: 's3', sourceName: 'Official', tier: 'official' },
      { ...base, id: '4', canonicalUrl: 'https://wire.example/1', sourceId: 's4', sourceName: 'Wire', tier: 'wire' },
    ];
    expect(selectPrimaryByTier(items).tier).toBe('official');
  });

  it('clusters near-duplicate titles within 48h and attaches alsoReportedBy', () => {
    const items: ClusterableItem[] = [
      {
        id: 'a1',
        canonicalUrl: 'https://reuters.com/world/red-sea-strike',
        title: 'Coalition naval forces intercept anti-ship ballistic missiles in Red Sea',
        publishedAt: '2026-12-20T01:00:00.000Z',
        sourceId: 'reuters',
        sourceName: 'Reuters',
        tier: 'wire',
      },
      {
        id: 'a2',
        canonicalUrl: 'https://bbc.com/news/red-sea-strike',
        title: 'Coalition naval forces intercept anti-ship ballistic missiles over Red Sea',
        publishedAt: '2026-12-20T02:00:00.000Z',
        sourceId: 'bbc',
        sourceName: 'BBC News',
        tier: 'media',
      },
      {
        id: 'a3',
        canonicalUrl: 'https://pib.gov.in/PressReleasePage.aspx?PRID=999',
        title: 'Coalition naval forces intercept anti-ship ballistic missiles in Red Sea',
        publishedAt: '2026-12-20T03:00:00.000Z',
        sourceId: 'pib',
        sourceName: 'PIB',
        tier: 'official',
      },
    ];

    const clustered = clusterFeedItems(items, 0.8);
    expect(clustered.length).toBe(1);
    expect(clustered[0].sourceId).toBe('pib');
    expect(clustered[0].alsoReportedBy.map((s) => s.sourceId).sort()).toEqual([
      'bbc',
      'reuters',
    ]);
  });
});

describe('PIB canonicalization, English filter & DB write path', () => {
  it('canonicalizes PressReleaseIframePage to PressReleasePage and parses Posted On IST', () => {
    expect(
      canonicalizePibUrl('https://pib.gov.in/PressReleaseIframePage.aspx?PRID=2351974')
    ).toBe('https://pib.gov.in/PressReleasePage.aspx?PRID=2351974');

    const iso = parsePibPostedOn('Posted On: 19 DEC 2026 8:51PM by PIB Delhi');
    expect(iso).toBe('2026-12-19T15:21:00.000Z');
  });

  it('drops mostly non-Latin titles when English filter is active', () => {
    expect(isMostlyLatinTitle('Raksha Rajya Mantri inaugurates job fair')).toBe(true);
    expect(isMostlyLatinTitle('वैज्ञानिक प्रगति और नैतिक उत्तरदायित्व')).toBe(false);
  });

  it('maps PIB Defence releases to mod-in with viaPib=true', () => {
    const mapped = mapPibMinistrySource('Ministry of Defence', 'Ex-Servicemen Job Fair');
    expect(mapped.sourceId).toBe('mod-in');
    expect(mapped.viaPib).toBe(true);
  });

  it('persists new inserts, preserves published_at on re-ingest, updates clusters, and prunes old rows', async () => {
    const store = new Map<string, ArticleDbPayload>();
    store.set('old-1', {
      id: 'old-1',
      title: 'Old item',
      summary: 'Old summary',
      source: 'BBC News',
      source_name: 'BBC News',
      source_domain: 'bbc.com',
      source_id: 'bbc',
      tier: 'media',
      topics: ['geopolitics'],
      state_affiliated: false,
      via_pib: false,
      also_reported_by: [],
      link: 'https://bbc.com/old',
      published_at: '2026-11-01T00:00:00.000Z',
      first_seen_at: '2026-11-01T00:00:00.000Z',
      category: 'geopolitical',
      severity: 'low',
      coordinates: [0, 0],
      region: 'UK',
      country_code: 'UK',
      niches: ['geopolitics'],
      confidence: 'CONFIRMED',
      origin_type: 'press',
    });

    const mockClient: SupabaseWriteClient = {
      async fetchExistingIds(ids) {
        const map = new Map<string, { published_at: string; first_seen_at?: string }>();
        for (const id of ids) {
          const row = store.get(id);
          if (row) map.set(id, { published_at: row.published_at, first_seen_at: row.first_seen_at });
        }
        return map;
      },
      async upsertBatch(rows) {
        for (const row of rows) {
          store.set(row.id, row);
        }
      },
      async pruneOlderThan(cutoffIso) {
        let deleted = 0;
        for (const [id, row] of store.entries()) {
          if (row.published_at < cutoffIso) {
            store.delete(id);
            deleted++;
          }
        }
        return deleted;
      },
    };

    const record: IngestRecordInput = {
      id: 'pib-2351974',
      canonicalUrl: 'https://pib.gov.in/PressReleasePage.aspx?PRID=2351974',
      title: 'Raksha Rajya Mantri inaugurates job fair',
      summary: 'Official defence release',
      publishedAt: '2026-12-20T03:00:00.000Z',
      sourceId: 'mod-in',
      sourceName: 'Ministry of Defence (India)',
      tier: 'official',
      region: 'IN',
      topics: ['defence'],
      stateAffiliated: true,
      viaPib: true,
      alsoReportedBy: [],
      category: 'military',
      severity: 'low',
      coordinates: [77.2, 28.6],
      countryCode: 'IN',
      niches: ['geopolitics', 'india_news'],
    };

    // 1. First insert
    const firstStats = await persistIngestRecords([record], mockClient, {
      nowIso: '2026-12-20T03:00:00.000Z',
      retentionDays: 14,
    });
    expect(firstStats).toEqual({ inserted: 1, updated: 0, skipped: 0, deleted: 1 });
    expect(store.get('pib-2351974')?.published_at).toBe('2026-12-20T03:00:00.000Z');
    expect(store.has('old-1')).toBe(false);

    // 2. Re-ingest 2 hours later with new fetch-time publishedAt + cluster update:
    //    published_at MUST remain 2026-12-20T03:00:00.000Z while also_reported_by updates
    const updatedRecord: IngestRecordInput = {
      ...record,
      publishedAt: '2026-12-20T05:00:00.000Z',
      alsoReportedBy: [
        { sourceId: 'the-hindu', sourceName: 'The Hindu', tier: 'media', link: 'https://thehindu.com/1' },
      ],
    };
    const secondStats = await persistIngestRecords([updatedRecord], mockClient, {
      nowIso: '2026-12-20T05:00:00.000Z',
      retentionDays: 14,
    });
    expect(secondStats).toEqual({ inserted: 0, updated: 1, skipped: 0, deleted: 0 });
    expect(store.get('pib-2351974')?.published_at).toBe('2026-12-20T03:00:00.000Z');
    expect(store.get('pib-2351974')?.also_reported_by.length).toBe(1);
  });

  it('chunks 1,500 items into <=100 existence queries and <=500 upsert batches without overwriting published_at', async () => {
    const existenceChunkSizes: number[] = [];
    const upsertBatchSizes: number[] = [];
    const existingStore = new Map<string, ArticleDbPayload>();

    // Pre-seed 100 existing items so we verify both insert and update paths
    for (let i = 0; i < 100; i++) {
      existingStore.set(`item-${i}`, {
        id: `item-${i}`,
        title: `Existing title ${i}`,
        summary: 'Existing summary',
        source: 'BBC News',
        source_name: 'BBC News',
        source_domain: 'bbc.com',
        source_id: 'bbc',
        tier: 'media',
        topics: ['geopolitics'],
        state_affiliated: false,
        via_pib: false,
        also_reported_by: [],
        link: `https://bbc.com/news/${i}`,
        published_at: '2026-12-18T00:00:00.000Z',
        first_seen_at: '2026-12-18T00:00:00.000Z',
        category: 'geopolitical',
        severity: 'low',
        coordinates: [1, 1],
        region: 'middle-east',
        country_code: 'UK',
        niches: ['geopolitics'],
        confidence: 'CONFIRMED',
        origin_type: 'press',
        merged_into: i === 0 ? 'lead-article' : null,
      });
    }

    const mockClient: SupabaseWriteClient = {
      async fetchExistingIds(ids) {
        existenceChunkSizes.push(ids.length);
        const map = new Map<string, { published_at: string; first_seen_at?: string }>();
        for (const id of ids) {
          const row = existingStore.get(id);
          if (row) map.set(id, { published_at: row.published_at, first_seen_at: row.first_seen_at });
        }
        return map;
      },
      async upsertBatch(rows) {
        upsertBatchSizes.push(rows.length);
        // PostgREST merge-duplicates: only the columns present in the payload are updated.
        for (const row of rows) existingStore.set(row.id, { ...(existingStore.get(row.id) as ArticleDbPayload), ...row });
      },
      async pruneOlderThan() {
        return 0;
      },
    };

    const records: IngestRecordInput[] = Array.from({ length: 1500 }, (_, i) => ({
      id: `item-${i}`,
      canonicalUrl: `https://bbc.com/news/${i}`,
      title: `Dispatch headline ${i}`,
      summary: `Summary ${i}`,
      publishedAt: '2026-12-20T09:00:00.000Z',
      sourceId: 'bbc',
      sourceName: 'BBC News',
      tier: 'media',
      region: 'UK',
      topics: ['geopolitics'],
      stateAffiliated: false,
      viaPib: false,
      alsoReportedBy:
        i < 100
          ? [{ sourceId: 'dw', sourceName: 'DW', tier: 'media', link: `https://dw.com/${i}` }]
          : [],
      category: 'geopolitical',
      severity: 'low',
      coordinates: [0, 0],
      countryCode: 'UK',
      niches: ['geopolitics'],
    }));

    const stats = await persistIngestRecords(records, mockClient, {
      nowIso: '2026-12-20T09:00:00.000Z',
    });

    expect(stats).toEqual({ inserted: 1400, updated: 100, skipped: 0, deleted: 0 });
    expect(existenceChunkSizes.length).toBe(15);
    expect(Math.max(...existenceChunkSizes)).toBeLessThanOrEqual(100);
    // 1,400 new rows in 3 batches + 1 batch of 100 updates (sent separately so judged columns are preserved)
    expect(upsertBatchSizes.length).toBe(4);
    expect(Math.max(...upsertBatchSizes)).toBeLessThanOrEqual(500);
    // Re-ingest must not clobber judged geo/severity/category set after the first insert
    expect(existingStore.get('item-0')?.coordinates).toEqual([1, 1]);
    expect(existingStore.get('item-0')?.region).toBe('middle-east');
    // ...and a cluster merge made after the first insert survives re-ingest
    expect(existingStore.get('item-0')?.merged_into).toBe('lead-article');
    // ...while brand-new rows get the full ingest payload
    expect(existingStore.get('item-1200')?.coordinates).toEqual([0, 0]);
    expect(existingStore.get('item-0')?.published_at).toBe('2026-12-18T00:00:00.000Z');
    expect(existingStore.get('item-0')?.first_seen_at).toBe('2026-12-18T00:00:00.000Z');
    expect(existingStore.get('item-0')?.also_reported_by.length).toBe(1);
  });
});

describe('Clustering entity guard & sticky discovery policy', () => {
  it('merges paraphrased duplicates with >=2 shared entities/numbers and rejects distinct stories', () => {
    const items: ClusterableItem[] = [
      {
        id: 'p1',
        canonicalUrl: 'https://defense.gov/1',
        title: 'US Navy shoots down Houthi drones in Red Sea',
        publishedAt: '2026-12-20T01:00:00.000Z',
        sourceId: 'us-dod',
        sourceName: 'US DoD',
        tier: 'official',
      },
      {
        id: 'p2',
        canonicalUrl: 'https://bbc.com/red-sea-1',
        title: 'Navy shoots down Houthi attack drones in Red Sea',
        publishedAt: '2026-12-20T02:00:00.000Z',
        sourceId: 'bbc',
        sourceName: 'BBC News',
        tier: 'media',
      },
      {
        id: 'n1',
        canonicalUrl: 'https://thehindu.com/ladakh',
        title: 'Indian Army conducts winter artillery drills in Ladakh',
        publishedAt: '2026-12-20T03:00:00.000Z',
        sourceId: 'the-hindu',
        sourceName: 'The Hindu',
        tier: 'media',
      },
      {
        id: 'n2',
        canonicalUrl: 'https://indianexpress.com/arabian-sea',
        title: 'Indian Navy conducts naval maritime drills in Arabian Sea',
        publishedAt: '2026-12-20T04:00:00.000Z',
        sourceId: 'indian-express',
        sourceName: 'Indian Express',
        tier: 'media',
      },
    ];

    const clustered = clusterFeedItems(items);
    expect(clustered.length).toBe(3);
    const redSeaCluster = clustered.find((c) => c.id === 'p1');
    expect(redSeaCluster?.alsoReportedBy.map((a) => a.sourceId)).toEqual(['bbc']);
  });

  it('keeps previously-ok feedUrl for up to 2 consecutive failures and downgrades on 3rd failure', () => {
    const prevOk = {
      sourceId: 'bbc',
      feedUrl: 'https://feeds.bbci.co.uk/news/world/rss.xml',
      status: 'ok' as const,
      httpStatus: 200,
      reason: 'ok' as const,
      adapter: 'rss' as const,
      consecutiveFailures: 0,
      lastOkAt: '2026-12-19T00:00:00.000Z',
      lastChecked: '2026-12-19T00:00:00.000Z',
      lastError: null,
    };
    const failProbe = {
      feedUrl: null,
      status: 'no-feed' as const,
      httpStatus: 503,
      reason: 'error' as const,
      error: 'HTTP 503',
    };

    const fail1 = applyStickyDiscoveryPolicy('bbc', failProbe, prevOk, '2026-12-20T01:00:00.000Z');
    expect(fail1.status).toBe('ok');
    expect(fail1.feedUrl).toBe(prevOk.feedUrl);
    expect(fail1.consecutiveFailures).toBe(1);

    const fail2 = applyStickyDiscoveryPolicy('bbc', failProbe, fail1, '2026-12-20T02:00:00.000Z');
    expect(fail2.status).toBe('ok');
    expect(fail2.consecutiveFailures).toBe(2);

    const fail3 = applyStickyDiscoveryPolicy('bbc', failProbe, fail2, '2026-12-20T03:00:00.000Z');
    expect(fail3.status).toBe('no-feed');
    expect(fail3.feedUrl).toBeNull();
    expect(fail3.consecutiveFailures).toBe(3);
  });
});

describe('Niche ID alignment & schema guard', () => {
  it('normalizes legacy niche aliases and falls back on unknown niches', () => {
    const legacy = resolveItemNiches({
      id: 'n1',
      title: 'Border briefing',
      summary: 'Update',
      source: 'PIB',
      timeAgo: '1m ago',
      category: 'geopolitical',
      severity: 'medium',
      niches: ['indian_news', 'critical_cases', 'tech_more'] as unknown as IntelNiche[],
    });
    expect(legacy).toEqual(['india_news', 'india_critical', 'tech']);

    const unknownOnly = resolveItemNiches({
      id: 'n2',
      title: 'Earthquake alert',
      summary: 'Seismic wave detected',
      source: 'USGS',
      timeAgo: '1m ago',
      category: 'natural',
      severity: 'high',
      niches: ['completely_invalid_niche'] as unknown as IntelNiche[],
    });
    expect(unknownOnly).toContain('emergencies');
    expect(unknownOnly.every((n) => (INTEL_NICHE_IDS as readonly string[]).includes(n))).toBe(true);
  });

  it('rejects non-canonical niche IDs in ArticleDbPayloadSchema', () => {
    const basePayload = {
      id: 'art_1',
      title: 'Sample headline',
      summary: 'Sample summary',
      source: 'The Hindu',
      source_name: 'The Hindu',
      source_domain: 'thehindu.com',
      source_id: 'the-hindu',
      tier: 'media',
      topics: ['geopolitics'],
      state_affiliated: false,
      via_pib: false,
      also_reported_by: [],
      link: 'https://www.thehindu.com/news/national/sample',
      published_at: '2026-12-21T00:00:00.000Z',
      first_seen_at: '2026-12-21T00:00:00.000Z',
      category: 'geopolitical',
      severity: 'medium',
      coordinates: [77.2, 28.6] as [number, number],
      region: 'IN',
      country_code: 'IN',
      confidence: 'CONFIRMED',
      origin_type: 'press',
    };

    expect(
      ArticleDbPayloadSchema.safeParse({ ...basePayload, niches: ['india_news', 'india_critical'] }).success
    ).toBe(true);
    expect(
      ArticleDbPayloadSchema.safeParse({ ...basePayload, niches: ['indian_news'] }).success
    ).toBe(false);
  });
});
