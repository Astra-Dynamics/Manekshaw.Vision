import { createHash } from 'crypto';
import { createRequire } from 'module';
import type { SourceTier } from '../src/lib/newsSources';
import type { AlsoReportedSource } from '../src/lib/feedUtils';
import {
  HARD_SUPABASE_TIMEOUT_MS,
  fetchWithTimeout,
  readIngestHeartbeat,
  readSnapshotWithFallback,
  writeSnapshotThrough,
  type IngestHeartbeatStatus,
  type SnapshotMeta,
  type SnapshotSource,
} from './_snapshots.js';

interface RegistrySourceEntry {
  id: string;
  name: string;
  domains: string[];
  tier: SourceTier;
  topics: string[];
  stateAffiliated: boolean;
}

const require = createRequire(import.meta.url);
let REGISTRY_SOURCES: RegistrySourceEntry[] = [];
try {
  REGISTRY_SOURCES = require('../config/news-sources.json') as RegistrySourceEntry[];
} catch {
  REGISTRY_SOURCES = [];
}

function sourceForUrl(url: string): RegistrySourceEntry | undefined {
  if (!url || typeof url !== 'string') return undefined;
  let host: string;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
    host = parsed.hostname.trim().toLowerCase().replace(/^www\./, '');
  } catch {
    return undefined;
  }
  if (!host) return undefined;
  let bestMatch: { source: RegistrySourceEntry; domainLen: number } | undefined;
  for (const src of REGISTRY_SOURCES) {
    for (const rawDomain of src.domains || []) {
      const domain = rawDomain.trim().toLowerCase().replace(/^www\./, '');
      if (host === domain || host.endsWith(`.${domain}`)) {
        if (!bestMatch || domain.length > bestMatch.domainLen) {
          bestMatch = { source: src, domainLen: domain.length };
        }
      }
    }
  }
  return bestMatch?.source;
}

// Standard Vercel Serverless Function request & response interfaces
export interface VercelRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  query: Record<string, string | string[] | undefined>;
  body?: any;
}

export interface VercelResponse {
  status(code: number): VercelResponse;
  json(body: any): VercelResponse;
  setHeader(name: string, value: string | number | readonly string[]): VercelResponse;
  end(chunk?: any): VercelResponse;
}

export interface IntelNewsItem {
  id: string;
  title: string;
  summary: string;
  source: string;
  sourceName?: string;   // publisher display name e.g. "Reuters"
  sourceUrl?: string;    // canonical article URL (no google/search fallback)
  timeAgo: string;
  publishedAt?: string;
  category: 'military' | 'geopolitical' | 'cyber' | 'natural' | 'economic';
  severity: 'critical' | 'high' | 'medium' | 'low';
  coordinates?: [number, number];
  relatedHotspot?: string;
  region?: string;
  countryCode?: string;
  link?: string;         // same as sourceUrl – kept for backwards compat
  niches?: string[];
  confidence?: 'CONFIRMED' | 'POSSIBILITY' | 'REPORTED';
  trendVelocity?: number;
  originType?: 'press' | 'indie' | 'community';
  platformCount?: number;
  sourceId?: string;
  tier?: SourceTier;
  topics?: string[];
  stateAffiliated?: boolean;
  viaPib?: boolean;
  alsoReportedBy?: AlsoReportedSource[];
  brief?: string;        // one-line event dispatch (<=110 chars), written by the judge step
  place?: string;        // where it happened, as text (may exist without coordinates)
  eventType?: string;
  significance?: number; // 3-5 for key events
  outletCount?: number;  // independent outlets reporting it (>=1)
  score?: number;        // raw importance (niche views sort by it)
  rankInDay?: number;    // position in the day's region/category-diversified order (the All view sorts by it)
}

export interface IntelHotspot {
  id: string;
  name: string;
  coordinates: [number, number];
  escalationScore: number;
  escalationTrend: 'escalating' | 'stable' | 'de-escalating';
  escalationDelta?: string;
  region?: string;
  countryCode?: string;
  telemetry?: Record<string, any>;
  description: string;
  whyItMatters: string;
}

export interface ConflictZoneFeature {
  id: string;
  name: string;
  center: [number, number];
  coords: [number, number][];
  intensity: 'critical' | 'high' | 'medium' | 'low';
  parties: string[];
  description: string;
  updatedAt: string;
}

export interface CorroboratedIntelCluster {
  id: string;
  headline: string;
  summary: string;
  confidence: 'CONFIRMED' | 'REPORTED';
  category: string;
  severity: string;
  coordinates: [number, number];
  relatedHotspot?: string;
  countryCode?: string;
  sources: string[];
  first_seen: string;
  last_updated: string;
  article_count: number;
}

