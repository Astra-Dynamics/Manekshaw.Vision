/**
 * Shared, dependency-free classification + key-event selection logic.
 * Used by the ingest pipeline (scripts/) and unit-tested in isolation.
 * All keyword checks use whole-word matching: "skilled" must never match "killed".
 */

export type Severity = 'critical' | 'high' | 'medium' | 'low';
export type Category = 'military' | 'geopolitical' | 'cyber' | 'economic' | 'natural';

/** Build a regex that matches any phrase as a whole word / whole phrase. */
export function wordRe(phrases: string[], flags = 'i'): RegExp {
  const parts = phrases.map((p) =>
    p
      .trim()
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\s+/g, '\\s+')
  );
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${parts.join('|')})(?![\\p{L}\\p{N}])`, flags + 'u');
}

const SEV_CRITICAL = wordRe([
  'missile strike', 'missile strikes', 'airstrike', 'airstrikes', 'air strike', 'air strikes',
  'drone strike', 'drone strikes', 'ballistic missile', 'ballistic missiles', 'hypersonic',
  'nuclear strike', 'nuclear test', 'nuclear weapon', 'nuclear weapons', 'mass casualty',
  'blockade', 'cable cut', 'shelling', 'bombing', 'bombed', 'explosion', 'explosions',
  'killed', 'kills', 'dead after', 'death toll', 'intercepted', 'intercept', 'invaded',
  'invasion of', 'massacre', 'coup',
]);
const SEV_HIGH = wordRe([
  'strikes', 'blast', 'blasts', 'casualties', 'shot down',
  'incursion', 'adiz', 'deployment', 'deploys', 'live-fire', 'live fire', 'water cannon',
  'sanctions', 'jamming', 'cyberattack', 'cyber attack', 'ransomware', 'combat', 'warhead',
  'drills', 'warship', 'warships', 'destroyer', 'aircraft carrier', 'troops', 'ceasefire',
  'escalation', 'escalates', 'clashes', 'clash', 'seized', 'detained', 'tensions',
]);
const SEV_MEDIUM = wordRe([
  'patrol', 'transit', 'exercise', 'exercises', 'summit', 'talks', 'negotiations',
  'agreement', 'warns', 'warning', 'advisory', 'visit', 'meeting',
]);

export function classifySeverity(text: string): Severity {
  if (SEV_CRITICAL.test(text)) return 'critical';
  if (SEV_HIGH.test(text)) return 'high';
  if (SEV_MEDIUM.test(text)) return 'medium';
  return 'low';
}

const CAT_CYBER = wordRe(['cyber', 'cyberattack', 'ransomware', 'malware', 'ddos', 'hackers', 'hacked', 'data breach', 'zero-day', 'apt']);
const CAT_NATURAL = wordRe(['earthquake', 'cyclone', 'flood', 'floods', 'flooding', 'tsunami', 'wildfire', 'volcano', 'eruption', 'landslide']);
const CAT_ECON = wordRe(['tariff', 'tariffs', 'sanction', 'sanctions', 'oil', 'crude', 'shipping', 'strait', 'supply chain', 'inflation', 'gdp', 'export controls']);
const CAT_MIL = wordRe(['army', 'navy', 'air force', 'missile', 'missiles', 'drone', 'drones', 'radar', 'frigate', 'submarine', 'defence', 'defense', 'troops', 'artillery', 'military', 'soldiers']);

export function classifyCategory(text: string, sourceTopics: string[] = []): Category {
  if (CAT_CYBER.test(text)) return 'cyber';
  if (CAT_NATURAL.test(text)) return 'natural';
  if (CAT_MIL.test(text)) return 'military';
  if (CAT_ECON.test(text)) return 'economic';
  if (sourceTopics.includes('cyber')) return 'cyber';
  if (sourceTopics.includes('defence')) return 'military';
  if (sourceTopics.includes('maritime') || sourceTopics.includes('energy')) return 'economic';
  return 'geopolitical';
}

/* ------------------------------------------------------------------ */
/* Relevance gate (rules). Used as a pre-filter and as the LLM fallback */
/* ------------------------------------------------------------------ */

/** Sport / entertainment / lifestyle: never intel, whatever else the headline says. */
const NOISE_HARD = wordRe([
  'box office', 'bollywood', 'hollywood', 'movie review', 'film review', 'trailer', 'celebrity',
  'horoscope', 'recipe', 'wordle', 'fashion week', 'red carpet', 'reality show', 'grammy', 'oscars',
  'premier league', 'la liga', 'serie a', 'bundesliga', 'champions league', 'world cup qualifier',
  'ipl', 'cricket', 'tennis', 'golf', 'nba', 'nfl', 'nhl', 'mlb', 'f1', 'formula 1', 'olympics',
  'transfer window', 'match report', 'quarterfinal', 'semi-final', 'quarter-final',
  'wedding', 'divorce', 'obituary', 'lifestyle', 'travel guide', 'workout',
  'pitch invasion', 'football', 'footballer', 'soccer', 'fifa', 'workers strike', 'teachers strike',
  'doctors strike', 'players strike',
]);

/** Corporate / markets / consumer tech: dropped unless the headline also carries a security signal. */
const NOISE_SOFT = wordRe([
  'stock market today', 'sensex', 'nifty', 'mutual fund', 'ipo', 'quarterly results', 'q3 results',
  'acquisition of', 'completes acquisition', 'acquires', 'merger', 'appoints', 'ceo', 'layoffs',
  'job cuts', 'hiring', 'poach', 'smartphone', 'iphone', 'android', 'laptop', 'crypto', 'bitcoin',
  'real estate', 'diet plan',
]);

/** Things that look like intel but are commentary rather than a development. */
const NOT_AN_EVENT = wordRe([
  'opinion', 'editorial', 'explained', 'explainer', 'what is', 'why ', 'how to', 'podcast',
  'newsletter', 'photos', 'in pictures', 'quiz', 'listicle', 'analysis:', 'column', 'review:',
]);

/** Strong signals that a story is a real security / conflict / disaster development. */
const EVENT_SIGNAL = wordRe([
  'attack', 'attacks', 'attacked', 'strike', 'strikes', 'struck', 'explosion', 'explosions', 'blast', 'blasts',
  'airstrike', 'airstrikes', 'air strike', 'air strikes', 'shot down', 'casualties', 'missile', 'missiles', 'drone',
  'drones', 'shelling', 'bombing', 'explosion', 'killed', 'kills', 'ceasefire', 'truce', 'war',
  'invasion', 'troops', 'army', 'navy', 'air force', 'warship', 'fighter jet', 'border', 'clash',
  'clashes', 'incursion', 'sanctions', 'nuclear', 'tanker', 'strait', 'blockade', 'hostage',
  'coup', 'militants', 'terror', 'terrorist', 'insurgents', 'cyberattack', 'ransomware',
  'earthquake', 'tsunami', 'cyclone', 'evacuation', 'treaty', 'diplomatic', 'ambassador',
  'expelled', 'summit', 'embargo', 'export controls', 'defence ministry', 'defense ministry',
  'ministry of defence', 'pentagon', 'nato', 'idf', 'hamas', 'hezbollah', 'houthi', 'houthis',
  'taliban', 'pla', 'loc', 'lac', 'kremlin', 'airspace', 'intercepted', 'seized',
  'defence', 'defense', 'military', 'tensions', 'espionage', 'spy', 'warplanes', 'fighter jets',
]);

export interface GateResult {
  keep: boolean;
  reason: 'noise' | 'not_event' | 'no_signal' | 'signal';
}

/** Cheap, deterministic gate. `keep:false` with reason noise is final (never sent to the LLM). */
export function ruleGate(title: string, summary = ''): GateResult {
  const text = `${title}. ${summary}`;
  if (NOISE_HARD.test(title)) return { keep: false, reason: 'noise' };
  if (NOISE_SOFT.test(title) && !EVENT_SIGNAL.test(title)) return { keep: false, reason: 'noise' };
  if (NOT_AN_EVENT.test(title) && !EVENT_SIGNAL.test(title)) return { keep: false, reason: 'not_event' };
  if (EVENT_SIGNAL.test(text)) return { keep: true, reason: 'signal' };
  return { keep: false, reason: 'no_signal' };
}

const SEV_TO_SIG: Record<Severity, number> = { critical: 5, high: 4, medium: 3, low: 2 };

/** Rule-based significance (1-5) used when no LLM verdict is available. */
export function ruleSignificance(title: string, summary = ''): number {
  const gate = ruleGate(title, summary);
  if (!gate.keep) return 1;
  // Severity words in the headline count fully; in the snippet only they count one notch lower.
  const fromTitle = SEV_TO_SIG[classifySeverity(title)];
  const fromBody = Math.max(2, SEV_TO_SIG[classifySeverity(summary)] - 1);
  return Math.max(fromTitle, fromBody);
}

/* ------------------------------------------------------------------ */
/* One-line brief                                                      */
/* ------------------------------------------------------------------ */

const OUTLET_SUFFIX = /\s*(?:\||-|–|—|:)\s*(?:NDTV|Reuters|PTI|ANI|AFP|AP|The Hindu|Hindustan Times|HT|Times of India|TOI|Economic Times|Indian Express|The Indian Express|BBC|BBC News|Al Jazeera|DW|France 24|Scroll\.in|Scroll|ThePrint|PIB|Business Standard|India Today|The Guardian)\s*$/i;

/** Cleaned headline used as a display fallback. Max 95 chars (fits two to three lines in the feed), no ellipsis. */
export function headlineBrief(title: string, max = 95): string {
  let t = title
    .replace(/\s+/g, ' ')
    .replace(/^(?:live\s+updates?|live|watch|video|breaking|exclusive|just\s+in)\s*[:|\-–—]\s*/i, '')
    .replace(OUTLET_SUFFIX, '')
    .trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 50 ? cut.slice(0, lastSpace) : cut).replace(/[,;:\-–—\s]+$/, '');
}

/** Validate an LLM brief. Returns a clean string or null if it should be rejected. */
export function sanitizeBrief(raw: unknown, max = 100): string | null {
  if (typeof raw !== 'string') return null;
  const t = raw.replace(/\s+/g, ' ').replace(/^["'“]|["'”]$/g, '').trim();
  if (t.length < 15 || t.length > max) return null;
  if (/[…]|\.\.\.$/.test(t)) return null;
  if (/https?:\/\//i.test(t)) return null;
  return t;
}

/* ------------------------------------------------------------------ */
/* Selection                                                           */
/* ------------------------------------------------------------------ */

const TIER_BONUS: Record<string, number> = {
  official: 6, wire: 6, specialist: 4, media: 2, analysis: 1, 'think-tank': 1, 'state-media': 0,
};

export interface ScorableEvent {
  id: string;
  significance: number;
  outletCount: number;
  tier?: string;
  publishedAt: string;
}

export function eventScore(e: Pick<ScorableEvent, 'significance' | 'outletCount' | 'tier'>): number {
  return (
    e.significance * 10 +
    Math.min(Math.max(e.outletCount, 1), 4) * 8 +
    (TIER_BONUS[e.tier || 'media'] ?? 2)
  );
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

/* ------------------------------------------------------------------ */
/* Hotspot scoring (derived from stored key events, never hardcoded)   */
/* ------------------------------------------------------------------ */

const SIG_POINTS: Record<number, number> = { 5: 10, 4: 6, 3: 3 };
const HALF_LIFE_H = 48;

export interface HotspotEventInput {
  significance: number;
  publishedAt: string;
}

/** Saturating 20-98 score from recency-weighted key events as of `asOfMs`. */
export function hotspotScoreAt(events: HotspotEventInput[], asOfMs: number): { score: number; count: number } {
  let sum = 0;
  let count = 0;
  for (const ev of events) {
    const t = Date.parse(ev.publishedAt);
    if (!Number.isFinite(t) || t > asOfMs || asOfMs - t > 7 * 86400000) continue;
    const pts = SIG_POINTS[Math.round(ev.significance)] ?? 0;
    if (!pts) continue;
    sum += pts * Math.pow(0.5, (asOfMs - t) / 3600000 / HALF_LIFE_H);
    count++;
  }
  const score = Math.min(98, Math.round(20 + 78 * (1 - Math.exp(-sum / 25))));
  return { score, count };
}

export function hotspotTrend(delta: number): 'escalating' | 'stable' | 'de-escalating' {
  return delta >= 5 ? 'escalating' : delta <= -5 ? 'de-escalating' : 'stable';
}

export function formatDelta(delta: number): string {
  if (delta === 0) return '— 0';
  return `${delta > 0 ? '▲ +' : '▼ -'}${Math.abs(delta)}`;
}

/**
 * A 24h trend compares today's score with yesterday's. That is only meaningful if yesterday's articles were
 * actually judged; during a backfill, yesterday looks empty and every hotspot appears to escalate.
 */
export const TREND_MIN_COVERAGE = 0.6;
export function trendIsReliable(totalYesterday: number, judgedYesterday: number): boolean {
  if (totalYesterday < 20) return false; // too little data to say anything
  return judgedYesterday / totalYesterday >= TREND_MIN_COVERAGE;
}
