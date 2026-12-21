import fs from 'node:fs/promises';
import path from 'node:path';

const OUT_DIR = path.resolve(process.cwd(), 'public', 'data', 'globe-analysis');
const UA = 'ManekshawVisionBot/1.0 (+https://manvis.tech)';

interface ChokepointDef {
  id: string;
  name: string;
  kindLabel: 'Strait' | 'Canal' | 'Route';
  coordinates: [number, number];
  portwatchNames: string[];
  keywords: string[];
  affectedCountries: Array<{
    country: string;
    role: 'Exporter' | 'Importer' | 'Transit';
    reason: string;
    source: string;
    sourceUrl: string;
  }>;
}

export const CHOKEPOINTS_CATALOG: ChokepointDef[] = [
  {
    id: 'choke_hormuz',
    name: 'Strait of Hormuz',
    kindLabel: 'Strait',
    coordinates: [56.25, 26.56],
    portwatchNames: ['Strait of Hormuz', 'Hormuz'],
    keywords: ['hormuz', 'persian gulf', 'iranian navy'],
    affectedCountries: [
      {
        country: 'Saudi Arabia, Iraq, UAE, Kuwait, Qatar',
        role: 'Exporter',
        reason: 'Primary maritime export outlet for Persian Gulf crude oil and Qatari LNG.',
        source: 'US EIA — World Oil Transit Chokepoints',
        sourceUrl: 'https://www.eia.gov/international/analysis/special-topics/World_Oil_Transit_Chokepoints',
      },
      {
        country: 'China, India, Japan, South Korea',
        role: 'Importer',
        reason: 'Major Asian crude and LNG importers sourcing Persian Gulf cargoes.',
        source: 'US EIA — World Oil Transit Chokepoints',
        sourceUrl: 'https://www.eia.gov/international/analysis/special-topics/World_Oil_Transit_Chokepoints',
      },
    ],
  },
  {
    id: 'choke_malacca',
    name: 'Strait of Malacca',
    kindLabel: 'Strait',
    coordinates: [101.5, 2.5],
    portwatchNames: ['Malacca Strait', 'Strait of Malacca'],
    keywords: ['malacca', 'singapore strait'],
    affectedCountries: [
      {
        country: 'China, Japan, South Korea',
        role: 'Importer',
        reason: 'Primary maritime corridor connecting Indian Ocean crude suppliers to East Asia.',
        source: 'US EIA — World Oil Transit Chokepoints',
        sourceUrl: 'https://www.eia.gov/international/analysis/special-topics/World_Oil_Transit_Chokepoints',
      },
      {
        country: 'Singapore, Malaysia, Indonesia',
        role: 'Transit',
        reason: 'Littoral refining, bunkering, and transshipment hubs along the strait.',
        source: 'IMF PortWatch',
        sourceUrl: 'https://portwatch.imf.org/',
      },
    ],
  },
  {
    id: 'choke_bab_el_mandeb',
    name: 'Bab el-Mandeb',
    kindLabel: 'Strait',
    coordinates: [43.33, 12.58],
    portwatchNames: ['Bab el-Mandeb Strait', 'Bab el-Mandeb'],
    keywords: ['bab el-mandeb', 'bab el mandeb', 'red sea', 'houthi'],
    affectedCountries: [
      {
        country: 'Egypt',
        role: 'Transit',
        reason: 'Red Sea southern gateway directly governing Suez Canal vessel arrivals.',
        source: 'IMF PortWatch',
        sourceUrl: 'https://portwatch.imf.org/',
      },
      {
        country: 'European Union & Gulf Exporters',
        role: 'Importer',
        reason: 'Asia-Europe energy and container trade reroutes around Cape of Good Hope during security disruptions.',
        source: 'US EIA — World Oil Transit Chokepoints',
        sourceUrl: 'https://www.eia.gov/international/analysis/special-topics/World_Oil_Transit_Chokepoints',
      },
    ],
  },
  {
    id: 'choke_suez',
    name: 'Suez Canal',
    kindLabel: 'Canal',
    coordinates: [32.34, 30.7],
    portwatchNames: ['Suez Canal'],
    keywords: ['suez', 'suez canal'],
    affectedCountries: [
      {
        country: 'Egypt',
        role: 'Transit',
        reason: 'Canal transit tolls are a primary sovereign foreign-exchange revenue source.',
        source: 'IMF PortWatch',
        sourceUrl: 'https://portwatch.imf.org/',
      },
      {
        country: 'European Union & India',
        role: 'Importer',
        reason: 'Shortest maritime link between Mediterranean and Arabian Sea / Indian Ocean ports.',
        source: 'US EIA — World Oil Transit Chokepoints',
        sourceUrl: 'https://www.eia.gov/international/analysis/special-topics/World_Oil_Transit_Chokepoints',
      },
    ],
  },
  {
    id: 'choke_bosphorus',
    name: 'Bosporus',
    kindLabel: 'Strait',
    coordinates: [29.07, 41.11],
    portwatchNames: ['Bosporus Strait', 'Bosphorus Strait', 'Bosporus'],
    keywords: ['bosporus', 'bosphorus', 'turkish straits', 'black sea'],
    affectedCountries: [
      {
        country: 'Russia & Kazakhstan',
        role: 'Exporter',
        reason: 'Primary Black Sea maritime exit for CPC and Russian crude cargoes.',
        source: 'US EIA — World Oil Transit Chokepoints',
        sourceUrl: 'https://www.eia.gov/international/analysis/special-topics/World_Oil_Transit_Chokepoints',
      },
      {
        country: 'Ukraine & Türkiye',
        role: 'Transit',
        reason: 'Grain corridor exports and Montreux Convention strait governance.',
        source: 'IMF PortWatch',
        sourceUrl: 'https://portwatch.imf.org/',
      },
    ],
  },
  {
    id: 'choke_danish_straits',
    name: 'Danish Straits',
    kindLabel: 'Strait',
    coordinates: [11.2, 55.35],
    portwatchNames: ['Danish Straits', 'Oresund', 'Storebaelt'],
    keywords: ['danish straits', 'baltic', 'oresund', 'storebaelt'],
    affectedCountries: [
      {
        country: 'Russia',
        role: 'Exporter',
        reason: 'Baltic Sea maritime outlet for Primorsk and Ust-Luga crude exports.',
        source: 'US EIA — World Oil Transit Chokepoints',
        sourceUrl: 'https://www.eia.gov/international/analysis/special-topics/World_Oil_Transit_Chokepoints',
      },
      {
        country: 'Denmark, Germany, Poland, Baltic States',
        role: 'Transit',
        reason: 'Shallow Baltic access corridor requiring pilotage and maritime monitoring.',
        source: 'IMF PortWatch',
        sourceUrl: 'https://portwatch.imf.org/',
      },
    ],
  },
  {
    id: 'choke_panama',
    name: 'Panama Canal',
    kindLabel: 'Canal',
    coordinates: [-79.68, 9.08],
    portwatchNames: ['Panama Canal'],
    keywords: ['panama canal', 'gatun'],
    affectedCountries: [
      {
        country: 'United States',
        role: 'Exporter',
        reason: 'US Gulf Coast LNG, LPG, and refined products transiting to East Asia.',
        source: 'US EIA — World Oil Transit Chokepoints',
        sourceUrl: 'https://www.eia.gov/international/analysis/special-topics/World_Oil_Transit_Chokepoints',
      },
      {
        country: 'Japan, South Korea, China, Chile',
        role: 'Importer',
        reason: 'Pacific Rim importers reliant on Panama lock transits from Atlantic basins.',
        source: 'IMF PortWatch',
        sourceUrl: 'https://portwatch.imf.org/',
      },
    ],
  },
  {
    id: 'choke_cape_good_hope',
    name: 'Cape of Good Hope',
    kindLabel: 'Route',
    coordinates: [18.47, -34.36],
    portwatchNames: ['Cape of Good Hope'],
    keywords: ['cape of good hope', 'south africa'],
    affectedCountries: [
      {
        country: 'South Africa',
        role: 'Transit',
        reason: 'Open-ocean diversion route around southern Africa when Red Sea/Suez transits fall.',
        source: 'IMF PortWatch',
        sourceUrl: 'https://portwatch.imf.org/',
      },
      {
        country: 'European Union & Asia-Pacific Importers',
        role: 'Importer',
        reason: 'Experiences longer voyage times and higher freight/bunker demand on diversions.',
        source: 'US EIA — World Oil Transit Chokepoints',
        sourceUrl: 'https://www.eia.gov/international/analysis/special-topics/World_Oil_Transit_Chokepoints',
      },
    ],
  },
];

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 15000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      headers: {
        'User-Agent': UA,
        ...(init.headers || {}),
      },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAirbases() {
  // Wikidata SPARQL (CC0 Public Domain) for military airbases with coordinates
  const sparql = `
    SELECT ?item ?itemLabel ?countryLabel ?coord WHERE {
      ?item wdt:P31/wdt:P279* wd:Q695850 .
      ?item wdt:P625 ?coord .
      OPTIONAL { ?item wdt:P17 ?country . }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
    } LIMIT 1200
  `.trim();
  const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`;
  try {
    const res = await fetchWithTimeout(url, { headers: { Accept: 'application/sparql-results+json' } }, 20000);
    if (!res.ok) throw new Error(`Wikidata HTTP ${res.status}`);
    const data = await res.json();
    const seen = new Set<string>();
    const out: any[] = [];
    for (const row of data?.results?.bindings || []) {
      const uri: string = row.item?.value || '';
      const id = uri.split('/').pop() || uri;
      if (!id || seen.has(id)) continue;
      const wkt: string = row.coord?.value || '';
      const m = wkt.match(/Point\(([-\d.]+)\s+([-\d.]+)\)/i);
      if (!m) continue;
      const lon = Number(m[1]);
      const lat = Number(m[2]);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      seen.add(id);
      out.push({
        id: `wd_${id}`,
        name: row.itemLabel?.value || id,
        country: row.countryLabel?.value || undefined,
        coordinates: [Number(lon.toFixed(4)), Number(lat.toFixed(4))],
        source: 'Wikidata (CC0)',
        sourceUrl: uri,
      });
    }
    return {
      records: out,
      status: out.length > 0 ? ('ok' as const) : ('no-data' as const),
      source: 'Wikidata Military Airbases (wd:Q695850)',
      sourceUrl: 'https://query.wikidata.org/',
      licence: 'CC0 1.0 Universal (Public Domain)',
      asOfDate: new Date().toISOString().slice(0, 10),
    };
  } catch (err) {
    console.warn('[build-globe-data] Airbases fetch failed:', err instanceof Error ? err.message : err);
    return {
      records: [],
      status: 'no-data' as const,
      source: 'Wikidata Military Airbases (wd:Q695850)',
      sourceUrl: 'https://query.wikidata.org/',
      licence: 'CC0 1.0 Universal (Public Domain)',
      asOfDate: null,
    };
  }
}

async function fetchPorts() {
  // NGA World Port Index public API (Public Domain, US Government)
  const url = 'https://msi.nga.mil/api/publications/world-port-index?output=json';
  try {
    const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, 20000);
    if (!res.ok) throw new Error(`NGA WPI HTTP ${res.status}`);
    const data = await res.json();
    const rawList: any[] = Array.isArray(data) ? data : data?.ports || data?.data || [];
    const out: any[] = [];
    for (const p of rawList) {
      const lon = Number(p.longitude ?? p.x ?? p.lon);
      const lat = Number(p.latitude ?? p.y ?? p.lat);
      const name = String(p.mainPortName || p.portName || p.name || '').trim();
      if (!name || !Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      out.push({
        id: `wpi_${p.worldPortIndexNumber || p.indexNo || out.length}`,
        name,
        country: p.countryName || p.countryCode || undefined,
        harborSize: p.harborSize || undefined,
        coordinates: [Number(lon.toFixed(4)), Number(lat.toFixed(4))],
        source: 'NGA World Port Index',
        sourceUrl: 'https://msi.nga.mil/Publications/WPI',
      });
    }
    if (out.length > 0) {
      return {
        records: out,
        status: 'ok' as const,
        source: 'NGA World Port Index (Pub 150)',
        sourceUrl: 'https://msi.nga.mil/Publications/WPI',
        licence: 'Public Domain (US Government / NGA)',
        asOfDate: new Date().toISOString().slice(0, 10),
      };
    }
    throw new Error('Empty WPI list');
  } catch (err) {
    console.warn('[build-globe-data] NGA WPI unavailable, trying Wikidata seaports (CC0):', err instanceof Error ? err.message : err);
    try {
      const sparql = `
        SELECT ?item ?itemLabel ?countryLabel ?coord WHERE {
          ?item wdt:P31/wdt:P279* wd:Q44782 .
          ?item wdt:P625 ?coord .
          OPTIONAL { ?item wdt:P17 ?country . }
          SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
        } LIMIT 1200
      `.trim();
      const wdUrl = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`;
      const res = await fetchWithTimeout(wdUrl, { headers: { Accept: 'application/sparql-results+json' } }, 20000);
      if (!res.ok) throw new Error(`Wikidata Ports HTTP ${res.status}`);
      const data = await res.json();
      const seen = new Set<string>();
      const out: any[] = [];
      for (const row of data?.results?.bindings || []) {
        const uri: string = row.item?.value || '';
        const id = uri.split('/').pop() || uri;
        if (!id || seen.has(id)) continue;
        const m = String(row.coord?.value || '').match(/Point\(([-\d.]+)\s+([-\d.]+)\)/i);
        if (!m) continue;
        const lon = Number(m[1]);
        const lat = Number(m[2]);
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
        seen.add(id);
        out.push({
          id: `wd_port_${id}`,
          name: row.itemLabel?.value || id,
          country: row.countryLabel?.value || undefined,
          coordinates: [Number(lon.toFixed(4)), Number(lat.toFixed(4))],
          source: 'Wikidata Seaports (CC0; NGA WPI fallback)',
          sourceUrl: uri,
        });
      }
      return {
        records: out,
        status: out.length > 0 ? ('ok' as const) : ('no-data' as const),
        source: 'Wikidata Seaports (NGA WPI returned 503)',
        sourceUrl: 'https://query.wikidata.org/',
        licence: 'CC0 1.0 Universal (Public Domain)',
        asOfDate: out.length > 0 ? new Date().toISOString().slice(0, 10) : null,
      };
    } catch (wdErr) {
      console.warn('[build-globe-data] Wikidata ports fallback failed:', wdErr instanceof Error ? wdErr.message : wdErr);
      return {
        records: [],
        status: 'no-data' as const,
        source: 'NGA World Port Index (Pub 150)',
        sourceUrl: 'https://msi.nga.mil/Publications/WPI',
        licence: 'Public Domain (US Government / NGA)',
        asOfDate: null,
      };
    }
  }
}

