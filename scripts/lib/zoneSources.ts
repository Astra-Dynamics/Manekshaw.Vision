/**
 * Event sources for zone alerts. Each source normalises to ZoneEvent. All parsing is pure (tested with fixtures);
 * the fetch wrappers take an injectable fetch.
 *
 * Terms notes:
 *  - USGS: public domain feed.
 *  - ACLED: free registration, API access granted per account, attribution required. Only minimal fields are kept
 *    (type, place, date, fatalities); the narrative `notes` and actor names are dropped on purpose, and ACLED content
 *    must never be sent to an LLM (their terms strictly limit AI use).
 *  - GPSJam: daily public CSVs derived from aircraft ADS-B data. Attribution to gpsjam.org is included in every alert.
 */
import { cellToLatLng } from 'h3-js';

export type EventKind = 'earthquake' | 'acled' | 'gps_jamming';
export type EventSource = 'usgs' | 'acled' | 'gpsjam';

export interface ZoneEvent {
  id: string; // stable and globally unique, e.g. usgs:us7000abcd
  source: EventSource;
  kind: EventKind;
  lon: number;
  lat: number;
  occurredAt: string; // ISO
  magnitude: number | null;
  title: string;
  url: string | null;
  detail: Record<string, unknown>;
}

type F = typeof fetch;
const UA = { 'User-Agent': 'Manekshaw.Vision zone-alerts (https://manvis.tech)' };

/* ----------------------------------------------------------------- USGS */

export function parseUsgs(json: any): ZoneEvent[] {
  const out: ZoneEvent[] = [];
  for (const f of Array.isArray(json?.features) ? json.features : []) {
    const coords = f?.geometry?.coordinates;
    const p = f?.properties;
    if (!f?.id || !Array.isArray(coords) || !p) continue;
    const lon = Number(coords[0]);
    const lat = Number(coords[1]);
    const mag = typeof p.mag === 'number' ? p.mag : null;
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || mag === null || !Number.isFinite(p.time)) continue;
    out.push({
      id: `usgs:${f.id}`,
      source: 'usgs',
      kind: 'earthquake',
      lon,
      lat,
      occurredAt: new Date(p.time).toISOString(),
      magnitude: Math.round(mag * 10) / 10,
      title: `M${mag.toFixed(1)} earthquake · ${p.place || 'unknown location'}`,
      url: typeof p.url === 'string' ? p.url : null,
      detail: { depthKm: Number.isFinite(Number(coords[2])) ? Number(coords[2]) : null, place: p.place ?? null, tsunami: p.tsunami === 1 },
    });
  }
  return out;
}

export async function fetchUsgs(f: F = fetch): Promise<ZoneEvent[]> {
  // M2.5+ in the last day, refreshed by USGS every minute. Zones choose their own minimum magnitude.
  const res = await f('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson', { headers: UA, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`USGS HTTP ${res.status}`);
  return parseUsgs(await res.json());
}

/* ----------------------------------------------------------------- ACLED */

export function parseAcled(json: any): ZoneEvent[] {
  const rows: any[] = Array.isArray(json?.data) ? json.data : Array.isArray(json) ? json : [];
  const out: ZoneEvent[] = [];
  for (const r of rows) {
    const id = r?.event_id_cnty;
    // Number('') is 0: an empty coordinate must be skipped, never turned into a pin at 0,0.
    const blank = (v: unknown) => v === null || v === undefined || String(v).trim() === '';
    if (blank(r?.latitude) || blank(r?.longitude)) continue;
    const lat = Number(r.latitude);
    const lon = Number(r.longitude);
    if (!id || !Number.isFinite(lat) || !Number.isFinite(lon) || !r?.event_date) continue;
    const place = [r.location, r.admin1, r.country].filter(Boolean).join(', ');
    out.push({
      id: `acled:${id}`,
      source: 'acled',
      kind: 'acled',
      lon,
      lat,
      occurredAt: `${String(r.event_date).slice(0, 10)}T12:00:00.000Z`,
      magnitude: null,
      title: `${r.event_type || 'Event'}${r.sub_event_type ? ` · ${r.sub_event_type}` : ''} · ${place}`,
      url: 'https://acleddata.com/dashboard/',
      // Deliberately minimal: no narrative notes, no actor names.
      detail: {
        eventType: r.event_type ?? null,
        subEventType: r.sub_event_type ?? null,
        country: r.country ?? null,
        admin1: r.admin1 ?? null,
        location: r.location ?? null,
        fatalities: Number.isFinite(Number(r.fatalities)) ? Number(r.fatalities) : null,
        eventDate: String(r.event_date).slice(0, 10),
      },
    });
  }
  return out;
}

export async function fetchAcled(creds: { email: string; password: string }, f: F = fetch, now = new Date(), lookbackDays = 21): Promise<ZoneEvent[]> {
  const tokenRes = await f('https://acleddata.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...UA },
    body: new URLSearchParams({ username: creds.email, password: creds.password, grant_type: 'password', client_id: 'acled' }).toString(),
    signal: AbortSignal.timeout(20000),
  });
  if (!tokenRes.ok) throw new Error(`ACLED token HTTP ${tokenRes.status} (check ACLED_EMAIL / ACLED_PASSWORD)`);
  const token = ((await tokenRes.json()) as any)?.access_token;
  if (!token) throw new Error('ACLED token response had no access_token');

  const day = (d: Date) => d.toISOString().slice(0, 10);
  const from = day(new Date(now.getTime() - lookbackDays * 86400000));
  const url =
    `https://acleddata.com/api/acled/read?_format=json&limit=5000` +
    `&event_date=${from}|${day(now)}&event_date_where=BETWEEN`;
  const res = await f(url, { headers: { Authorization: `Bearer ${token}`, ...UA }, signal: AbortSignal.timeout(30000) });
  if (res.status === 401 || res.status === 403) throw new Error(`ACLED API HTTP ${res.status}: this account may not have API access enabled`);
  if (!res.ok) throw new Error(`ACLED API HTTP ${res.status}`);
  return parseAcled(await res.json());
}

