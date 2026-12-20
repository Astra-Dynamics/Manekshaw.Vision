import { describe, expect, it } from 'vitest';
import {
  areSameSourceNearDuplicates,
  clusterFeedItems,
  computeItemIdentity,
  computeSnippetSimHash,
  extractArticleId,
  normalizeTitleForDedupe,
  simhashHammingDistance,
  titlesDifferInNumbersOrEntities,
} from '../feedUtils';
import { persistIngestRecords, type IngestRecordInput, type SupabaseWriteClient } from '../../../scripts/lib/supabaseWrite';
import { dedupeFeedPage } from '../../../api/feed';
import { planBackfillDedupe, type BackfillArticleRow } from '../../../scripts/backfill-dedupe';

describe('Task 1: Stable Item Identity & Title Normalization', () => {
  it('extracts per-source article IDs across all 15+ configured patterns on real URLs', () => {
    const cases: Array<[string, string, string | null]> = [
      ['ndtv', 'https://www.ndtv.com/india-news/tamil-nadu-shocker-12488571', '12488571'],
      ['hindustan-times', 'https://www.hindustantimes.com/india-news/woman-gang-raped-101797738693911.html', '101797738693911'],
      ['toi', 'https://timesofindia.indiatimes.com/india/bjp-questions-vijay/articleshow/136888473.cms', '136888473'],
      ['economic-times', 'https://economictimes.indiatimes.com/industry/air-india/articleshow/136879894.cms', '136879894'],
      ['indian-express', 'https://indianexpress.com/article/india/retired-police-officer-11012886/', '11012886'],
      ['the-hindu', 'https://www.thehindu.com/news/international/cuban-president/article71837338.ece', '71837338'],
      ['mint', 'https://www.livemint.com/economy/rbi-keeps-repo-rate-11797740000123.html', '11797740000123'],
      ['business-standard', 'https://www.business-standard.com/finance/news/bom-loan-126122000412_1.html', '126122000412'],
      ['india-today', 'https://www.indiatoday.in/india/story/bsf-rejects-claim-2894561-2026-12-20', '2894561'],
      ['deccan-herald', 'https://www.deccanherald.com/world/netanyahu-supporters-3984512', '3984512'],
      ['livelaw', 'https://www.livelaw.in/high-court/madras-high-court/digest-563290', '563290'],
      ['bar-and-bench', 'https://www.barandbench.com/news/delhi-high-court-mutual-divorce', null],
      ['scroll', 'https://scroll.in/latest/1097865/umar-khalid-gets-four-day-interim-bail', '1097865'],
      ['the-print', 'https://theprint.in/india/army-divers-join-asansol-coal-mine/2891234/', '2891234'],
      ['pib', 'https://pib.gov.in/PressReleasePage.aspx?PRID=2351974', '2351974'],
      ['bbc', 'https://www.bbc.co.uk/news/articles/cm8686eyen6vo', 'cm8686eyen6vo'],
      ['scmp', 'https://www.scmp.com/news/world/europe/article/3378730/serbia-blast', '3378730'],
      ['arab-news', 'https://www.arabnews.com/middle-east/jordan-executes-three-men-3017114', '3017114'],
      ['dw', 'https://www.dw.com/en/melania-trump-epstein/a-80267201', '80267201'],
      ['usgs', 'https://earthquake.usgs.gov/earthquakes/eventpage/us7000u7db', 'us7000u7db'],
    ];
    for (const [sourceId, url, expected] of cases) {
      expect(extractArticleId(sourceId, url), `sourceId=${sourceId}`).toBe(expected);
    }
  });

  it('produces identical identityKey when slug changes on same article ID or stable guid', () => {
    const id1 = computeItemIdentity({
      sourceId: 'ndtv',
      canonicalUrl: 'https://www.ndtv.com/india-news/old-slug-12488571',
      title: 'Old headline',
    });
    const id2 = computeItemIdentity({
      sourceId: 'ndtv',
      canonicalUrl: 'https://www.ndtv.com/india-news/new-updated-slug-12488571',
      title: 'LIVE: New updated headline | NDTV',
    });
    expect(id1.identityKey).toBe('id:ndtv:12488571');
    expect(id2.identityKey).toBe('id:ndtv:12488571');
    expect(id1.id).toBe(id2.id);

    // Unstable guid equal to title is ignored
    const unstable = computeItemIdentity({
      sourceId: 'bar-and-bench',
      canonicalUrl: 'https://www.barandbench.com/news/story-a',
      guid: 'Supreme Court Hearing Today',
      title: 'Supreme Court Hearing Today',
    });
    expect(unstable.stableGuid).toBeNull();
    expect(unstable.identityKey).toBe('url:https://www.barandbench.com/news/story-a');
  });

  it('normalizes titles by stripping prefixes, site suffixes, bracketed tags, and curly quotes/dashes', () => {
    const raw = '  LIVE UPDATES: Watch: “Border Talks” Resume — [Exclusive]  | The Hindu  ';
    expect(normalizeTitleForDedupe(raw)).toBe('"Border Talks" Resume -');
    expect(normalizeTitleForDedupe('Explained: Why inflation eased - Reuters')).toBe('Why inflation eased');
  });
});

