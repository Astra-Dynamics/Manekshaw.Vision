import { describe, expect, it } from 'vitest';
import { buildJudgedPatch, categoryFromEventType, severityFromSignificance } from '../keyEventWrite';
import type { Verdict } from '../keyEventJudge';

const loc = { coordinates: [86.98, 23.68] as [number, number], countryCode: 'IN', region: 'india', hotspot: null, matched: 'Asansol', source: 'place' as const };
const v = (over: Partial<Verdict> = {}): Verdict => ({ id: 'a', keep: true, significance: 3, brief: 'Blast at a coal mine in Asansol kills 42', place: 'Asansol, India', eventType: 'disaster', via: 'llm', ...over });

describe('judged patch', () => {
  it('severity follows significance, not keywords', () => {
    expect(severityFromSignificance(5)).toBe('critical');
    expect(severityFromSignificance(4)).toBe('high');
    expect(severityFromSignificance(3)).toBe('medium');
    expect(severityFromSignificance(2)).toBe('low');
  });
  it('category follows event type, with the keyword category as fallback', () => {
    expect(categoryFromEventType('disaster', 'military')).toBe('natural');
    expect(categoryFromEventType('strike', 'geopolitical')).toBe('military');
    expect(categoryFromEventType('other', 'economic')).toBe('economic');
    expect(categoryFromEventType(undefined, 'cyber')).toBe('cyber');
  });
  it('a kept item gets brief, place, type, severity, category and location', () => {
    const p = buildJudgedPatch(v(), { title: 'Labour Contractor Surrenders In Bengal Mine Blast Case That Killed 42', summary: '' }, loc, '2026-12-23T00:00:00Z', true);
    expect(p).toMatchObject({ is_key_event: true, severity: 'medium', category: 'natural', place: 'Asansol, India', event_type: 'disaster', coordinates: [86.98, 23.68], country_code: 'IN', judged_at: '2026-12-23T00:00:00Z' });
  });
  it('a dropped item clears the published fields and carries no location', () => {
    const p = buildJudgedPatch(v({ keep: false, significance: 1 }), { title: 'x', summary: null }, { ...loc, coordinates: null }, 'now', true);
    expect(p).toMatchObject({ is_key_event: false, brief: null, place: null, event_type: null });
    expect(p).not.toHaveProperty('coordinates');
  });
  it('an unsettled verdict leaves judged_at null so the model reviews it later', () => {
    expect(buildJudgedPatch(v(), { title: 't', summary: '' }, loc, 'now', false).judged_at).toBeNull();
  });
});
