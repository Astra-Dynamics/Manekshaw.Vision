import { describe, expect, it } from 'vitest';
import {
  circleToRing, describeShape, haversineKm, pointInZone, ringSelfIntersects, shapeCentroid,
  validateShape, zoneAreaKm2, zoneBBox, ZONE_LIMITS, type ZoneShape,
} from '../geofence';

// A box around the Strait of Hormuz
const HORMUZ: ZoneShape = { type: 'polygon', ring: [[55.5, 25.5], [57.5, 25.5], [57.5, 27.2], [55.5, 27.2]] };
const BANDAR_ABBAS: [number, number] = [56.27, 27.18];
const MUSCAT: [number, number] = [58.4, 23.6];

describe('pointInZone: polygon', () => {
  it('includes points inside and excludes points outside', () => {
    expect(pointInZone([56.5, 26.4], HORMUZ)).toBe(true);
    expect(pointInZone(MUSCAT, HORMUZ)).toBe(false);
    expect(pointInZone([56.5, 28.5], HORMUZ)).toBe(false);
  });
  it('handles concave shapes correctly (the notch is outside)', () => {
    const L: ZoneShape = { type: 'polygon', ring: [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]] };
    expect(pointInZone([2, 8], L)).toBe(true);
    expect(pointInZone([8, 2], L)).toBe(true);
    expect(pointInZone([8, 8], L)).toBe(false);
  });
  it('works across the antimeridian (Fiji / Tonga box)', () => {
    const FIJI: ZoneShape = { type: 'polygon', ring: [[176, -20], [-176, -20], [-176, -15], [176, -15]] };
    expect(pointInZone([179.5, -17], FIJI)).toBe(true);
    expect(pointInZone([-178, -17], FIJI)).toBe(true);
    expect(pointInZone([170, -17], FIJI)).toBe(false);
    expect(pointInZone([-170, -17], FIJI)).toBe(false);
  });
  it('rejects non-finite points', () => {
    expect(pointInZone([NaN, 1], HORMUZ)).toBe(false);
  });
});

describe('pointInZone: circle', () => {
  const C: ZoneShape = { type: 'circle', center: [56.3, 26.5], radiusKm: 100 };
  it('uses great-circle distance', () => {
    expect(pointInZone(BANDAR_ABBAS, C)).toBe(true);   // about 75 km away
    expect(pointInZone(MUSCAT, C)).toBe(false);        // about 400 km away
  });
  it('is correct at high latitude and across the antimeridian', () => {
    const north: ZoneShape = { type: 'circle', center: [25, 70], radiusKm: 50 };
    expect(pointInZone([25, 70.4], north)).toBe(true);
    expect(pointInZone([25, 71], north)).toBe(false);
    const dateline: ZoneShape = { type: 'circle', center: [179.9, 0], radiusKm: 50 };
    expect(pointInZone([-179.9, 0], dateline)).toBe(true);
  });
  it('haversine sanity', () => {
    expect(Math.round(haversineKm([0, 0], [0, 1]))).toBe(111);
  });
});

describe('validateShape', () => {
  it('accepts a normal polygon and circle', () => {
    expect(validateShape(HORMUZ).ok).toBe(true);
    expect(validateShape({ type: 'circle', center: [56, 26], radiusKm: 150 }).ok).toBe(true);
  });
  it('rejects bad circles', () => {
    expect(validateShape({ type: 'circle', center: [56, 26], radiusKm: 0.2 }).ok).toBe(false);
    expect(validateShape({ type: 'circle', center: [56, 26], radiusKm: ZONE_LIMITS.circleMaxKm + 1 }).ok).toBe(false);
    expect(validateShape({ type: 'circle', center: [200, 26], radiusKm: 10 }).ok).toBe(false);
    expect(validateShape({ type: 'circle', center: [56, 26], radiusKm: NaN }).ok).toBe(false);
  });
  it('rejects bad polygons', () => {
    expect(validateShape({ type: 'polygon', ring: [[0, 0], [1, 1]] }).ok).toBe(false);
    expect(validateShape({ type: 'polygon', ring: Array.from({ length: 60 }, (_, i) => [i / 10, Math.sin(i)]) }).ok).toBe(false);
    expect(validateShape({ type: 'polygon', ring: [[0, 0], [1, 91], [2, 0]] }).ok).toBe(false);
    expect(validateShape({ type: 'polygon', ring: [[-170, -60], [170, -60], [170, 60], [-170, 60]] }).ok).toBe(false); // too large
    expect(validateShape({ type: 'line' })).toMatchObject({ ok: false });
    expect(validateShape(null).ok).toBe(false);
  });
  it('rejects a bow-tie (self-crossing) outline', () => {
    const bow: [number, number][] = [[0, 0], [2, 2], [2, 0], [0, 2]];
    expect(ringSelfIntersects(bow)).toBe(true);
    expect(validateShape({ type: 'polygon', ring: bow }).ok).toBe(false);
    expect(ringSelfIntersects(HORMUZ.type === 'polygon' ? HORMUZ.ring : [])).toBe(false);
  });
});

describe('measurements and helpers', () => {
  it('area of a 1 degree box at the equator is about 12,300 km2', () => {
    const a = zoneAreaKm2({ type: 'polygon', ring: [[0, 0], [1, 0], [1, 1], [0, 1]] });
    expect(a).toBeGreaterThan(12000);
    expect(a).toBeLessThan(12600);
    expect(Math.round(zoneAreaKm2({ type: 'circle', center: [0, 0], radiusKm: 10 }))).toBe(314);
  });
  it('bbox contains the shape', () => {
    const [minLon, minLat, maxLon, maxLat] = zoneBBox({ type: 'circle', center: [56.3, 26.5], radiusKm: 100 });
    expect(minLon).toBeLessThan(55.5); expect(maxLon).toBeGreaterThan(57.0);
    expect(minLat).toBeLessThan(25.7); expect(maxLat).toBeGreaterThan(27.3);
  });
  it('circle ring is closed and every vertex is at the radius', () => {
    const ring = circleToRing([56.3, 26.5], 100, 32);
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    for (const p of ring) expect(Math.abs(haversineKm(p, [56.3, 26.5]) - 100)).toBeLessThan(0.5);
  });
  it('renders shapes that cross the antimeridian as one continuous piece', async () => {
    const { shapeToGeoJsonRing } = await import('../geofence');
    const ring = shapeToGeoJsonRing({ type: 'circle', center: [179.9, 0], radiusKm: 100 });
    const lons = ring.map((p) => p[0]);
    expect(Math.max(...lons) - Math.min(...lons)).toBeLessThan(3); // not ~360
    const fiji = shapeToGeoJsonRing({ type: 'polygon', ring: [[176, -20], [-176, -20], [-176, -15], [176, -15]] });
    expect(Math.max(...fiji.map((p) => p[0])) - Math.min(...fiji.map((p) => p[0]))).toBeLessThan(10);
  });
  it('describes and centres shapes', () => {
    expect(describeShape({ type: 'circle', center: [0, 0], radiusKm: 120 })).toBe('Circle · 120 km radius');
    expect(describeShape(HORMUZ)).toMatch(/^Polygon · 4 points/);
    const c = shapeCentroid(HORMUZ);
    expect(c[0]).toBeCloseTo(56.5, 1);
    expect(c[1]).toBeCloseTo(26.35, 1);
  });
});
