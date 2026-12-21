import { describe, expect, it } from 'vitest';
import {
  bearingToCompass,
  buildGeodesicCircleRings,
  clusterConflictEvents,
  computeIndicativeRisk,
  greatCircleDistanceKm,
  initialBearingDeg,
  kmToNmi,
  pointToPolylineDistanceKm,
  pointToSegmentDistanceKm,
} from '../geoAnalysis';

describe('Spherical Geospatial Math (Click-to-Analyze)', () => {
  it('computes accurate great-circle distance and bearing in open ocean and near Malacca', () => {
    // Singapore to Strait of Malacca center (~103.85, 1.29 to 101.50, 2.50)
    const d = greatCircleDistanceKm([103.85, 1.29], [101.5, 2.5]);
    expect(d).toBeGreaterThan(280);
    expect(d).toBeLessThan(310);
    expect(kmToNmi(d)).toBeCloseTo(d / 1.852, 4);

    const brng = initialBearingDeg([103.85, 1.29], [101.5, 2.5]);
    expect(bearingToCompass(brng)).toBe('NW');
  });

  it('handles antimeridian (+/-180) great-circle distance and geodesic circles without wrap artifacts', () => {
    // 179E to -179E (179W) at equator is only ~222.4 km (2 degrees)
    const d = greatCircleDistanceKm([179, 0], [-179, 0]);
    expect(d).toBeGreaterThan(220);
    expect(d).toBeLessThan(225);

    const rings = buildGeodesicCircleRings([179.5, 10], 250, 72);
    expect(rings).toHaveLength(1);
    const ring = rings[0];
    expect(ring.length).toBe(73);
    // Unwrapped consecutive longitudes must never jump by > 180 degrees
    for (let i = 1; i < ring.length; i++) {
      expect(Math.abs(ring[i][0] - ring[i - 1][0])).toBeLessThan(60);
    }
  });

  it('handles near-pole coordinates safely', () => {
    const dPole = greatCircleDistanceKm([0, 89.5], [180, 89.5]);
    // 1 degree across North Pole = ~111.2 km
    expect(dPole).toBeGreaterThan(108);
    expect(dPole).toBeLessThan(115);

    const brng = initialBearingDeg([0, 89.99999], [45, 80]);
    expect(brng).toBe(180);

    const poleRings = buildGeodesicCircleRings([10, 89.0], 250, 36);
    expect(poleRings[0]).toHaveLength(37);
  });

  it('computes spherical point-to-segment and polyline distances including across longitude 180', () => {
    // Point at [0, 1] above equator segment [-10, 0] -> [10, 0] should be ~111.2 km (not endpoint distance)
    const segRes = pointToSegmentDistanceKm([0, 1], [-10, 0], [10, 0]);
    expect(segRes.distanceKm).toBeGreaterThan(110);
    expect(segRes.distanceKm).toBeLessThan(112.5);
    expect(Math.abs(segRes.closestPoint[0])).toBeLessThan(0.1);
    expect(Math.abs(segRes.closestPoint[1])).toBeLessThan(0.1);

    // Cable crossing the antimeridian from [178, 0] to [-178, 0], point at [180, 1]
    const antiRes = pointToPolylineDistanceKm([180, 1], [
      [178, 0],
      [-178, 0],
    ]);
    expect(antiRes.distanceKm).toBeGreaterThan(110);
    expect(antiRes.distanceKm).toBeLessThan(112.5);
  });

  it('clusters recent conflict events and ensures No data never reads as Low risk', () => {
    const noDataRisk = computeIndicativeRisk({
      center: [56.25, 26.56],
      radiusKm: 250,
      events: [],
      advisories: [],
      hasConflictData: false,
    });
    expect(noDataRisk.level).toBe('NO DATA');
    expect(noDataRisk.score).toBeNull();
    expect(noDataRisk.disclaimer).toBe('Indicative, not operational guidance');

    const nowMs = Date.parse('2026-12-20T00:00:00Z');
    const events = [
      {
        id: 'e1',
        name: 'Event 1',
        date: '2026-12-18',
        fatalities: 12,
        coordinates: [43.3, 12.6] as [number, number],
        country: 'Yemen',
        source: 'UCDP',
        sourceUrl: 'https://ucdp.uu.se/',
      },
      {
        id: 'e2',
        name: 'Event 2',
        date: '2026-12-19',
        fatalities: 5,
        coordinates: [43.4, 12.7] as [number, number],
        country: 'Yemen',
        source: 'UCDP',
        sourceUrl: 'https://ucdp.uu.se/',
      },
      {
        id: 'e3',
        name: 'Far Event',
        date: '2026-12-19',
        fatalities: 1,
        coordinates: [101.5, 2.5] as [number, number],
        country: 'Malaysia',
        source: 'UCDP',
        sourceUrl: 'https://ucdp.uu.se/',
      },
    ];

    const clusters = clusterConflictEvents(events, 100, 30);
    expect(clusters).toHaveLength(2);
    expect(clusters[0].eventCount).toBe(2);
    expect(clusters[0].totalFatalities).toBe(17);

    const activeRisk = computeIndicativeRisk({
      center: [43.33, 12.58],
      radiusKm: 250,
      events,
      advisories: [],
      hasConflictData: true,
      nowMs,
    });
    expect(activeRisk.eventCount).toBe(2);
    expect(activeRisk.fatalities).toBe(17);
    expect(activeRisk.score).toBeGreaterThan(0);
    expect(activeRisk.level).not.toBe('NO DATA');
  });
});
