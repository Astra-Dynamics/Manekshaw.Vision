import { describe, expect, it } from 'vitest';
import { CHOKEPOINT_MAPPINGS, getChokepointMappingById } from '../chokepointMapping';
import {
  buildOilFlowFromEia,
  buildShipTrafficFromPortWatch,
  filterAdvisoriesForChokepoint,
  parseEiaTable1Html,
  preserveOnFailure,
  type OilFlowPayload,
  type PortWatchRow,
} from '../../../scripts/lib/chokepointParsers';

const EIA_FIXTURE_HTML = `
<html><body>
<table>
  <tr><th colspan="4">million barrels per day</th></tr>
  <tr><th>Location</th><th>2023</th><th>2024</th><th>1H25</th></tr>
  <tr><td>Strait of Hormuz</td><td>21.8</td><td>20.7</td><td>20.9</td></tr>
  <tr><td>Danish Straitsa</td><td>5.0</td><td>4.9</td><td>4.9</td></tr>
  <tr><td>Panama Canalb</td><td>2.2</td><td>2.0</td><td>2.3</td></tr>
  <tr><td>World maritime oil trade</td><td>80.2</td><td>79.7</td><td>79.8</td></tr>
  <tr><td colspan="4">Data source: U.S. EIA STEO</td></tr>
</table>
</body></html>
`;