// In-Memory Baseline Fallbacks (Self-contained, zero external imports)
// Marked explicitly as Offline Archive — never fabricated as "12m ago"
const BASELINE_DISPATCHES: IntelNewsItem[] = [
  {
    id: 'base_me_1',
    title: 'CENTCOM: Coalition Destroyers Intercept Dual Anti-Ship Ballistic Missiles Over Bab-el-Mandeb',
    summary: 'Arleigh Burke-class guided missile destroyers operating in southern Red Sea engaged two ASBMs launched from coastal launch pads near Al-Hudaydah; zero commercial casualties reported.',
    source: 'CENTCOM Media Operations / Reuters',
    timeAgo: 'Offline Archive',
    category: 'military',
    severity: 'critical',
    region: 'middle-east',
    countryCode: 'YE',
    coordinates: [43.1, 13.5],
    relatedHotspot: 'red_sea_bab_el_mandeb',
    link: 'https://www.centcom.mil/MEDIA/PRESS-RELEASES/'
  },
  {
    id: 'base_me_2',
    title: 'IRGC Navy Deploys Fast-Attack Catamarans in Strait of Hormuz Separation Scheme',
    summary: 'Maritime trade telemetry indicates Iranian naval speedboats shadowing VLCC crude carriers passing east of Ras Musandam peninsula; UKMTO issues advisory 024.',
    source: 'UKMTO / Lloyd\'s List Maritime',
    timeAgo: 'Offline Archive',
    category: 'military',
    severity: 'high',
    region: 'middle-east',
    countryCode: 'IR',
    coordinates: [56.35, 26.55],
    relatedHotspot: 'strait_of_hormuz',
    link: 'https://www.ukmto.org/indian-ocean-region/recent-incidents'
  },
  {
    id: 'base_tw_1',
    title: 'Taiwan MND Detects 32 PLA Aircraft and 7 PLAN Vessels in Southwestern ADIZ Incursions',
    summary: 'J-16 multirole strike fighters and Y-8 ASW aircraft conducted combat air patrols crossing the median line; RoCAF CAP sorties scrambled and land-based missile systems tracked movements.',
    source: 'Ministry of National Defense R.O.C.',
    timeAgo: 'Offline Archive',
    category: 'military',
    severity: 'high',
    region: 'indo-pacific',
    countryCode: 'TW',
    coordinates: [119.5, 23.5],
    relatedHotspot: 'taiwan_strait',
    link: 'https://www.mnd.gov.tw/english/'
  },
  {
    id: 'base_in_1',
    title: 'Indian Army & PLA Conclude Disengagement Patrol Verification at Depsang and Demchok',
    summary: '14 Corps ground commanders verify coordinated verification patrols across Y-Junction and Charding Nullah sectors in Eastern Ladakh under bilateral border disengagement framework.',
    source: 'HQ Northern Command (Udhampur) / ANI',
    timeAgo: 'Offline Archive',
    category: 'geopolitical',
    severity: 'medium',
    region: 'india',
    countryCode: 'IN',
    coordinates: [78.1, 35.2],
    relatedHotspot: 'ladakh_line_of_actual_control',
    link: 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2080000'
  },
  {
    id: 'base_eu_1',
    title: 'General Staff of AFU Reports Standoff Drone Strikes on Russian Fuel Terminal in Feodosia',
    summary: 'Ukrainian long-range strike drones targeted oil transshipment hub in occupied Crimea; satellite telemetry indicates multi-tank conflagration along marine export pier.',
    source: 'General Staff of the Armed Forces of Ukraine / Reuters',
    timeAgo: 'Offline Archive',
    category: 'military',
    severity: 'critical',
    region: 'europe',
    countryCode: 'UA',
    coordinates: [35.38, 45.03],
    relatedHotspot: 'crimea_black_sea',
    link: 'https://www.mil.gov.ua/en/news/'
  }
];

const BASELINE_HOTSPOTS: IntelHotspot[] = [
  {
    id: 'strait_of_hormuz',
    name: 'Strait of Hormuz',
    coordinates: [56.35, 26.55],
    escalationScore: 82,
    escalationTrend: 'escalating',
    escalationDelta: '▲ +4',
    region: 'Middle East',
    countryCode: 'IR',
    description: 'Chokepoint for 21% of global petroleum liquids consumption; persistent IRGC fast-boat swarm activity.',
    whyItMatters: 'Any sustained closure would disrupt global maritime energy flows within 48 hours.'
  },
  {
    id: 'red_sea_bab_el_mandeb',
    name: 'Bab-el-Mandeb & Southern Red Sea',
    coordinates: [43.35, 12.58],
    escalationScore: 88,
    escalationTrend: 'escalating',
    escalationDelta: '▲ +6',
    region: 'Middle East',
    countryCode: 'YE',
    description: 'Houthi ASBM and USV anti-shipping corridor targeting commercial container traffic.',
    whyItMatters: 'Over 60% of Suez Canal container shipping diverted around the Cape of Good Hope.'
  },
  {
    id: 'taiwan_strait',
    name: 'Taiwan Strait & Bashi Channel',
    coordinates: [119.5, 23.5],
    escalationScore: 78,
    escalationTrend: 'stable',
    escalationDelta: '▲ +1',
    region: 'Indo-Pacific',
    countryCode: 'TW',
    description: 'Frequent PLA Air Force and Navy joint combat readiness patrols crossing median line.',
    whyItMatters: 'Global semiconductor manufacturing and East Asian maritime shipping artery.'
  },
  {
    id: 'ladakh_line_of_actual_control',
    name: 'Line of Actual Control (Ladakh / SOI)',
    coordinates: [78.1, 35.2],
    escalationScore: 54,
    escalationTrend: 'de-escalating',
    escalationDelta: '▼ -3',
    region: 'India / South Asia',
    countryCode: 'IN',
    description: 'High-altitude militarized border sector; structured disengagement patrols at Depsang & Demchok.',
    whyItMatters: 'Primary contested frontier between two nuclear-armed Asian powers.'
  },
  {
    id: 'donbas_frontline',
    name: 'Eastern Ukraine Frontline (Pokrovsk / Donbas)',
    coordinates: [37.18, 48.28],
    escalationScore: 94,
    escalationTrend: 'escalating',
    escalationDelta: '▲ +8',
    region: 'Eastern Europe',
    countryCode: 'UA',
    description: 'Intense glide-bomb attacks and motorized assault operations along Pokrovsk-Kurakhove axis.',
    whyItMatters: 'Logistical hub controlling access to central Ukraine defense industrial centers.'
  }
];

const BASELINE_CONFLICTS: ConflictZoneFeature[] = [
  {
    id: 'ukraine_war',
    name: 'Russo-Ukrainian War',
    center: [36.5, 48.5],
    coords: [[30.0, 51.5], [38.5, 49.5], [37.5, 47.0], [33.5, 46.0], [30.0, 51.5]],
    intensity: 'critical',
    parties: ['Ukraine (Armed Forces)', 'Russian Federation'],
    description: 'Full-scale high-intensity conventional interstate armed conflict along 1,000 km frontline.',
    updatedAt: new Date().toISOString()
  },
  {
    id: 'israel_gaza_lebanon',
    name: 'Israel - Regional Theater Conflict',
    center: [35.2, 32.5],
    coords: [[34.2, 31.2], [35.6, 33.3], [36.2, 34.0], [35.0, 31.5], [34.2, 31.2]],
    intensity: 'critical',
    parties: ['Israel (IDF)', 'Hezbollah', 'Hamas', 'Yemen Houthis'],
    description: 'Multi-front active warfare encompassing southern Lebanon, Bekaa Valley, and Gaza.',
    updatedAt: new Date().toISOString()
  }
];

function formatRelativeTime(isoString?: string): string {
  if (!isoString) return 'Recent';
  const diffSec = Math.floor((Date.now() - new Date(isoString).getTime()) / 1000);
  if (isNaN(diffSec) || diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}h ago`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay}d ago`;
}

