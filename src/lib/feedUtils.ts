import { TIER_PRIORITY, type SourceTier } from './newsSources';

const TRACKING_PARAM_PREFIXES = ['utm_'];
const TRACKING_PARAM_EXACT = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'gbraid',
  'wbraid',
  'mc_cid',
  'mc_eid',
  'igshid',
  'yclid',
  '_ga',
  '_gl',
  'spm',
  'mkt_tok',
  'ocid',
  'ncid',
  'cmpid',
]);

const RAW_MEDIA_HOST_RE =
  /(^|\.)(i\.redd\.it|v\.redd\.it|i\.imgur\.com|imgur\.com|4chan\.org|4channel\.org|4cdn\.org|redgifs\.com|streamable\.com|giphy\.com)$/i;
const RAW_MEDIA_EXT_RE =
  /\.(mp4|webm|mov|avi|mkv|jpg|jpeg|png|gif|webp|bmp)(\?|#|$)/i;

export function canonicalizeUrl(rawUrl: string): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (!host) return null;

  if (
    host === 'news.google.com' ||
    host.endsWith('.news.google.com') ||
    RAW_MEDIA_HOST_RE.test(host) ||
    RAW_MEDIA_EXT_RE.test(parsed.pathname)
  ) {
    return null;
  }

  const lowerFull = trimmed.toLowerCase();
  if (lowerFull.includes('/search?q=') || lowerFull.includes('/search?hl=')) {
    return null;
  }

  // Strip tracking query params while preserving meaningful ones (e.g. ?PRID=123)
  const keysToDelete: string[] = [];
  parsed.searchParams.forEach((_val, key) => {
    const lk = key.toLowerCase();
    if (
      TRACKING_PARAM_EXACT.has(lk) ||
      TRACKING_PARAM_PREFIXES.some((p) => lk.startsWith(p))
    ) {
      keysToDelete.push(key);
    }
  });
  for (const k of keysToDelete) {
    parsed.searchParams.delete(k);
  }

  parsed.hash = '';
  return parsed.toString();
}