describe('chokepointMapping & parsers (fixture-based)', () => {
  it('maps all 8 chokepoints with unique IDs and verified external names', () => {
    expect(CHOKEPOINT_MAPPINGS).toHaveLength(8);
    expect(new Set(CHOKEPOINT_MAPPINGS.map((m) => m.id)).size).toBe(8);
    expect(getChokepointMappingById('choke_danish')?.portwatchName).toBe('Oresund Strait');
    expect(getChokepointMappingById('choke_cape')?.kindLabel).toBe('Route');
    expect(getChokepointMappingById('choke_suez')?.eiaLabel).toContain('SUMED');
  });

  it('parses EIA Table 1 HTML and computes % change and same-period world share', () => {
    const parsed = parseEiaTable1Html(EIA_FIXTURE_HTML);
    expect(parsed).not.toBeNull();
    expect(parsed!.latestPeriod).toBe('1H25');
    expect(parsed!.baselinePeriod).toBe('2023');

    const hormuz = buildOilFlowFromEia(
      getChokepointMappingById('choke_hormuz')!,
      parsed!,
      '2026-12-25T15:00:00Z'
    );
    expect(hormuz.status).toBe('live');
    expect(hormuz.latestQuarterMbpd).toBe(20.9);
    expect(hormuz.baselineMbpd).toBe(21.8);
    expect(hormuz.pctChange).toBe(-4.1);
    expect(hormuz.worldMaritimeSharePct).toBe(26.2);
    expect(hormuz.worldSharePeriod).toBe('1H25');

    // Footnote suffix normalization
    const danish = buildOilFlowFromEia(
      getChokepointMappingById('choke_danish')!,
      parsed!,
      '2026-12-25T15:00:00Z'
    );
    expect(danish.latestQuarterMbpd).toBe(4.9);

    // Missing chokepoint returns not-published instead of throwing
    const malacca = buildOilFlowFromEia(
      getChokepointMappingById('choke_malacca')!,
      parsed!,
      '2026-12-25T15:00:00Z'
    );
    expect(malacca.status).toBe('not-published');
    expect(malacca.latestQuarterMbpd).toBeNull();
  });

  it('computes 7d avg, YoY, M DWT capacity, and 90d sparkline from PortWatch rows', () => {
    const rows: PortWatchRow[] = [];
    const baseMs = Date.parse('2026-12-20T00:00:00Z');
    const dayMs = 86_400_000;
    for (let i = 0; i < 100; i++) {
      const d = new Date(baseMs - i * dayMs).toISOString().slice(0, 10);
      rows.push({ date: d, portname: 'Strait of Hormuz', n_total: 40, capacity: 2_000_000 });
    }
    for (let i = 0; i < 7; i++) {
      const d = new Date(baseMs - (365 + i) * dayMs).toISOString().slice(0, 10);
      rows.push({ date: d, portname: 'Strait of Hormuz', n_total: 50, capacity: 2_500_000 });
    }

    const res = buildShipTrafficFromPortWatch(rows, '2026-12-25T15:00:00Z');
    expect(res.status).toBe('live');
    expect(res.avg7dTransits).toBe(40);
    expect(res.yoy7dTransits).toBe(50);
    expect(res.avg7dCapacityMt).toBe(2);
    expect(res.yoy7dCapacityMt).toBe(2.5);
    expect(res.sparkline90d).toHaveLength(90);
    expect(res.asOfDate).toBe('2026-12-20');

    const empty = buildShipTrafficFromPortWatch([], '2026-12-25T15:00:00Z');
    expect(empty.status).toBe('unavailable');
    expect(empty.avg7dTransits).toBeNull();
  });

  it('preserves last good data as stale on fetch failure, or unavailable when empty', () => {
    const prevGood: OilFlowPayload = {
      latestQuarterMbpd: 20.9,
      latestQuarterPeriod: '1H25',
      baselineMbpd: 21.8,
      baselinePeriod: '2023',
      pctChange: -4.1,
      worldMaritimeSharePct: 26.2,
      worldSharePeriod: '1H25',
      status: 'live',
      updatedAt: '2026-12-20T00:00:00Z',
      source: 'US EIA',
      sourceUrl: 'https://www.eia.gov',
    };
    const empty: OilFlowPayload = {
      latestQuarterMbpd: null,
      latestQuarterPeriod: null,
      baselineMbpd: null,
      baselinePeriod: null,
      pctChange: null,
      worldMaritimeSharePct: null,
      worldSharePeriod: null,
      status: 'unavailable',
      updatedAt: null,
      source: 'US EIA',
      sourceUrl: 'https://www.eia.gov',
    };

    const stale = preserveOnFailure(prevGood, 'HTTP 503', (v) => v.latestQuarterMbpd !== null, empty);
    expect(stale.status).toBe('stale');
    expect(stale.latestQuarterMbpd).toBe(20.9);
    expect(stale.statusReason).toBe('HTTP 503');

    const unavail = preserveOnFailure(undefined, 'HTTP 503', (v) => v.latestQuarterMbpd !== null, empty);
    expect(unavail.status).toBe('unavailable');
    expect(unavail.latestQuarterMbpd).toBeNull();
  });

  it('filters advisories by 600 km radius OR chokepoint keyword match', () => {
    const hormuz = getChokepointMappingById('choke_hormuz')!;
    const advisories = [
      {
        id: 'a1',
        title: 'Warning near Muscat',
        issuer: 'NGA',
        issuedAt: '2026-12-20T00:00:00Z',
        coordinates: [58.5, 23.6] as [number, number], // ~400 km from Hormuz
        url: 'https://msi.nga.mil/NavWarnings',
      },
      {
        id: 'a2',
        title: 'Persian Gulf advisory',
        issuer: 'NGA',
        issuedAt: '2026-12-20T00:00:00Z',
        region: 'Persian Gulf',
        url: 'https://msi.nga.mil/NavWarnings',
      },
      {
        id: 'a3',
        title: 'North Atlantic buoy drift',
        issuer: 'NGA',
        issuedAt: '2026-12-20T00:00:00Z',
        coordinates: [-30, 50] as [number, number], // far away, no keyword
        url: 'https://msi.nga.mil/NavWarnings',
      },
    ];
    const matched = filterAdvisoriesForChokepoint(advisories, hormuz, 600);
    expect(matched.map((a) => a.id)).toEqual(['a1', 'a2']);
  });
});
