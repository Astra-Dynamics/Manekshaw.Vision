import { describe, expect, it } from 'vitest';
import {
  classifyCategory, classifySeverity, headlineBrief, ruleGate, ruleSignificance, sanitizeBrief,
  selectKeyEvents, hotspotScoreAt, hotspotTrend, wordRe,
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
    expect(b.length).toBeLessThanOrEqual(110);
    expect(b.endsWith('…')).toBe(false);
    expect(b).not.toMatch(/Reuters/);
  });
  it('rejects bad LLM briefs', () => {
    expect(sanitizeBrief('Too short')).toBeNull();
    expect(sanitizeBrief('x'.repeat(200))).toBeNull();
    expect(sanitizeBrief('Russia strikes Zaporizhzhia with glide bombs, injuring ten...')).toBeNull();
    expect(sanitizeBrief('Russia strikes central Zaporizhzhia with glide bombs; ten injured')).not.toBeNull();
  });
});

describe('selection', () => {
  const now = Date.now();
  const mk = (i: number, hoursAgo: number, sig = 4, outlets = 1) => ({
    id: `e${i}`, significance: sig, outletCount: outlets, tier: 'media',
    publishedAt: new Date(now - hoursAgo * 3600000).toISOString(),
  });
  it('respects window caps and never pads', () => {
    const many = Array.from({ length: 100 }, (_, i) => mk(i, (i % 5) + 1));
    expect(selectKeyEvents(many, '6h').length).toBe(15);
    expect(selectKeyEvents(many.slice(0, 4), '6h').length).toBe(4);
  });
  it('drops low-significance items', () => {
    expect(selectKeyEvents([mk(1, 1, 2), mk(2, 1, 1)], '24h')).toHaveLength(0);
  });
  it('per-day cap spreads a 30d window and output is newest-first', () => {
    const items = Array.from({ length: 60 }, (_, i) => mk(i, 1 + (i % 2) * 3)); // two days only
    const out = selectKeyEvents(items, '30d');
    const days = new Set(out.map((e) => e.publishedAt.slice(0, 10)));
    expect(out.length).toBeLessThanOrEqual(3 * days.size);
    for (let i = 1; i < out.length; i++) expect(Date.parse(out[i - 1].publishedAt)).toBeGreaterThanOrEqual(Date.parse(out[i].publishedAt));
  });
  it('multi-outlet events outrank single-outlet ones at equal significance', () => {
    const out = selectKeyEvents([mk(1, 5, 4, 1), mk(2, 6, 4, 4)], '24h');
    expect(out.map((e) => e.id).sort()).toEqual(['e1', 'e2']);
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