/* ----------------------------------------------------------------- GPSJam */

export const GPSJAM_MIN_AIRCRAFT = 5;
export const GPSJAM_HIGH_RATIO = 0.1; // GPSJam's red band: more than 10% of aircraft reported poor navigation accuracy

/** Dates (YYYY-MM-DD), newest first, found anywhere in manifest.csv. */
export function parseGpsJamManifest(text: string): string[] {
  const dates = new Set<string>();
  for (const m of text.matchAll(/\b(\d{4}-\d{2}-\d{2})\b/g)) dates.add(m[1]);
  return [...dates].sort().reverse();
}

export interface GpsJamCell { hex: string; good: number; bad: number }

export function parseGpsJamCsv(text: string): GpsJamCell[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return [];
  const header = lines[0].toLowerCase().split(',').map((h) => h.trim());
  const idx = (names: string[], fallback: number) => {
    const i = header.findIndex((h) => names.includes(h));
    return i >= 0 ? i : fallback;
  };
  const hasHeader = header.some((h) => /[a-z]/.test(h) && !/^[0-9a-f]{15}$/.test(h));
  const iHex = idx(['hex', 'h3', 'cell'], 0);
  const iGood = idx(['count_good_aircraft', 'good', 'good_aircraft'], 1);
  const iBad = idx(['count_bad_aircraft', 'bad', 'bad_aircraft'], 2);
  const out: GpsJamCell[] = [];
  for (const line of hasHeader ? lines.slice(1) : lines) {
    const c = line.split(',');
    const good = Number(c[iGood]);
    const bad = Number(c[iBad]);
    if (!c[iHex] || !Number.isFinite(good) || !Number.isFinite(bad)) continue;
    out.push({ hex: c[iHex].trim(), good, bad });
  }
  return out;
}

const isHigh = (c: GpsJamCell) => c.good + c.bad >= GPSJAM_MIN_AIRCRAFT && c.bad / (c.good + c.bad) >= GPSJAM_HIGH_RATIO;

/**
 * "New report" = a cell that is high-interference on `date` and was not high in any of the previous 3 daily files.
 * Without this, a permanently jammed or edge-flickering area would alert repeatedly.
 */
export function gpsJamEvents(date: string, today: GpsJamCell[], previousDays: Array<GpsJamCell[] | null> | null): ZoneEvent[] {
  const prevHigh = new Set<string>();
  for (const day of previousDays ?? []) {
    for (const c of day ?? []) {
      if (isHigh(c)) prevHigh.add(c.hex);
    }
  }
  const out: ZoneEvent[] = [];
  for (const c of today) {
    if (!isHigh(c) || prevHigh.has(c.hex)) continue;
    let lat: number, lon: number;
    try {
      [lat, lon] = cellToLatLng(c.hex);
    } catch {
      continue;
    }
    const total = c.good + c.bad;
    const pct = Math.round((c.bad / total) * 100);
    out.push({
      id: `gpsjam:${date}:${c.hex}`,
      source: 'gpsjam',
      kind: 'gps_jamming',
      lon,
      lat,
      occurredAt: `${date}T12:00:00.000Z`,
      magnitude: null,
      title: `GPS interference · ${pct}% of ${total} aircraft reported poor accuracy`,
      url: `https://gpsjam.org/?lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}&z=6&date=${date}`,
      detail: { hex: c.hex, pctBad: pct, aircraft: total, date, newlyFlagged: true },
    });
  }
  return out;
}

/** Fetches the newest daily file (and up to 3 previous days, for "newly flagged"). Returns null when nothing new since `lastDate`. */
export async function fetchGpsJam(f: F = fetch, lastDate: string | null = null): Promise<{ date: string; events: ZoneEvent[] } | null> {
  const get = async (path: string) => {
    const res = await f(`https://gpsjam.org/data/${path}`, { headers: UA, signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`GPSJam ${path} HTTP ${res.status}`);
    return res.text();
  };
  const dates = parseGpsJamManifest(await get('manifest.csv'));
  const latest = dates[0];
  if (!latest) throw new Error('GPSJam manifest had no dates');
  if (lastDate && latest <= lastDate) return null;
  const today = parseGpsJamCsv(await get(`${latest}-h3_4.csv`));
  const previousDays = await Promise.all(
    dates.slice(1, 4).map(async (d) => {
      try {
        return parseGpsJamCsv(await get(`${d}-h3_4.csv`));
      } catch {
        return null; // tolerate a missing previous file
      }
    }),
  );
  return { date: latest, events: gpsJamEvents(latest, today, previousDays) };
}