function computeETag(payload: unknown): string {
  const content = JSON.stringify(payload);
  const hash = createHash('sha1').update(content).digest('hex').slice(0, 16);
  return `W/"${hash}"`;
}

const TIME_LIMITS: Record<string, number> = {
  '1h': 1 * 60 * 60 * 1000,
  '6h': 6 * 60 * 60 * 1000,
  '24h': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
};

function buildSupabaseHeaders(key: string): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: key,
    Accept: 'application/json'
  };
  if (key.split('.').length === 3) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

const FEED_STOP_WORDS = new Set([
  'the','a','an','and','or','of','to','in','on','at','for','with','by','from','as',
  'is','are','was','were','be','that','this','it','its','over','after','amid','says','say',
]);

function normalizeTitleReadTime(raw: string): string {
  if (!raw) return '';
  let t = raw
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\[[^\]]+\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  for (let i = 0; i < 3; i++) {
    const next = t.replace(/^(?:live\s+updates?|live\s+blog|live|updated|update|watch|video|explained|breaking|exclusive|just\s+in|developing|opinion|analysis)\s*[:|\-–—]\s*/i, '').trim();
    if (next === t) break;
    t = next;
  }
  t = t.replace(/\s*(?:\||-|–|—)\s*(?:NDTV|Reuters|PTI|ANI|AFP|AP|The Hindu|Hindustan Times|HT|Times of India|TOI|Economic Times|ET|Indian Express|The Indian Express|BBC|BBC News|Al Jazeera|SCMP|Mint|Livemint|Deccan Herald|LiveLaw|Bar and Bench|Scroll|ThePrint|PIB|Business Standard|India Today)\s*$/i, '').trim();
  return t;
}

function titleTokensReadTime(title: string): Set<string> {
  return new Set(
    normalizeTitleReadTime(title)
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2 && !FEED_STOP_WORDS.has(w))
  );
}

function entityTokensReadTime(title: string): Set<string> {
  const words = normalizeTitleReadTime(title).split(/[\s,;:()[\]"'“”‘’/]+/).filter(Boolean);
  const out = new Set<string>();
  for (const w of words) {
    const clean = w.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9-]+$/g, '');
    if (clean.length < 2) continue;
    const lower = clean.toLowerCase();
    if (FEED_STOP_WORDS.has(lower)) continue;
    if (/\d/.test(clean) || /^[A-Z0-9-]{2,}$/.test(clean) || /^[A-Z][a-zA-Z0-9-]{1,}$/.test(clean)) {
      out.add(lower);
    }
  }
  return out;
}

function numbersDifferReadTime(a: string, b: string): boolean {
  const na = new Set((normalizeTitleReadTime(a).toLowerCase().match(/\b\d+(?:\.\d+)?\b/g) || []));
  const nb = new Set((normalizeTitleReadTime(b).toLowerCase().match(/\b\d+(?:\.\d+)?\b/g) || []));
  if (na.size > 0 && nb.size > 0) {
    if (na.size !== nb.size) return true;
    for (const n of na) if (!nb.has(n)) return true;
  }
  const ea = entityTokensReadTime(a);
  const eb = entityTokensReadTime(b);
  if (ea.size > 0 && eb.size > 0) {
    const onlyA = [...ea].filter((e) => !eb.has(e) && !/^\d/.test(e));
    const onlyB = [...eb].filter((e) => !ea.has(e) && !/^\d/.test(e));
    if (onlyA.length > 0 && onlyB.length > 0) return true;
  }
  return false;
}

const READ_TIER_PRIORITY: Record<string, number> = {
  official: 7, wire: 6, specialist: 5, media: 4, analysis: 3, 'think-tank': 2, 'state-media': 1,
};

export function dedupeFeedPage<T extends IntelNewsItem & { identityKey?: string | null }>(items: T[]): T[] {
  const seenIdentity = new Set<string>();
  const seenUrls = new Set<string>();
  const kept: Array<{ item: T; tokens: Set<string>; entities: Set<string>; ts: number }> = [];

  for (const item of items) {
    const urlKey = (item.sourceUrl || item.link || '').trim().toLowerCase().replace(/#.*$/, '');
    const idKey = item.identityKey ? String(item.identityKey) : '';
    if (idKey && seenIdentity.has(idKey)) continue;
    if (urlKey && seenUrls.has(urlKey)) continue;

    const tokens = titleTokensReadTime(item.title);
    const entities = entityTokensReadTime(item.title);
    const ts = item.publishedAt ? Date.parse(item.publishedAt) || 0 : 0;

    let duplicateOf: (typeof kept)[number] | null = null;
    for (const prev of kept) {
      if (ts && prev.ts && Math.abs(ts - prev.ts) > 72 * 3600 * 1000) continue;
      if (numbersDifferReadTime(item.title, prev.item.title)) continue;

      let inter = 0;
      for (const t of tokens) if (prev.tokens.has(t)) inter++;
      const minSize = Math.min(tokens.size, prev.tokens.size);
      const unionSize = tokens.size + prev.tokens.size - inter;
      const overlap = minSize > 0 ? inter / minSize : 0;
      const jaccard = unionSize > 0 ? inter / unionSize : 0;
      let sharedEnt = 0;
      for (const e of entities) if (prev.entities.has(e)) sharedEnt++;

      const sameSource =
        (item.sourceId && prev.item.sourceId && item.sourceId === prev.item.sourceId) ||
        (item.sourceName && prev.item.sourceName && item.sourceName === prev.item.sourceName);

      if ((sameSource && overlap >= 0.75) || (!sameSource && jaccard >= 0.58 && sharedEnt >= 2)) {
        duplicateOf = prev;
        break;
      }
    }

    if (duplicateOf) {
      const pTier = READ_TIER_PRIORITY[duplicateOf.item.tier || 'media'] ?? 4;
      const cTier = READ_TIER_PRIORITY[item.tier || 'media'] ?? 4;
      if (
        item.sourceId &&
        item.sourceId !== duplicateOf.item.sourceId &&
        (item.sourceUrl || item.link)
      ) {
        const list = duplicateOf.item.alsoReportedBy ? [...duplicateOf.item.alsoReportedBy] : [];
        if (!list.some((a) => a.sourceId === item.sourceId)) {
          list.push({
            sourceId: item.sourceId,
            sourceName: item.sourceName || item.source,
            tier: item.tier || 'media',
            link: item.sourceUrl || item.link || '',
          });
          duplicateOf.item.alsoReportedBy = list;
        }
      }
      if (cTier > pTier && item.sourceId && duplicateOf.item.sourceId !== item.sourceId) {
        // Keep existing primary position in sorted feed, only upgrade metadata if needed
      }
      continue;
    }

    if (idKey) seenIdentity.add(idKey);
    if (urlKey) seenUrls.add(urlKey);
    kept.push({ item, tokens, entities, ts });
  }

  return kept.map((k) => k.item);
}


// ====================================================================
// Key-event selection (kept in sync with src/lib/keyEvents.ts by a parity test;
// API functions cannot import runtime code from src/ under "type": "module").
// ====================================================================
const TIER_BONUS: Record<string, number> = {
  official: 6, wire: 6, specialist: 4, media: 2, analysis: 1, 'think-tank': 1, 'state-media': 0,
};
export function eventScore(e: { significance: number; outletCount: number; tier?: string }): number {
  return e.significance * 10 + Math.min(Math.max(e.outletCount, 1), 4) * 8 + (TIER_BONUS[e.tier || 'media'] ?? 2);
}
export const DIGEST_DEPTH_PER_DAY: Record<string, number> = { '1h': 12, '6h': 20, '24h': 24, '7d': 18, '30d': 10 };
export const DIGEST_TOTAL_CAP: Record<string, number> = { '1h': 12, '6h': 30, '24h': 48, '7d': 130, '30d': 260 };
const REGION_PENALTY = 7;
const CATEGORY_PENALTY = 4;
const NICHE_MIN_PER_DAY = 3;

/** Calendar day (YYYY-MM-DD) of an instant in the viewer's timezone (minutes east of UTC). */
export function localDayKey(iso: string, tzMinutes: number): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return 'unknown';
  return new Date(t + tzMinutes * 60000).toISOString().slice(0, 10);
}