async function fetchSubseaCables() {
  // OpenStreetMap Overpass API (ODbL) — never TeleGeography
  const query = `[out:json][timeout:30];way["seamark:type"="cable_submarine"];out geom 200;`;
  const endpoints = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
  ];
  for (const url of endpoints) {
    try {
      const res = await fetchWithTimeout(
        url,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `data=${encodeURIComponent(query)}`,
        },
        32000
      );
      if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);
      const data = await res.json();
      const out: any[] = [];
      for (const el of data?.elements || []) {
        if (el.type !== 'way' || !Array.isArray(el.geometry) || el.geometry.length < 2) continue;
        const coords = el.geometry
          .filter((_: any, idx: number) => idx % 2 === 0 || idx === el.geometry.length - 1)
          .map((pt: any) => [Number(pt.lon.toFixed(4)), Number(pt.lat.toFixed(4))]);
        if (coords.length < 2) continue;
        out.push({
          id: `osm_way_${el.id}`,
          name: el.tags?.name || el.tags?.['seamark:name'] || `Submarine Cable #${el.id}`,
          coords,
          source: 'OpenStreetMap (ODbL) — Coverage incomplete',
          sourceUrl: `https://www.openstreetmap.org/way/${el.id}`,
        });
      }
      if (out.length > 0) {
        return {
          records: out,
          status: 'ok' as const,
          source: 'OpenStreetMap Submarine Cables (Overpass API)',
          sourceUrl: 'https://www.openstreetmap.org/',
          licence: 'ODbL (OpenStreetMap Contributors) — Coverage incomplete',
          asOfDate: new Date().toISOString().slice(0, 10),
        };
      }
    } catch (err) {
      console.warn(`[build-globe-data] Overpass ${url} failed:`, err instanceof Error ? err.message : err);
    }
  }
  return {
    records: [],
    status: 'no-data' as const,
    source: 'OpenStreetMap Submarine Cables (Overpass API)',
    sourceUrl: 'https://www.openstreetmap.org/',
    licence: 'ODbL (OpenStreetMap Contributors) — Coverage incomplete',
    asOfDate: null,
  };
}

