import { createHash } from 'crypto';
import { createRequire } from 'module';
import type { SourceTier } from '../src/lib/newsSources';
import type { AlsoReportedSource } from '../src/lib/feedUtils';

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

// ====================================================================
// On-Demand Live Edge Sync (Covers GitHub Actions cron delays > 25m)
// ====================================================================
const EDGE_SYNC_COOLDOWN_MS = 10 * 60 * 1000;
const STALE_FEED_THRESHOLD_MS = 25 * 60 * 1000;
let lastEdgeSyncAt = 0;

const EDGE_RSS_SOURCES = [
  { name: 'BBC News World', domain: 'bbci.co.uk', tier: 2, url: 'https://feeds.bbci.co.uk/news/world/rss.xml', dedicated: false },
  { name: 'Al Jazeera English News', domain: 'aljazeera.com', tier: 2, url: 'https://www.aljazeera.com/xml/rss/all.xml', dedicated: false },
  { name: 'The Guardian World News', domain: 'theguardian.com', tier: 2, url: 'https://www.theguardian.com/world/rss', dedicated: false },
  { name: 'France 24 International', domain: 'france24.com', tier: 2, url: 'https://www.france24.com/en/rss', dedicated: false },
  { name: 'Defense News Global Warfare', domain: 'defensenews.com', tier: 3, url: 'https://www.defensenews.com/arc/outboundfeeds/rss/category/global/?outputType=xml', dedicated: true }
];

const EDGE_NOISE = ['food waste', 'cancer care', 'recipe', 'box office', 'horoscope', 'premier league', 'world cup', 'wordle', 'tennis', 'golf'];
const EDGE_OSINT = ['strike', 'missile', 'drone', 'military', 'army', 'navy', 'war', 'conflict', 'ceasefire', 'nato', 'pentagon', 'idf', 'iran', 'ukraine', 'russia', 'taiwan', 'china', 'india', 'sanction', 'cyber', 'tanker', 'oil', 'nuclear weapon', 'border', 'troop', 'attack', 'threat', 'security'];

