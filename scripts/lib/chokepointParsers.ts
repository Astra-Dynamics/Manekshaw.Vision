import {
  CHOKEPOINT_MAPPINGS,
  EIA_WOTC_URL,
  NGA_NAV_WARNINGS_URL,
  normalizeEiaLabel,
  PORTWATCH_URL,
  type ChokepointMapping,
} from '../../src/lib/chokepointMapping';
import { greatCircleDistanceKm, type AdvisoryRecord } from '../../src/lib/geoAnalysis';

export type FieldStatus = 'live' | 'stale' | 'unavailable' | 'not-published';

export interface PortWatchRow {
  date: string;
  portname: string;
  n_total?: number | null;
  n_tanker?: number | null;
  capacity?: number | null;
}

export interface ParsedEiaTable {
  periods: string[];
  latestPeriod: string;
  baselinePeriod: string;
  byLabel: Record<string, Record<string, number>>;
  worldMaritimeOilTrade: Record<string, number>;
  sourceNote: string;
}

export interface OilFlowPayload {
  latestQuarterMbpd: number | null;
  latestQuarterPeriod: string | null;
  baselineMbpd: number | null;
  baselinePeriod: string | null;
  pctChange: number | null;
  worldMaritimeSharePct: number | null;
  worldSharePeriod: string | null;
  status: FieldStatus;
  statusReason?: string;
  updatedAt: string | null;
  note?: string;
  source: string;
  sourceUrl: string;
}

export interface ShipTrafficPayload {
  avg7dTransits: number | null;
  yoy7dTransits: number | null;
  avg7dCapacityMt: number | null;
  yoy7dCapacityMt: number | null;
  sparkline90d: Array<{ date: string; transits: number }>;
  asOfDate: string | null;
  status: FieldStatus;
  statusReason?: string;
  updatedAt: string | null;
  source: string;
  sourceUrl: string;
  caveat: string;
}

