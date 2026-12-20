import { z } from 'zod';
import rawNewsSources from '../../config/news-sources.json';

export const SOURCE_TIERS = [
  'official',
  'wire',
  'specialist',
  'media',
  'analysis',
  'think-tank',
  'state-media',
] as const;

export type SourceTier = (typeof SOURCE_TIERS)[number];

export const TierSchema = z.enum(SOURCE_TIERS);

export const NewsSourceSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  domains: z.array(z.string().min(1)).min(1),
  homepage: z.string().url(),
  tier: TierSchema,
  region: z.string().min(1),
  topics: z.array(z.string().min(1)).min(1),
  stateAffiliated: z.boolean(),
  existing: z.boolean(),
  note: z.string().optional(),
});

export type NewsSource = z.infer<typeof NewsSourceSchema>;

export const TIER_PRIORITY: Record<SourceTier, number> = {
  official: 7,
  wire: 6,
  specialist: 5,
  media: 4,
  analysis: 3,
  'think-tank': 2,
  'state-media': 1,
};

export const TIER_LABELS: Record<SourceTier, string> = {
  official: 'Official',
  wire: 'Wire',
  specialist: 'Specialist',
  media: 'Media',
  analysis: 'Analysis',
  'think-tank': 'Think Tank',
  'state-media': 'State Media',
};

export function normalizeDomain(domain: string): string {
  return domain.trim().toLowerCase().replace(/^www\./, '');
}

export function validateNewsSources(raw: unknown): NewsSource[] {
  const parsed = z.array(NewsSourceSchema).min(1).parse(raw);

  const seenIds = new Set<string>();
  const seenDomains = new Map<string, string>();

  for (const src of parsed) {
    if (seenIds.has(src.id)) {
      throw new Error(`Duplicate news source id: "${src.id}"`);
    }
    seenIds.add(src.id);

    for (const rawDomain of src.domains) {
      const domain = normalizeDomain(rawDomain);
      if (!domain || domain.includes('/') || domain.includes(' ')) {
        throw new Error(`Invalid domain "${rawDomain}" in source "${src.id}"`);
      }
      const existingOwner = seenDomains.get(domain);
      if (existingOwner && existingOwner !== src.id) {
        throw new Error(
          `Duplicate domain "${domain}" found in "${existingOwner}" and "${src.id}"`
        );
      }
      seenDomains.set(domain, src.id);
    }
  }

  return parsed;
}

export const NEWS_SOURCES: NewsSource[] = validateNewsSources(rawNewsSources);

const SOURCE_BY_ID = new Map<string, NewsSource>(
  NEWS_SOURCES.map((src) => [src.id, src])
);

export function getSourceById(id: string): NewsSource | undefined {
  return SOURCE_BY_ID.get(id);
}

export function sourceForUrl(
  url: string,
  sources: NewsSource[] = NEWS_SOURCES
): NewsSource | undefined {
  if (!url || typeof url !== 'string') return undefined;
  let host: string;
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return undefined;
    }
    host = normalizeDomain(parsed.hostname);
  } catch {
    return undefined;
  }

  if (!host) return undefined;

  let bestMatch: { source: NewsSource; domainLen: number } | undefined;
  for (const src of sources) {
    for (const rawDomain of src.domains) {
      const domain = normalizeDomain(rawDomain);
      if (host === domain || host.endsWith(`.${domain}`)) {
        if (!bestMatch || domain.length > bestMatch.domainLen) {
          bestMatch = { source: src, domainLen: domain.length };
        }
      }
    }
  }

  return bestMatch?.source;
}
