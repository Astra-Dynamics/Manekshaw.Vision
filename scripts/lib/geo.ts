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

/* ====================================================================
 * Event-location resolver (place-first).
 *
 * The old whole-headline matcher let actors and destinations override the event location:
 *   "Kremlin denies involvement in Serbia blast"    -> Moscow
 *   "Iranians killed in southern Iraq arrive in Iran" -> Tehran
 * Rules now:
 *  1. If the judge supplied a place, resolve ONLY that text, most specific segment first
 *     (city/area list, then gazetteer zones, then the country centroid). If it does not resolve, the
 *     location stays unknown (null). It never falls back to words elsewhere in the headline.
 *  2. With no place, only specific locations in the headline count: non-capital cities/areas and
 *     gazetteer zones. Capitals, institutions and country names are actors, not event locations.
 *  3. The hotspot tag comes from specific zone matches only (never from a bare country name).
 * ==================================================================== */

export interface PlaceRow { name: string; aliases: string[]; coords: [number, number]; iso2: string; capital?: boolean }
export interface CountryRow { name: string; iso2: string; coords: [number, number] }

export interface ResolvedLocation extends GeoMatch {
  source: 'place' | 'text' | 'none';
}

const COUNTRY_ALIASES: Record<string, string[]> = {
  RS: ['serbia'], US: ['united states', 'usa', 'u.s.', 'america'], GB: ['united kingdom', 'uk', 'britain', 'great britain', 'england'],
  AE: ['uae'], CD: ['drc', 'dr congo', 'democratic republic of the congo'], TZ: ['tanzania'], MM: ['myanmar', 'burma'],
  TR: ['turkey', 'turkiye', 'türkiye'], CZ: ['czechia', 'czech republic'], CI: ['ivory coast', "cote d'ivoire"],
  KP: ['north korea'], KR: ['south korea'], PS: ['palestine', 'palestinian territories'], IR: ['iran'], SY: ['syria'],
  RU: ['russia'], VN: ['vietnam'], LA: ['laos'], BO: ['bolivia'], VE: ['venezuela'], MK: ['north macedonia'],
};

/** Coarse theater from coordinates, used only when the gazetteer did not provide one. */
export function theaterFor(lon: number, lat: number): string {
  if (lon < -30) return 'americas';
  if (lon >= 60 && lon <= 93.5 && lat >= 5 && lat <= 37.5) return 'india';
  if (lon >= 34 && lon <= 63.5 && lat >= 12 && lat <= 42) return 'middle-east';
  if (lat >= 35 && lon >= -25 && lon < 45) return 'europe';
  if (lon >= -20 && lon <= 55 && lat < 35) return 'africa';
  if (lon > 93.5) return 'indo-pacific';
  return 'asia';
}

interface Zone {
  re: RegExp;
  coords: [number, number] | null;
  countryCode: string | null;
  region: string | null;
  hotspot: string | null;
  /** true for hotspots-dict aliases and entities that carry a hotspot id */
  zone: boolean;
}

export interface LocationResolver {
  resolve(input: { title: string; summary?: string; place?: string }): ResolvedLocation;
}

