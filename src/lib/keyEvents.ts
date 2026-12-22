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

/** Cleaned headline used as the brief when the LLM is unavailable. Max 110 chars, no trailing ellipsis. */
export function headlineBrief(title: string, max = 110): string {
  let t = title
    .replace(/\s+/g, ' ')
    .replace(/^(?:live\s+updates?|live|watch|video|breaking|exclusive|just\s+in)\s*[:|\-–—]\s*/i, '')
    .replace(OUTLET_SUFFIX, '')
    .trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 60 ? cut.slice(0, lastSpace) : cut).replace(/[,;:\-–—\s]+$/, '');
}

/** Validate an LLM brief. Returns a clean string or null if it should be rejected. */
export function sanitizeBrief(raw: unknown, max = 120): string | null {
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

export const WINDOW_CAPS: Record<string, { max: number; perDay: number }> = {
  '1h': { max: 8, perDay: 8 },
  '6h': { max: 15, perDay: 15 },
  '24h': { max: 25, perDay: 25 },
  '7d': { max: 35, perDay: 7 },
  '30d': { max: 40, perDay: 3 },
};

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

/**
 * Pick the most important events for a window, never padding to reach the cap.
 * Selection is by score (with a per-day cap for long windows); the result is returned newest-first.
 */
export function selectKeyEvents<T extends ScorableEvent>(events: T[], range: string): T[] {
  const caps = WINDOW_CAPS[range] || WINDOW_CAPS['7d'];
  const ranked = events
    .filter((e) => e.significance >= 3)
    .map((e) => ({ e, s: eventScore(e) }))
    .sort((a, b) => b.s - a.s || Date.parse(b.e.publishedAt) - Date.parse(a.e.publishedAt));

  const perDay = new Map<string, number>();
  const picked: T[] = [];
  for (const { e } of ranked) {
    if (picked.length >= caps.max) break;
    const day = e.publishedAt.slice(0, 10);
    const n = perDay.get(day) || 0;
    if (n >= caps.perDay) continue;
    perDay.set(day, n + 1);
    picked.push(e);
  }
  return picked.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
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
