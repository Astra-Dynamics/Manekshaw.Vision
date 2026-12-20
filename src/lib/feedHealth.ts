export type FeedStatus = 'live' | 'no-feed' | 'failing';

export const NO_PUBLIC_RSS_BY_DESIGN = new Set<string>([
  'reuters',
  'ap',
  'afp',
  'pti',
  'ani',
]);

export function normalizeFeedStatus(
  rawStatus: string | undefined | null,
  sourceId?: string | null,
  lastError?: string | null
): FeedStatus {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (sourceId && NO_PUBLIC_RSS_BY_DESIGN.has(sourceId) && s !== 'live' && s !== 'ok') {
    return 'no-feed';
  }
  if (s === 'live' || s === 'ok') return 'live';
  if (s === 'no-feed' || s === 'no_feed' || s === 'no-public-rss') return 'no-feed';
  if (s === 'error' || s === 'failing' || s === 'fail') return 'failing';
  return lastError ? 'failing' : 'no-feed';
}

export interface FeedHealthSummary {
  total: number;
  live: number;
  noFeed: number;
  failing: number;
  headerSummary: string;
}

export function summarizeFeedHealth(
  sources: Array<{ status?: string | null; sourceId?: string | null; id?: string | null; lastError?: string | null }>
): FeedHealthSummary {
  let live = 0;
  let noFeed = 0;
  let failing = 0;

  for (const src of sources) {
    const norm = normalizeFeedStatus(src.status, src.sourceId ?? src.id, src.lastError);
    if (norm === 'live') live++;
    else if (norm === 'no-feed') noFeed++;
    else failing++;
  }

  return {
    total: sources.length,
    live,
    noFeed,
    failing,
    headerSummary: `${live} live, ${noFeed} no feed, ${failing} failing`,
  };
}