export interface DigestInput {
  id: string;
  significance?: number;
  outletCount?: number;
  tier?: string;
  publishedAt?: string;
  region?: string;
  category?: string;
  niches?: string[];
}

/**
 * Builds the pool the feed shows, one day at a time (the viewer's local days):
 *  - events with significance >= 3 only;
 *  - each day: the top events by score, picked greedily with a penalty for regions and categories already
 *    chosen that day, so "All" is a worldwide mix across categories rather than whatever one region published most;
 *  - plus the best few events of every niche that day, so a niche filter has its own top stories;
 *  - `rankInDay` is the position in that diversified order, `score` the raw importance (niche views sort by it).
 * The total is capped per window (breadth first: every day's best before any day's tenth). Output is newest first.
 */
export function selectDigest<T extends DigestInput>(
  events: T[],
  range: string,
  tzMinutes = 0
): Array<T & { score: number; rankInDay: number }> {
  const depth = DIGEST_DEPTH_PER_DAY[range] ?? 18;
  const cap = DIGEST_TOTAL_CAP[range] ?? 130;

  const byDay = new Map<string, Array<{ e: T; score: number }>>();
  for (const e of events) {
    if ((e.significance ?? 0) < 3 || !e.publishedAt) continue;
    const day = localDayKey(e.publishedAt, tzMinutes);
    const score = eventScore({ significance: e.significance as number, outletCount: e.outletCount ?? 1, tier: e.tier });
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day)!.push({ e, score });
  }

  const all: Array<T & { score: number; rankInDay: number }> = [];
  for (const list of byDay.values()) {
    list.sort((a, b) => b.score - a.score || Date.parse(b.e.publishedAt as string) - Date.parse(a.e.publishedAt as string));
    const remaining = [...list];
    const regionCount = new Map<string, number>();
    const categoryCount = new Map<string, number>();
    const nicheCount = new Map<string, number>();
    let rank = 0;

    const take = (idx: number) => {
      const [it] = remaining.splice(idx, 1);
      const r = it.e.region || 'global';
      const c = it.e.category || 'other';
      regionCount.set(r, (regionCount.get(r) || 0) + 1);
      categoryCount.set(c, (categoryCount.get(c) || 0) + 1);
      for (const n of it.e.niches || []) nicheCount.set(n, (nicheCount.get(n) || 0) + 1);
      all.push({ ...it.e, score: it.score, rankInDay: rank++ });
    };

    while (rank < depth && remaining.length) {
      let best = 0;
      let bestValue = -Infinity;
      remaining.forEach((it, i) => {
        const v = it.score - REGION_PENALTY * (regionCount.get(it.e.region || 'global') || 0) - CATEGORY_PENALTY * (categoryCount.get(it.e.category || 'other') || 0);
        if (v > bestValue) { bestValue = v; best = i; }
      });
      take(best);
    }

    const niches = [...new Set(remaining.flatMap((it) => it.e.niches || []))].sort();
    for (const n of niches) {
      while ((nicheCount.get(n) || 0) < NICHE_MIN_PER_DAY) {
        const idx = remaining.findIndex((it) => (it.e.niches || []).includes(n));
        if (idx < 0) break;
        take(idx);
      }
    }
  }

  const capped = all.length > cap
    ? [...all].sort((a, b) => a.rankInDay - b.rankInDay || b.score - a.score).slice(0, cap)
    : all;
  return capped.sort((a, b) => Date.parse(b.publishedAt as string) - Date.parse(a.publishedAt as string));
}


// ====================================================================
// Judged-field helpers (kept in sync with scripts/lib/keyEventWrite.ts by a parity test)
// ====================================================================
export function severityFromSignificance(sig: number): 'critical' | 'high' | 'medium' | 'low' {
  return sig >= 5 ? 'critical' : sig === 4 ? 'high' : sig === 3 ? 'medium' : 'low';
}
export function categoryFromEventType(eventType: string | null | undefined, fallback: string): string {
  switch (eventType) {
    case 'strike': case 'clash': case 'deployment': return 'military';
    case 'diplomacy': return 'geopolitical';
    case 'sanctions': return 'economic';
    case 'cyber': return 'cyber';
    case 'disaster': return 'natural';
    default: return fallback;
  }
}