async function fetchConflictEvents() {
  // UCDP GED API (uses UCDP_TOKEN if set, otherwise attempts public endpoint)
  const token = (process.env.UCDP_TOKEN || '').trim();
  const url = 'https://ucdpapi.pcr.uu.se/api/gedevents/24.1?pagesize=500';
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (token) headers['x-ucdp-access-token'] = token;
    const res = await fetchWithTimeout(url, { headers }, 20000);
    if (!res.ok) throw new Error(`UCDP HTTP ${res.status}`);
    const data = await res.json();
    const results: any[] = data?.Result || [];
    const out: any[] = [];
    let maxDate: string | null = null;
    for (const r of results) {
      const lon = Number(r.longitude);
      const lat = Number(r.latitude);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      const dateStr = String(r.date_end || r.date_start || '').slice(0, 10);
      if (dateStr && (!maxDate || dateStr > maxDate)) maxDate = dateStr;
      out.push({
        id: `ucdp_${r.id}`,
        name: String(r.dyad_name || r.conflict_name || r.where_description || 'UCDP Event'),
        date: dateStr || '1970-01-01',
        fatalities: Number(r.best || 0),
        coordinates: [Number(lon.toFixed(4)), Number(lat.toFixed(4))],
        country: r.country || undefined,
        source: 'UCDP GED',
        sourceUrl: 'https://ucdp.uu.se/downloads/',
      });
    }
    return {
      records: out,
      status: out.length > 0 ? ('ok' as const) : ('no-data' as const),
      source: 'UCDP Georeferenced Event Dataset (GED)',
      sourceUrl: 'https://ucdp.uu.se/downloads/',
      licence: 'CC BY 4.0 (Uppsala Conflict Data Program)',
      asOfDate: maxDate,
    };
  } catch (err) {
    console.warn('[build-globe-data] UCDP fetch failed/unavailable:', err instanceof Error ? err.message : err);
    return {
      records: [],
      status: 'no-data' as const,
      source: 'UCDP Georeferenced Event Dataset (GED)',
      sourceUrl: 'https://ucdp.uu.se/downloads/',
      licence: 'CC BY 4.0 (Uppsala Conflict Data Program)',
      asOfDate: null,
      note: token ? 'UCDP API unavailable' : 'UCDP_TOKEN not configured or public API unavailable',
    };
  }
}