export function buildLocationResolver(gaz: any, places: PlaceRow[], countries: CountryRow[]): LocationResolver {
  // ---- countries
  const countryEntries = countries.map((c) => {
    const names = new Set<string>([c.name.toLowerCase(), c.name.toLowerCase().replace(/^(republic of|kingdom of|state of|the)\s+/, ''), ...(COUNTRY_ALIASES[c.iso2] || [])]);
    return { c, re: wordRe([...names]), names: [...names] };
  });
  const countryNames = new Set(countryEntries.flatMap((e) => e.names));
  const isCountryLevel = (phrase: string) => countryNames.has(phrase.toLowerCase());

  // ---- places
  const placeEntries = places.map((p) => ({ p, re: wordRe(p.aliases) }));

  // ---- gazetteer
  const zones: Zone[] = [];
  const addZone = (phrases: unknown, e: any, hotspotId: string | null, zone: boolean) => {
    const list = (Array.isArray(phrases) ? phrases : []).filter((x): x is string => typeof x === 'string' && x.trim().length >= 3);
    if (!list.length) return;
    zones.push({
      re: wordRe(list),
      coords: toCoords(e?.coords) || toCoords(e?.coordinates) || toCoords(e?.center),
      countryCode: e?.countryCode || e?.country || null,
      region: e?.region || e?.theater || null,
      hotspot: canon(hotspotId ?? (typeof e?.hotspot === 'string' ? e.hotspot : null)),
      zone,
    });
  };
  for (const e of Array.isArray(gaz?.entities) ? gaz.entities : []) addZone(e?.keywords, e, null, typeof e?.hotspot === 'string');
  for (const [id, h] of Object.entries<any>(gaz?.hotspots || {})) addZone([...(h?.aliases || []), h?.name], h, id, true);
  for (const [, c] of Object.entries<any>(gaz?.conflicts || {})) addZone(c?.aliases, c, null, false);

  /** Longest specific (non-country-level) gazetteer match in `text`. */
  const bestZone = (text: string, zoneOnly: boolean): { z: Zone; hit: string } | null => {
    let best: { z: Zone; hit: string } | null = null;
    for (const z of zones) {
      if (zoneOnly && !z.zone) continue;
      const g = new RegExp(z.re.source, 'giu');
      let m: RegExpExecArray | null;
      while ((m = g.exec(text))) {
        if (isCountryLevel(m[0])) continue;
        if (!best || m[0].length > best.hit.length) best = { z, hit: m[0] };
      }
    }
    return best;
  };

  const bestPlace = (text: string, allowCapital: boolean): { p: PlaceRow; hit: string } | null => {
    let best: { p: PlaceRow; hit: string } | null = null;
    for (const { p, re } of placeEntries) {
      if (p.capital && !allowCapital) continue;
      const m = re.exec(text);
      if (m && (!best || m[0].length > best.hit.length)) best = { p, hit: m[0] };
    }
    return best;
  };

  const bestCountry = (text: string): CountryEntry | null => {
    let best: { c: CountryRow; len: number } | null = null;
    for (const { c, re } of countryEntries) {
      const m = re.exec(text);
      if (m && (!best || m[0].length > best.len)) best = { c, len: m[0].length };
    }
    return best ? { c: best.c } : null;
  };
  type CountryEntry = { c: CountryRow };

  const finish = (
    coords: [number, number] | null,
    countryCode: string | null,
    region: string | null,
    hotspot: string | null,
    matched: string | null,
    source: ResolvedLocation['source']
  ): ResolvedLocation => ({
    coordinates: coords,
    countryCode,
    region: region || (coords ? theaterFor(coords[0], coords[1]) : null),
    hotspot,
    matched,
    source,
  });

  return {
    resolve({ title, summary = '', place = '' }) {
      const hotspotHit = bestZone(`${title}. ${summary}. ${place}`, true);
      const hotspot = hotspotHit?.z.hotspot ?? null;
      const placeText = place.trim();

      if (placeText) {
        for (const seg of placeText.split(',').map((s) => s.trim()).filter(Boolean)) {
          const pl = bestPlace(seg, true);
          if (pl) return finish(pl.p.coords, pl.p.iso2, null, hotspot, pl.hit, 'place');
          const z = bestZone(seg, false);
          if (z?.z.coords) return finish(z.z.coords, z.z.countryCode, z.z.region, hotspot ?? z.z.hotspot, z.hit, 'place');
        }
        const c = bestCountry(placeText);
        if (c) return finish(c.c.coords, c.c.iso2, null, hotspot, c.c.name, 'place');
        return finish(null, null, null, hotspot, null, 'none'); // unknown stays unknown
      }

      const text = `${title}. ${summary}`;
      const pl = bestPlace(text, false);
      if (pl) return finish(pl.p.coords, pl.p.iso2, null, hotspot, pl.hit, 'text');
      const z = bestZone(text, true);
      if (z?.z.coords) return finish(z.z.coords, z.z.countryCode, z.z.region, hotspot, z.hit, 'text');
      return finish(null, null, null, hotspot, null, 'none');
    },
  };
}

export async function loadLocationResolver(cwd = process.cwd()): Promise<LocationResolver> {
  const read = async (f: string) => JSON.parse(await fs.readFile(path.resolve(cwd, 'config', f), 'utf8'));
  try {
    return buildLocationResolver(await read('gazetteer.json'), await read('places.json'), await read('country-centroids.json'));
  } catch {
    return { resolve: () => ({ ...NO_GEO, source: 'none' as const }) };
  }
}
