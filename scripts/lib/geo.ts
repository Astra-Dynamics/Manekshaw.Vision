import fs from 'node:fs/promises';
import path from 'node:path';
import { wordRe } from '../../src/lib/keyEvents';

export interface GeoMatch {
  coordinates: [number, number] | null;
  countryCode: string | null;
  region: string | null;
  hotspot: string | null;
  matched: string | null;
}

interface GeoEntry {
  re: RegExp;
  longest: number;
  coords: [number, number] | null;
  countryCode: string | null;
  region: string | null;
  hotspot: string | null;
}

/** The gazetteer has duplicate ids for the same area; scores must land on the ids the UI uses. */
export const HOTSPOT_CANONICAL: Record<string, string> = {
  bab_el_mandeb: 'red_sea_bab_el_mandeb',
  dmz_korea: 'korean_dmz',
  depsang_galwan_sector: 'eastern_ladakh_lac',
  south_china_sea_spratly: 'south_china_sea',
  zaporizhzhia_front: 'zaporizhzhia_npp',
  golan_heights: 'golan_lebanon_border',
  malacca_strait: 'malacca_andaman_chokepoint',
  baltic_sea_gotland: 'baltic_critical_infra',
  kashmir_loc_lac: 'kashmir_loc',
};
const canon = (id: string | null): string | null => (id ? HOTSPOT_CANONICAL[id] || id : null);

export const NO_GEO: GeoMatch = { coordinates: null, countryCode: null, region: null, hotspot: null, matched: null };

function toCoords(v: unknown): [number, number] | null {
  if (Array.isArray(v) && v.length === 2 && v.every((n) => Number.isFinite(Number(n)))) {
    return [Number(v[0]), Number(v[1])];
  }
  return null;
}

/**
 * Build a matcher from config/gazetteer.json.
 * The file is { hotspots: {id: {aliases, coords...}}, conflicts: {...}, theaters: {...}, entities: [{keywords, coords, countryCode, hotspot}] }.
 * (The previous loader treated the top-level keys as places, so nothing ever matched.)
 */
export function buildGeoMatcher(gaz: any): (text: string) => GeoMatch {
  const entries: GeoEntry[] = [];

  const push = (phrases: unknown, e: any, hotspotId: string | null) => {
    const list = (Array.isArray(phrases) ? phrases : []).filter((p): p is string => typeof p === 'string' && p.trim().length >= 3);
    if (list.length === 0) return;
    entries.push({
      re: wordRe(list),
      longest: Math.max(...list.map((p) => p.length)),
      coords: toCoords(e?.coords) || toCoords(e?.coordinates) || toCoords(e?.center),
      countryCode: e?.countryCode || e?.country || null,
      region: e?.region || e?.theater || null,
      hotspot: canon(hotspotId ?? (typeof e?.hotspot === 'string' ? e.hotspot : null)),
    });
  };

  for (const e of Array.isArray(gaz?.entities) ? gaz.entities : []) push(e?.keywords, e, null);
  for (const [id, h] of Object.entries<any>(gaz?.hotspots || {})) push([...(h?.aliases || []), h?.name], h, id);
  for (const [, c] of Object.entries<any>(gaz?.conflicts || {})) push(c?.aliases, c, null);

  return (text: string): GeoMatch => {
    let best: { entry: GeoEntry; len: number; hit: string } | null = null;
    for (const entry of entries) {
      const m = entry.re.exec(text);
      if (!m) continue;
      // Prefer the entry whose matched phrase is longest (most specific); entries with coordinates win ties.
      const len = m[0].length + (entry.coords ? 0.5 : 0);
      if (!best || len > best.len) best = { entry, len, hit: m[0] };
    }
    if (!best || !best.entry.coords) {
      return best
        ? { ...NO_GEO, countryCode: best.entry.countryCode, region: best.entry.region, hotspot: best.entry.hotspot, matched: best.hit }
        : NO_GEO;
    }
    return {
      coordinates: best.entry.coords,
      countryCode: best.entry.countryCode,
      region: best.entry.region,
      hotspot: best.entry.hotspot,
      matched: best.hit,
    };
  };
}

export async function loadGeoMatcher(cwd = process.cwd()): Promise<(text: string) => GeoMatch> {
  try {
    const raw = await fs.readFile(path.resolve(cwd, 'config', 'gazetteer.json'), 'utf8');
    return buildGeoMatcher(JSON.parse(raw));
  } catch {
    return () => NO_GEO;
  }
}