const EXCERPT_STOP = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were', 'has', 'have', 'its', 'but', 'not', 'after', 'over', 'into']);
function wordSet(t: string): Set<string> {
  return new Set(t.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 2 && !EXCERPT_STOP.has(w)));
}
/**
 * The dossier's "Situation briefing": the article's own excerpt, cleaned, if it adds anything beyond the headline.
 * Returns '' when the excerpt is empty, tiny, or basically the headline again.
 */
export function cleanExcerpt(raw: unknown, title: string): string {
  if (typeof raw !== 'string') return '';
  let t = raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;|&#34;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .replace(/\s*(?:\[…\]|\[\.\.\.\]|…|\.\.\.)\s*$/u, '')
    .replace(/\s*(?:Read more|Continue reading|The post .* appeared first on .*)\.?$/i, '')
    .trim();
  if (t.length < 40) return '';
  // Drop a trailing cut-off fragment: end at the last full sentence when the excerpt was truncated mid-sentence.
  if (!/[.!?”"']$/.test(t)) {
    const cut = Math.max(t.lastIndexOf('. '), t.lastIndexOf('! '), t.lastIndexOf('? '));
    if (cut > 30) t = t.slice(0, cut + 1);
  }
  const a = wordSet(title);
  const b = wordSet(t);
  if (a.size && b.size) {
    let shared = 0;
    for (const w of a) if (b.has(w)) shared++;
    if (shared / Math.min(a.size, b.size) >= 0.85) return ''; // same words as the headline: no new information
  }
  return t.length > 420 ? t.slice(0, 420).replace(/\s+\S*$/, '') : t;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Always set CORS & Caching headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, If-None-Match');
  res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://fahbbsdgurtwmfjhtxkh.supabase.co';
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';

    // Parse query params safely
    const timeRange = String(req.query?.range || req.query?.timeRange || '7d').toLowerCase();
    // Viewer's timezone (minutes east of UTC) so "Today" and "Yesterday" match their calendar.
    const tzMinutes = Math.max(-840, Math.min(840, Number.parseInt(String(req.query?.tz ?? '0'), 10) || 0));
    const durationMs = TIME_LIMITS[timeRange] || TIME_LIMITS['7d'];
    const cutoffDate = new Date(Date.now() - durationMs);
    const cutoffIso = cutoffDate.toISOString();

    const MAX_PAGE_LIMIT = 500;
    const rawLimit = Number(req.query?.limit || 350);
    const effectiveLimit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(MAX_PAGE_LIMIT, Math.floor(rawLimit)))
      : 350;

    const rawBefore = req.query?.before ? String(req.query.before).trim() : '';
    let beforeTs = '';
    let beforeId = '';
    if (rawBefore) {
      const pipeIdx = rawBefore.indexOf('|');
      if (pipeIdx > 0) {
        beforeTs = rawBefore.slice(0, pipeIdx);
        beforeId = rawBefore.slice(pipeIdx + 1);
      } else {
        beforeTs = rawBefore;
      }
      if (Number.isNaN(Date.parse(beforeTs))) {
        beforeTs = '';
        beforeId = '';
      }
    }

    // Unverified community trend signals (Reddit/HN/Mastodon/GDELT) are opt-in: ?community=1
    const includeCommunity = String(req.query?.community || '') === '1';

    const category = req.query?.category ? String(req.query.category).toLowerCase() : undefined;
    const hotspot = req.query?.hotspot ? String(req.query.hotspot) : undefined;
    const region = req.query?.region && req.query.region !== 'all' ? String(req.query.region).toLowerCase() : undefined;

    let articles: IntelNewsItem[] = [];
    let clusters: CorroboratedIntelCluster[] = [];
    let hotspots: IntelHotspot[] = BASELINE_HOTSPOTS;
    let conflicts: ConflictZoneFeature[] = BASELINE_CONFLICTS;
    let fetchedFromSupabase = false;
    let hotspotsFetchFailed = false;
    let hasMore = false;
    let nextCursor: string | null = null;
    let totalInRange: number | null = null;
    let heartbeat: IngestHeartbeatStatus = { lastSuccessfulRun: null, ageMinutes: null, stale: false };

const RAW_MEDIA_HOST_RE = /(^|\.)(i\.redd\.it|v\.redd\.it|i\.imgur\.com|imgur\.com|4chan\.org|4channel\.org|4cdn\.org|redgifs\.com|streamable\.com|giphy\.com)$/i;
const RAW_MEDIA_EXT_RE = /\.(mp4|webm|mov|avi|mkv|jpg|jpeg|png|gif|webp|bmp)(\?|#|$)/i;

function sanitizeCanonicalUrl(rawLink: string): string | undefined {
  if (!rawLink) return undefined;
  const trimmed = rawLink.trim();
  if (
    !trimmed.startsWith('http') ||
    trimmed.includes('news.google.com') ||
    trimmed.includes('/search?q=') ||
    trimmed.includes('/search?hl=')
  ) {
    return undefined;
  }
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (RAW_MEDIA_HOST_RE.test(host) || RAW_MEDIA_EXT_RE.test(parsed.pathname)) {
      return undefined;
    }
    return trimmed;
  } catch {
    return undefined;
  }
}

    // Direct Native fetch against Supabase PostgREST (hard 6s timeout)
    const forceOutage = process.env.SNAPSHOT_TEST_FORCE_OUTAGE === '1';
    if (supabaseKey && !forceOutage) {
      try {
        // Key events only: the judge step (scripts/judge-key-events.ts) sets is_key_event. Selection/caps happen below.
        let articlesUrl = `${supabaseUrl}/rest/v1/articles?published_at=gte.${cutoffIso}&merged_into=is.null&is_key_event=eq.true&order=published_at.desc,id.desc&limit=1000`;
        if (category) articlesUrl += `&category=eq.${encodeURIComponent(category)}`;
        if (hotspot) articlesUrl += `&related_hotspot=eq.${encodeURIComponent(hotspot)}`;
        if (region) articlesUrl += `&region=eq.${encodeURIComponent(region)}`;

        const clustersUrl = `${supabaseUrl}/rest/v1/clusters?order=last_updated.desc&limit=50`;
        const hotspotUrl = `${supabaseUrl}/rest/v1/hotspot_scores?order=updated_at.desc`;
        let trendClustersUrl = `${supabaseUrl}/rest/v1/trend_clusters?last_updated_at=gte.${cutoffIso}&order=last_updated_at.desc&limit=60`;
        if (category) trendClustersUrl += `&category=eq.${encodeURIComponent(category)}`;
        if (hotspot) trendClustersUrl += `&related_hotspot=eq.${encodeURIComponent(hotspot)}`;
        if (region) trendClustersUrl += `&region=eq.${encodeURIComponent(region)}`;

        const headers = buildSupabaseHeaders(supabaseKey);
        const articleHeaders = { ...headers, Prefer: 'count=exact' };

        const [artResInitial, clsRes, hsRes, tcRes, hbRes] = await Promise.allSettled([
          fetchWithTimeout(articlesUrl, { headers: articleHeaders }, HARD_SUPABASE_TIMEOUT_MS),
          fetchWithTimeout(clustersUrl, { headers }, HARD_SUPABASE_TIMEOUT_MS),
          fetchWithTimeout(hotspotUrl, { headers }, HARD_SUPABASE_TIMEOUT_MS),
          includeCommunity && !beforeTs
            ? fetchWithTimeout(trendClustersUrl, { headers }, HARD_SUPABASE_TIMEOUT_MS)
            : Promise.resolve(new Response('[]', { status: 200 })),
          readIngestHeartbeat(supabaseUrl, supabaseKey),
        ]);

        if (hbRes.status === 'fulfilled') {
          heartbeat = hbRes.value;
        }

        let artRes = artResInitial;
        if (
          artRes.status === 'fulfilled' &&
          !artRes.value.ok &&
          artRes.value.status === 400 &&
          articlesUrl.includes('&merged_into=is.null')
        ) {
          const fallbackRes = await fetchWithTimeout(
            articlesUrl.replace('&merged_into=is.null', ''),
            { headers: articleHeaders },
            HARD_SUPABASE_TIMEOUT_MS
          );
          artRes = { status: 'fulfilled', value: fallbackRes };
        }

        if (artRes.status === 'fulfilled' && artRes.value.ok) {
          const contentRange = artRes.value.headers.get('content-range');
          if (contentRange) {
            const m = contentRange.match(/\/(\d+)$/);
            if (m) totalInRange = Number(m[1]);
          }
          const rawAll = await artRes.value.json();
          if (Array.isArray(rawAll)) {
            // A reachable database with zero key events is a valid (empty) answer, not a reason to show demo data.
            fetchedFromSupabase = true;
            const raw = rawAll;
            articles = raw.map((a: any) => {
              const rawLink: string = a.link || a.url || a.source_url || '';
              const canonicalUrl = sanitizeCanonicalUrl(rawLink);
              const registryMatch = canonicalUrl ? sourceForUrl(canonicalUrl) : undefined;
              const publisherName: string = a.source_name || registryMatch?.name || a.source_domain
                || (() => {
                  try { return canonicalUrl ? new URL(canonicalUrl).hostname.replace(/^www\./, '') : (a.source || 'OSINT Wire'); }
                  catch { return a.source || 'OSINT Wire'; }
                })();
              return {
                id: String(a.id || Math.random().toString(36).slice(2)),
                identityKey: a.identity_key || undefined,
                title: a.title,
                // Briefing = the article's own excerpt when it adds information; otherwise the one-line brief.
                summary: cleanExcerpt(a.summary, a.title) || a.brief || a.summary || a.title,
                brief: a.brief || undefined,
                place: a.place || undefined,
                eventType: a.event_type || undefined,
                significance: typeof a.significance === 'number' ? a.significance : undefined,
                outletCount: 1 + (Array.isArray(a.also_reported_by) ? a.also_reported_by.length : 0),
                source: publisherName,
                sourceName: publisherName,
                sourceUrl: canonicalUrl,
                sourceId: a.source_id || registryMatch?.id,
                tier: a.tier || registryMatch?.tier,
                topics: Array.isArray(a.topics) && a.topics.length > 0 ? a.topics : registryMatch?.topics,
                stateAffiliated: typeof a.state_affiliated === 'boolean' ? a.state_affiliated : registryMatch?.stateAffiliated,
                viaPib: typeof a.via_pib === 'boolean' ? a.via_pib : undefined,
                alsoReportedBy: Array.isArray(a.also_reported_by) ? a.also_reported_by : undefined,
                timeAgo: formatRelativeTime(a.published_at),
                publishedAt: a.published_at,
                // Judged rows: category follows the event type and severity follows significance (not keyword guesses).
                category: typeof a.significance === 'number' ? categoryFromEventType(a.event_type, a.category || 'geopolitical') : (a.category || 'geopolitical'),
                severity: typeof a.significance === 'number' ? severityFromSignificance(a.significance) : (a.severity || 'medium'),
                // Unknown location stays unknown: no pin, no country badge (never a default point in Bihar).
                coordinates: Array.isArray(a.coordinates) && a.coordinates.length === 2
                  ? [Number(a.coordinates[0]), Number(a.coordinates[1])]
                  : undefined,
                relatedHotspot: a.related_hotspot || undefined,
                region: a.region || undefined,
                countryCode: a.country_code && a.country_code !== 'GLOBAL' ? a.country_code : undefined,
                link: canonicalUrl,
                niches: Array.isArray(a.niches) && a.niches.length > 0 ? a.niches : undefined,
                confidence: (a.confidence as IntelNewsItem['confidence']) || 'CONFIRMED',
                trendVelocity: typeof a.trend_velocity === 'number' ? a.trend_velocity : Number(a.trend_velocity || 1),
                originType: (a.origin_type as IntelNewsItem['originType']) || 'press',
              };
            });
            fetchedFromSupabase = true;
          }
        }

        if (tcRes.status === 'fulfilled' && tcRes.value.ok) {
          const rawTc = await tcRes.value.json();
          if (Array.isArray(rawTc) && rawTc.length > 0) {
            const artMap = new Map<string, IntelNewsItem>();
            const seenUrls = new Set<string>();
            articles.forEach((a) => {
              artMap.set(a.id, a);
              if (a.sourceUrl) seenUrls.add(a.sourceUrl);
            });
            const trendItems: IntelNewsItem[] = [];

            for (const tc of rawTc) {
              const vel = Number(tc.velocity_multiplier || 1);
              if (tc.corroborated_article_id && artMap.has(String(tc.corroborated_article_id))) {
                const matched = artMap.get(String(tc.corroborated_article_id))!;
                matched.trendVelocity = Math.max(matched.trendVelocity || 1, vel);
                matched.platformCount = Math.max(matched.platformCount || 1, Number(tc.platform_count || 1));
              }

              const shouldSurfaceCluster =
                tc.confidence === 'POSSIBILITY' || tc.origin_type === 'community';

              if (shouldSurfaceCluster) {
                const safeUrl = sanitizeCanonicalUrl(String(tc.canonical_url || ''));
                if (!safeUrl || seenUrls.has(safeUrl)) continue;
                seenUrls.add(safeUrl);
                const pubIso = tc.last_updated_at || tc.first_seen_at || new Date().toISOString();
                trendItems.push({
                  id: String(tc.id),
                  title: tc.title,
                  summary: tc.summary || tc.title,
                  source: tc.source_name || 'Community Trend Signal',
                  sourceName: tc.source_name || 'Community Trend Signal',
                  sourceUrl: safeUrl,
                  timeAgo: formatRelativeTime(pubIso),
                  publishedAt: pubIso,
                  category: tc.category || 'geopolitical',
                  severity: tc.severity || 'medium',
                  coordinates: Array.isArray(tc.coordinates) && tc.coordinates.length === 2
                    ? [Number(tc.coordinates[0]), Number(tc.coordinates[1])]
                    : [86.35, 25.06],
                  relatedHotspot: tc.related_hotspot || undefined,
                  region: tc.region || undefined,
                  countryCode: tc.country_code || undefined,
                  link: safeUrl,
                  niches: Array.isArray(tc.niches) && tc.niches.length > 0 ? tc.niches : ['geopolitics'],
                  confidence: tc.confidence === 'CONFIRMED' ? 'CONFIRMED' : 'POSSIBILITY',
                  trendVelocity: vel,
                  originType: (tc.origin_type as IntelNewsItem['originType']) || 'community',
                  platformCount: Number(tc.platform_count || 1),
                });
              }
            }

            if (trendItems.length > 0) {
              articles = [...trendItems, ...articles]
                .sort((a, b) => {
                  const ta = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
                  const tb = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
                  return tb - ta;
                })
                .slice(0, effectiveLimit);
              fetchedFromSupabase = true;
            }
          }
        }

        if (clsRes.status === 'fulfilled' && clsRes.value.ok) {
          const raw = await clsRes.value.json();
          if (Array.isArray(raw) && raw.length > 0) {
            clusters = raw.map((c: any) => ({
              id: String(c.id),
              headline: c.headline || c.title,
              summary: c.summary || '',
              confidence: c.confidence || 'REPORTED',
              category: c.category || 'geopolitical',
              severity: c.severity || 'medium',
              coordinates: Array.isArray(c.coordinates) && c.coordinates.length === 2
                ? [Number(c.coordinates[0]), Number(c.coordinates[1])]
                : [86.35, 25.06],
              relatedHotspot: c.related_hotspot || undefined,
              countryCode: c.country_code || 'GLOBAL',
              sources: Array.isArray(c.sources) ? c.sources : [],
              first_seen: c.first_seen || new Date().toISOString(),
              last_updated: c.last_updated || new Date().toISOString(),
              article_count: c.article_count || 1
            }));
          }
        }

        if (hsRes.status === 'fulfilled' && hsRes.value.ok) {
          const raw = await hsRes.value.json();
          if (Array.isArray(raw) && raw.length > 0) {
            // Return every scored hotspot (the client merges them onto its own static metadata by id).
            // Baseline text/coordinates are used when we have them; scores always come from the database.
            hotspots = raw.map((dyn: any) => {
              const base = BASELINE_HOTSPOTS.find((b) => b.id === dyn.id);
              return {
                id: dyn.id,
                name: base?.name || dyn.name || dyn.id,
                coordinates: base?.coordinates || (Array.isArray(dyn.coordinates) ? dyn.coordinates : [0, 0]),
                escalationScore: dyn.escalation_score ?? base?.escalationScore ?? 20,
                escalationTrend: dyn.escalation_trend || base?.escalationTrend || 'stable',
                escalationDelta: dyn.escalation_delta || base?.escalationDelta,
                region: base?.region || dyn.region || undefined,
                countryCode: base?.countryCode || dyn.country_code || undefined,
                telemetry: dyn.telemetry || base?.telemetry,
                description: base?.description || dyn.description || '',
                whyItMatters: base?.whyItMatters || dyn.why_it_matters || '',
                updated_at: dyn.updated_at || null,
                updatedAt: dyn.updated_at || null
              } as IntelHotspot;
            });
          } else {
            hotspotsFetchFailed = true;
          }
        } else {
          hotspotsFetchFailed = true;
        }
      } catch (dbErr) {
        hotspotsFetchFailed = true;
        console.warn('[API/feed] Supabase PostgREST query notice:', dbErr);
      }
    } else {
      hotspotsFetchFailed = true;
    }

    const rangeKey = TIME_LIMITS[timeRange] ? timeRange : '7d';
    const snapshotKey = `feed:${rangeKey}`;
    let responseSource: SnapshotSource = fetchedFromSupabase ? 'live' : 'static-sample';
    let snapshotMeta: SnapshotMeta | undefined;

    // Fallback chain when live Supabase failed: current snapshot -> previous snapshot -> static sample
    if (!fetchedFromSupabase && supabaseKey) {
      const snap = await readSnapshotWithFallback(supabaseUrl, supabaseKey, snapshotKey);
      if (snap) {
        responseSource = snap.source;
        snapshotMeta = snap.snapshot;
        const p = snap.payload;
        articles = Array.isArray(p.dispatches) ? p.dispatches : Array.isArray(p.articles) ? p.articles : [];
        articles = articles.map((a) => (a.publishedAt ? { ...a, timeAgo: formatRelativeTime(a.publishedAt) } : a));
        clusters = Array.isArray(p.clusters) ? p.clusters : [];
        hotspots = Array.isArray(p.hotspots) && p.hotspots.length > 0 ? p.hotspots : BASELINE_HOTSPOTS;
        hotspotsFetchFailed = Boolean(p.hotspotsFetchFailed);
        conflicts = Array.isArray(p.conflicts) && p.conflicts.length > 0 ? p.conflicts : BASELINE_CONFLICTS;
        totalInRange = typeof p.totalInRange === 'number' ? p.totalInRange : articles.length;
        hasMore = Boolean(p.hasMore);
        nextCursor = p.nextCursor || null;
      }
    }

    // Last-resort static sample fallback if database & snapshots are both unavailable
    if (!fetchedFromSupabase && !snapshotMeta) {
      responseSource = 'static-sample';
      articles = BASELINE_DISPATCHES.filter((item) => {
        if (item.publishedAt) {
          const t = new Date(item.publishedAt).getTime();
          if (!isNaN(t) && t < cutoffDate.getTime()) return false;
        }
        if (category && item.category !== category) return false;
        if (hotspot && item.relatedHotspot !== hotspot) return false;
        if (region && item.region && item.region !== region) return false;
        return true;
      });

      if (clusters.length === 0) {
        clusters = [
          {
            id: 'cls_base_1',
            headline: articles[0]?.title || 'Active Geopolitical Telemetry Feed',
            summary: articles[0]?.summary || 'Corroborated intelligence dispatches monitored by Manekshaw.Vision.',
            confidence: 'CONFIRMED',
            category: 'military',
            severity: 'critical',
            coordinates: [43.1, 13.5],
            relatedHotspot: 'red_sea_bab_el_mandeb',
            countryCode: 'YE',
            sources: ['CENTCOM', 'Reuters', 'UKMTO'],
            first_seen: new Date().toISOString(),
            last_updated: new Date().toISOString(),
            article_count: 2
          }
        ];
      }
    }

    // Read-time safety net: at most one row per cluster, identityKey, canonical URL, or near-duplicate title
    articles = dedupeFeedPage(articles as Array<IntelNewsItem & { identityKey?: string | null }>);

    // Key-event selection: by importance, capped per window, shown newest-first. Never padded.
    if (fetchedFromSupabase) {
      const community = articles.filter((a) => a.originType === 'community' || a.confidence === 'POSSIBILITY');
      const press = articles.filter((a) => !(a.originType === 'community' || a.confidence === 'POSSIBILITY'));
      articles = [...selectDigest(press, rangeKey, tzMinutes), ...community].sort(
        (a, b) => Date.parse(b.publishedAt || '') - Date.parse(a.publishedAt || '')
      );
      totalInRange = articles.length;
      hasMore = false;
      nextCursor = null;
    }

    // Compute hotspot scores map
    const hotspotScores: Record<string, { score: number; delta: number; count: number }> = {};
    hotspots.forEach((h) => {
      const deltaNum = typeof h.escalationDelta === 'string'
        ? parseFloat(h.escalationDelta.replace(/[^0-9.-]/g, '')) || 0
        : 0;
      hotspotScores[h.id] = {
        score: h.escalationScore,
        delta: deltaNum,
        count: 1
      };
    });

    if (!fetchedFromSupabase) {
      res.setHeader('Cache-Control', 'public, s-maxage=15, stale-while-revalidate=30');
    }

    // Freshness depends only on the ingestion heartbeat, never on item timestamps or filtered results.
    const stale = fetchedFromSupabase ? heartbeat.stale : false;

    const responsePayload = {
      status: 'ok',
      success: true,
      source: responseSource,
      dataSource: fetchedFromSupabase ? 'supabase' : responseSource === 'static-sample' ? 'fallback' : responseSource,
      isFallback: responseSource === 'static-sample',
      stale,
      lastSuccessfulRun: heartbeat.lastSuccessfulRun,
      heartbeatAgeMinutes: heartbeat.ageMinutes,
      ...(snapshotMeta ? { snapshot: snapshotMeta } : {}),
      hotspotsFetchFailed,
      count: articles.length,
      totalInRange,
      limit: effectiveLimit,
      hasMore,
      nextCursor,
      timeRange,
      generated_at: new Date().toISOString(),
      timestamp: new Date().toISOString(),
      articles,
      dispatches: articles,
      clusters,
      hotspots,
      hotspotScores,
      conflictZones: conflicts,
      conflicts
    };

    // Non-blocking throttled write-through on clean live responses
    if (fetchedFromSupabase && supabaseKey && !category && !hotspot && !region && !beforeTs && !includeCommunity) {
      const writePromise = writeSnapshotThrough(supabaseUrl, supabaseKey, snapshotKey, {
        source: 'live',
        dataSource: 'supabase',
        isFallback: false,
        payload: responsePayload,
      }).catch(() => {});
      const waitUntil = (req as any)?.waitUntil || (globalThis as any)?.__vercel_waitUntil;
      if (typeof waitUntil === 'function') {
        waitUntil(writePromise);
      }
    }

    const etag = computeETag({
      count: articles.length,
      topId: articles[0]?.id || '',
      items: articles.map((a) => [a.id, a.brief, a.significance, a.outletCount, a.coordinates?.[0] ?? null]),
      range: timeRange,
      before: rawBefore,
      limit: effectiveLimit,
      isFallback: !fetchedFromSupabase,
      lastSuccessfulRun: heartbeat.lastSuccessfulRun,
      stale,
    });

    res.setHeader('ETag', etag);

    const ifNoneMatch = req.headers?.['if-none-match'];
    if (ifNoneMatch && (ifNoneMatch === etag || String(ifNoneMatch).includes(etag))) {
      return res.status(304).end();
    }

    return res.status(200).json(responsePayload);
  } catch (err: any) {
    // 100% Crash-Proof Guarantee: NEVER throw 500 FUNCTION_INVOCATION_FAILED
    console.error('[API/feed] Critical handler catch:', err);
    return res.status(200).json({
      status: 'ok',
      success: false,
      source: 'static-sample' as SnapshotSource,
      dataSource: 'fallback',
      isFallback: true,
      stale: false,
      lastSuccessfulRun: null,
      heartbeatAgeMinutes: null,
      error: err?.message || 'Serverless function fallback',
      count: BASELINE_DISPATCHES.length,
      timeRange: '7d',
      timestamp: new Date().toISOString(),
      articles: BASELINE_DISPATCHES,
      dispatches: BASELINE_DISPATCHES,
      clusters: [],
      hotspots: BASELINE_HOTSPOTS,
      hotspotScores: {},
      conflictZones: BASELINE_CONFLICTS,
      conflicts: BASELINE_CONFLICTS
    });
  }
}
