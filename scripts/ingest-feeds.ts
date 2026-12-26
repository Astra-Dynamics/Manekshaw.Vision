import fs from 'node:fs/promises';
import path from 'node:path';
import {
  NEWS_SOURCES,
  getSourceById,
  type NewsSource,
  type SourceTier,
} from '../src/lib/newsSources';
import {
  canonicalizeUrl,
  clusterFeedItems,
  computeItemIdentity,
  computeSnippetSimHash,
  decodeHtmlEntities,
  normalizePublishedDate,
  sanitizeSnippet,
  type AlsoReportedSource,
} from '../src/lib/feedUtils';
import { safeFetchText } from './lib/httpSafe';
import { parseFeedXml, parsePibHtmlReleases } from './lib/feedParser';
import {
  createRestSupabaseClient,
  mapPibMinistrySource,
  persistIngestRecords,
  type IngestRecordInput,
} from './lib/supabaseWrite';
import type { IntelNiche } from '../src/types';
import { classifyCategory, classifySeverity } from '../src/lib/keyEvents';
import { loadGeoMatcher } from './lib/geo';
import type { FeedLockEntry } from './discover-feeds';
import {
  normalizeFeedStatus,
  summarizeFeedHealth,
  type FeedStatus,
} from '../src/lib/feedHealth';
import {
  shouldPersistHeartbeat,
  writeIngestHeartbeat,
} from '../api/_snapshots';

interface HttpCacheEntry {
  etag?: string;
  lastModified?: string;
}

type HttpCacheMap = Record<string, HttpCacheEntry>;

interface PibPageCacheEntry {
  postedOnIso: string | null;
  ministryName: string | null;
}

type PibPageCacheMap = Record<string, PibPageCacheEntry>;

export interface SourceHealthRecord {
  sourceId: string;
  name: string;
  tier: SourceTier;
  region: string;
  topics: string[];
  stateAffiliated: boolean;
  feedUrl: string | null;
  status: FeedStatus;
  lastSuccess: string | null;
  lastError: string | null;
  itemsLast24h: number;
  itemsFetchedThisRun: number;
}

export interface IngestHealthSummary {
  generatedAt: string;
  runtimeMs: number;
  totalSources: number;
  liveFeeds: number;
  noFeedCount: number;
  errorFeeds: number;
  itemsFetched: number;
  clustersCount: number;
  sources: SourceHealthRecord[];
}

interface NormalizedArticle extends IngestRecordInput {
  viaPib: boolean;
}

const CONCURRENCY = 8;
const RETENTION_DAYS = 14; // non-key articles
const KEY_EVENT_RETENTION_DAYS = 35; // key events power the 30D window
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const MAX_PIB_PAGE_FETCHES = 20;

export function isMostlyLatinTitle(title: string): boolean {
  const letters = title.match(/\p{L}/gu) ?? [];
  if (letters.length === 0) return true;
  const latin = title.match(/\p{Script=Latin}/gu) ?? [];
  return latin.length / letters.length >= 0.5;
}

export function canonicalizePibUrl(rawUrl: string): string {
  return rawUrl.replace(
    /PressReleaseIframePage\.aspx(\?PRID=\d+)/i,
    'PressReleasePage.aspx$1'
  );
}

