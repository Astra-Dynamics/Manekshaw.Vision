import type { IntelNiche, IntelNewsItem, IntelOriginType } from '../types';

export const INTEL_NICHE_IDS = [
  'geopolitics',
  'india_news',
  'india_critical',
  'emergencies',
  'social_issues',
  'tech',
] as const satisfies readonly IntelNiche[];

export interface NicheDefinition {
  id: IntelNiche;
  label: string;
  shortLabel: string;
  description: string;
  defaultActive: boolean;
}

export const INTEL_NICHES: NicheDefinition[] = [
  {
    id: 'geopolitics',
    label: 'Geopolitics',
    shortLabel: 'Geopolitics',
    description: 'Defense, conflicts, maritime chokepoints, diplomacy & treaties',
    defaultActive: true,
  },
  {
    id: 'india_news',
    label: 'Indian News',
    shortLabel: 'Indian News',
    description: 'India national affairs, defence ministry, economy & border updates',
    defaultActive: true,
  },
  {
    id: 'india_critical',
    label: 'Critical Cases (India)',
    shortLabel: 'Critical Cases',
    description: 'Sensitive constitutional rulings, major investigations & strategic policy shifts in India',
    defaultActive: true,
  },
  {
    id: 'emergencies',
    label: 'Emergencies',
    shortLabel: 'Emergencies',
    description: 'Disasters, earthquakes, cyclones, blackouts & civil safety alerts',
    defaultActive: true,
  },
  {
    id: 'social_issues',
    label: 'Social Issues',
    shortLabel: 'Social Issues',
    description: 'Civil unrest, protests, labor strikes, governance & welfare debates',
    defaultActive: false,
  },
  {
    id: 'tech',
    label: 'Tech & More',
    shortLabel: 'Tech & More',
    description: 'AI, cybersecurity, telecom, semiconductors, space/ISRO & tech policy',
    defaultActive: false,
  },
];

export const DEFAULT_ACTIVE_NICHES: IntelNiche[] = INTEL_NICHES
  .filter((n) => n.defaultActive)
  .map((n) => n.id);

export type SignalConfidenceFilter = 'all' | 'confirmed' | 'possibility';
export type SignalOriginFilter = 'all' | IntelOriginType;

const INDIA_GEO_REGEX =
  /\b(india|indian|new delhi|delhi|mumbai|bengaluru|bangalore|chennai|kolkata|kashmir|jammu|ladakh|arunachal|manipur|assam|lac|loc|isro|drdo|pib|lok sabha|rajya sabha|supreme court of india|high court|rbi|sebi|rupee)\b/i;

const INDIA_CRITICAL_REGEX =
  /\b(supreme court|constitutional bench|uapa|nia\b|cbi\b|ed\b|sedition|scandal|whistleblower|riot|lynch|curfew|internet shutdown|section 144|encounter|insurgency|naxal|maoist|espionage|corruption|bribe|verdict|impeach|border clash|infiltration)\b/i;

const EMERGENCY_REGEX =
  /\b(earthquake|quake|tsunami|cyclone|typhoon|hurricane|flood|landslide|wildfire|volcano|eruption|blackout|power outage|grid failure|rail accident|derailment|plane crash|evacuat|disaster|red alert|gdacs|usgs|emergency|toxic leak|explosion)\b/i;

const SOCIAL_REGEX =
  /\b(protest|strike|agitation|rally|demonstration|bandh|human rights|freedom of speech|censorship|student union|farmer|unemployment|inequality|welfare|caste|minority|public health|sanitation|housing crisis|labour law|civil society)\b/i;

const TECH_REGEX =
  /\b(\bai\b|artificial intelligence|llm|semiconductor|chip|cyber|ransomware|zero-day|malware|data breach|telecom|5g|6g|isro|satellite|rocket|quantum|open source|privacy bill|deepfake|linux|kernel|cloud outage)\b/i;

const NICHE_ALIASES: Record<string, IntelNiche> = {
  indian_news: 'india_news',
  critical_cases: 'india_critical',
  tech_more: 'tech',
};

const VALID_NICHES = new Set<string>(INTEL_NICHES.map((n) => n.id));

/**
 * Resolves the active niche tags for a feed item. Uses server-tagged `item.niches`
 * when present, falling back deterministically to category + keyword classification
 * so legacy cached rows work immediately with the multi-select facet filter.
 */
export function resolveItemNiches(item: IntelNewsItem): IntelNiche[] {
  if (Array.isArray(item.niches) && item.niches.length > 0) {
    const normalized = Array.from(
      new Set(
        item.niches
          .map((n) => NICHE_ALIASES[n] ?? n)
          .filter((n): n is IntelNiche => VALID_NICHES.has(n))
      )
    );
    if (normalized.length > 0) return normalized;
  }

  const text = `${item.title || ''} ${item.summary || ''} ${item.source || ''}`;
  const detected = new Set<IntelNiche>();

  const isIndia =
    item.countryCode === 'IN' ||
    item.region === 'india' ||
    INDIA_GEO_REGEX.test(text);

  if (isIndia) {
    detected.add('india_news');
    if (INDIA_CRITICAL_REGEX.test(text) || item.severity === 'critical') {
      detected.add('india_critical');
    }
  } else if (INDIA_CRITICAL_REGEX.test(text) && /\bindia\b/i.test(text)) {
    detected.add('india_news');
    detected.add('india_critical');
  }

  if (item.category === 'natural' || EMERGENCY_REGEX.test(text)) {
    detected.add('emergencies');
  }

  if (item.category === 'cyber' || TECH_REGEX.test(text)) {
    detected.add('tech');
  }

  if (SOCIAL_REGEX.test(text)) {
    detected.add('social_issues');
  }

  if (
    item.category === 'military' ||
    item.category === 'geopolitical' ||
    item.category === 'economic' ||
    detected.size === 0
  ) {
    detected.add('geopolitics');
  }

  return Array.from(detected);
}
