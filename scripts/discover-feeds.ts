import fs from 'node:fs/promises';
import path from 'node:path';
import { NEWS_SOURCES, type NewsSource } from '../src/lib/newsSources';
import { canonicalizeUrl } from '../src/lib/feedUtils';
import { safeFetchText } from './lib/httpSafe';
import {
  extractAlternateFeedLinks,
  parseFeedXml,
  parsePibHtmlReleases,
} from './lib/feedParser';

export type DiscoveryReason =
  | 'ok'
  | 'blocked-403'
  | 'not-found-404'
  | 'timeout'
  | 'ssrf-rejected'
  | 'no-link-found'
  | 'parse-failed'
  | 'no-public-rss-by-design'
  | 'error';

export interface FeedLockEntry {
  sourceId: string;
  feedUrl: string | null;
  status: 'ok' | 'no-feed' | 'error';
  httpStatus: number | null;
  reason: DiscoveryReason;
  adapter?: 'rss' | 'pib-html';
  lastChecked: string;
  lastError: string | null;
}

const NO_PUBLIC_RSS_BY_DESIGN = new Set([
  'reuters',
  'ap',
  'afp',
  'pti',
  'ani',
]);

const REQUIRED_CORE_SOURCES = [
  'aljazeera',
  'ndtv',
  'the-hindu',
  'bbc',
  'dw',
  'bar-and-bench',
];

const FALLBACK_PATHS = [
  '/feed',
  '/feed/',
  '/rss',
  '/rss.xml',
  '/feeds/all',
  '/atom.xml',
];
const CONCURRENCY = 10;

function classifyErrorReason(errMsg: string, httpStatus: number | null): DiscoveryReason {
  if (httpStatus === 403) return 'blocked-403';
  if (httpStatus === 404) return 'not-found-404';
  const lower = errMsg.toLowerCase();
  if (lower.includes('timeout') || lower.includes('aborted')) return 'timeout';
  if (lower.includes('blocked private') || lower.includes('blocked host') || lower.includes('blocked dns')) {
    return 'ssrf-rejected';
  }
  if (lower.includes('no valid rss/atom')) return 'parse-failed';
  if (httpStatus && httpStatus >= 400) return 'error';
  return 'error';
}

function hasValidFeedItem(
  xmlBody: string,
  feedUrl: string,
  allowMissingDate = false
): boolean {
  const items = parseFeedXml(xmlBody, feedUrl);
  return items.some((item) => {
    const cleanLink = canonicalizeUrl(item.link);
    if (!item.title || !cleanLink) return false;
    if (!item.pubDate) return allowMissingDate;
    const ts = Date.parse(item.pubDate);
    return Number.isFinite(ts);
  });
}

async function testFeedCandidate(
  candidateUrl: string,
  opts: { allowMissingDate?: boolean; userAgent?: string } = {}
): Promise<{
  ok: boolean;
  finalUrl: string;
  httpStatus: number | null;
  reason?: DiscoveryReason;
  error?: string;
}> {
  try {
    const res = await safeFetchText(candidateUrl, {
      retries: 0,
      timeoutMs: 10_000,
      userAgent: opts.userAgent,
    });
    if (!res.ok) {
      const err = `HTTP ${res.status}`;
      return {
        ok: false,
        finalUrl: res.finalUrl,
        httpStatus: res.status,
        reason: classifyErrorReason(err, res.status),
        error: err,
      };
    }
    if (hasValidFeedItem(res.body, res.finalUrl, opts.allowMissingDate)) {
      return { ok: true, finalUrl: res.finalUrl, httpStatus: res.status };
    }
    const err = 'No valid RSS/Atom items with title, link, and date';
    return {
      ok: false,
      finalUrl: res.finalUrl,
      httpStatus: res.status,
      reason: 'parse-failed',
      error: err,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      finalUrl: candidateUrl,
      httpStatus: null,
      reason: classifyErrorReason(msg, null),
      error: msg,
    };
  }
}

