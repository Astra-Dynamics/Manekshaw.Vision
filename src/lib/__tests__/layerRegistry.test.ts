import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CURATED_DISCLAIMER,
  LAYER_REGISTRY,
  computeLayerFreshness,
  formatCompactMonthYear,
  formatPopoverDateLabel,
  getLayerConfig,
  validateLayerRegistry,
  type LayerRegistryEntry,
} from '../layerRegistry';
import { normalizeFeedStatus, summarizeFeedHealth } from '../feedHealth';

describe('Layer Registry, Provenance & Data Honesty (Part A-D)', () => {
  it('validates config/layers.json, shortName max 20 chars, and registers every LayerKey', () => {
    const typesSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/types/index.ts'), 'utf8');
    const block = typesSrc.match(/export type LayerKey\s*=([\s\S]*?);/);
    expect(block).toBeTruthy();
    const declaredKeys = [...block![1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    for (const key of declaredKeys) {
      const cfg = getLayerConfig(key);
      expect(cfg.shortName.length).toBeGreaterThan(0);
      expect(cfg.shortName.length).toBeLessThanOrEqual(20);
    }
    expect(() => getLayerConfig('unregistered_fake_layer')).toThrow(/Unregistered map layer/);
  });

  it('rejects registry entries missing shortName, exceeding 20 chars, or missing asOfBasis', () => {
    expect(() =>
      validateLayerRegistry([
        {
          id: 'bad_short',
          name: 'Bad Short Name',
          shortName: 'This Name Is Definitely Over Twenty Characters',
          shortLabel: 'BAD',
          icon: '⚠️',
          color: '#fff',
          category: 'infra',
          kind: 'live',
          provenance: 'upstream',
          provider: 'Test',
          sourceUrl: 'https://example.com',
          licence: 'MIT',
          refreshCadence: '1h',
          expectedMaxAgeMinutes: 60,
          dataTimestampField: 'timestamp',
          notes: 'shortName > 20',
        },
      ])
    ).toThrow();

    expect(() =>
      validateLayerRegistry([
        {
          id: 'bad_static',
          name: 'Bad Static',
          shortName: 'Bad Static',
          shortLabel: 'BAD',
          icon: '⚠️',
          color: '#fff',
          category: 'geo',
          kind: 'static-sourced',
          provenance: 'curated',
          provider: 'Test',
          licence: 'MIT',
          refreshCadence: 'static',
          asOfDate: '2025-10-25',
          dataTimestampField: 'static',
          notes: 'missing asOfBasis',
        },
      ])
    ).toThrow();
  });

  it('computes FRESH, DELAYED, STALE, UNAVAILABLE, STATIC, and ARCHIVE status boundaries (including hotspots B1)', () => {
    const nowMs = Date.parse('2026-12-20T12:00:00.000Z');
    const hotspotsCfg = getLayerConfig('hotspots');

    // Fresh hotspots (30m ago <= 120m)
    expect(
      computeLayerFreshness(hotspotsCfg, {
        lastUpdated: '2026-12-20T11:30:00.000Z',
        fetchFailed: false,
        nowMs,
      }).status
    ).toBe('FRESH');

    // Delayed hotspots (180m ago <= 360m)
    expect(
      computeLayerFreshness(hotspotsCfg, {
        lastUpdated: '2026-12-20T09:00:00.000Z',
        fetchFailed: false,
        nowMs,
      }).status
    ).toBe('DELAYED');

    // Stale hotspots (> 360m) vs Unavailable (fetchFailed)
    expect(
      computeLayerFreshness(hotspotsCfg, {
        lastUpdated: '2026-12-20T04:00:00.000Z',
        fetchFailed: false,
        nowMs,
      }).status
    ).toBe('STALE');

    expect(
      computeLayerFreshness(hotspotsCfg, {
        lastUpdated: '2026-12-20T11:30:00.000Z',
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

  it('formats asOfBasis wording (file-edit vs data) and curated provenance correctly (Part C)', () => {
    expect(formatCompactMonthYear('2025-10-25')).toBe('Oct 2025');
    expect(formatCompactMonthYear('2024-10-26')).toBe('Oct 2024');

    const bases = getLayerConfig('bases');
    expect(bases.provenance).toBe('curated');
    expect(bases.sourceUrl).toBeUndefined();
    expect(formatPopoverDateLabel(bases)).toEqual({
      label: 'Compiled/last edited',
      value: '2025-10-25',
    });

    const strikes = getLayerConfig('iranAttacks');
    expect(strikes.provenance).toBe('curated');
    expect(formatPopoverDateLabel(strikes)).toEqual({
      label: 'Data as of',
      value: '2024-10-26',
    });

    expect(CURATED_DISCLAIMER).toContain('Team Astra Dynamics');
  });

  it('normalizes FeedStatus and summarizes ingest-health consistently without counting no-public-rss as failing (B2)', () => {
    expect(normalizeFeedStatus('live', 'ndtv')).toBe('live');
    expect(normalizeFeedStatus('ok', 'bbc')).toBe('live');
    expect(normalizeFeedStatus('no-feed', 'reuters')).toBe('no-feed');
    expect(normalizeFeedStatus('error', 'reuters')).toBe('no-feed');
    expect(normalizeFeedStatus('error', 'dawn')).toBe('failing');

    const summary = summarizeFeedHealth([
      { sourceId: 'ndtv', status: 'live' },
      { sourceId: 'reuters', status: 'no-feed' },
      { sourceId: 'ap', status: 'error' },
      { sourceId: 'dawn', status: 'error', lastError: 'HTTP 403' },
    ]);
    expect(summary.live).toBe(1);
    expect(summary.noFeed).toBe(2);
    expect(summary.failing).toBe(1);
    expect(summary.headerSummary).toBe('1 live, 2 no feed, 1 failing');
  });

  it('ensures every registered layer has valid notes and no self-citing github.com sourceUrl', () => {
    for (const entry of LAYER_REGISTRY) {
      expect(entry.notes.length).toBeGreaterThan(10);
      if (entry.sourceUrl) {
        expect(entry.sourceUrl).not.toContain('github.com/Astra-Dynamics/Manekshaw.Vision');
      }
    }
  });
});