describe('Task 1 & 2: Update-in-place, Title History (max 5) & Same-Source Collapse', () => {
  it('updates existing row in-place preserving published_at & first_seen_at and caps title_history at 5', async () => {
    const store = new Map<string, any>();
    const client: SupabaseWriteClient = {
      async fetchExistingIds(ids) {
        const out = new Map();
        for (const id of ids) if (store.has(id)) out.set(id, store.get(id));
        return out;
      },
      async fetchExistingByIdentityKeys(keys) {
        const out = new Map();
        for (const row of store.values()) {
          if (row.identity_key && keys.includes(row.identity_key)) out.set(row.identity_key, row);
        }
        return out;
      },
      async upsertBatch(rows) {
        for (const r of rows) store.set(r.id, r);
      },
      async pruneOlderThan() {
        return 0;
      },
    };

    const base: IngestRecordInput = {
      id: 'id-1',
      identityKey: 'id:ndtv:999',
      canonicalUrl: 'https://www.ndtv.com/india-news/story-999',
      title: 'Initial Title 0',
      summary: 'Detailed summary of the developing event in New Delhi with enough characters to test.',
      sourceId: 'ndtv',
      sourceName: 'NDTV',
      tier: 'media',
      topics: ['geopolitics'],
      niches: ['geopolitics'],
      stateAffiliated: false,
      viaPib: false,
      alsoReportedBy: [],
      publishedAt: '2026-12-20T01:00:00.000Z',
      category: 'geopolitical',
      severity: 'medium',
      coordinates: [77.2, 28.6],
      region: 'IN',
      countryCode: 'IN',
    };

    await persistIngestRecords([base], client, { nowIso: '2026-12-20T01:05:00.000Z' });
    expect(store.size).toBe(1);

    for (let i = 1; i <= 7; i++) {
      await persistIngestRecords(
        [{ ...base, title: `Updated Title ${i}`, publishedAt: `2026-12-20T0${i}:00:00.000Z` }],
        client,
        { nowIso: `2026-12-20T0${i}:05:00.000Z` }
      );
    }

    expect(store.size).toBe(1);
    const saved = store.get('id-1');
    expect(saved.published_at).toBe('2026-12-20T01:00:00.000Z');
    expect(saved.first_seen_at).toBe('2026-12-20T01:05:00.000Z');
    expect(saved.title).toBe('Updated Title 7');
    expect(saved.title_history).toHaveLength(5);
    expect(saved.title_history.map((h: any) => h.title)).toEqual([
      'Updated Title 6',
      'Updated Title 5',
      'Updated Title 4',
      'Updated Title 3',
      'Updated Title 2',
    ]);
  });

  it('respects numbers and named entities exception in same-source near-duplicate collapse', () => {
    expect(
      titlesDifferInNumbersOrEntities(
        'M 4.7 - Southwest Indian Ridge',
        'M 4.9 - Southwest Indian Ridge'
      )
    ).toBe(true);
    expect(
      titlesDifferInNumbersOrEntities(
        'LiveLaw Madras High Court Monthly Digest: November 2026',
        'LiveLaw Gujarat High Court Monthly Digest: November 2026'
      )
    ).toBe(true);

    expect(
      areSameSourceNearDuplicates(
        {
          title: 'M 4.7 - Southwest Indian Ridge',
          publishedAt: '2026-12-20T04:30:00.000Z',
        },
        {
          title: 'M 4.9 - Southwest Indian Ridge',
          publishedAt: '2026-12-20T04:23:00.000Z',
        }
      )
    ).toBe(false);

    expect(
      areSameSourceNearDuplicates(
        {
          title: 'Delhi High Court holds spouse can withdraw consent to mutual divorce',
          publishedAt: '2026-12-19T08:00:00.000Z',
        },
        {
          title: 'Spouse can withdraw consent to mutual divorce: Delhi High Court',
          publishedAt: '2026-12-19T09:00:00.000Z',
        }
      )
    ).toBe(true);
  });
});