async function discoverPibEnglish(
  seeds: string[],
  nowIso: string
): Promise<FeedLockEntry> {
  const pibUa = 'curl/8.5.0';
  const candidates = [
    ...seeds,
    'https://www.pib.gov.in/RssMain.aspx?ModId=6&lang=1&reg=3',
  ];

  for (const url of candidates) {
    const check = await testFeedCandidate(url, {
      allowMissingDate: true,
      userAgent: pibUa,
    });
    if (check.ok) {
      return {
        sourceId: 'pib',
        feedUrl: check.finalUrl,
        status: 'ok',
        httpStatus: check.httpStatus,
        reason: 'ok',
        adapter: 'rss',
        lastChecked: nowIso,
        lastError: null,
      };
    }
  }

  for (const htmlUrl of ['https://www.pib.gov.in/allRel.aspx?reg=3&lang=1']) {
    try {
      const res = await safeFetchText(htmlUrl, {
        retries: 0,
        timeoutMs: 10_000,
        userAgent: pibUa,
      });
      if (res.ok && parsePibHtmlReleases(res.body, res.finalUrl).length > 0) {
        return {
          sourceId: 'pib',
          feedUrl: res.finalUrl,
          status: 'ok',
          httpStatus: res.status,
          reason: 'ok',
          adapter: 'pib-html',
          lastChecked: nowIso,
          lastError: null,
        };
      }
    } catch {
      // continue
    }
  }

  return {
    sourceId: 'pib',
    feedUrl: null,
    status: 'error',
    httpStatus: null,
    reason: 'error',
    lastChecked: nowIso,
    lastError: 'PIB English RSS and HTML adapter failed',
  };
}

async function discoverSingleSource(
  source: NewsSource,
  seedUrls: string[]
): Promise<FeedLockEntry> {
  const nowIso = new Date().toISOString();

  if (NO_PUBLIC_RSS_BY_DESIGN.has(source.id)) {
    return {
      sourceId: source.id,
      feedUrl: null,
      status: 'no-feed',
      httpStatus: null,
      reason: 'no-public-rss-by-design',
      lastChecked: nowIso,
      lastError: 'Wire/agency does not expose a free public RSS feed by design',
    };
  }

  if (source.id === 'pib') {
    return discoverPibEnglish(seedUrls, nowIso);
  }

  // 1. Try seed URLs FIRST
  let lastFail: {
    httpStatus: number | null;
    reason: DiscoveryReason;
    error: string;
  } | null = null;

  for (const seedUrl of seedUrls) {
    const check = await testFeedCandidate(seedUrl);
    if (check.ok) {
      return {
        sourceId: source.id,
        feedUrl: check.finalUrl,
        status: 'ok',
        httpStatus: check.httpStatus,
        reason: 'ok',
        adapter: 'rss',
        lastChecked: nowIso,
        lastError: null,
      };
    }
    lastFail = {
      httpStatus: check.httpStatus,
      reason: check.reason ?? 'error',
      error: check.error ?? 'Seed failed',
    };
  }

  // 2. Fetch homepage for autodiscovery
  const candidates: string[] = [];
  const seen = new Set<string>(seedUrls);
  let homepageStatus: number | null = null;
  let homepageError: string | null = null;
  let baseForPaths = source.homepage;

  const pushCandidate = (u: string) => {
    if (!seen.has(u)) {
      seen.add(u);
      candidates.push(u);
    }
  };

  try {
    const homeRes = await safeFetchText(source.homepage, {
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      retries: 0,
      timeoutMs: 10_000,
    });
    homepageStatus = homeRes.status;
    if (homeRes.ok) {
      baseForPaths = homeRes.finalUrl;
      const altLinks = extractAlternateFeedLinks(homeRes.body, homeRes.finalUrl);
      for (const link of altLinks) pushCandidate(link);
    } else {
      homepageError = `Homepage HTTP ${homeRes.status}`;
    }
  } catch (err) {
    homepageError = err instanceof Error ? err.message : String(err);
  }

  // 3. Common fallback paths
  for (const p of FALLBACK_PATHS) {
    try {
      pushCandidate(new URL(p, baseForPaths).toString());
    } catch {
      // ignore invalid path join
    }
  }

  for (const candidate of candidates.slice(0, 10)) {
    const check = await testFeedCandidate(candidate);
    if (check.ok) {
      return {
        sourceId: source.id,
        feedUrl: check.finalUrl,
        status: 'ok',
        httpStatus: check.httpStatus,
        reason: 'ok',
        adapter: 'rss',
        lastChecked: nowIso,
        lastError: null,
      };
    }
    if (!lastFail || check.httpStatus === 403 || check.httpStatus === 200) {
      lastFail = {
        httpStatus: check.httpStatus,
        reason: check.reason ?? 'error',
        error: check.error ?? 'Candidate failed',
      };
    }
  }

  if (homepageError) {
    const reason = classifyErrorReason(homepageError, homepageStatus);
    return {
      sourceId: source.id,
      feedUrl: null,
      status: 'no-feed',
      httpStatus: homepageStatus ?? lastFail?.httpStatus ?? null,
      reason:
        homepageStatus === 403
          ? 'blocked-403'
          : homepageStatus === 404
          ? 'not-found-404'
          : reason,
      lastChecked: nowIso,
      lastError: homepageError,
    };
  }

  return {
    sourceId: source.id,
    feedUrl: null,
    status: 'no-feed',
    httpStatus: lastFail?.httpStatus ?? homepageStatus ?? null,
    reason:
      lastFail?.reason === 'parse-failed'
        ? 'parse-failed'
        : lastFail?.reason === 'blocked-403'
        ? 'blocked-403'
        : lastFail?.reason === 'not-found-404'
        ? 'not-found-404'
        : lastFail?.reason === 'timeout'
        ? 'timeout'
        : lastFail?.reason === 'ssrf-rejected'
        ? 'ssrf-rejected'
        : 'no-link-found',
    lastChecked: nowIso,
    lastError: lastFail?.error ?? 'No RSS/Atom link found',
  };
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function next(): Promise<void> {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => next())
  );
  return results;
}