function cleanCell(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#160;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parses Table 1 from the public US EIA World Oil Transit Chokepoints HTML page.
 * Returns null if the table or expected columns cannot be found.
 */
export function parseEiaTable1Html(html: string): ParsedEiaTable | null {
  const tables = html.match(/<table[\s\S]*?<\/table>/gi) || [];
  const t0 =
    tables.find((t) => /Strait of Hormuz/i.test(t) && /World maritime oil trade/i.test(t)) ||
    tables[0];
  if (!t0) return null;

  const rows = [...t0.matchAll(/<tr[\s\S]*?<\/tr>/gi)].map((m) =>
    [...m[0].matchAll(/<(?:th|td)[^>]*>([\s\S]*?)<\/(?:th|td)>/gi)].map((c) => cleanCell(c[1]))
  );

  const headerRow = rows.find((r) => r.length >= 3 && /^location$/i.test(r[0]));
  if (!headerRow) return null;

  const periods = headerRow.slice(1).filter(Boolean);
  if (periods.length === 0) return null;

  const latestPeriod = periods[periods.length - 1];
  const baselinePeriod = periods.includes('2023')
    ? '2023'
    : periods[Math.max(0, periods.length - 2)];

  const byLabel: Record<string, Record<string, number>> = {};
  const worldMaritimeOilTrade: Record<string, number> = {};
  let sourceNote = 'US EIA — World Oil Transit Chokepoints';

  for (const row of rows) {
    if (row.length === 0 || !row[0]) continue;
    if (/^data source:/i.test(row[0])) {
      sourceNote = row[0].slice(0, 220);
      continue;
    }
    if (/^location$/i.test(row[0]) || /^million barrels/i.test(row[0])) continue;

    const norm = normalizeEiaLabel(row[0]);
    const values: Record<string, number> = {};
    periods.forEach((p, idx) => {
      const num = parseFloat((row[idx + 1] || '').replace(/,/g, ''));
      if (Number.isFinite(num)) values[p] = num;
    });

    if (Object.keys(values).length === 0) continue;
    if (norm === 'world maritime oil trade') {
      Object.assign(worldMaritimeOilTrade, values);
    } else {
      byLabel[norm] = values;
    }
  }

  if (Object.keys(byLabel).length === 0) return null;

  return {
    periods,
    latestPeriod,
    baselinePeriod,
    byLabel,
    worldMaritimeOilTrade,
    sourceNote,
  };
}

export function buildOilFlowFromEia(
  mapping: ChokepointMapping,
  eia: ParsedEiaTable,
  updatedAt: string
): OilFlowPayload {
  const series = eia.byLabel[normalizeEiaLabel(mapping.eiaLabel)];
  if (!series) {
    return {
      latestQuarterMbpd: null,
      latestQuarterPeriod: null,
      baselineMbpd: null,
      baselinePeriod: null,
      pctChange: null,
      worldMaritimeSharePct: null,
      worldSharePeriod: null,
      status: 'not-published',
      statusReason: `Not published for ${mapping.name} in EIA Table 1`,
      updatedAt,
      note: mapping.eiaNote,
      source: 'US EIA — World Oil Transit Chokepoints',
      sourceUrl: EIA_WOTC_URL,
    };
  }

  const latestVal = series[eia.latestPeriod] ?? null;
  const baselineVal = series[eia.baselinePeriod] ?? null;
  const pctChange =
    latestVal !== null && baselineVal !== null && baselineVal > 0
      ? Number((((latestVal - baselineVal) / baselineVal) * 100).toFixed(1))
      : null;

  const worldSamePeriod = eia.worldMaritimeOilTrade[eia.latestPeriod] ?? null;
  const sharePct =
    latestVal !== null && worldSamePeriod !== null && worldSamePeriod > 0
      ? Number(((latestVal / worldSamePeriod) * 100).toFixed(1))
      : null;

  return {
    latestQuarterMbpd: latestVal,
    latestQuarterPeriod: latestVal !== null ? eia.latestPeriod : null,
    baselineMbpd: baselineVal,
    baselinePeriod: baselineVal !== null ? eia.baselinePeriod : null,
    pctChange,
    worldMaritimeSharePct: sharePct,
    worldSharePeriod: sharePct !== null ? eia.latestPeriod : null,
    status: latestVal !== null ? 'live' : 'not-published',
    updatedAt,
    note: mapping.eiaNote,
    source: 'US EIA — World Oil Transit Chokepoints',
    sourceUrl: EIA_WOTC_URL,
  };
}

function avg(nums: number[]): number | null {
  if (nums.length === 0) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

/**
 * Computes 7-day average transits, YoY same-week comparison, 7-day capacity (million DWT),
 * and 90-day sparkline series from IMF PortWatch daily rows.
 */
export function buildShipTrafficFromPortWatch(
  rows: PortWatchRow[],
  updatedAt: string
): ShipTrafficPayload {
  const valid = rows
    .filter((r) => typeof r.date === 'string' && r.date.length >= 10)
    .sort((a, b) => a.date.localeCompare(b.date));

  if (valid.length === 0) {
    return {
      avg7dTransits: null,
      yoy7dTransits: null,
      avg7dCapacityMt: null,
      yoy7dCapacityMt: null,
      sparkline90d: [],
      asOfDate: null,
      status: 'unavailable',
      statusReason: 'No rows returned by IMF PortWatch',
      updatedAt: null,
      source: 'IMF PortWatch',
      sourceUrl: PORTWATCH_URL,
      caveat: 'AIS gaps and GNSS jamming can undercount vessel transits.',
    };
  }

  const latest = valid[valid.length - 1];
  const latestMs = Date.parse(`${latest.date.slice(0, 10)}T00:00:00Z`);
  const dayMs = 24 * 60 * 60 * 1000;

  const recent7 = valid.filter((r) => {
    const ms = Date.parse(`${r.date.slice(0, 10)}T00:00:00Z`);
    return ms >= latestMs - 6 * dayMs && ms <= latestMs;
  });

  const yoyEndMs = latestMs - 365 * dayMs;
  const yoy7 = valid.filter((r) => {
    const ms = Date.parse(`${r.date.slice(0, 10)}T00:00:00Z`);
    return ms >= yoyEndMs - 6 * dayMs && ms <= yoyEndMs;
  });

  const sparkline90d = valid.slice(-90).map((r) => ({
    date: r.date.slice(0, 10),
    transits: Number(r.n_total ?? 0),
  }));

  const recentTransits = recent7.map((r) => Number(r.n_total ?? 0)).filter(Number.isFinite);
  const yoyTransits = yoy7.map((r) => Number(r.n_total ?? 0)).filter(Number.isFinite);
  // PortWatch capacity is in metric tons DWT; convert to million metric tons DWT for readability
  const recentCapMt = recent7
    .map((r) => Number(r.capacity ?? NaN))
    .filter(Number.isFinite)
    .map((v) => v / 1_000_000);
  const yoyCapMt = yoy7
    .map((r) => Number(r.capacity ?? NaN))
    .filter(Number.isFinite)
    .map((v) => v / 1_000_000);

  const avg7t = avg(recentTransits);
  const avgYoyT = avg(yoyTransits);
  const avg7c = avg(recentCapMt);
  const avgYoyC = avg(yoyCapMt);

  return {
    avg7dTransits: avg7t !== null ? Number(avg7t.toFixed(1)) : null,
    yoy7dTransits: avgYoyT !== null ? Number(avgYoyT.toFixed(1)) : null,
    avg7dCapacityMt: avg7c !== null ? Number(avg7c.toFixed(2)) : null,
    yoy7dCapacityMt: avgYoyC !== null ? Number(avgYoyC.toFixed(2)) : null,
    sparkline90d,
    asOfDate: latest.date.slice(0, 10),
    status: 'live',
    updatedAt,
    source: 'IMF PortWatch',
    sourceUrl: PORTWATCH_URL,
    caveat: 'AIS gaps and GNSS jamming can undercount vessel transits.',
  };
}

/**
 * Keeps last good value when a fetch fails, marking it as stale instead of blanking it.
 */
export function preserveOnFailure<T extends { status?: FieldStatus; statusReason?: string }>(
  prev: T | undefined,
  reason: string,
  hasData: (val: T) => boolean,
  emptyFallback: T
): T {
  if (prev && hasData(prev)) {
    return {
      ...prev,
      status: 'stale',
      statusReason: reason,
    };
  }
  return {
    ...emptyFallback,
    status: 'unavailable',
    statusReason: reason,
  };
}

/**
 * Filters navigational advisories by either 600 km radius OR chokepoint keyword match.
 */
export function filterAdvisoriesForChokepoint(
  advisories: AdvisoryRecord[],
  mapping: Pick<ChokepointMapping, 'coordinates' | 'keywords'>,
  radiusKm: number = 600
): AdvisoryRecord[] {
  return advisories.filter((adv) => {
    const text = `${adv.title || ''} ${adv.region || ''}`.toLowerCase();
    if (mapping.keywords.some((kw) => text.includes(kw.toLowerCase()))) {
      return true;
    }
    if (
      Array.isArray(adv.coordinates) &&
      adv.coordinates.length === 2 &&
      Number.isFinite(adv.coordinates[0]) &&
      Number.isFinite(adv.coordinates[1])
    ) {
      return greatCircleDistanceKm(mapping.coordinates, adv.coordinates) <= radiusKm;
    }
    return false;
  });
}

export function parseNgaAdvisoriesJson(json: any): AdvisoryRecord[] {
  const list = Array.isArray(json?.['broadcast-warn'])
    ? json['broadcast-warn']
    : Array.isArray(json)
    ? json
    : [];
  const out: AdvisoryRecord[] = [];
  for (const w of list) {
    const text = String(w.text || w.title || '').trim();
    if (!text) continue;
    const lat = Number(w.lat ?? w.latitude ?? NaN);
    const lon = Number(w.lon ?? w.longitude ?? NaN);
    const hasCoords = Number.isFinite(lat) && Number.isFinite(lon);
    out.push({
      id: `nga_${w.msgYear || '2026'}_${w.msgNumber || out.length}_${w.navArea || 'GEN'}`,
      title: String(w.subject || text.slice(0, 90)),
      region: w.navArea ? String(w.navArea) : undefined,
      issuer: 'NGA Maritime Safety Information',
      issuedAt: String(w.issueDate || new Date().toISOString()),
      coordinates: hasCoords ? [lon, lat] : undefined,
      url: NGA_NAV_WARNINGS_URL,
    });
  }
  return out;
}

export { CHOKEPOINT_MAPPINGS };