async function fetchAdvisories() {
  // NGA Maritime Safety Information Broadcast Warnings (Public Domain US Gov)
  const url = 'https://msi.nga.mil/api/publications/broadcast-warn?output=json';
  try {
    const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, 20000);
    if (!res.ok) throw new Error(`NGA Broadcast Warn HTTP ${res.status}`);
    const data = await res.json();
    const list: any[] = data?.broadcastWarn || (Array.isArray(data) ? data : []);
    const out: any[] = [];
    for (const w of list.slice(0, 200)) {
      const text = String(w.text || '');
      // Parse rough coordinate if present in text e.g. 26-30N 056-15E or 26.5N 56.2E
      let coords: [number, number] | undefined;
      const m = text.match(/(\d{1,2})-(\d{2})(?:\.\d+)?([NS])\s+(\d{2,3})-(\d{2})(?:\.\d+)?([EW])/);
      if (m) {
        const lat = (Number(m[1]) + Number(m[2]) / 60) * (m[3] === 'S' ? -1 : 1);
        const lon = (Number(m[4]) + Number(m[5]) / 60) * (m[6] === 'W' ? -1 : 1);
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          coords = [Number(lon.toFixed(3)), Number(lat.toFixed(3))];
        }
      }
      out.push({
        id: `nga_${w.msgYear || '2026'}_${w.msgNumber || out.length}_${w.navArea || 'GEN'}`,
        title: `${w.navArea || 'NAVAREA'} ${w.msgNumber || ''}/${w.msgYear || ''} — ${w.subregion || text.slice(0, 80)}`.trim(),
        issuer: 'NGA Maritime Safety Information',
        issuedAt: String(w.issueDate || '').slice(0, 10) || new Date().toISOString().slice(0, 10),
        coordinates: coords,
        region: w.navArea || undefined,
        url: 'https://msi.nga.mil/NavWarnings',
      });
    }
    return {
      records: out,
      status: out.length > 0 ? ('ok' as const) : ('no-data' as const),
      source: 'NGA Broadcast Navigational Warnings',
      sourceUrl: 'https://msi.nga.mil/NavWarnings',
      licence: 'Public Domain (US Government / NGA)',
      asOfDate: new Date().toISOString().slice(0, 10),
    };
  } catch (err) {
    console.warn('[build-globe-data] NGA advisories fetch failed:', err instanceof Error ? err.message : err);
    return {
      records: [],
      status: 'no-data' as const,
      source: 'NGA Broadcast Navigational Warnings',
      sourceUrl: 'https://msi.nga.mil/NavWarnings',
      licence: 'Public Domain (US Government / NGA)',
      asOfDate: null,
    };
  }
}

