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
  consecutiveFailures: number;
  lastOkAt: string | null;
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

const SLOW_RETRY_SOURCES = new Set([
  'dawn',
  'un-news',
  'indian-navy',
  'imd',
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
  if (lower.includes('no valid rss/atom') || lower.includes('parse-failed')) return 'parse-failed';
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

function extractPageFeedLinks(html: string, baseUrl: string): string[] {
  const links: string[] = [];
  const seen = new Set<string>();
  const matches = html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>/gi);
  for (const m of matches) {
    const href = m[1].trim();
    if (!/rss|atom|feed|\.xml/i.test(href)) continue;
    try {
      const abs = new URL(href, baseUrl);
      if ((abs.protocol === 'http:' || abs.protocol === 'https:') && !seen.has(abs.toString())) {
        seen.add(abs.toString());
        links.push(abs.toString());
      }
    } catch {
      // ignore invalid href
    }
  }
  return links.slice(0, 5);
}

async function testFeedCandidate(
  candidateUrl: string,
  opts: { allowMissingDate?: boolean; userAgent?: string; timeoutMs?: number; retries?: number } = {}
): Promise<{
  ok: boolean;
  finalUrl: string;
  httpStatus: number | null;
  reason?: DiscoveryReason;
  error?: string;
  extraLinks?: string[];
}> {
  try {
    const res = await safeFetchText(candidateUrl, {
      retries: opts.retries ?? 0,
      timeoutMs: opts.timeoutMs ?? 10_000,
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
    const ct = (res.contentType || 'unknown').split(';')[0].trim();
    const snippet = res.body.slice(0, 200).replace(/\s+/g, ' ').trim();
    const extraLinks = extractPageFeedLinks(res.body, res.finalUrl);
    return {
      ok: false,
      finalUrl: res.finalUrl,
      httpStatus: res.status,
      reason: 'parse-failed',
      error: `parse-failed HTTP ${res.status} [${ct}]: ${snippet}`,
      extraLinks,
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
  _nowIso: string
): Promise<{
  feedUrl: string | null;
  status: 'ok' | 'no-feed' | 'error';
  httpStatus: number | null;
  reason: DiscoveryReason;
  adapter?: 'rss' | 'pib-html';
  error: string | null;
}> {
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
        feedUrl: check.finalUrl,
        status: 'ok',
        httpStatus: check.httpStatus,
        reason: 'ok',
        adapter: 'rss',
        error: null,
      };
    }
  }

  try {
    const res = await safeFetchText('https://www.pib.gov.in/allRel.aspx?reg=3&lang=1', {
      retries: 0,
      timeoutMs: 10_000,
      userAgent: pibUa,
    });
    if (res.ok && parsePibHtmlReleases(res.body, res.finalUrl).length > 0) {
      return {
        feedUrl: res.finalUrl,
        status: 'ok',
        httpStatus: res.status,
        reason: 'ok',
        adapter: 'pib-html',
        error: null,
      };
    }
  } catch {
    // ignore
  }

  return {
    feedUrl: null,
    status: 'error',
    httpStatus: null,
    reason: 'error',
    error: 'PIB English RSS and HTML adapter failed',
  };
}

async function probeSourceLive(
  source: NewsSource,
  seedUrls: string[],
  prevFeedUrl: string | null,
  nowIso: string
): Promise<{
  feedUrl: string | null;
  status: 'ok' | 'no-feed' | 'error';
  httpStatus: number | null;
  reason: DiscoveryReason;
  adapter?: 'rss' | 'pib-html';
  error: string | null;
}> {
  if (NO_PUBLIC_RSS_BY_DESIGN.has(source.id)) {
    return {
      feedUrl: null,
      status: 'no-feed',
      httpStatus: null,
      reason: 'no-public-rss-by-design',
      error: 'Wire/agency does not expose a free public RSS feed by design',
    };
  }

  if (source.id === 'pib') {
    return discoverPibEnglish(seedUrls, nowIso);
  }

  const isSlow = SLOW_RETRY_SOURCES.has(source.id);
  const timeoutMs = isSlow ? 25_000 : 10_000;
  const retries = isSlow ? 1 : 0;

  const prioritizedSeeds = Array.from(
    new Set([...(prevFeedUrl ? [prevFeedUrl] : []), ...seedUrls])
  );

  let lastFail: {
    httpStatus: number | null;
    reason: DiscoveryReason;
    error: string;
  } | null = null;
  const extraPageLinks: string[] = [];

  for (const seedUrl of prioritizedSeeds) {
    const check = await testFeedCandidate(seedUrl, { timeoutMs, retries });
    if (check.ok) {
      return {
        feedUrl: check.finalUrl,
        status: 'ok',
        httpStatus: check.httpStatus,
        reason: 'ok',
        adapter: 'rss',
        error: null,
      };
    }
    if (check.extraLinks) extraPageLinks.push(...check.extraLinks);
    lastFail = {
      httpStatus: check.httpStatus,
      reason: check.reason ?? 'error',
      error: check.error ?? 'Seed failed',
    };
  }

  const candidates: string[] = [...extraPageLinks];
  const seen = new Set<string>(prioritizedSeeds);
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
      retries,
      timeoutMs,
    });
    homepageStatus = homeRes.status;
    if (homeRes.ok) {
      baseForPaths = homeRes.finalUrl;
      for (const link of extractAlternateFeedLinks(homeRes.body, homeRes.finalUrl)) {
        pushCandidate(link);
      }
      for (const link of extractPageFeedLinks(homeRes.body, homeRes.finalUrl)) {
        pushCandidate(link);
      }
    } else {
      homepageError = `Homepage HTTP ${homeRes.status}`;
    }
  } catch (err) {
    homepageError = err instanceof Error ? err.message : String(err);
  }

  for (const p of FALLBACK_PATHS) {
    try {
      pushCandidate(new URL(p, baseForPaths).toString());
    } catch {
      // ignore
    }
  }

  for (const candidate of candidates.slice(0, 12)) {
    const check = await testFeedCandidate(candidate, {
      timeoutMs: isSlow ? 10_000 : timeoutMs,
      retries: 0,
    });
    if (check.ok) {
      return {
        feedUrl: check.finalUrl,
        status: 'ok',
        httpStatus: check.httpStatus,
        reason: 'ok',
        adapter: 'rss',
        error: null,
      };
    }
    if (!lastFail || check.reason === 'parse-failed' || check.httpStatus === 403) {
      lastFail = {
        httpStatus: check.httpStatus,
        reason: check.reason ?? 'error',
        error: check.error ?? 'Candidate failed',
      };
    }
  }

  if (homepageError && !lastFail) {
    return {
      feedUrl: null,
      status: 'no-feed',
      httpStatus: homepageStatus,
      reason: classifyErrorReason(homepageError, homepageStatus),
      error: homepageError,
    };
  }

  const finalReason =
    lastFail?.reason ??
    (homepageError ? classifyErrorReason(homepageError, homepageStatus) : 'no-link-found');
  return {
    feedUrl: null,
    status: 'no-feed',
    httpStatus: lastFail?.httpStatus ?? homepageStatus ?? null,
    reason: finalReason === 'error' && !homepageError ? 'no-link-found' : finalReason,
    error: lastFail?.error ?? homepageError ?? 'No RSS/Atom link found',
  };
}

