import { describe, expect, it } from 'vitest';
import { clusterEvents, mergeAlsoReported, pickLead, validateGroups, type ClusterRow } from '../clusterEvents';

const t = (h: number) => new Date(Date.parse('2026-12-22T12:00:00Z') - h * 3600000).toISOString();
const row = (id: string, over: Partial<ClusterRow> = {}): ClusterRow => ({
  id, brief: `Brief ${id}`, place: 'Serbia', eventType: 'incident', significance: 3, tier: 'media',
  sourceId: `src-${id}`, sourceName: `Outlet ${id}`, link: `https://example.com/${id}`, publishedAt: t(2), alsoReportedBy: [], ...over,
});

describe('validateGroups', () => {
  const rows = [row('a'), row('b'), row('c'), row('far', { publishedAt: t(80) })];
  it('keeps well-formed groups only', () => {
    expect(validateGroups([['a', 'b']], rows)).toEqual([['a', 'b']]);
    expect(validateGroups([['a']], rows)).toEqual([]);                 // too small
    expect(validateGroups([['a', 'zzz']], rows)).toEqual([]);          // unknown id leaves one member
    expect(validateGroups([['a', 'b'], ['b', 'c']], rows)).toEqual([['a', 'b']]); // no overlap
    expect(validateGroups([['a', 'far']], rows)).toEqual([]);          // more than 48h apart
    expect(validateGroups([{ not: 'array' }, 'x'] as unknown[], rows)).toEqual([]);
    expect(validateGroups(null, rows)).toEqual([]);
  });
});

describe('lead and outlet merge', () => {
  it('lead is the highest significance, then best tier, then earliest', () => {
    const a = row('a', { significance: 3, tier: 'wire' });
    const b = row('b', { significance: 4, tier: 'media' });
    const c = row('c', { significance: 4, tier: 'wire', publishedAt: t(3) });
    expect(pickLead([a, b, c]).id).toBe('c');
  });
  it('merges outlets without duplicates and never lists the lead itself', () => {
    const lead = row('a', { alsoReportedBy: [{ sourceId: 'src-b', sourceName: 'Outlet b', tier: 'media', link: 'https://example.com/b' }] });
    const b = row('b');
    const c = row('c', { alsoReportedBy: [{ sourceId: 'src-a', sourceName: 'Outlet a', tier: 'media', link: 'https://example.com/a2' }] });
    const merged = mergeAlsoReported(lead, [b, c]);
    expect(merged.map((m) => m.sourceId).sort()).toEqual(['src-b', 'src-c']);
  });
});

describe('clusterEvents', () => {
  const reply = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }], data: [{ id: 'llama-3.3-70b-versatile' }] }), { status: 200 });
  const rows = [
    row('a', { brief: 'Explosion at a Serbian defence plant kills 20' }),
    row('b', { brief: 'Kremlin denies involvement in Serbia explosives blast' }),
    row('c', { brief: 'Russia strikes Kharkiv power plant', place: 'Kharkiv, Ukraine' }),
  ];
  it('returns the model grouping, validated', async () => {
    const fetchImpl = (async () => reply('[["a","b"],["c","ghost"]]')) as unknown as typeof fetch;
    expect(await clusterEvents(rows, { groqKey: 'k', fetchImpl, sleep: async () => {} })).toEqual([['a', 'b']]);
  });
  it('returns no groups when the model is unavailable', async () => {
    const fetchImpl = (async () => new Response('x', { status: 500 })) as unknown as typeof fetch;
    expect(await clusterEvents(rows, { groqKey: 'k', fetchImpl, sleep: async () => {} })).toEqual([]);
    expect(await clusterEvents(rows, {})).toEqual([]);
  });
});
