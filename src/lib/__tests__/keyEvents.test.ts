import { describe, expect, it } from 'vitest';
import {
  trendIsReliable,
  classifyCategory, classifySeverity, headlineBrief, ruleGate, ruleSignificance, sanitizeBrief,
  selectDigest, localDayKey, hotspotScoreAt, hotspotTrend, wordRe,
} from '../keyEvents';

describe('whole-word classification', () => {
  it('"skilled" is not "killed"', () => {
    const t = "Apple's India manufacturers are fighting over talent. Foxconn and Tata Electronics poach skilled workers away from each other.";
    expect(classifySeverity(t)).not.toBe('critical');
  });
  it('football "pitch invasion" is not an invasion', () => {
    expect(classifySeverity('Iranian teen becomes symbol of defiance after pitch invasion')).not.toBe('critical');
  });
  it('real kinetic events are still critical', () => {
    expect(classifySeverity('Russian missile strike kills 12 in Zaporizhzhia')).toBe('critical');
    expect(classifySeverity('Man killed by border forces')).toBe('critical');
  });
  it('category regex does not match inside words', () => {
    expect(classifyCategory('The captain discussed turmoil in the capital')).toBe('geopolitical');
    expect(classifyCategory('Hackers hit port operator')).toBe('cyber');
  });
  it('wordRe handles phrases', () => {
    expect(wordRe(['air strike']).test('an air   strike hit')).toBe(true);
    expect(wordRe(['war']).test('software')).toBe(false);
  });
});

describe('relevance gate', () => {
  it('drops corporate / sport / hiring stories', () => {
    expect(ruleGate('Crystal Crop completes acquisition of FMC India', 'definitive agreement signed May 7, regulatory approvals').keep).toBe(false);
    expect(ruleGate("Apple's India manufacturers are fighting over talent", 'Foxconn and Tata poach skilled workers').keep).toBe(false);
    expect(ruleGate('Iran beat Qatar in World Cup qualifier').keep).toBe(false);
  });
  it('keeps real developments', () => {
    expect(ruleGate('New Russian strikes in central part of Zaporizhzhia').keep).toBe(true);
    expect(ruleGate('Killing of Pakistani man by India border forces deepens diplomatic tensions').keep).toBe(true);
    expect(ruleGate('Russia restored commute trains connection at the Kerch bridge').keep).toBe(false);
  });
  it('does not drop defence procurement or Japan\'s Diet', () => {
    expect(ruleGate('India clears acquisition of S-400 missile systems').keep).toBe(true);
    expect(ruleGate('Japan Diet passes defence bill amid China tensions').keep).toBe(true);
  });
  it('regression: screenshot headlines', () => {
    expect(ruleGate('Iranian teen becomes symbol of defiance after pitch invasion', 'hug a football player').keep).toBe(false);
    expect(ruleGate('New explosions were reported in Zaporizhzhia').keep).toBe(true);
    expect(ruleSignificance('New Russian strikes in central part of Zaporizhzhia')).toBeGreaterThanOrEqual(4);
    expect(ruleGate('Teachers strike closes schools across the state').keep).toBe(false);
  });
  it('significance is low for dropped items', () => {
    expect(ruleSignificance('Crystal Crop completes acquisition of FMC India')).toBe(1);
    expect(ruleSignificance('Missile strike hits Odesa port')).toBeGreaterThanOrEqual(4);
  });
});

describe('briefs', () => {
  it('strips outlet suffix and caps length without ellipsis', () => {
    const b = headlineBrief('Live updates: Israel and Hamas trade fire across Gaza border as mediators push for a longer ceasefire deal this week - Reuters');
    expect(b.length).toBeLessThanOrEqual(95);
    expect(b.endsWith('…')).toBe(false);
    expect(b).not.toMatch(/Reuters/);
  });
  it('rejects bad LLM briefs', () => {
    expect(sanitizeBrief('Too short')).toBeNull();
    expect(sanitizeBrief('x'.repeat(200))).toBeNull();
    expect(sanitizeBrief('Russia strikes central Zaporizhzhia with glide bombs, injuring ten people, damaging a school and cutting power')).toBeNull(); // 101 chars: too long for the feed row
    expect(sanitizeBrief('Russia strikes Zaporizhzhia with glide bombs, injuring ten...')).toBeNull();
    expect(sanitizeBrief('Russia strikes central Zaporizhzhia with glide bombs; ten injured')).not.toBeNull();
  });
});