async function fetchChokepointTraffic() {
  // IMF PortWatch Daily Chokepoints ArcGIS FeatureServer (Public) — narrow query
  const baseUrl =
    'https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/Daily_Chokepoints_Data/FeatureServer/0/query';
  const since = new Date(Date.now() - 380 * 86400 * 1000).toISOString().slice(0, 10);
  const allAliases = CHOKEPOINTS_CATALOG.flatMap((c) => c.portwatchNames).map((n) => `'${n.replace(/'/g, "''")}'`);
  const where = `date >= DATE '${since}' AND portname IN (${allAliases.join(',')})`;
  const url = `${baseUrl}?where=${encodeURIComponent(where)}&outFields=portname,date,n_total,capacity&orderByFields=date%20DESC&resultRecordCount=1000&f=json`;

  const byPort = new Map<string, Array<{ date: string; n_total: number; capacity: number }>>();
  let latestDate: string | null = null;
  let fetchOk = false;

  try {
    const res = await fetchWithTimeout(url, {}, 25000);
    if (!res.ok) throw new Error(`PortWatch HTTP ${res.status}`);
    const data = await res.json();
    const features: any[] = data?.features || [];
    for (const f of features) {
      const a = f.attributes;
      if (!a?.portname || !a?.date) continue;
      const dIso =
        typeof a.date === 'number'
          ? new Date(a.date).toISOString().slice(0, 10)
          : String(a.date).slice(0, 10);
      if (!latestDate || dIso > latestDate) latestDate = dIso;
      const key = String(a.portname).toLowerCase();
      const arr = byPort.get(key) || [];
      arr.push({
        date: dIso,
        n_total: Number(a.n_total || 0),
        capacity: Number(a.capacity || 0),
      });
      byPort.set(key, arr);
    }
    fetchOk = features.length > 0;
  } catch (err) {
    console.warn('[build-globe-data] IMF PortWatch fetch failed:', err instanceof Error ? err.message : err);
  }

  const chokepoints = CHOKEPOINTS_CATALOG.map((cp) => {
    let rows: Array<{ date: string; n_total: number; capacity: number }> = [];
    for (const alias of cp.portwatchNames) {
      const hit = byPort.get(alias.toLowerCase());
      if (hit && hit.length > 0) {
        rows = hit;
        break;
      }
    }
    rows.sort((a, b) => a.date.localeCompare(b.date));

    const last90 = rows.slice(-90);
    const last7 = rows.slice(-7);
    const avg7Transits =
      last7.length > 0
        ? Number((last7.reduce((s, r) => s + r.n_total, 0) / last7.length).toFixed(1))
        : null;
    const avg7Cargo =
      last7.length > 0
        ? Number((last7.reduce((s, r) => s + r.capacity, 0) / last7.length).toFixed(0))
        : null;

    let yoyTransits: number | null = null;
    let yoyCargo: number | null = null;
    if (last7.length > 0 && rows.length >= 300) {
      const targetEndMs = Date.parse(last7[last7.length - 1].date) - 365 * 86400 * 1000;
      const targetStartMs = targetEndMs - 7 * 86400 * 1000;
      const yoySlice = rows.filter((r) => {
        const t = Date.parse(r.date);
        return t >= targetStartMs && t <= targetEndMs;
      });
      if (yoySlice.length > 0) {
        yoyTransits = Number((yoySlice.reduce((s, r) => s + r.n_total, 0) / yoySlice.length).toFixed(1));
        yoyCargo = Number((yoySlice.reduce((s, r) => s + r.capacity, 0) / yoySlice.length).toFixed(0));
      }
    }

    return {
      id: cp.id,
      name: cp.name,
      kindLabel: cp.kindLabel,
      coordinates: cp.coordinates,
      keywords: cp.keywords,
      affectedCountries: cp.affectedCountries,
      oilFlow: {
        latestQuarterMbpd: null as number | null,
        latestQuarterPeriod: null as string | null,
        baselineMbpd: null as number | null,
        baselinePeriod: null as string | null,
        pctChange: null as number | null,
        worldMaritimeSharePct: null as number | null,
        worldSharePeriod: null as string | null,
        source: 'US EIA — World Oil Transit Chokepoints (no live API feed)',
        sourceUrl: 'https://www.eia.gov/international/analysis/special-topics/World_Oil_Transit_Chokepoints',
      },
      shipTraffic: {
        avg7dTransits: avg7Transits,
        yoy7dTransits: yoyTransits,
        avg7dCapacityMt: avg7Cargo,
        yoy7dCapacityMt: yoyCargo,
        sparkline90d: last90.map((r) => ({ date: r.date, transits: r.n_total })),
        asOfDate: last90.length > 0 ? last90[last90.length - 1].date : null,
        source: 'IMF PortWatch',
        sourceUrl: 'https://portwatch.imf.org/',
        caveat: 'AIS gaps and GNSS jamming can undercount vessel transits.',
      },
    };
  });

  return {
    records: chokepoints,
    status: fetchOk ? ('ok' as const) : ('no-data' as const),
    source: 'IMF PortWatch Daily Chokepoints',
    sourceUrl: 'https://portwatch.imf.org/',
    licence: 'IMF Open Data / Terms of Use',
    asOfDate: latestDate,
  };
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });

  const [airbases, ports, cables, conflicts, advisories, chokepoints] = await Promise.all([
    fetchAirbases(),
    fetchPorts(),
    fetchSubseaCables(),
    fetchConflictEvents(),
    fetchAdvisories(),
    fetchChokepointTraffic(),
  ]);

  await Promise.all([
    fs.writeFile(path.join(OUT_DIR, 'airbases.json'), JSON.stringify(airbases.records) + '\n', 'utf8'),
    fs.writeFile(path.join(OUT_DIR, 'ports.json'), JSON.stringify(ports.records) + '\n', 'utf8'),
    fs.writeFile(path.join(OUT_DIR, 'cables.json'), JSON.stringify(cables.records) + '\n', 'utf8'),
    fs.writeFile(path.join(OUT_DIR, 'conflicts.json'), JSON.stringify(conflicts.records) + '\n', 'utf8'),
    fs.writeFile(path.join(OUT_DIR, 'advisories.json'), JSON.stringify(advisories.records) + '\n', 'utf8'),
    fs.writeFile(path.join(OUT_DIR, 'chokepoints.json'), JSON.stringify(chokepoints.records, null, 2) + '\n', 'utf8'),
  ]);

  const manifest = {
    generatedAt: new Date().toISOString(),
    datasets: {
      airbases: {
        source: airbases.source,
        sourceUrl: airbases.sourceUrl,
        licence: airbases.licence,
        asOfDate: airbases.asOfDate,
        recordCount: airbases.records.length,
        status: airbases.status,
      },
      ports: {
        source: ports.source,
        sourceUrl: ports.sourceUrl,
        licence: ports.licence,
        asOfDate: ports.asOfDate,
        recordCount: ports.records.length,
        status: ports.status,
      },
      cables: {
        source: cables.source,
        sourceUrl: cables.sourceUrl,
        licence: cables.licence,
        asOfDate: cables.asOfDate,
        recordCount: cables.records.length,
        status: cables.status,
      },
      conflicts: {
        source: conflicts.source,
        sourceUrl: conflicts.sourceUrl,
        licence: conflicts.licence,
        asOfDate: conflicts.asOfDate,
        recordCount: conflicts.records.length,
        status: conflicts.status,
        note: conflicts.note,
      },
      advisories: {
        source: advisories.source,
        sourceUrl: advisories.sourceUrl,
        licence: advisories.licence,
        asOfDate: advisories.asOfDate,
        recordCount: advisories.records.length,
        status: advisories.status,
      },
      chokepoints: {
        source: chokepoints.source,
        sourceUrl: chokepoints.sourceUrl,
        licence: chokepoints.licence,
        asOfDate: chokepoints.asOfDate,
        recordCount: chokepoints.records.length,
        status: chokepoints.status,
      },
      oilFlows: {
        source: 'US EIA — World Oil Transit Chokepoints / STEO',
        sourceUrl: 'https://www.eia.gov/international/analysis/special-topics/World_Oil_Transit_Chokepoints',
        licence: 'Public Domain (US Government / EIA)',
        asOfDate: null,
        recordCount: 0,
        status: 'no-data',
        note: 'No unauthenticated machine-readable EIA chokepoint JSON feed; displays "No data" in UI.',
      },
    },
  };

  await fs.writeFile(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log('[build-globe-data] Done:', JSON.stringify(manifest.datasets, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
