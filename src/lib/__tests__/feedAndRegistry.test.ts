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

describe('newsSources registry', () => {
  it('loads all 128 curated sources and validates schema', () => {
    expect(NEWS_SOURCES.length).toBe(128);
    expect(NEWS_SOURCES.some((s) => s.id === 'pib')).toBe(true);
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
