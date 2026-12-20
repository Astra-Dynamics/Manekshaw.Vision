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
  decodeHtmlEntities,
  hashCanonicalUrl,
  normalizePublishedDate,
  sanitizeSnippet,
  type AlsoReportedSource,
} from '../src/lib/feedUtils';
import { safeFetchText } from './lib/httpSafe';
import { parseFeedXml, parsePibHtmlReleases } from './lib/feedParser';
import type { FeedLockEntry } from './discover-feeds';

interface HttpCacheEntry {
  etag?: string;
  lastModified?: string;
}

type HttpCacheMap = Record<string, HttpCacheEntry>;

interface GazetteerEntry {
  keywords?: string[];
  coords?: [number, number];
  lat?: number;
  lon?: number;
  lng?: number;
  countryCode?: string;
  country?: string;
  region?: string;
}

export interface SourceHealthRecord {
  sourceId: string;
  name: string;
  tier: SourceTier;
  region: string;
  topics: string[];
  stateAffiliated: boolean;
  feedUrl: string | null;
  status: 'live' | 'no-feed' | 'error';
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

interface NormalizedArticle {
  id: string;
  canonicalUrl: string;
  title: string;
  summary: string;
  publishedAt: string;
  sourceId: string;
  sourceName: string;
  tier: SourceTier;
  region: string;
  topics: string[];
  stateAffiliated: boolean;
  category: 'military' | 'geopolitical' | 'cyber' | 'economic' | 'disaster';
  severity: 'critical' | 'high' | 'medium' | 'low';
  coordinates: [number, number];
  countryCode?: string;
  niches: string[];
}

const CONCURRENCY = 8;
const RETENTION_DAYS = 14;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function classifySeverity(text: string): 'critical' | 'high' | 'medium' | 'low' {
  const lower = text.toLowerCase();
  const criticalTerms = [
    'intercept', 'missile strike', 'airstrike', 'ballistic', 'nuclear', 'explosion',
    'killed', 'hypersonic', 'blockade', 'severed', 'cable cut', 'invasion', 'mass casualty',
  ];
  const highTerms = [
    'incursion', 'adiz', 'deployment', 'live-fire', 'water cannon', 'sanctions',
    'jamming', 'cyberattack', 'alert', 'combat', 'warhead', 'drills', 'destroyer', 'carrier',
  ];
  const mediumTerms = [
    'patrol', 'transit', 'exercise', 'summit', 'talks', 'monitoring', 'agreement', 'statement', 'briefing',
  ];
  if (criticalTerms.some((t) => lower.includes(t))) return 'critical';
  if (highTerms.some((t) => lower.includes(t))) return 'high';
  if (mediumTerms.some((t) => lower.includes(t))) return 'medium';
  return 'low';
}

function classifyCategory(
  text: string,
  sourceTopics: string[]
): 'military' | 'geopolitical' | 'cyber' | 'economic' | 'disaster' {
  const lower = text.toLowerCase();
  if (/cyber|ransomware|malware|ddos|hack|breach|zero-day|apt/.test(lower)) return 'cyber';
  if (/earthquake|cyclone|flood|tsunami|wildfire|eruption|disaster/.test(lower)) return 'disaster';
  if (/tariff|sanction|oil|shipping|strait|supply chain|inflation|gdp|trade/.test(lower)) return 'economic';
  if (/army|navy|air force|missile|drone|radar|frigate|submarine|defence|defense|troops|artillery|mod\b/.test(lower)) {
    return 'military';
  }
  if (sourceTopics.includes('cyber')) return 'cyber';
  if (sourceTopics.includes('defence')) return 'military';
  if (sourceTopics.includes('maritime') || sourceTopics.includes('energy')) return 'economic';
  return 'geopolitical';
}

function classifyNiches(text: string, source: NewsSource): string[] {
  const lower = text.toLowerCase();
  const niches = new Set<string>();
  if (source.topics.includes('geopolitics') || source.topics.includes('defence')) {
    niches.add('geopolitics');
  }
  if (source.region === 'IN' || /\bindia|indian|delhi|lac|ladakh|drdo|isro|pib\b/.test(lower)) {
    niches.add('indian_news');
  }
  if (/critical|missile|strike|explosion|killed|nuclear|invasion/.test(lower)) {
    niches.add('critical_cases');
  }
  if (/emergency|cyclone|earthquake|evacuation|flood|alert/.test(lower)) {
    niches.add('emergencies');
  }
  if (source.topics.includes('cyber') || source.topics.includes('space') || /\bai\b|semiconductor|quantum|cyber|satellite/.test(lower)) {
    niches.add('tech_more');
  }
  if (niches.size === 0) niches.add('geopolitics');
  return Array.from(niches);
}

const REGION_FALLBACK_COORDS: Record<string, [number, number]> = {
  IN: [77.2, 28.6],
  US: [-77.03, 38.89],
  UK: [-0.12, 51.5],
  EU: [4.35, 50.85],
  FR: [2.35, 48.85],
  DE: [13.4, 52.52],
  UA: [30.52, 50.45],
  RU: [37.61, 55.75],
  CN: [116.4, 39.9],
  JP: [139.69, 35.68],
  KR: [126.97, 37.56],
  TW: [121.56, 25.03],
  IL: [35.21, 31.76],
  IR: [51.38, 35.68],
  QA: [51.53, 25.28],
  SA: [46.67, 24.71],
  AE: [54.37, 24.45],
  AU: [149.13, -35.28],
  SG: [103.81, 1.35],
  GLOBAL: [20.0, 20.0],
};

function resolveGeo(
  text: string,
  sourceRegion: string,
  gazetteer: GazetteerEntry[]
): { coordinates: [number, number]; countryCode?: string } {
  const lower = text.toLowerCase();
  for (const entry of gazetteer) {
    const kws = entry.keywords || [];
    if (kws.some((kw) => kw && lower.includes(kw.toLowerCase()))) {
      const coords: [number, number] | null = Array.isArray(entry.coords) && entry.coords.length === 2
        ? [Number(entry.coords[0]), Number(entry.coords[1])]
        : typeof entry.lon === 'number' && typeof entry.lat === 'number'
        ? [entry.lon, entry.lat]
        : typeof entry.lng === 'number' && typeof entry.lat === 'number'
        ? [entry.lng, entry.lat]
        : null;
      if (coords && Number.isFinite(coords[0]) && Number.isFinite(coords[1])) {
        return {
          coordinates: coords,
          countryCode: entry.countryCode || entry.country,
        };
      }
    }
  }
  return {
    coordinates: REGION_FALLBACK_COORDS[sourceRegion] || [20.0, 20.0],
    countryCode: sourceRegion.length === 2 ? sourceRegion : undefined,
  };
}

async function loadGazetteer(): Promise<GazetteerEntry[]> {
  try {
    const raw = await fs.readFile(path.resolve(process.cwd(), 'config', 'gazetteer.json'), 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === 'object') {
      return Object.entries(parsed).map(([name, val]) => ({
        keywords: [name],
        ...(val as Record<string, unknown>),
      }));
    }
  } catch {
    // optional fallback
  }
  return [];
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

async function upsertArticlesToSupabase(
  records: Array<NormalizedArticle & { alsoReportedBy: AlsoReportedSource[] }>
): Promise<boolean> {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !serviceKey) {
    console.log('Supabase service_role key not present; skipping DB upsert (dry-run mode).');
    return false;
  }

  const headers: Record<string, string> = {
    apikey: serviceKey,
    'Content-Type': 'application/json',
    Prefer: 'resolution=merge-duplicates,return=minimal',
  };
  if (serviceKey.split('.').length === 3) {
    headers.Authorization = `Bearer ${serviceKey}`;
  }

  const batchSize = 100;
  for (let i = 0; i < records.length; i += batchSize) {
    const batch = records.slice(i, i + batchSize).map((r) => ({
      id: r.id,
      title: r.title,
      summary: r.summary,
      source: r.sourceName,
      source_name: r.sourceName,
      source_domain: new URL(r.canonicalUrl).hostname.replace(/^www\./, ''),
      source_id: r.sourceId,
      tier: r.tier,
      topics: r.topics,
      state_affiliated: r.stateAffiliated,
      also_reported_by: r.alsoReportedBy,
      link: r.canonicalUrl,
      published_at: r.publishedAt,
      category: r.category,
      severity: r.severity,
      coordinates: r.coordinates,
      region: r.region,
      country_code: r.countryCode || null,
      niches: r.niches,
      confidence: 'CONFIRMED',
      origin_type: 'press',
    }));

    const res = await fetch(`${supabaseUrl}/rest/v1/articles?on_conflict=id`, {
      method: 'POST',
      headers,
      body: JSON.stringify(batch),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error(`Supabase upsert batch ${i}-${i + batch.length} failed (${res.status}): ${errText.slice(0, 200)}`);
      return false;
    }
  }

  // Prune records older than RETENTION_DAYS
  const cutoffIso = new Date(Date.now() - RETENTION_DAYS * ONE_DAY_MS).toISOString();
  await fetch(`${supabaseUrl}/rest/v1/articles?published_at=lt.${encodeURIComponent(cutoffIso)}`, {
    method: 'DELETE',
    headers,
  }).catch(() => {});

  return true;
}

async function main() {
  const started = Date.now();
  const lockPath = path.resolve(process.cwd(), 'config', 'feeds.lock.json');
  const cachePath = path.resolve(process.cwd(), '.cache', 'feed-http-cache.json');
  const healthOutPath = path.resolve(process.cwd(), 'public', 'data', 'ingest-health.json');

  const lockEntries = JSON.parse(await fs.readFile(lockPath, 'utf8')) as FeedLockEntry[];
  let httpCache: HttpCacheMap = {};
  try {
    httpCache = JSON.parse(await fs.readFile(cachePath, 'utf8')) as HttpCacheMap;
  } catch {
    httpCache = {};
  }

  const gazetteer = await loadGazetteer();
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
      status: lock?.status === 'ok' ? 'live' : lock?.status === 'error' ? 'error' : 'no-feed',
      lastSuccess: null,
      lastError: lock?.lastError ?? null,
      itemsLast24h: 0,
      itemsFetchedThisRun: 0,
    });
  }

  let failedOkFeeds = 0;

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
        health.status = 'error';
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
        const canonicalUrl = canonicalizeUrl(raw.link);
        if (!canonicalUrl) continue;

        const title = decodeHtmlEntities(raw.title).replace(/\s+/g, ' ').trim();
        if (!title || title.length < 6) continue;

        const dateRes = normalizePublishedDate(raw.pubDate, nowMs);
        if (dateRes.rejectedFuture) continue;

        const pubTs = Date.parse(dateRes.iso);
        if (pubTs < cutoffMs) continue;
        if (pubTs >= dayAgoMs) count24h++;

        const summary = sanitizeSnippet(raw.summary || title, 280) || title;
        const combined = `${title} ${summary}`;
        const geo = resolveGeo(combined, src.region, gazetteer);

        allItems.push({
          id: hashCanonicalUrl(canonicalUrl),
          canonicalUrl,
          title,
          summary,
          publishedAt: dateRes.iso,
          sourceId: src.id,
          sourceName: src.name,
          tier: src.tier,
          region: src.region,
          topics: src.topics,
          stateAffiliated: src.stateAffiliated,
          category: classifyCategory(combined, src.topics),
          severity: classifySeverity(combined),
          coordinates: geo.coordinates,
          countryCode: geo.countryCode,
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
      health.status = 'error';
      health.lastError = err instanceof Error ? err.message : String(err);
    }
  });

  const clustered = clusterFeedItems(allItems, 0.8);
  const runtimeMs = Date.now() - started;

  const summary: IngestHealthSummary = {
    generatedAt: new Date().toISOString(),
    runtimeMs,
    totalSources: NEWS_SOURCES.length,
    liveFeeds: Array.from(healthById.values()).filter((s) => s.status === 'live').length,
    noFeedCount: Array.from(healthById.values()).filter((s) => s.status === 'no-feed').length,
    errorFeeds: Array.from(healthById.values()).filter((s) => s.status === 'error').length,
    itemsFetched: allItems.length,
    clustersCount: clustered.length,
    sources: Array.from(healthById.values()),
  };

  await fs.mkdir(path.dirname(cachePath), { recursive: true });
  await fs.writeFile(cachePath, JSON.stringify(httpCache, null, 2) + '\n', 'utf8');

  await fs.mkdir(path.dirname(healthOutPath), { recursive: true });
  await fs.writeFile(healthOutPath, JSON.stringify(summary, null, 2) + '\n', 'utf8');

  await upsertArticlesToSupabase(clustered);

  const pibItems = clustered.filter((i) => i.sourceId === 'pib').slice(0, 3);
  console.log(
    `Ingest complete in ${(runtimeMs / 1000).toFixed(1)}s: live=${summary.liveFeeds}, errors=${summary.errorFeeds}, items=${summary.itemsFetched}, clusters=${summary.clustersCount}`
  );
  if (pibItems.length > 0) {
    console.log('PIB sample items:');
    for (const p of pibItems) {
      console.log(`  - ${p.title} | ${p.sourceName} | ${p.canonicalUrl} | ${p.publishedAt}`);
    }
  }

  const failureRatio = okLocks.length > 0 ? failedOkFeeds / okLocks.length : 0;
  if (failureRatio > 0.6) {
    console.error(`Aborted: ${(failureRatio * 100).toFixed(1)}% of live feeds failed (>60% threshold).`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Ingest failed:', err);
  process.exit(1);
});