describe('Task 3: Snippet SimHash & Cross-Source Clustering', () => {
  it('excludes snippets shorter than 60 chars and produces low Hamming distance for syndicated copy', () => {
    expect(computeSnippetSimHash('Short snippet under sixty chars.')).toBeNull();

    const s1 =
      'Washington imposed new sanctions on vessels accused of transporting Iranian crude oil through Black Sea shipping lanes in violation of existing restrictions, according to a Treasury Department statement issued late Friday.';
    const s2 =
      'WASHINGTON imposed new sanctions on vessels accused of transporting Iranian crude oil through Black Sea shipping lanes — in violation of existing restrictions, according to a Treasury Department statement issued late Friday!';
    const s3 =
      'Reserve Bank of India kept the benchmark policy repo rate unchanged on Friday while projecting steady domestic GDP growth.';

    const h1 = computeSnippetSimHash(s1)!;
    const h2 = computeSnippetSimHash(s2)!;
    const h3 = computeSnippetSimHash(s3)!;
    expect(h1).toMatch(/^[0-9a-f]{16}$/);
    expect(simhashHammingDistance(h1, h2)).toBeLessThanOrEqual(3);
    expect(simhashHammingDistance(h1, h3)).toBeGreaterThan(6);

    const clustered = clusterFeedItems([
      {
        id: 'a',
        title: 'US sanctions tanker fleet shipping Iranian crude',
        publishedAt: '2026-12-20T02:00:00.000Z',
        sourceId: 'the-hindu',
        sourceName: 'The Hindu',
        tier: 'media',
        canonicalUrl: 'https://www.thehindu.com/news/article71836100.ece',
        snippetSimhash: h1,
      },
      {
        id: 'b',
        title: 'US targets vessels carrying Iranian crude in Black Sea',
        publishedAt: '2026-12-20T02:15:00.000Z',
        sourceId: 'ndtv',
        sourceName: 'NDTV',
        tier: 'media',
        canonicalUrl: 'https://www.ndtv.com/world-news/sanctions-12488900',
        snippetSimhash: h2,
      },
    ]);
    expect(clustered).toHaveLength(1);
    expect(clustered[0].alsoReportedBy).toHaveLength(1);
  });
});

describe('Task 4 & 5: Read-Time Safety Net & Backfill Idempotency', () => {
  it('dedupeFeedPage removes duplicate identityKey, canonical URL, and same-story near-duplicates', () => {
    const items: any[] = [
      {
        id: '1',
        identityKey: 'id:ndtv:100',
        title: 'ISRO launches navigation satellite NVS-02 from Sriharikota',
        source: 'NDTV',
        sourceId: 'ndtv',
        tier: 'media',
        timestamp: '2026-12-20T04:00:00.000Z',
        link: 'https://www.ndtv.com/science/isro-nvs-02-100',
      },
      {
        id: '2',
        identityKey: 'id:ndtv:100',
        title: 'LIVE: ISRO launches navigation satellite NVS-02',
        source: 'NDTV',
        sourceId: 'ndtv',
        tier: 'media',
        timestamp: '2026-12-20T03:50:00.000Z',
        link: 'https://www.ndtv.com/science/isro-launch-100',
      },
      {
        id: '3',
        identityKey: 'id:the-hindu:200',
        title: 'ISRO launches navigation satellite NVS-02 from Sriharikota',
        source: 'The Hindu',
        sourceId: 'the-hindu',
        tier: 'media',
        timestamp: '2026-12-20T04:05:00.000Z',
        link: 'https://www.thehindu.com/sci-tech/isro-nvs-02/article200.ece',
      },
    ];
    const deduped = dedupeFeedPage(items);
    expect(deduped).toHaveLength(1);
    expect(deduped[0].alsoReportedBy?.length).toBeGreaterThanOrEqual(1);
  });

  it('planBackfillDedupe is idempotent when re-run on already-backfilled rows', () => {
    const rows: BackfillArticleRow[] = [
      {
        id: 'r1',
        title: 'Indian Navy commissions INS Tamal at Karwar naval base',
        summary: 'The Indian Navy formally commissioned the stealth guided-missile frigate INS Tamal at Karwar naval base in Karnataka.',
        link: 'https://pib.gov.in/PressReleasePage.aspx?PRID=2351990',
        source_id: 'mod-in',
        source_name: 'Ministry of Defence (PIB)',
        source_domain: 'pib.gov.in',
        tier: 'official',
        published_at: '2026-12-19T09:00:00.000Z',
        first_seen_at: '2026-12-19T09:05:00.000Z',
      },
      {
        id: 'r2',
        title: 'Updated: Indian Navy commissions INS Tamal at Karwar naval base',
        summary: 'The Indian Navy formally commissioned the stealth guided-missile frigate INS Tamal at Karwar naval base in Karnataka.',
        link: 'https://pib.gov.in/PressReleaseIframePage.aspx?PRID=2351990',
        source_id: 'mod-in',
        source_name: 'Ministry of Defence (PIB)',
        source_domain: 'pib.gov.in',
        tier: 'official',
        published_at: '2026-12-19T09:30:00.000Z',
        first_seen_at: '2026-12-19T09:35:00.000Z',
      },
    ];

    const firstPlan = planBackfillDedupe(rows, '2026-12-20T00:00:00.000Z');
    expect(firstPlan.sameSourceMerged).toBe(1);
    const mergedPatch = firstPlan.patches.find((p) => p.merged_into);
    expect(mergedPatch).toBeDefined();

    // Simulate applying patches to rows and re-running
    const afterApply = rows.map((r) => {
      const p = firstPlan.patches.find((x) => x.id === r.id);
      return p
        ? {
            ...r,
            identity_key: p.identity_key ?? r.identity_key,
            snippet_simhash: p.snippet_simhash ?? r.snippet_simhash,
            merged_into: p.merged_into ?? r.merged_into,
            title_history: p.title_history ?? r.title_history,
          }
        : r;
    });

    const secondPlan = planBackfillDedupe(afterApply, '2026-12-20T00:00:00.000Z');
    expect(secondPlan.sameSourceMerged).toBe(0);
    expect(secondPlan.legacyFlagged).toBe(0);
  });
});
