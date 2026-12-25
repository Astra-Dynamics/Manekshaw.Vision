import fs from 'node:fs/promises';
import path from 'node:path';
import {
  CHOKEPOINT_MAPPINGS,
  EIA_WOTC_URL,
  NGA_NAV_WARNINGS_URL,
  PORTWATCH_URL,
} from '../src/lib/chokepointMapping';
import {
  buildOilFlowFromEia,
  buildShipTrafficFromPortWatch,
  parseEiaTable1Html,
  parseNgaAdvisoriesJson,
  preserveOnFailure,
  type OilFlowPayload,
  type PortWatchRow,
  type ShipTrafficPayload,
} from './lib/chokepointParsers';

const OUT_DIR = path.join(process.cwd(), 'public', 'data', 'globe-analysis');
const CHOKEPOINTS_PATH = path.join(OUT_DIR, 'chokepoints.json');
const ADVISORIES_PATH = path.join(OUT_DIR, 'advisories.json');
const STATUS_PATH = path.join(OUT_DIR, 'chokepoints-status.json');
const UA = 'ManekshawVisionBot/1.0 (+https://manvis.tech)';

const PORTWATCH_QUERY_URL =
  'https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Chokepoints_Data/FeatureServer/0/query';

async function readJsonSafe<T>(filePath: string, fallback: T): Promise<T> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function fetchPortWatchForChokepoint(portwatchName: string): Promise<PortWatchRow[]> {
  const escaped = portwatchName.replace(/'/g, "''");
  const params = new URLSearchParams({
    where: `portname='${escaped}'`,
    outFields: 'date,portname,n_total,n_tanker,capacity',
    orderByFields: 'date DESC',
    resultRecordCount: '420',
    returnGeometry: 'false',
    f: 'json',
  });
  const res = await fetch(`${PORTWATCH_QUERY_URL}?${params.toString()}`, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`IMF PortWatch HTTP ${res.status}`);
  const data = (await res.json()) as { features?: Array<{ attributes?: PortWatchRow }> };
  if (!Array.isArray(data?.features)) {
    throw new Error('IMF PortWatch returned unexpected payload');
  }
  return data.features.map((f) => f.attributes!).filter(Boolean);
}

async function fetchEiaTable1() {
  const res = await fetch(EIA_WOTC_URL, {
    headers: { 'User-Agent': UA, Accept: 'text/html' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`US EIA HTTP ${res.status}`);
  const html = await res.text();
  const parsed = parseEiaTable1Html(html);
  if (!parsed) throw new Error('Could not locate Table 1 on US EIA page');
  return parsed;
}

async function fetchNgaAdvisories() {
  const res = await fetch('https://msi.nga.mil/api/publications/broadcast-warn?output=json', {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`NGA Broadcast Warnings HTTP ${res.status}`);
  const json = await res.json();
  return parseNgaAdvisoriesJson(json);
}

async function main() {
  const nowIso = new Date().toISOString();
  await fs.mkdir(OUT_DIR, { recursive: true });

  const previousChokepoints = await readJsonSafe<any[]>(CHOKEPOINTS_PATH, []);
  const prevById = new Map<string, any>(previousChokepoints.map((c) => [c.id, c]));
  const previousAdvisories = await readJsonSafe<any[]>(ADVISORIES_PATH, []);

  // 1. Fetch US EIA Table 1 once (covers all 8 chokepoints)
  let eiaTable: ReturnType<typeof parseEiaTable1Html> = null;
  let eiaError: string | null = null;
  try {
    eiaTable = await fetchEiaTable1();
    console.log(`[refresh-chokepoints] EIA OK: periods=${eiaTable.periods.join(',')} latest=${eiaTable.latestPeriod}`);
  } catch (err) {
    eiaError = err instanceof Error ? err.message : String(err);
    console.warn(`[refresh-chokepoints] EIA unavailable: ${eiaError}`);
  }

  // 2. Fetch IMF PortWatch per chokepoint (narrow queries; partial failures isolated)
  const portWatchOk: string[] = [];
  const portWatchFailed: Array<{ id: string; reason: string }> = [];

  const updatedChokepoints = [];
  for (const mapping of CHOKEPOINT_MAPPINGS) {
    const prev = prevById.get(mapping.id);

    let oilFlow: OilFlowPayload;
    if (eiaTable) {
      oilFlow = buildOilFlowFromEia(mapping, eiaTable, nowIso);
    } else {
      oilFlow = preserveOnFailure<OilFlowPayload>(
        prev?.oilFlow,
        eiaError || 'US EIA source unavailable',
        (v) => v.latestQuarterMbpd !== null,
        {
          latestQuarterMbpd: null,
          latestQuarterPeriod: null,
          baselineMbpd: null,
          baselinePeriod: null,
          pctChange: null,
          worldMaritimeSharePct: null,
          worldSharePeriod: null,
          status: 'unavailable',
          updatedAt: null,
          note: mapping.eiaNote,
          source: 'US EIA — World Oil Transit Chokepoints',
          sourceUrl: EIA_WOTC_URL,
        }
      );
    }

    let shipTraffic: ShipTrafficPayload;
    try {
      const rows = await fetchPortWatchForChokepoint(mapping.portwatchName);
      shipTraffic = buildShipTrafficFromPortWatch(rows, nowIso);
      if (shipTraffic.status === 'live') {
        portWatchOk.push(mapping.id);
      } else {
        portWatchFailed.push({ id: mapping.id, reason: shipTraffic.statusReason || 'Empty response' });
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      portWatchFailed.push({ id: mapping.id, reason });
      shipTraffic = preserveOnFailure<ShipTrafficPayload>(
        prev?.shipTraffic,
        reason,
        (v) => v.avg7dTransits !== null || (Array.isArray(v.sparkline90d) && v.sparkline90d.length > 0),
        {
          avg7dTransits: null,
          yoy7dTransits: null,
          avg7dCapacityMt: null,
          yoy7dCapacityMt: null,
          sparkline90d: [],
          asOfDate: null,
          status: 'unavailable',
          updatedAt: null,
          source: 'IMF PortWatch',
          sourceUrl: PORTWATCH_URL,
          caveat: 'AIS gaps and GNSS jamming can undercount vessel transits.',
        }
      );
    }

    updatedChokepoints.push({
      id: mapping.id,
      name: mapping.name,
      kindLabel: mapping.kindLabel,
      coordinates: mapping.coordinates,
      keywords: mapping.keywords,
      affectedCountries: mapping.affectedCountries,
      oilFlow,
      shipTraffic,
    });
  }

  // 3. Fetch NGA Broadcast Warnings (UKMTO/MARAD return 403 bot challenges, not bypassed)
  let advisoriesToSave = previousAdvisories;
  let advisoriesStatus: 'live' | 'stale' | 'unavailable' = 'unavailable';
  let advisoriesReason: string | null = null;
  try {
    const fresh = await fetchNgaAdvisories();
    advisoriesToSave = fresh;
    advisoriesStatus = 'live';
    console.log(`[refresh-chokepoints] NGA advisories OK: ${fresh.length} warnings`);
  } catch (err) {
    advisoriesReason = err instanceof Error ? err.message : String(err);
    advisoriesStatus = previousAdvisories.length > 0 ? 'stale' : 'unavailable';
    console.warn(`[refresh-chokepoints] NGA advisories unavailable: ${advisoriesReason}`);
  }

  const statusSummary = {
    updatedAt: nowIso,
    sources: {
      portwatch: {
        status: portWatchOk.length === CHOKEPOINT_MAPPINGS.length ? 'live' : portWatchOk.length > 0 ? 'partial' : 'unavailable',
        okCount: portWatchOk.length,
        totalCount: CHOKEPOINT_MAPPINGS.length,
        failed: portWatchFailed,
        sourceUrl: PORTWATCH_URL,
      },
      eia: {
        status: eiaTable ? 'live' : 'unavailable',
        latestPeriod: eiaTable?.latestPeriod ?? null,
        baselinePeriod: eiaTable?.baselinePeriod ?? null,
        reason: eiaError,
        sourceUrl: EIA_WOTC_URL,
      },
      advisories: {
        status: advisoriesStatus,
        count: advisoriesToSave.length,
        reason: advisoriesReason
          ? `${advisoriesReason}; UKMTO/MARAD return HTTP 403 to automated requests`
          : null,
        sourceUrl: NGA_NAV_WARNINGS_URL,
      },
    },
  };

  await Promise.all([
    fs.writeFile(CHOKEPOINTS_PATH, JSON.stringify(updatedChokepoints, null, 2) + '\n', 'utf8'),
    fs.writeFile(ADVISORIES_PATH, JSON.stringify(advisoriesToSave, null, 2) + '\n', 'utf8'),
    fs.writeFile(STATUS_PATH, JSON.stringify(statusSummary, null, 2) + '\n', 'utf8'),
  ]);

  console.log(
    `[refresh-chokepoints] Done: PortWatch ${portWatchOk.length}/${CHOKEPOINT_MAPPINGS.length}, EIA=${eiaTable ? eiaTable.latestPeriod : 'FAIL'}, Advisories=${advisoriesStatus}`
  );
}

main().catch((err) => {
  console.error('[refresh-chokepoints] Fatal:', err);
  process.exit(1);
});
