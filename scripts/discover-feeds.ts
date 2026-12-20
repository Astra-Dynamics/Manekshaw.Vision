import fs from 'node:fs/promises';
import path from 'node:path';
import { NEWS_SOURCES, type NewsSource } from '../src/lib/newsSources';
import { canonicalizeUrl } from '../src/lib/feedUtils';
import { safeFetchText } from './lib/httpSafe';
import {
  extractAlternateFeedLinks,
  extractPibRssLinks,
  parseFeedXml,
  parsePibHtmlReleases,
} from './lib/feedParser';

export interface FeedLockEntry {
  sourceId: string;
  feedUrl: string | null;
  status: 'ok' | 'no-feed' | 'error';
  adapter?: 'rss' | 'pib-html';
  lastChecked: string;
  lastError: string | null;
}

const FALLBACK_PATHS = ['/feed', '/rss', '/rss.xml', '/feeds/all', '/atom.xml'];
const CONCURRENCY = 12;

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
): Promise<{ ok: boolean; finalUrl: string; error?: string }> {
  try {
    const res = await safeFetchText(candidateUrl, {
      retries: 0,
      timeoutMs: 6_000,
      userAgent: opts.userAgent,
    });
    if (!res.ok) {
      return { ok: false, finalUrl: res.finalUrl, error: `HTTP ${res.status}` };
    }
    if (hasValidFeedItem(res.body, res.finalUrl, opts.allowMissingDate)) {
      return { ok: true, finalUrl: res.finalUrl };
    }
    return { ok: false, finalUrl: res.finalUrl, error: 'No valid RSS/Atom items with title, link, and date' };
  } catch (err) {
    return {
      ok: false,
      finalUrl: candidateUrl,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function discoverPibFallback(nowIso: string): Promise<FeedLockEntry | null> {
  const pibUa = 'curl/8.5.0';
  const directFeeds = [
    'https://www.pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Regid=3',
    'https://pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Regid=3',
  ];
  for (const feedUrl of directFeeds) {
    const check = await testFeedCandidate(feedUrl, {
      allowMissingDate: true,
      userAgent: pibUa,
    });
    if (check.ok) {
      return {
        sourceId: 'pib',
        feedUrl: check.finalUrl,
        status: 'ok',
        adapter: 'rss',
        lastChecked: nowIso,
        lastError: null,
      };
    }
  }

  const rssMainUrls = ['https://www.pib.gov.in/RssMain.aspx', 'https://pib.gov.in/RssMain.aspx'];
  for (const rssMain of rssMainUrls) {
    try {
      const res = await safeFetchText(rssMain, { retries: 0, timeoutMs: 6_000, userAgent: pibUa });
      if (res.ok) {
        const links = extractPibRssLinks(res.body, res.finalUrl);
        for (const candidate of links.slice(0, 8)) {
          const check = await testFeedCandidate(candidate, {
            allowMissingDate: true,
            userAgent: pibUa,
          });
          if (check.ok) {
            return {
              sourceId: 'pib',
              feedUrl: check.finalUrl,
              status: 'ok',
              adapter: 'rss',
              lastChecked: nowIso,
              lastError: null,
            };
          }
        }
      }
    } catch {
      // fall through to HTML adapter
    }
  }

  const htmlUrls = ['https://www.pib.gov.in/allRel.aspx', 'https://pib.gov.in/allRel.aspx'];
  for (const htmlUrl of htmlUrls) {
    try {
      const res = await safeFetchText(htmlUrl, { retries: 0, timeoutMs: 6_000, userAgent: pibUa });
      if (res.ok) {
        const items = parsePibHtmlReleases(res.body, res.finalUrl);
        if (items.length > 0) {
          return {
            sourceId: 'pib',
            feedUrl: res.finalUrl,
            status: 'ok',
            adapter: 'pib-html',
            lastChecked: nowIso,
            lastError: null,
          };
        }
      }
    } catch {
      // try next
    }
  }

  return null;
}

async function discoverSingleSource(source: NewsSource): Promise<FeedLockEntry> {
  const nowIso = new Date().toISOString();
  const candidates: string[] = [];
  const seen = new Set<string>();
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
      timeoutMs: 6_000,
    });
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

  for (const p of FALLBACK_PATHS) {
    try {
      pushCandidate(new URL(p, baseForPaths).toString());
    } catch {
      // ignore invalid path join
    }
  }

  let lastCandidateErr: string | null = null;
  for (const candidate of candidates.slice(0, 10)) {
    const check = await testFeedCandidate(candidate);
    if (check.ok) {
      return {
        sourceId: source.id,
        feedUrl: check.finalUrl,
        status: 'ok',
        adapter: 'rss',
        lastChecked: nowIso,
        lastError: null,
      };
    }
    if (check.error) lastCandidateErr = check.error;
  }

  if (source.id === 'pib') {
    const pibEntry = await discoverPibFallback(nowIso);
    if (pibEntry) return pibEntry;
  }

  if (homepageError && !lastCandidateErr) {
    return {
      sourceId: source.id,
      feedUrl: null,
      status: 'error',
      lastChecked: nowIso,
      lastError: homepageError,
    };
  }

  return {
    sourceId: source.id,
    feedUrl: null,
    status: 'no-feed',
    lastChecked: nowIso,
    lastError: homepageError || lastCandidateErr || 'No valid RSS/Atom feed discovered',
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

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => next()));
  return results;
}

async function main() {
  const started = Date.now();
  console.log(`Discovering feeds for ${NEWS_SOURCES.length} registry sources (concurrency=${CONCURRENCY})...`);

  const entries = await runWithConcurrency(NEWS_SOURCES, CONCURRENCY, async (src, i) => {
    const res = await discoverSingleSource(src);
    if ((i + 1) % 16 === 0 || src.id === 'pib') {
      console.log(`[${i + 1}/${NEWS_SOURCES.length}] ${src.id}: ${res.status} (${res.feedUrl || res.lastError || '-'})`);
    }
    return res;
  });

  const lockPath = path.resolve(process.cwd(), 'config', 'feeds.lock.json');
  await fs.writeFile(lockPath, JSON.stringify(entries, null, 2) + '\n', 'utf8');

  const okCount = entries.filter((e) => e.status === 'ok').length;
  const noFeedCount = entries.filter((e) => e.status === 'no-feed').length;
  const errCount = entries.filter((e) => e.status === 'error').length;
  const elapsedSec = ((Date.now() - started) / 1000).toFixed(1);

  console.log(
    `Done in ${elapsedSec}s -> ok=${okCount}, no-feed=${noFeedCount}, error=${errCount}. Wrote ${lockPath}`
  );
}

main().catch((err) => {
  console.error('Feed discovery failed:', err);
  process.exit(1);
});
