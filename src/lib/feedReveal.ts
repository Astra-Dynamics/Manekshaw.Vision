import type { IntelNewsItem } from '../types';

export const FEED_STEP = 8;

/** Local-calendar day key used to group the feed under day headers. */
export function dayKey(iso?: string): string {
  if (!iso) return 'unknown';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'unknown';
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export function dayLabel(iso?: string, now: Date = new Date()): string {
  if (!iso) return 'Earlier';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Earlier';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (dayKey(iso) === dayKey(now.toISOString())) return 'Today';
  if (dayKey(iso) === dayKey(yesterday.toISOString())) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

export interface FeedDay {
  key: string;
  label: string;
  items: IntelNewsItem[];
}

export interface FeedView {
  /** What to render now, newest first. */
  items: IntelNewsItem[];
  days: FeedDay[];
  /** Stories still hidden inside the days already opened. */
  hiddenInShown: number;
  /** The next day "View more" would open, if any. */
  nextDay?: FeedDay;
}

/**
 * Progressive reveal: only `revealedDays` days are open (Today first), and each shows its top `depth` stories.
 * "View more" opens the next day; once every day is open, "Load more" deepens all open days.
 * The All view uses the server's region/category-balanced order (rankInDay); niche/search views use importance (score).
 */
export function buildFeedView(
  filtered: IntelNewsItem[],
  opts: { revealedDays: number; depth: number; nicheView: boolean; now?: Date }
): FeedView {
  const newestFirst = (a: IntelNewsItem, b: IntelNewsItem) => Date.parse(b.publishedAt || '') - Date.parse(a.publishedAt || '');
  const byTime = [...filtered].sort(newestFirst);

  const order: string[] = [];
  const buckets = new Map<string, IntelNewsItem[]>();
  for (const item of byTime) {
    const k = dayKey(item.publishedAt);
    if (!buckets.has(k)) {
      buckets.set(k, []);
      order.push(k);
    }
    buckets.get(k)!.push(item);
  }
  const days: FeedDay[] = order.map((k) => {
    const items = buckets.get(k)!;
    return { key: k, items, label: dayLabel(items[0].publishedAt, opts.now) };
  });

  const rank = (a: IntelNewsItem, b: IntelNewsItem) =>
    opts.nicheView
      ? (b.score ?? 0) - (a.score ?? 0)
      : (a.rankInDay ?? Number.MAX_SAFE_INTEGER) - (b.rankInDay ?? Number.MAX_SAFE_INTEGER);

  const shown = days.slice(0, opts.revealedDays);
  const items = shown.flatMap((d) => [...d.items].sort(rank).slice(0, opts.depth)).sort(newestFirst);
  const hiddenInShown = shown.reduce((n, d) => n + Math.max(0, d.items.length - opts.depth), 0);
  return { items, days, hiddenInShown, nextDay: days[opts.revealedDays] };
}
