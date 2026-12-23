import { ruleGate } from '../../src/lib/keyEvents';

export interface QueueRow {
  id: string;
  title: string;
  snippet: string;
  publishedAt: string;
}

export interface TriageResult {
  /** Sent to the model this run, tier A (event keywords) first, newest first. */
  llm: QueueRow[];
  /** Settled as dropped by rules (noise, opinion, or stale and unreached). Never revisited. */
  settleDrop: QueueRow[];
  /** Event keywords but over budget: shown on rules now, left unsettled for the model next run. */
  unsettledRuleKeep: QueueRow[];
  /** Fresh, no event keywords, over budget: untouched, retried next run. */
  carriedOver: QueueRow[];
}

/**
 * Decides what happens to each unjudged row this run. Rows must be ordered newest first.
 * Guarantees the backlog shrinks: every row is either sent to the model, settled, or (only while still fresh) carried.
 */
export function triageBacklog(
  rows: QueueRow[],
  opts: { budget: number; staleHours: number; now?: number }
): TriageResult {
  const now = opts.now ?? Date.now();
  const staleCutoff = now - opts.staleHours * 3600000;
  const tierA: QueueRow[] = [];
  const tierB: QueueRow[] = [];
  const res: TriageResult = { llm: [], settleDrop: [], unsettledRuleKeep: [], carriedOver: [] };

  for (const r of rows) {
    const gate = ruleGate(r.title, r.snippet);
    if (gate.keep) tierA.push(r);
    else if (gate.reason === 'noise' || gate.reason === 'not_event') res.settleDrop.push(r);
    else tierB.push(r);
  }

  const a = tierA.slice(0, opts.budget);
  const b = tierB.slice(0, Math.max(0, opts.budget - a.length));
  res.llm = [...a, ...b];

  for (const r of tierA.slice(a.length)) res.unsettledRuleKeep.push(r);
  for (const r of tierB.slice(b.length)) {
    if (Date.parse(r.publishedAt) < staleCutoff) res.settleDrop.push(r);
    else res.carriedOver.push(r);
  }
  return res;
}
