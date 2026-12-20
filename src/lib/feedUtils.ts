import { NEWS_SOURCES, TIER_PRIORITY, type SourceTier } from './newsSources';
import rawArticleIdPatterns from '../../config/article-id-patterns.json';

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
  identityKey?: string | null;
  snippetSimhash?: string | null;
}

export type ClusteredFeedItem<T extends ClusterableItem> = T & {
  alsoReportedBy: AlsoReportedSource[];
};

const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;
const SEVENTY_TWO_HOURS_MS = 72 * 60 * 60 * 1000;

interface ArticleIdPatternConfig {
  regex: string | null;
  flags?: string;
  description?: string;
}

const ARTICLE_ID_PATTERNS: Record<string, ArticleIdPatternConfig> =
  (rawArticleIdPatterns as { patterns?: Record<string, ArticleIdPatternConfig> })?.patterns ?? {};

const SITE_SUFFIX_NAMES = Array.from(
  new Set([
    ...NEWS_SOURCES.map((s) => s.name),
    'NDTV',
    'Reuters',
    'PTI',
    'ANI',
    'AFP',
    'AP',
    'The Hindu',
    'Hindustan Times',
    'HT',
    'Times of India',
    'TOI',
    'Economic Times',
    'ET',
    'Indian Express',
    'The Indian Express',
    'BBC',
    'BBC News',
    'Al Jazeera',
    'SCMP',
    'Mint',
    'Livemint',
    'Deccan Herald',
    'LiveLaw',
    'Bar and Bench',
    'Scroll',
    'ThePrint',
    'PIB',
    'Business Standard',
    'India Today',
  ])
)
  .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  .sort((a, b) => b.length - a.length);

const SITE_SUFFIX_RE = new RegExp(
  `\\s*(?:\\||-|–|—)\\s*(?:${SITE_SUFFIX_NAMES.join('|')})\\s*$`,
  'i'
);

const LEADING_TAG_RE =
  /^(?:live\s+updates?|live\s+blog|live|updated|update|watch|video|explained|breaking|exclusive|just\s+in|developing|opinion|analysis)\s*[:|\-–—]\s*/i;

export function normalizeTitleForDedupe(rawTitle: string): string {
  if (!rawTitle || typeof rawTitle !== 'string') return '';
  let t = decodeHtmlEntities(rawTitle)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\[[^\]]+\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip repeatable prefixes like "LIVE UPDATES: Watch: ..."
  for (let i = 0; i < 3; i++) {
    const next = t.replace(LEADING_TAG_RE, '').trim();
    if (next === t) break;
    t = next;
  }

  // Strip trailing site-name suffixes like " | NDTV", " - The Hindu"
  t = t.replace(SITE_SUFFIX_RE, '').trim();
  return t.replace(/\s+/g, ' ').trim();
}

export function extractArticleId(
  sourceId: string | undefined | null,
  url: string
): string | null {
  if (!url || typeof url !== 'string') return null;
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }

  const candidateKeys: string[] = [];
  if (sourceId) candidateKeys.push(sourceId);
  if (host === 'pib.gov.in' && !candidateKeys.includes('pib')) {
    candidateKeys.push('pib');
  }

  for (const key of candidateKeys) {
    const cfg = ARTICLE_ID_PATTERNS[key];
    if (!cfg || !cfg.regex) continue;
    try {
      const re = new RegExp(cfg.regex, cfg.flags || '');
      const m = url.match(re);
      if (m) {
        for (let i = 1; i < m.length; i++) {
          if (m[i]) return m[i];
        }
      }
    } catch {
      // ignore invalid regex
    }
  }
  return null;
}

export function isStableGuid(
  guid: string | undefined | null,
  title: string
): boolean {
  if (!guid || typeof guid !== 'string') return false;
  const trimmed = guid.trim();
  if (trimmed.length < 4) return false;
  const normGuid = normalizeTitleForDedupe(trimmed).toLowerCase();
  const normTitle = normalizeTitleForDedupe(title).toLowerCase();
  if (normGuid && normTitle && normGuid === normTitle) return false;
  if (/news\.google\.com|\/search\?(q|hl)=/i.test(trimmed)) return false;
  return true;
}

export interface ItemIdentityResult {
  identityKey: string;
  id: string;
  stableGuid: string | null;
  articleId: string | null;
}

