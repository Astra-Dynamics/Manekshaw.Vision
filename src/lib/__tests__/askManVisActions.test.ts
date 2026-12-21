import { describe, it, expect } from 'vitest';
import {
  haversineKm,
  inferManVisDirectiveFromPrompt,
  parseManVisActionReply,
  resolveManVisDirective,
} from '../askManVisActions';
import { INTEL_HOTSPOTS } from '../../data/hotspots';
import { MILITARY_BASES } from '../../data/militaryBases';
import { STRATEGIC_WATERWAYS } from '../../data/waterways';
import { FORTIFIED_BORDERS } from '../../data/fortifiedBorders';

describe('askManVisActions', () => {
  it('parses and strips manvis_action fenced block from assistant reply', () => {
    const raw = `Here is the Red Sea briefing.\n\n\`\`\`manvis_action\n{"flyTo":{"lon":41.5,"lat":16.5,"zoom":5.2},"enableLayers":["bases","hotspots"]}\n\`\`\``;
    const { cleanReply, directive } = parseManVisActionReply(raw);
    expect(cleanReply).toBe('Here is the Red Sea briefing.');
    expect(directive?.flyTo?.lon).toBe(41.5);
    expect(directive?.enableLayers).toEqual(['bases', 'hotspots']);
  });

  it('resolves naval bases & GPS jamming within 500 km of the Red Sea', () => {
    const resolved = resolveManVisDirective(
      {
        flyTo: { lon: 42.5, lat: 13.5, zoom: 5.2, label: 'Red Sea' },
        enableLayers: ['bases', 'hotspots', 'waterways'],
        highlight: {
          center: { lon: 42.5, lat: 13.5 },
          radiusKm: 500,
          keywords: ['naval', 'gps', 'jamming', 'bab el-mandeb', 'red sea'],
          layerKeys: ['bases', 'hotspots', 'waterways'],
        },
        briefing: {
          title: 'Red Sea: Naval Bases & GPS Jamming (500 km)',
          summary: 'Bab el-Mandeb corridor telemetry and naval installations.',
          citations: ['MILITARY BASES', 'INTEL HOTSPOTS'],
        },
      },
      {
        features: [...MILITARY_BASES, ...STRATEGIC_WATERWAYS],
        hotspots: INTEL_HOTSPOTS,
        fortifiedBorders: FORTIFIED_BORDERS,
      }
    );

    expect(resolved).not.toBeNull();
    expect(resolved!.enableLayers).toEqual(['bases', 'hotspots', 'waterways']);
    expect(resolved!.highlightRadius?.radiusKm).toBe(500);
    expect(resolved!.highlightedPinIds.length).toBeGreaterThan(0);
    for (const pin of resolved!.briefing!.matchedPins) {
      const d = haversineKm(13.5, 42.5, pin.coordinates[1], pin.coordinates[0]);
      expect(d).toBeLessThanOrEqual(500);
    }
  });

  it('resolves India and China border telemetry comparison with fortified border citations', () => {
    const resolved = resolveManVisDirective(
      {
        flyTo: { lon: 82.5, lat: 32.5, zoom: 4.6, label: 'India–China LAC' },
        enableLayers: ['fortifiedBorders', 'hotspots', 'bases', 'adizZones'],
        highlight: {
          countries: ['India', 'China'],
          keywords: ['lac', 'ladakh', 'border', 'gnss', 'aksai', 'arunachal'],
          layerKeys: ['hotspots', 'bases'],
        },
        briefing: {
          title: 'India vs China: Border Telemetry',
          summary: 'Comparing LAC sector escalation and GNSS/air telemetry.',
          citations: ['FORTIFIED FRONTLINES'],
        },
      },
      {
        features: [...MILITARY_BASES],
        hotspots: INTEL_HOTSPOTS,
        fortifiedBorders: FORTIFIED_BORDERS,
      }
    );

    expect(resolved).not.toBeNull();
    expect(resolved!.enableLayers).toContain('fortifiedBorders');
    expect(resolved!.briefing?.citations.some((c) => c.includes('FORTIFIED') || c.includes('Frontline'))).toBe(true);
    expect(resolved!.highlightedPinIds.length).toBeGreaterThan(0);
  });

  it('strips truncated unclosed manvis_action blocks and infers fallback spatial directive', () => {
    const raw = 'Briefing text here.\n```manvis_action\n{"flyTo":{"lon":82.5,"lat":32.5,"label":"India-China';
    const { cleanReply, directive } = parseManVisActionReply(raw);
    expect(cleanReply).toBe('Briefing text here.');
    expect(directive).toBeNull();

    const inferred = inferManVisDirectiveFromPrompt(
      'Show naval bases & GPS jamming within 500 km of the Red Sea'
    );
    expect(inferred?.highlight?.radiusKm).toBe(500);
    expect(inferred?.enableLayers).toContain('bases');
    expect(inferred?.enableLayers).toContain('hotspots');
  });
});