export function parsePibPostedOn(html: string): string | null {
  const match = html.match(
    /Posted On:\s*(\d{1,2}\s+[A-Za-z]{3}\s+\d{4}\s+\d{1,2}:\d{2}\s*(?:AM|PM))/i
  );
  if (!match) return null;
  const normalized = match[1].replace(/(\d{2})(AM|PM)$/i, '$1 $2');
  const parsed = Date.parse(`${normalized} GMT+0530`);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

export function parsePibMinistryName(html: string): string | null {
  const match = html.match(
    /class=["'][^"']*MinistryNameSubhead[^"']*["'][^>]*>([\s\S]*?)<\/div>/i
  );
  if (!match) return null;
  return decodeHtmlEntities(match[1].replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function classifyNiches(text: string, source: NewsSource): IntelNiche[] {
  const lower = text.toLowerCase();
  const niches = new Set<IntelNiche>();
  if (source.topics.includes('geopolitics') || source.topics.includes('defence')) {
    niches.add('geopolitics');
  }
  if (source.region === 'IN' || /\bindia|indian|delhi|lac|ladakh|drdo|isro|pib\b/.test(lower)) {
    niches.add('india_news');
  }
  if (/critical|missile|strike|explosion|killed|nuclear|invasion/.test(lower)) {
    niches.add('india_critical');
  }
  if (/emergency|cyclone|earthquake|evacuation|flood|alert/.test(lower)) {
    niches.add('emergencies');
  }
  if (source.topics.includes('cyber') || source.topics.includes('space') || /\bai\b|semiconductor|quantum|cyber|satellite/.test(lower)) {
    niches.add('tech');
  }
  if (niches.size === 0) niches.add('geopolitics');
  return Array.from(niches);
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => next()));
  return results;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const started = Date.now();
  const lockPath = path.resolve(process.cwd(), 'config', 'feeds.lock.json');
  const cachePath = path.resolve(process.cwd(), '.cache', 'feed-http-cache.json');
  const pibCachePath = path.resolve(process.cwd(), '.cache', 'pib-pages-cache.json');
  const healthOutPath = path.resolve(process.cwd(), 'public', 'data', 'ingest-health.json');

  const lockEntries = JSON.parse(await fs.readFile(lockPath, 'utf8')) as FeedLockEntry[];
  let httpCache: HttpCacheMap = {};
  try {
    httpCache = JSON.parse(await fs.readFile(cachePath, 'utf8')) as HttpCacheMap;
  } catch {
    httpCache = {};
  }

  let pibCache: PibPageCacheMap = {};
  try {
    pibCache = JSON.parse(await fs.readFile(pibCachePath, 'utf8')) as PibPageCacheMap;
  } catch {
    pibCache = {};
  }

  const geoMatch = await loadGeoMatcher();
  const okLocks = lockEntries.filter((e) => e.status === 'ok' && e.feedUrl);
  const nowMs = Date.now();
  const cutoffMs = nowMs - RETENTION_DAYS * ONE_DAY_MS;
  const dayAgoMs = nowMs - ONE_DAY_MS;

  const allItems: NormalizedArticle[] = [];
  const healthById = new Map<string, SourceHealthRecord>();

  for (const src of NEWS_SOURCES) {
    const lock = lockEntries.find((l) => l.sourceId === src.id);
    healthById.set(src.id, {
      sourceId: src.id,
      name: src.name,
      tier: src.tier,
      region: src.region,
      topics: src.topics,
      stateAffiliated: src.stateAffiliated,
      feedUrl: lock?.feedUrl ?? null,
      status: normalizeFeedStatus(lock?.status, src.id, lock?.lastError || null),
      lastSuccess: null,
      lastError: lock?.lastError ?? null,
      itemsLast24h: 0,
      itemsFetchedThisRun: 0,
    });
  }

  let failedOkFeeds = 0;
  let pibPageFetchCount = 0;
  let pibTotalItems = 0;
  let pibNewItems = 0;

  await runWithConcurrency(okLocks, CONCURRENCY, async (lock) => {
    const src = getSourceById(lock.sourceId);
    const health = healthById.get(lock.sourceId);
    if (!src || !lock.feedUrl || !health) return;

    const cached = httpCache[lock.sourceId] || {};
    try {
      const res = await safeFetchText(lock.feedUrl, {
        etag: cached.etag,
        lastModified: cached.lastModified,
        retries: 1,
        timeoutMs: 10_000,
        userAgent: lock.sourceId === 'pib' ? 'curl/8.5.0' : undefined,
      });

      if (res.notModified) {
        health.status = 'live';
        health.lastSuccess = new Date().toISOString();
        health.lastError = null;
        return;
      }

      if (!res.ok) {
        failedOkFeeds++;
        health.status = normalizeFeedStatus('error', src.id, `HTTP ${res.status}`);
        health.lastError = `HTTP ${res.status}`;
        return;
      }

      if (res.etag || res.lastModified) {
        httpCache[lock.sourceId] = {
          etag: res.etag,
          lastModified: res.lastModified,
        };
      }

      const rawItems =
        lock.adapter === 'pib-html'
          ? parsePibHtmlReleases(res.body, res.finalUrl)
          : parseFeedXml(res.body, res.finalUrl);

      let validCount = 0;
      let count24h = 0;

      for (const raw of rawItems) {
        const maybePibLink =
          lock.sourceId === 'pib' ? canonicalizePibUrl(raw.link) : raw.link;
        const canonicalUrl = canonicalizeUrl(maybePibLink);
        if (!canonicalUrl) continue;

        const title = decodeHtmlEntities(raw.title).replace(/\s+/g, ' ').trim();
        if (!title || title.length < 6) continue;

        if (lock.sourceId === 'pib' && !isMostlyLatinTitle(title)) {
          continue;
        }

        let effectiveDateStr = raw.pubDate;
        let effectiveSourceId = src.id;
        let effectiveSourceName = src.name;
        let effectiveTier = src.tier;
        let viaPib = false;

        if (lock.sourceId === 'pib') {
          pibTotalItems++;
          let pageMeta = pibCache[canonicalUrl];
          if (!pageMeta) pibNewItems++;
          if (!pageMeta && pibPageFetchCount < MAX_PIB_PAGE_FETCHES) {
            pibPageFetchCount++;
            try {
              if (pibPageFetchCount > 1) {
                await new Promise((r) => setTimeout(r, 1000));
              }
              const pageRes = await safeFetchText(canonicalUrl, {
                retries: 0,
                timeoutMs: 8_000,
                userAgent: 'curl/8.5.0',
              });
              if (pageRes.ok) {
                pageMeta = {
                  postedOnIso: parsePibPostedOn(pageRes.body),
                  ministryName: parsePibMinistryName(pageRes.body),
                };
                pibCache[canonicalUrl] = pageMeta;
              }
            } catch {
              // fall back to first_seen_at / title matching
            }
          }

          if (pageMeta?.postedOnIso) {
            effectiveDateStr = pageMeta.postedOnIso;
          }
          const mapped = mapPibMinistrySource(pageMeta?.ministryName ?? undefined, title);
          effectiveSourceId = mapped.sourceId;
          effectiveSourceName = mapped.sourceName;
          effectiveTier = mapped.tier;
          viaPib = mapped.viaPib;
        }

        const dateRes = normalizePublishedDate(effectiveDateStr, nowMs);
        if (dateRes.rejectedFuture) continue;

        const pubTs = Date.parse(dateRes.iso);
        if (pubTs < cutoffMs) continue;
        if (pubTs >= dayAgoMs) count24h++;

        const summary = sanitizeSnippet(raw.summary || title, 280) || title;
        const combined = `${title} ${summary}`;
        // Unknown location stays unknown (null). It is never replaced by the publisher's home country.
        const geo = geoMatch(combined);
        const identity = computeItemIdentity({
          sourceId: effectiveSourceId,
          canonicalUrl,
          guid: raw.guid,
          title,
        });
        const snippetSimhash = computeSnippetSimHash(summary);

        allItems.push({
          id: identity.id,
          identityKey: identity.identityKey,
          guid: identity.stableGuid,
          snippetSimhash,
          canonicalUrl,
          title,
          summary,
          publishedAt: dateRes.iso,
          sourceId: effectiveSourceId,
          sourceName: effectiveSourceName,
          tier: effectiveTier,
          region: src.region,
          topics: src.topics,
          stateAffiliated: src.stateAffiliated,
          viaPib,
          alsoReportedBy: [],
          category: classifyCategory(combined, src.topics),
          severity: classifySeverity(combined),
          coordinates: geo.coordinates,
          countryCode: geo.countryCode,
          relatedHotspot: geo.hotspot,
          niches: classifyNiches(combined, src),
        });
        validCount++;
      }

      health.status = 'live';
      health.lastSuccess = new Date().toISOString();
      health.lastError = null;
      health.itemsFetchedThisRun = validCount;
      health.itemsLast24h = count24h;
    } catch (err) {
      failedOkFeeds++;
      health.status = normalizeFeedStatus('error', src.id, err instanceof Error ? err.message : String(err));
      health.lastError = err instanceof Error ? err.message : String(err);
    }
  });

  const clustered = clusterFeedItems(allItems);
  const runtimeMs = Date.now() - started;

  const healthList = Array.from(healthById.values());
  const healthCounts = summarizeFeedHealth(healthList);
  const summary: IngestHealthSummary = {
    generatedAt: new Date().toISOString(),
    runtimeMs,
    totalSources: NEWS_SOURCES.length,
    liveFeeds: healthCounts.live,
    noFeedCount: healthCounts.noFeed,
    errorFeeds: healthCounts.failing,
    itemsFetched: allItems.length,
    clustersCount: clustered.length,
    sources: healthList,
  };

  await fs.mkdir(path.dirname(cachePath), { recursive: true });
  await fs.writeFile(cachePath, JSON.stringify(httpCache, null, 2) + '\n', 'utf8');
  await fs.writeFile(pibCachePath, JSON.stringify(pibCache, null, 2) + '\n', 'utf8');

  await fs.mkdir(path.dirname(healthOutPath), { recursive: true });
  await fs.writeFile(healthOutPath, JSON.stringify(summary, null, 2) + '\n', 'utf8');

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const client =
    !dryRun && supabaseUrl && serviceKey
      ? createRestSupabaseClient(supabaseUrl, serviceKey)
      : null;

  const dbStats = await persistIngestRecords(clustered, client, {
    dryRun,
    retentionDays: RETENTION_DAYS,
    keyRetentionDays: KEY_EVENT_RETENTION_DAYS,
    nowIso: summary.generatedAt,
  });

  const summaryLine = `Ingest complete in ${(runtimeMs / 1000).toFixed(1)}s: live=${summary.liveFeeds}, errors=${summary.errorFeeds}, items=${summary.itemsFetched}, clusters=${summary.clustersCount}, pibNew=${pibNewItems}/${pibTotalItems}, db={inserted:${dbStats.inserted}, updated:${dbStats.updated}, skipped:${dbStats.skipped}, deleted:${dbStats.deleted}}${dryRun ? ' [DRY-RUN]' : ''}`;
  console.log(summaryLine);

  if (pibTotalItems >= 20 && pibNewItems >= 20) {
    console.warn(
      'WARNING: All 20 items in the PIB RSS feed were new this run; the 20-item PIB window may have overflowed.'
    );
  }

  const pibItems = clustered
    .filter((i) => i.sourceId === 'pib' || i.viaPib)
    .slice(0, 5);
  if (pibItems.length > 0) {
    console.log('PIB sample items:');
    for (const p of pibItems) {
      console.log(
        `  - ${p.title} | ${p.sourceName}${p.viaPib ? ' (via PIB)' : ''} | ${p.canonicalUrl} | ${p.publishedAt}`
      );
    }
  }

  if (process.env.GITHUB_STEP_SUMMARY) {
    const pibWarning =
      pibTotalItems >= 20 && pibNewItems >= 20
        ? `\n> ⚠️ **PIB Window Warning**: All ${pibNewItems}/${pibTotalItems} PIB RSS items were new this run — the 20-item PIB feed window may have overflowed.`
        : '';
    const md = [
      '### 128-Source Registry Ingest Summary',
      `- **Runtime**: ${(runtimeMs / 1000).toFixed(1)}s`,
      `- **Live feeds**: ${summary.liveFeeds} | **Errors**: ${summary.errorFeeds}`,
      `- **Items fetched**: ${summary.itemsFetched} | **Clusters**: ${summary.clustersCount}`,
      `- **PIB items**: ${pibNewItems} new / ${pibTotalItems} total`,
      `- **Supabase write**: inserted=${dbStats.inserted}, updated=${dbStats.updated}, skipped=${dbStats.skipped}, deleted=${dbStats.deleted}${pibWarning}`,
    ].join('\n');
    await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, md + '\n', 'utf8').catch(() => {});
  }

  const failureRatio = okLocks.length > 0 ? failedOkFeeds / okLocks.length : 0;
  if (failureRatio > 0.6) {
    console.error(
      `Aborted: ${(failureRatio * 100).toFixed(1)}% of live feeds failed (>60% threshold).`
    );
    process.exit(1);
  }

  // Persist heartbeat on every successful run, even when 0 new items were fetched.
  if (shouldPersistHeartbeat({ dryRun, okSourceCount: okLocks.length, failedCount: failedOkFeeds })) {
    const hbRes = await writeIngestHeartbeat(supabaseUrl, serviceKey, {
      lastSuccessfulRun: summary.generatedAt,
      itemsFetched: summary.itemsFetched,
      liveFeeds: summary.liveFeeds,
      errorFeeds: summary.errorFeeds,
      totalSources: summary.totalSources,
      runtimeMs: summary.runtimeMs,
    });
    if (hbRes.written) {
      console.log(`Heartbeat persisted: lastSuccessfulRun=${summary.generatedAt}`);
    } else {
      console.warn(`Heartbeat not persisted: ${hbRes.reason}`);
    }
  }
}

const isCli =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop() || '');

if (isCli) {
  main().catch((err) => {
    console.error('Ingest failed:', err);
    process.exit(1);
  });
}