export function computeItemIdentity(opts: {
  sourceId?: string | null;
  canonicalUrl: string;
  guid?: string | null;
  title?: string;
}): ItemIdentityResult {
  const src = opts.sourceId || 'unknown';
  const articleId = extractArticleId(src, opts.canonicalUrl);
  const stableGuid = isStableGuid(opts.guid, opts.title || '')
    ? opts.guid!.trim()
    : null;

  let identityKey: string;
  if (stableGuid) {
    // If guid is a URL that carries an article ID, prefer the source+articleId so slug/query tweaks match
    if (/^https?:\/\//i.test(stableGuid)) {
      const guidArtId = extractArticleId(src, stableGuid);
      if (guidArtId) {
        identityKey = `id:${src}:${guidArtId}`;
      } else {
        const canonGuid = canonicalizeUrl(stableGuid) || stableGuid;
        identityKey = `guid:${src}:${canonGuid}`;
      }
    } else {
      identityKey = `guid:${src}:${stableGuid}`;
    }
  } else if (articleId) {
    identityKey = `id:${src}:${articleId}`;
  } else {
    identityKey = `url:${opts.canonicalUrl}`;
  }

  return {
    identityKey,
    id: hashCanonicalUrl(identityKey),
    stableGuid,
    articleId,
  };
}

export function overlapCoefficient(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  const intersection = countSharedTokens(a, b);
  return intersection / Math.min(a.size, b.size);
}

const NUMBER_WORDS: Record<string, string> = {
  zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5',
  six: '6', seven: '7', eight: '8', nine: '9', ten: '10',
  eleven: '11', twelve: '12', thirteen: '13', fourteen: '14', fifteen: '15',
  sixteen: '16', seventeen: '17', eighteen: '18', nineteen: '19', twenty: '20',
  thirty: '30', forty: '40', fifty: '50', sixty: '60', seventy: '70',
  eighty: '80', ninety: '90', hundred: '100',
};

function extractNormalizedNumbers(title: string): Set<string> {
  const norm = normalizeTitleForDedupe(title).toLowerCase();
  const nums = new Set<string>();
  const digitMatches = norm.match(/\b\d+(?:\.\d+)?\b/g) || [];
  for (const d of digitMatches) nums.add(d);
  for (const word of norm.split(/\s+/)) {
    const clean = word.replace(/[^a-z-]/g, '');
    if (NUMBER_WORDS[clean]) {
      nums.add(NUMBER_WORDS[clean]);
    } else if (clean.includes('-')) {
      const parts = clean.split('-');
      if (parts.length === 2 && NUMBER_WORDS[parts[0]] && NUMBER_WORDS[parts[1]]) {
        const val = Number(NUMBER_WORDS[parts[0]]) + Number(NUMBER_WORDS[parts[1]]);
        if (Number.isFinite(val)) nums.add(String(val));
      }
    }
  }
  return nums;
}

export function titlesDifferInNumbersOrEntities(
  titleA: string,
  titleB: string
): boolean {
  const numsA = extractNormalizedNumbers(titleA);
  const numsB = extractNormalizedNumbers(titleB);
  if (numsA.size > 0 && numsB.size > 0) {
    if (numsA.size !== numsB.size) return true;
    for (const n of numsA) {
      if (!numsB.has(n)) return true;
    }
  }

  const normA = normalizeTitleForDedupe(titleA);
  const normB = normalizeTitleForDedupe(titleB);
  const entA = extractEntityTokens(normA);
  const entB = extractEntityTokens(normB);
  if (entA.size > 0 && entB.size > 0) {
    const tokA = tokenizeTitle(normA);
    const tokB = tokenizeTitle(normB);
    const nonNumOnlyA = [...entA].filter((e) => !entB.has(e) && !tokB.has(e) && !/^\d/.test(e));
    const nonNumOnlyB = [...entB].filter((e) => !entA.has(e) && !tokA.has(e) && !/^\d/.test(e));
    if (nonNumOnlyA.length > 0 && nonNumOnlyB.length > 0) {
      const shared = countSharedTokens(entA, entB);
      if (shared === 0 || shared <= Math.min(entA.size, entB.size) - 1) {
        return true;
      }
    }
  }
  return false;
}

