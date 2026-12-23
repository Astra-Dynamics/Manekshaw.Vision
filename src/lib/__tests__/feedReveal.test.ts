import { describe, expect, it } from 'vitest';
import { buildFeedView, FEED_STEP, dayLabel } from '../feedReveal';
import type { IntelNewsItem } from '../../types';

// Local noon "today", so day boundaries are stable in any timezone the tests run in.
const NOON = new Date();
NOON.setHours(12, 0, 0, 0);
const at = (daysAgo: number, hoursOffset = 0) => new Date(NOON.getTime() - daysAgo * 86400000 + hoursOffset * 3600000).toISOString();

let n = 0;
const item = (daysAgo: number, over: Partial<IntelNewsItem> = {}): IntelNewsItem =>
  ({ id: `i${n++}`, title: `t${n}`, summary: '', source: 's', severity: 'high', category: 'military', publishedAt: at(daysAgo, -(n % 10) / 10), ...over } as IntelNewsItem);

describe('buildFeedView: Today, then View more, then deeper', () => {
  const today = Array.from({ length: 20 }, (_, i) => item(0, { rankInDay: i, score: 100 - i }));
  const yesterday = Array.from({ length: 12 }, (_, i) => item(1, { rankInDay: i, score: 90 - i }));
  const earlier = Array.from({ length: 3 }, (_, i) => item(3, { rankInDay: i, score: 80 - i }));
  const all = [...today, ...yesterday, ...earlier];

  it('opens with Today only, its top stories, and points at Yesterday', () => {
    const v = buildFeedView(all, { revealedDays: 1, depth: FEED_STEP, nicheView: false, now: NOON });
    expect(v.items).toHaveLength(FEED_STEP);
    expect(v.items.every((i) => today.includes(i))).toBe(true);
    expect(v.nextDay?.label).toBe('Yesterday');
    expect(v.hiddenInShown).toBe(12);
  });

  it('View more opens the next day, then the one after, in order', () => {
    const v2 = buildFeedView(all, { revealedDays: 2, depth: FEED_STEP, nicheView: false, now: NOON });
    expect(v2.items).toHaveLength(FEED_STEP * 2);
    expect(v2.nextDay?.items).toEqual(expect.arrayContaining(earlier));
    const v3 = buildFeedView(all, { revealedDays: 3, depth: FEED_STEP, nicheView: false, now: NOON });
    expect(v3.nextDay).toBeUndefined();
    expect(v3.items).toHaveLength(FEED_STEP + FEED_STEP + 3);
  });

  it('once every day is open, depth reveals the rest and finally nothing is hidden', () => {
    const v = buildFeedView(all, { revealedDays: 3, depth: FEED_STEP * 2, nicheView: false, now: NOON });
    expect(v.hiddenInShown).toBe(4); // today 20 - 16
    const done = buildFeedView(all, { revealedDays: 3, depth: FEED_STEP * 3, nicheView: false, now: NOON });
    expect(done.hiddenInShown).toBe(0);
    expect(done.items).toHaveLength(all.length);
  });

  it('shows items newest first even though they were chosen by rank', () => {
    const v = buildFeedView(all, { revealedDays: 3, depth: 50, nicheView: false, now: NOON });
    for (let i = 1; i < v.items.length; i++) expect(Date.parse(v.items[i - 1].publishedAt!)).toBeGreaterThanOrEqual(Date.parse(v.items[i].publishedAt!));
  });

  it('All uses the balanced rank; niche views use importance', () => {
    const a = item(0, { rankInDay: 5, score: 10 });
    const b = item(0, { rankInDay: 0, score: 1 });
    const cutAll = buildFeedView([a, b], { revealedDays: 1, depth: 1, nicheView: false, now: NOON });
    const cutNiche = buildFeedView([a, b], { revealedDays: 1, depth: 1, nicheView: true, now: NOON });
    expect(cutAll.items[0]).toBe(b);
    expect(cutNiche.items[0]).toBe(a);
  });

  it('labels days for people', () => {
    expect(dayLabel(at(0), NOON)).toBe('Today');
    expect(dayLabel(at(1), NOON)).toBe('Yesterday');
    expect(dayLabel(at(4), NOON)).not.toMatch(/Today|Yesterday/);
  });

  it('an empty list is a valid, empty view', () => {
    const v = buildFeedView([], { revealedDays: 1, depth: FEED_STEP, nicheView: false });
    expect(v.items).toEqual([]);
    expect(v.nextDay).toBeUndefined();
    expect(v.hiddenInShown).toBe(0);
  });
});
