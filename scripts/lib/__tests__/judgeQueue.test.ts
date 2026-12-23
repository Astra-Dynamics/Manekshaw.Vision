import { describe, expect, it } from 'vitest';
import { triageBacklog, type QueueRow } from '../judgeQueue';

const NOW = Date.parse('2026-12-22T12:00:00Z');
const h = (hoursAgo: number) => new Date(NOW - hoursAgo * 3600000).toISOString();

/** Synthetic backlog shaped like the live one: mostly noise and press releases, a minority of real events. */
function backlog(n: number): QueueRow[] {
  const rows: QueueRow[] = [];
  for (let i = 0; i < n; i++) {
    const age = (i / n) * 14 * 24; // newest first, spread over 14 days
    const kind = i % 10;
    const title =
      kind < 2 ? `Missile strike hits port number ${i}`
      : kind === 2 ? `Cricket: India beat Sri Lanka in match ${i}`
      : kind === 3 ? `Opinion: why policy ${i} matters`
      : `Press release ${i} on rules under the coastal shipping act`;
    rows.push({ id: `r${i}`, title, snippet: '', publishedAt: h(age) });
  }
  return rows;
}

describe('triageBacklog', () => {
  it('settles noise and opinion without a model call', () => {
    const t = triageBacklog(backlog(100), { budget: 90, staleHours: 12, now: NOW });
    const llmTitles = t.llm.map((r) => r.title).join(' ');
    expect(llmTitles).not.toMatch(/Cricket|Opinion/);
    expect(t.settleDrop.filter((r) => /Cricket|Opinion/.test(r.title)).length).toBe(20);
  });
  it('sends event-keyword items to the model before unsignalled ones', () => {
    const t = triageBacklog(backlog(100), { budget: 10, staleHours: 12, now: NOW });
    expect(t.llm).toHaveLength(10);
    expect(t.llm.every((r) => /Missile strike/.test(r.title))).toBe(true);
  });
  it('settles unreached stale unsignalled items but carries fresh ones', () => {
    const rows: QueueRow[] = [
      { id: 'fresh', title: 'Press release on schemes', snippet: '', publishedAt: h(2) },
      { id: 'old', title: 'Press release on programmes', snippet: '', publishedAt: h(40) },
    ];
    const t = triageBacklog(rows, { budget: 0, staleHours: 12, now: NOW });
    expect(t.carriedOver.map((r) => r.id)).toEqual(['fresh']);
    expect(t.settleDrop.map((r) => r.id)).toEqual(['old']);
  });

  it('converges: a 3,000-row backlog drains in a bounded number of runs with a 90-item budget', () => {
    let pending = backlog(3000);
    const total = pending.length;
    let runs = 0;
    let llmCalls = 0;
    while (pending.length && runs < 60) {
      runs++;
      const t = triageBacklog(pending, { budget: 90, staleHours: 12, now: NOW });
      llmCalls += t.llm.length;
      const settled = new Set([...t.llm, ...t.settleDrop].map((r) => r.id)); // model answered everything it was sent
      pending = pending.filter((r) => !settled.has(r.id));
    }
    expect(pending.length).toBe(0);
    // 600 event items at 90 per run = 7 runs; far fewer model calls than rows
    expect(runs).toBeLessThanOrEqual(10);
    expect(llmCalls).toBeLessThan(total / 2);
  });

  it('keeps shrinking even if the model answers nothing (all providers rate limited)', () => {
    let pending = backlog(1000);
    const before = pending.length;
    const t = triageBacklog(pending, { budget: 90, staleHours: 12, now: NOW });
    pending = pending.filter((r) => !new Set(t.settleDrop.map((x) => x.id)).has(r.id));
    expect(pending.length).toBeLessThan(before * 0.75);
  });
});