describe('digest selection', () => {
  const now = Date.parse('2026-12-22T12:00:00Z');
  const mk = (i: number, hoursAgo: number, over: Record<string, unknown> = {}) => ({
    id: `e${i}`, significance: 4, outletCount: 1, tier: 'media', region: 'india', category: 'military', niches: [] as string[],
    publishedAt: new Date(now - hoursAgo * 3600000).toISOString(), ...over,
  });

  it('drops anything below significance 3 and returns newest first with score and rank', () => {
    const out = selectDigest([mk(1, 1, { significance: 2 }), mk(2, 3), mk(3, 1)], '24h');
    expect(out.map((e) => e.id)).toEqual(['e3', 'e2']);
    expect(out[0]).toHaveProperty('score');
    expect(out[0]).toHaveProperty('rankInDay');
  });

  it('All is a worldwide mix: one region cannot fill a day', () => {
    const india = Array.from({ length: 12 }, (_, i) => mk(i, 1 + i * 0.1, { significance: 5, region: 'india' }));
    const others = [
      mk(100, 2, { region: 'europe', category: 'military' }), mk(101, 2, { region: 'middle-east', category: 'geopolitical' }),
      mk(102, 2, { region: 'americas', category: 'economic' }), mk(103, 2, { region: 'indo-pacific', category: 'cyber' }),
      mk(104, 2, { region: 'africa', category: 'natural' }),
    ];
    const out = selectDigest([...india, ...others], '6h');
    const top = [...out].sort((a, b) => a.rankInDay - b.rankInDay).slice(0, 8);
    const regions = new Set(top.map((e) => e.region));
    expect(regions.size).toBeGreaterThanOrEqual(5);
    expect(top.filter((e) => e.region === 'india').length).toBeLessThanOrEqual(3);
  });

  it('every niche keeps its own top stories even when other niches outscore it', () => {
    const loud = Array.from({ length: 30 }, (_, i) => mk(i, 1 + i * 0.05, { significance: 5, niches: ['geopolitics'] }));
    const tech = Array.from({ length: 5 }, (_, i) => mk(200 + i, 3, { significance: 3, niches: ['tech'], region: 'americas', category: 'cyber' }));
    const out = selectDigest([...loud, ...tech], '6h');
    expect(out.filter((e) => e.niches?.includes('tech')).length).toBeGreaterThanOrEqual(3);
  });

  it('groups by the viewer\'s local day', () => {
    // 20:00 UTC on the 21st is already the 22nd in IST (+330)
    expect(localDayKey('2026-12-21T20:00:00Z', 330)).toBe('2026-12-22');
    expect(localDayKey('2026-12-21T20:00:00Z', 0)).toBe('2026-12-21');
    expect(localDayKey('nonsense', 0)).toBe('unknown');
  });

  it('per-day depth and total cap keep breadth: every day\'s best before any day\'s deepest', () => {
    const items = Array.from({ length: 400 }, (_, i) => mk(i, (i % 7) * 24 + (i % 24) * 0.9, { significance: 3 + (i % 3) }));
    const out = selectDigest(items, '7d');
    expect(out.length).toBeLessThanOrEqual(130);
    const days = new Set(out.map((e) => localDayKey(e.publishedAt, 0)));
    expect(days.size).toBeGreaterThanOrEqual(6);
    for (const d of days) expect(out.some((e) => localDayKey(e.publishedAt, 0) === d && e.rankInDay === 0)).toBe(true);
  });

  it('never pads: a quiet window stays small', () => {
    expect(selectDigest([mk(1, 1), mk(2, 2)], '30d')).toHaveLength(2);
  });
});

describe('hotspot scoring', () => {
  const now = Date.now();
  const ev = (h: number, sig: number) => ({ significance: sig, publishedAt: new Date(now - h * 3600000).toISOString() });
  it('is the floor with no events, and rises with events', () => {
    expect(hotspotScoreAt([], now).score).toBe(20);
    const hi = hotspotScoreAt([ev(1, 5), ev(2, 5), ev(3, 4), ev(5, 5)], now).score;
    expect(hi).toBeGreaterThan(40);
  });
  it('decays over time and delta drives trend', () => {
    const events = [ev(1, 5), ev(2, 5), ev(3, 5)];
    const nowScore = hotspotScoreAt(events, now).score;
    const before = hotspotScoreAt(events, now - 24 * 3600000).score;
    expect(hotspotTrend(nowScore - before)).toBe('escalating');
    expect(hotspotTrend(0)).toBe('stable');
    expect(hotspotTrend(-8)).toBe('de-escalating');
  });
});

describe('trend reliability', () => {
  it('suppresses trends while yesterday is mostly unjudged (the live backfill case)', () => {
    expect(trendIsReliable(1500, 46)).toBe(false);
    expect(trendIsReliable(1500, 850)).toBe(false);
    expect(trendIsReliable(1500, 1400)).toBe(true);
    expect(trendIsReliable(5, 5)).toBe(false);
  });
});