async function main() {
  const started = Date.now();
  const seedsPath = path.resolve(process.cwd(), 'config', 'feed-seeds.json');
  let seedsMap: Record<string, string[]> = {};
  try {
    seedsMap = JSON.parse(await fs.readFile(seedsPath, 'utf8')) as Record<
      string,
      string[]
    >;
  } catch {
    seedsMap = {};
  }

  console.log(
    `Discovering feeds for ${NEWS_SOURCES.length} registry sources (seeds=${Object.keys(seedsMap).length}, concurrency=${CONCURRENCY})...`
  );

  const entries = await runWithConcurrency(
    NEWS_SOURCES,
    CONCURRENCY,
    async (src, i) => {
      const res = await discoverSingleSource(src, seedsMap[src.id] ?? []);
      if ((i + 1) % 16 === 0 || src.id === 'pib' || REQUIRED_CORE_SOURCES.includes(src.id)) {
        console.log(
          `[${i + 1}/${NEWS_SOURCES.length}] ${src.id}: ${res.status} (${res.reason}) ${res.feedUrl || res.lastError || ''}`
        );
      }
      return res;
    }
  );

  const lockPath = path.resolve(process.cwd(), 'config', 'feeds.lock.json');
  await fs.writeFile(lockPath, JSON.stringify(entries, null, 2) + '\n', 'utf8');

  const okCount = entries.filter((e) => e.status === 'ok').length;
  const byDesignCount = entries.filter(
    (e) => e.reason === 'no-public-rss-by-design'
  ).length;
  const noFeedCount = entries.length - okCount;
  const elapsedSec = ((Date.now() - started) / 1000).toFixed(1);

  console.log(
    `Done in ${elapsedSec}s -> ok=${okCount}, no-feed=${noFeedCount} (by-design=${byDesignCount}). Wrote ${lockPath}`
  );

  // Regression gate: the 6 original sources MUST all be status === 'ok'
  const failedCore = REQUIRED_CORE_SOURCES.filter((id) => {
    const entry = entries.find((e) => e.sourceId === id);
    return !entry || entry.status !== 'ok';
  });

  if (failedCore.length > 0) {
    console.error(
      `REGRESSION FAILURE: Required core sources not ok: ${failedCore.join(', ')}`
    );
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Feed discovery failed:', err);
  process.exit(1);
});
