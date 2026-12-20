import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LAYER_REGISTRY,
  computeLayerFreshness,
  getLayerConfig,
  validateLayerRegistry,
  type LayerRegistryEntry,
} from '../layerRegistry';

describe('Layer Registry & Data Honesty', () => {
  it('validates config/layers.json and registers every LayerKey in src/types/index.ts', () => {
    const typesSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/types/index.ts'), 'utf8');
    const block = typesSrc.match(/export type LayerKey\s*=([\s\S]*?);/);
    expect(block).toBeTruthy();
    const declaredKeys = [...block![1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    for (const key of declaredKeys) {
      expect(() => getLayerConfig(key)).not.toThrow();
    }
    expect(() => getLayerConfig('unregistered_fake_layer')).toThrow(/Unregistered map layer/);
  });

  it('rejects registry entries missing required fields (kind, provider, or static asOfDate/sourceUrl)', () => {
    expect(() =>
      validateLayerRegistry([
        {
          id: 'bad_live',
          name: 'Bad Live',
          shortLabel: 'BAD',
          icon: '⚠️',
          color: '#fff',
          category: 'infra',
          kind: 'live',
          provider: 'Test',
          licence: 'MIT',
          refreshCadence: '1h',
          dataTimestampField: 'timestamp',
          notes: 'missing expectedMaxAgeMinutes and sourceUrl',
        },
      ])
    ).toThrow();

    expect(() =>
      validateLayerRegistry([
        {
          id: 'bad_static',
          name: 'Bad Static',
          shortLabel: 'BAD',
          icon: '⚠️',
          color: '#fff',
          category: 'geo',
          kind: 'static-sourced',
          provider: 'Test',
          licence: 'MIT',
          refreshCadence: 'static',
          dataTimestampField: 'static',
          notes: 'missing asOfDate and sourceUrl',
        },
      ])
    ).toThrow();
  });

  it('computes FRESH, DELAYED, STALE, UNAVAILABLE, STATIC, and ARCHIVE status boundaries accurately', () => {
    const nowMs = Date.parse('2026-12-20T12:00:00.000Z');
    const liveEntry: LayerRegistryEntry = {
      id: 'natural',
      name: 'Hazards',
      shortLabel: 'HAZARDS',
      icon: '🌋',
      color: '#34d399',
      category: 'infra',
      kind: 'live',
      provider: 'USGS',
      sourceUrl: 'https://earthquake.usgs.gov',
      licence: 'Public Domain',
      refreshCadence: '3m',
      expectedMaxAgeMinutes: 60,
      dataTimestampField: 'timestamp',
      defaultEnabled: true,
      notes: 'Live seismic telemetry',
    };

    expect(
      computeLayerFreshness(liveEntry, {
        lastUpdated: '2026-12-20T11:15:00.000Z', // 45m <= 60m
        nowMs,
      }).status
    ).toBe('FRESH');

    expect(
      computeLayerFreshness(liveEntry, {
        lastUpdated: '2026-12-20T10:00:00.000Z', // 120m <= 180m (3x)
        nowMs,
      }).status
    ).toBe('DELAYED');

    expect(
      computeLayerFreshness(liveEntry, {
        lastUpdated: '2026-12-20T08:00:00.000Z', // 240m > 180m (3x)
        nowMs,
      }).status
    ).toBe('STALE');

    expect(
      computeLayerFreshness(liveEntry, {
        fetchFailed: true,
        nowMs,
      }).status
    ).toBe('UNAVAILABLE');

    const archiveEntry = getLayerConfig('iranAttacks');
    expect(archiveEntry.defaultEnabled).toBe(false);
    expect(computeLayerFreshness(archiveEntry, { nowMs }).status).toBe('ARCHIVE');

    const basesEntry = getLayerConfig('bases');
    expect(computeLayerFreshness(basesEntry, { nowMs }).status).toBe('STATIC');
  });

  it('ensures every registered layer has a valid status chip mapping and non-empty notes', () => {
    for (const entry of LAYER_REGISTRY) {
      const rt = computeLayerFreshness(entry, {});
      expect(['FRESH', 'DELAYED', 'STALE', 'UNAVAILABLE', 'STATIC', 'ARCHIVE']).toContain(rt.status);
      expect(entry.notes.length).toBeGreaterThan(10);
      if (entry.kind === 'static-sourced' || entry.kind === 'archive') {
        expect(entry.asOfDate).toBeTruthy();
        expect(entry.sourceUrl).toBeTruthy();
      }
    }
  });
});