export function hashCanonicalUrl(canonicalUrl: string): string {
  // Deterministic 64-bit FNV-1a dual-pass hex digest (16 chars)
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < canonicalUrl.length; i++) {
    const c = canonicalUrl.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  const p1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const p2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${p1}${p2}`;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
};

export function decodeHtmlEntities(input: string): string {
  if (!input) return '';
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/&([a-zA-Z]+);/g, (m, name) => NAMED_ENTITIES[name] ?? m);
}

export function sanitizeSnippet(raw: string, maxLen = 280): string {
  if (!raw || typeof raw !== 'string') return '';
  const withoutScripts = raw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ');
  const withoutTags = withoutScripts.replace(/<[^>]+>/g, ' ');
  const decoded = decodeHtmlEntities(withoutTags);
  const collapsed = decoded.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLen) return collapsed;
  return `${collapsed.slice(0, Math.max(0, maxLen - 3)).trimEnd()}...`;
}

export interface NormalizedDateResult {
  iso: string;
  fromFallback: boolean;
  rejectedFuture: boolean;
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export function normalizePublishedDate(
  rawDate: string | undefined | null,
  nowMs: number = Date.now()
): NormalizedDateResult {
  const fallbackIso = new Date(nowMs).toISOString();
  if (!rawDate || typeof rawDate !== 'string' || !rawDate.trim()) {
    return { iso: fallbackIso, fromFallback: true, rejectedFuture: false };
  }

  const parsedMs = Date.parse(rawDate.trim());
  if (!Number.isFinite(parsedMs)) {
    return { iso: fallbackIso, fromFallback: true, rejectedFuture: false };
  }

  if (parsedMs - nowMs > ONE_DAY_MS) {
    return { iso: fallbackIso, fromFallback: true, rejectedFuture: true };
  }

  return {
    iso: new Date(parsedMs).toISOString(),
    fromFallback: false,
    rejectedFuture: false,
  };
}

const STOP_WORDS = new Set([
  'the',
  'a',
  'an',
  'and',
  'or',
  'of',
  'to',
  'in',
  'on',
  'for',
  'with',
  'by',
  'at',
  'from',
  'as',
  'is',
  'are',
  'was',
  'were',
  'be',
  'that',
  'this',
  'it',
  'its',
  'over',
  'after',
  'amid',
  'says',
  'say',
]);

export function tokenizeTitle(title: string): Set<string> {
  const normalized = decodeHtmlEntities(title)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
  return new Set(normalized);
}

export function extractEntityTokens(title: string): Set<string> {
  const decoded = decodeHtmlEntities(title);
  const rawWords = decoded.split(/[\s,;:()[\]"'“”‘’/]+/).filter(Boolean);
  const entities = new Set<string>();
  for (const raw of rawWords) {
    const clean = raw.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9-]+$/g, '');
    if (clean.length < 2) continue;
    const lower = clean.toLowerCase();
    if (STOP_WORDS.has(lower)) continue;
    const hasDigit = /\d/.test(clean);
    const isAcronym = /^[A-Z0-9-]{2,}$/.test(clean);
    const isCapitalized = /^[A-Z][a-zA-Z0-9-]{1,}$/.test(clean);
    if (hasDigit || isAcronym || isCapitalized) {
      entities.add(lower);
    }
  }
  return entities;
}

export function countSharedTokens(a: Set<string>, b: Set<string>): number {
  let count = 0;
  for (const t of a) {
    if (b.has(t)) count++;
  }
  return count;
}

export function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export interface AlsoReportedSource {
  sourceId: string;
  sourceName: string;
  tier: SourceTier;
  link: string;
}

export interface ClusterableItem {
  id: string;
  canonicalUrl: string;
  title: string;
  publishedAt: string;
  sourceId: string;
  sourceName: string;
  tier: SourceTier;
}

export type ClusteredFeedItem<T extends ClusterableItem> = T & {
  alsoReportedBy: AlsoReportedSource[];
};

const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;

export function selectPrimaryByTier<T extends ClusterableItem>(items: T[]): T {
  const sorted = [...items].sort((a, b) => {
    const pDiff = (TIER_PRIORITY[b.tier] ?? 0) - (TIER_PRIORITY[a.tier] ?? 0);
    if (pDiff !== 0) return pDiff;
    const ta = Date.parse(a.publishedAt) || 0;
    const tb = Date.parse(b.publishedAt) || 0;
    if (ta !== tb) return tb - ta;
    return a.id.localeCompare(b.id);
  });
  return sorted[0];
}

export function clusterFeedItems<T extends ClusterableItem>(
  items: T[],
  similarityThreshold = 0.58,
  minSharedEntities = 2
): ClusteredFeedItem<T>[] {
  // 1. Exact canonical URL deduplication
  const byCanonical = new Map<string, T>();
  for (const item of items) {
    const existing = byCanonical.get(item.canonicalUrl);
    if (!existing) {
      byCanonical.set(item.canonicalUrl, item);
    } else if (
      (TIER_PRIORITY[item.tier] ?? 0) > (TIER_PRIORITY[existing.tier] ?? 0)
    ) {
      byCanonical.set(item.canonicalUrl, item);
    }
  }

  const deduped = Array.from(byCanonical.values());
  const tokenized = deduped.map((item) => ({
    item,
    tokens: tokenizeTitle(item.title),
    entities: extractEntityTokens(item.title),
    ts: Date.parse(item.publishedAt) || 0,
  }));

  const clusters: Array<typeof tokenized> = [];

  for (const entry of tokenized) {
    let matchedCluster: typeof tokenized | null = null;
    for (const cluster of clusters) {
      const rep = cluster[0];
      if (Math.abs(entry.ts - rep.ts) > FORTY_EIGHT_HOURS_MS) continue;
      const sim = jaccardSimilarity(entry.tokens, rep.tokens);
      const sharedEntities = countSharedTokens(entry.entities, rep.entities);
      if (sim >= similarityThreshold && sharedEntities >= minSharedEntities) {
        matchedCluster = cluster;
        break;
      }
    }
    if (matchedCluster) {
      matchedCluster.push(entry);
    } else {
      clusters.push([entry]);
    }
  }

  return clusters.map((group) => {
    const groupItems = group.map((g) => g.item);
    const primary = selectPrimaryByTier(groupItems);
    const seenSources = new Set<string>([primary.sourceId]);
    const alsoReportedBy: AlsoReportedSource[] = [];

    for (const member of groupItems) {
      if (member.id === primary.id || seenSources.has(member.sourceId)) {
        continue;
      }
      seenSources.add(member.sourceId);
      alsoReportedBy.push({
        sourceId: member.sourceId,
        sourceName: member.sourceName,
        tier: member.tier,
        link: member.canonicalUrl,
      });
    }

    return {
      ...primary,
      alsoReportedBy,
    };
  });
}