export function applyStickyDiscoveryPolicy(
  sourceId: string,
  probe: Awaited<ReturnType<typeof probeSourceLive>>,
  prev: Partial<FeedLockEntry> | undefined,
  nowIso: string
): FeedLockEntry {
  if (probe.status === 'ok') {
    return {
      sourceId,
      feedUrl: probe.feedUrl,
      status: 'ok',
      httpStatus: probe.httpStatus,
      reason: 'ok',
      adapter: probe.adapter,
      consecutiveFailures: 0,
      lastOkAt: nowIso,
      lastChecked: nowIso,
      lastError: null,
    };
  }

  const prevFailures = prev?.consecutiveFailures ?? 0;
  const nextFailures = prevFailures + 1;

  // Sticky rule: keep previously-ok feedUrl until 3 consecutive failed runs
  if (prev?.status === 'ok' && prev.feedUrl && nextFailures < 3) {
    return {
      sourceId,
      feedUrl: prev.feedUrl,
      status: 'ok',
      httpStatus: probe.httpStatus,
      reason: probe.reason,
      adapter: prev.adapter,
      consecutiveFailures: nextFailures,
      lastOkAt: prev.lastOkAt ?? null,
      lastChecked: nowIso,
      lastError: probe.error,
    };
  }

  return {
    sourceId,
    feedUrl: null,
    status: probe.status,
    httpStatus: probe.httpStatus,
    reason: probe.reason,
    consecutiveFailures: nextFailures,
    lastOkAt: prev?.lastOkAt ?? null,
    lastChecked: nowIso,
    lastError: probe.error,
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
  const runnerCheckOnly = process.argv.includes('--runner-check');
  const started = Date.now();
  const seedsPath = path.resolve(process.cwd(), 'config', 'feed-seeds.json');
  const lockPath = path.resolve(process.cwd(), 'config', 'feeds.lock.json');

  let seedsMap: Record<string, string[]> = {};
  try {
    seedsMap = JSON.parse(await fs.readFile(seedsPath, 'utf8')) as Record<string, string[]>;
  } catch {
    seedsMap = {};
  }

  let prevEntries: Partial<FeedLockEntry>[] = [];
  try {
    prevEntries = JSON.parse(await fs.readFile(lockPath, 'utf8')) as Partial<FeedLockEntry>[];
  } catch {
    prevEntries = [];
  }
  const prevById = new Map(prevEntries.map((e) => [e.sourceId, e]));

  console.log(
    `Discovering feeds for ${NEWS_SOURCES.length} sources (mode=${runnerCheckOnly ? 'runner-check' : 'sticky-lock'}, concurrency=${CONCURRENCY})...`
  );

  const probeResults = await runWithConcurrency(
    NEWS_SOURCES,
    CONCURRENCY,
    async (src, i) => {
      const nowIso = new Date().toISOString();
      const prev = prevById.get(src.id);
      const probe = await probeSourceLive(src, seedsMap[src.id] ?? [], prev?.feedUrl ?? null, nowIso);
      const entry = applyStickyDiscoveryPolicy(src.id, probe, prev, nowIso);
      if ((i + 1) % 16 === 0 || src.id === 'pib' || REQUIRED_CORE_SOURCES.includes(src.id)) {
        console.log(
          `[${i + 1}/${NEWS_SOURCES.length}] ${src.id}: ${entry.status} (${entry.reason}) ${entry.feedUrl || entry.lastError || ''}`
        );
      }
      return { src, prev, probe, entry };
    }
  );

  const newEntries = probeResults.map((r) => r.entry);

  if (runnerCheckOnly) {
    if (process.env.GITHUB_STEP_SUMMARY) {
      const rows = probeResults.map(({ src, prev, probe }) => {
        const runnerStatus =
          probe.status !== 'ok' && prev?.status === 'ok'
            ? 'ok-local-only'
            : probe.status;
        return `| ${src.id} | ${prev?.status ?? 'none'} | ${runnerStatus} | ${probe.httpStatus ?? '-'} | ${probe.reason} |`;
      });
      const md = [
        '### Runner-IP Feed Discovery Audit (Lockfile Unchanged)',
        '| Source | Lockfile | Runner Status | HTTP | Reason |',
        '|---|---|---|---|---|',
        ...rows,
      ].join('\n');
      await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, md + '\n', 'utf8');
    }
    console.log('Runner-check audit finished without modifying feeds.lock.json.');
    return;
  }

  const prevOkCount = prevEntries.filter((e) => e.status === 'ok').length;
  const newOkCount = newEntries.filter((e) => e.status === 'ok').length;
  const invalidDowngrades = probeResults.filter(
    ({ prev, entry }) =>
      prev?.status === 'ok' &&
      entry.status !== 'ok' &&
      entry.consecutiveFailures < 3
  );

  if (prevOkCount - newOkCount > 5 || invalidDowngrades.length > 0) {
    console.error(
      `ABORTED: ok count dropped from ${prevOkCount} to ${newOkCount} (invalidDowngrades=${invalidDowngrades.length}). Lockfile NOT updated.`
    );
    process.exit(1);
  }

  await fs.writeFile(lockPath, JSON.stringify(newEntries, null, 2) + '\n', 'utf8');

  const elapsedSec = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    `Done in ${elapsedSec}s -> ok=${newOkCount}, no-feed=${newEntries.length - newOkCount}. Wrote ${lockPath}`
  );

  const failedCore = REQUIRED_CORE_SOURCES.filter((id) => {
    const entry = newEntries.find((e) => e.sourceId === id);
    return !entry || entry.status !== 'ok';
  });

  if (failedCore.length > 0) {
    console.error(`REGRESSION FAILURE: Required core sources not ok: ${failedCore.join(', ')}`);
    process.exit(1);
  }
}

const isCli =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop() || '');

if (isCli) {
  main().catch((err) => {
    console.error('Feed discovery failed:', err);
    process.exit(1);
  });
}