function stripXmlText(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function classifyEdgeText(text: string): { category: IntelNewsItem['category']; severity: IntelNewsItem['severity'] } {
  const lower = text.toLowerCase();
  let severity: IntelNewsItem['severity'] = 'low';
  if (/(airstrike|air strike|missile strike|missile attack|drone strike|bomb attack|ballistic missile|military attack|tanker attack|kills |killed in|cyberattack halts|nuclear weapon|nuclear strike)/.test(lower)) {
    severity = 'critical';
  } else if (/(cyberattack|cyber threat|ransomware|missile|artillery|warship|destroyer|sanctions|clash|sabotage|adiz|air defense)/.test(lower)) {
    severity = 'high';
  } else if (/(patrol|exercise|deployment|summit|warning|advisory|threat|escalat)/.test(lower)) {
    severity = 'medium';
  }

  let category: IntelNewsItem['category'] = 'geopolitical';
  if (/(cyber|ransomware|malware|hack|cisa)/.test(lower)) category = 'cyber';
  else if (/(earthquake|tsunami|volcano|cyclone|typhoon)/.test(lower)) category = 'natural';
  else if (/(oil|crude|tanker|tariff|sanction|lng|semiconductor)/.test(lower)) category = 'economic';
  else if (/(army|navy|air force|missile|strike|military|warship|nato|idf|pla|drone)/.test(lower)) category = 'military';

  return { category, severity };
}

async function fetchLiveEdgeSync(supabaseUrl: string, serviceRoleKey: string): Promise<IntelNewsItem[]> {
  const now = Date.now();
  if (now - lastEdgeSyncAt < EDGE_SYNC_COOLDOWN_MS) return [];
  lastEdgeSyncAt = now;

  const dbRows: Record<string, any>[] = [];
  const items: IntelNewsItem[] = [];
  const nowIso = new Date(now).toISOString();

  const addRecord = (row: Record<string, any>, uiItem: IntelNewsItem) => {
    dbRows.push(row);
    items.push(uiItem);
  };

  await Promise.allSettled([
    ...EDGE_RSS_SOURCES.map(async (src) => {
      const res = await fetch(src.url, {
        headers: { 'User-Agent': 'ManekshawVision-OSINT-Ingest/1.0 (+https://www.manvis.tech)', Accept: 'application/rss+xml, application/xml, text/xml' },
        signal: AbortSignal.timeout(3500)
      });
      if (!res.ok) return;
      const xml = await res.text();
      const blocks = xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) || [];
      for (const blk of blocks.slice(0, 12)) {
        const titleMatch = blk.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        const linkMatch = blk.match(/<link[^>]*href=["']([^"']+)["']|<link[^>]*>([\s\S]*?)<\/link>/i);
        const descMatch = blk.match(/<(?:description|summary)[^>]*>([\s\S]*?)<\/(?:description|summary)>/i);
        const dateMatch = blk.match(/<(?:pubDate|published|updated|dc:date)[^>]*>([\s\S]*?)<\/(?:pubDate|published|updated|dc:date)>/i);
        const title = titleMatch ? stripXmlText(titleMatch[1]) : '';
        const link = stripXmlText(linkMatch?.[1] || linkMatch?.[2] || '');
        const summary = (descMatch ? stripXmlText(descMatch[1]) : title).slice(0, 280) || title;
        const rawDate = dateMatch ? stripXmlText(dateMatch[1]) : '';
        const ts = rawDate ? Date.parse(rawDate) : NaN;
        if (!title || title.length < 8 || !link.startsWith('http') || link.includes('news.google.com') || isNaN(ts)) continue;
        if (now - ts > 30 * 86400 * 1000) continue;

        const combined = `${title} ${summary}`.toLowerCase();
        if (EDGE_NOISE.some((t) => combined.includes(t))) continue;
        if (!src.dedicated && !EDGE_OSINT.some((t) => combined.includes(t))) continue;

        const pubIso = new Date(Math.min(ts, now)).toISOString();
        const { category, severity } = classifyEdgeText(combined);
        const id = `art_${createHash('sha256').update(link).digest('hex').slice(0, 16)}`;

        addRecord(
          {
            id,
            title,
            summary,
            source: src.name,
            source_name: src.name,
            source_url: link,
            source_domain: src.domain,
            tier: src.tier,
            source_tier: src.tier,
            state_funded: false,
            published_at: pubIso,
            category,
            severity,
            coordinates: [86.35, 25.06],
            related_hotspot: null,
            country_code: 'GLOBAL',
            region: 'global',
            link,
            url: link,
            cluster_id: null,
            created_at: nowIso,
            ingested_at: nowIso
          },
          {
            id,
            title,
            summary,
            source: src.name,
            sourceName: src.name,
            sourceUrl: link,
            timeAgo: formatRelativeTime(pubIso),
            publishedAt: pubIso,
            category,
            severity,
            coordinates: [86.35, 25.06],
            region: 'global',
            countryCode: 'GLOBAL',
            link
          }
        );
      }
    }),
    (async () => {
      const res = await fetch('https://api.adsb.lol/v2/mil', {
        headers: { 'User-Agent': 'ManekshawVision-OSINT-Ingest/1.0 (+https://www.manvis.tech)', Accept: 'application/json' },
        signal: AbortSignal.timeout(3500)
      });
      if (!res.ok) return;
      const data = await res.json();
      const totalMil = Array.isArray(data?.ac) ? data.ac.length : 0;
      if (totalMil > 0) {
        const id = `art_adsb_${Math.floor(now / 900000)}`;
        const title = `ADSB Military Telemetry: ${totalMil} Active Military Aircraft Airborne in Global Theaters`;
        const summary = `Real-time ADS-B transponder telemetry recorded ${totalMil} airborne military assets including airborne tankers, ISR platforms, and tactical transports.`;
        const severity: IntelNewsItem['severity'] = totalMil > 300 ? 'high' : 'medium';
        addRecord(
          {
            id,
            title,
            summary,
            source: 'adsb.lol Open Transponder Network',
            source_name: 'ADSB.lol',
            source_url: 'https://adsb.lol',
            source_domain: 'adsb.lol',
            tier: 2,
            source_tier: 2,
            state_funded: false,
            published_at: nowIso,
            category: 'military',
            severity,
            coordinates: [86.35, 25.06],
            related_hotspot: null,
            country_code: 'GLOBAL',
            region: 'global',
            link: 'https://adsb.lol',
            url: 'https://adsb.lol',
            cluster_id: null,
            created_at: nowIso,
            ingested_at: nowIso
          },
          {
            id,
            title,
            summary,
            source: 'ADSB.lol',
            sourceName: 'ADSB.lol',
            sourceUrl: 'https://adsb.lol',
            timeAgo: 'Just now',
            publishedAt: nowIso,
            category: 'military',
            severity,
            coordinates: [86.35, 25.06],
            region: 'global',
            countryCode: 'GLOBAL',
            link: 'https://adsb.lol'
          }
        );
      }
    })()
  ]);

  if (serviceRoleKey && dbRows.length > 0) {
    try {
      const writeHeaders: Record<string, string> = {
        ...buildSupabaseHeaders(serviceRoleKey),
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates'
      };
      await fetch(`${supabaseUrl}/rest/v1/articles?on_conflict=id`, {
        method: 'POST',
        headers: writeHeaders,
        body: JSON.stringify(dbRows.slice(0, 80)),
        signal: AbortSignal.timeout(4000)
      });
    } catch (err) {
      console.warn('[API/feed] Edge sync DB persist notice:', err);
    }
  }

  return items;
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

    // Direct Native fetch against Supabase PostgREST
    if (supabaseKey) {
      try {
        let articlesUrl = `${supabaseUrl}/rest/v1/articles?published_at=gte.${cutoffIso}&merged_into=is.null&order=published_at.desc,id.desc&limit=${effectiveLimit + 1}`;
        if (beforeTs) {
          if (beforeId) {
            articlesUrl += `&or=(published_at.lt.${encodeURIComponent(beforeTs)},and(published_at.eq.${encodeURIComponent(beforeTs)},id.lt.${encodeURIComponent(beforeId)}))`;
          } else {
            articlesUrl += `&published_at=lt.${encodeURIComponent(beforeTs)}`;
          }
        }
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

        const [artResInitial, clsRes, hsRes, tcRes] = await Promise.allSettled([
          fetch(articlesUrl, { headers: articleHeaders }),
          fetch(clustersUrl, { headers }),
          fetch(hotspotUrl, { headers }),
          beforeTs ? Promise.resolve(new Response('[]', { status: 200 })) : fetch(trendClustersUrl, { headers })
        ]);

        let artRes = artResInitial;
        if (
          artRes.status === 'fulfilled' &&
          !artRes.value.ok &&
          artRes.value.status === 400 &&
          articlesUrl.includes('&merged_into=is.null')
        ) {
          const fallbackRes = await fetch(articlesUrl.replace('&merged_into=is.null', ''), { headers: articleHeaders });
          artRes = { status: 'fulfilled', value: fallbackRes };
        }

        if (artRes.status === 'fulfilled' && artRes.value.ok) {
          const contentRange = artRes.value.headers.get('content-range');
          if (contentRange) {
            const m = contentRange.match(/\/(\d+)$/);
            if (m) totalInRange = Number(m[1]);
          }
          const rawAll = await artRes.value.json();
          if (Array.isArray(rawAll) && rawAll.length > 0) {
            hasMore = rawAll.length > effectiveLimit;
            const raw = hasMore ? rawAll.slice(0, effectiveLimit) : rawAll;
            const lastRow = raw[raw.length - 1];
            if (hasMore && lastRow?.published_at && lastRow?.id) {
              nextCursor = `${lastRow.published_at}|${lastRow.id}`;
            }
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
                summary: a.summary || a.title,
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
                category: a.category || 'geopolitical',
                severity: a.severity || 'medium',
                coordinates: Array.isArray(a.coordinates) && a.coordinates.length === 2
                  ? [Number(a.coordinates[0]), Number(a.coordinates[1])]
                  : [86.35, 25.06],
                relatedHotspot: a.related_hotspot || undefined,
                region: a.region || undefined,
                countryCode: a.country_code || undefined,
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
            const rowMap = new Map<string, any>();
            raw.forEach((r: any) => rowMap.set(r.id, r));
            hotspots = BASELINE_HOTSPOTS.map((base) => {
              const dyn = rowMap.get(base.id);
              if (!dyn) return base;
              return {
                ...base,
                escalationScore: dyn.escalation_score ?? base.escalationScore,
                escalationTrend: dyn.escalation_trend || base.escalationTrend,
                escalationDelta: dyn.escalation_delta || base.escalationDelta,
                telemetry: dyn.telemetry || base.telemetry,
                updated_at: dyn.updated_at || null,
                updatedAt: dyn.updated_at || null
              };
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

    // On-demand edge sync if Supabase has no articles in the last 25m (e.g. GitHub cron lag)
    const newestPubMs = articles.reduce((maxTs, item) => {
      const t = item.publishedAt ? new Date(item.publishedAt).getTime() : 0;
      return !isNaN(t) && t > maxTs ? t : maxTs;
    }, 0);

    if ((!fetchedFromSupabase || Date.now() - newestPubMs > STALE_FEED_THRESHOLD_MS) && !hotspot) {
      const freshEdge = await fetchLiveEdgeSync(
        supabaseUrl,
        process.env.SUPABASE_SERVICE_ROLE_KEY || ''
      );
      if (freshEdge.length > 0) {
        const filteredEdge = freshEdge.filter((item) => {
          if (item.publishedAt && new Date(item.publishedAt).getTime() < cutoffDate.getTime()) return false;
          if (category && item.category !== category) return false;
          if (region && item.region && item.region !== region) return false;
          return true;
        });
        const existingIds = new Set(articles.map((a) => a.id));
        const mergedNew = filteredEdge.filter((a) => !existingIds.has(a.id));
        if (mergedNew.length > 0) {
          articles = [...mergedNew, ...articles].sort((a, b) => {
            const ta = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
            const tb = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
            return tb - ta;
          });
          fetchedFromSupabase = true;
        }
      }
    }

    // Graceful fallback to baseline if database has 0 rows or is offline
    if (!fetchedFromSupabase || articles.length === 0) {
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

    const responsePayload = {
      status: 'ok',
      success: true,
      dataSource: fetchedFromSupabase ? 'supabase' : 'fallback',
      isFallback: !fetchedFromSupabase,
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

    const etag = computeETag({
      count: articles.length,
      topId: articles[0]?.id || '',
      range: timeRange,
      before: rawBefore,
      limit: effectiveLimit,
      isFallback: !fetchedFromSupabase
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
      dataSource: 'fallback',
      isFallback: true,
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