function fnv1a64(input: string): bigint {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < input.length; i++) {
    hash ^= BigInt(input.charCodeAt(i));
    hash = (hash * prime) & mask;
  }
  return hash;
}

export function computeSnippetSimHash(snippet: string): string | null {
  if (!snippet || typeof snippet !== 'string') return null;
  const clean = sanitizeSnippet(snippet, 280)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (clean.length < 60) return null;

  const words = clean
    .split(' ')
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
  if (words.length < 3) return null;

  const v = new Int32Array(64);
  for (let i = 0; i <= words.length - 3; i++) {
    const shingle = `${words[i]} ${words[i + 1]} ${words[i + 2]}`;
    const h = fnv1a64(shingle);
    for (let bit = 0; bit < 64; bit++) {
      if ((h >> BigInt(bit)) & 1n) {
        v[bit] += 1;
      } else {
        v[bit] -= 1;
      }
    }
  }

  let simhash = 0n;
  for (let bit = 0; bit < 64; bit++) {
    if (v[bit] > 0) {
      simhash |= 1n << BigInt(bit);
    }
  }
  return simhash.toString(16).padStart(16, '0');
}

export function simhashHammingDistance(hexA: string, hexB: string): number {
  if (!hexA || !hexB) return 64;
  let xor = BigInt(`0x${hexA}`) ^ BigInt(`0x${hexB}`);
  let dist = 0;
  while (xor > 0n) {
    dist += Number(xor & 1n);
    xor >>= 1n;
  }
  return dist;
}

export function areSameSourceNearDuplicates(
  a: { title: string; publishedAt: string; snippetSimhash?: string | null; identityKey?: string | null },
  b: { title: string; publishedAt: string; snippetSimhash?: string | null; identityKey?: string | null },
  windowMs: number = SEVENTY_TWO_HOURS_MS
): boolean {
  if (a.identityKey && b.identityKey && a.identityKey === b.identityKey) {
    return true;
  }
  const ta = Date.parse(a.publishedAt) || 0;
  const tb = Date.parse(b.publishedAt) || 0;
  if (Math.abs(ta - tb) > windowMs) return false;

  if (titlesDifferInNumbersOrEntities(a.title, b.title)) {
    return false;
  }

  const tokA = tokenizeTitle(normalizeTitleForDedupe(a.title));
  const tokB = tokenizeTitle(normalizeTitleForDedupe(b.title));
  if (
    tokA.size >= 3 &&
    tokB.size >= 3 &&
    overlapCoefficient(tokA, tokB) >= 0.75 &&
    jaccardSimilarity(tokA, tokB) >= 0.55
  ) {
    return true;
  }

  if (a.snippetSimhash && b.snippetSimhash) {
    if (simhashHammingDistance(a.snippetSimhash, b.snippetSimhash) <= 3) {
      return true;
    }
  }
  return false;
}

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
  // 1. Exact identityKey & canonical URL deduplication
  const byKey = new Map<string, T>();
  for (const item of items) {
    const key = item.identityKey || item.canonicalUrl || item.id;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, item);
    } else if (
      (TIER_PRIORITY[item.tier] ?? 0) > (TIER_PRIORITY[existing.tier] ?? 0)
    ) {
      byKey.set(key, item);
    }
  }

  const deduped = Array.from(byKey.values());
  const tokenized = deduped.map((item) => {
    const normTitle = normalizeTitleForDedupe(item.title);
    return {
      item,
      tokens: tokenizeTitle(normTitle),
      entities: extractEntityTokens(normTitle),
      ts: Date.parse(item.publishedAt) || 0,
    };
  });

  const clusters: Array<typeof tokenized> = [];

  for (const entry of tokenized) {
    let matchedCluster: typeof tokenized | null = null;
    for (const cluster of clusters) {
      const rep = cluster[0];
      if (Math.abs(entry.ts - rep.ts) > SEVENTY_TWO_HOURS_MS) continue;
      if (titlesDifferInNumbersOrEntities(entry.item.title, rep.item.title)) {
        continue;
      }

      const isSameSource = entry.item.sourceId === rep.item.sourceId;
      if (!isSameSource && entry.item.snippetSimhash && rep.item.snippetSimhash) {
        if (simhashHammingDistance(entry.item.snippetSimhash, rep.item.snippetSimhash) <= 3) {
          matchedCluster = cluster;
          break;
        }
      }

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
