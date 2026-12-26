import {
  HARD_SUPABASE_TIMEOUT_MS,
  fetchWithTimeout,
  findNewestItemAt,
  isLiveDataStale,
  listSnapshotStatuses,
  readSnapshotWithFallback,
  writeSnapshotThrough,
  type SnapshotMeta,
  type SnapshotSource,
} from './_snapshots.js';

export interface VercelRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  query: Record<string, string | string[] | undefined>;
}

export interface VercelResponse {
  status(code: number): VercelResponse;
  json(body: any): VercelResponse;
  setHeader(name: string, value: string | number | readonly string[]): VercelResponse;
  end(chunk?: any): VercelResponse;
}

type SensorKind = 'earthquakes' | 'eonet' | 'weather';

async function fetchLiveEarthquakesServer(): Promise<any[]> {
  const res = await fetchWithTimeout(
    'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_week.geojson',
    { headers: { Accept: 'application/json' } },
    HARD_SUPABASE_TIMEOUT_MS
  );
  if (!res.ok) throw new Error(`USGS HTTP ${res.status}`);
  const data = await res.json();
  return (data.features || []).map((feat: any) => {
    const coords = feat.geometry.coordinates;
    const props = feat.properties;
    const mag = props.mag ? Number(props.mag).toFixed(1) : 'Unknown';
    const depth = coords[2] ? `${Math.round(coords[2])} km` : 'N/A';
    const magNum = Number(props.mag || 0);
    let severity = 'info';
    if (magNum >= 7.0) severity = 'critical';
    else if (magNum >= 6.0) severity = 'high';
    else if (magNum >= 5.0) severity = 'medium';

    return {
      id: `eq_${feat.id}`,
      layer: 'natural',
      name: `M${mag} Earthquake - ${props.place || 'Unknown location'}`,
      coordinates: [Number(coords[0]), Number(coords[1])],
      category: 'Seismic Event (USGS)',
      status: props.status || 'Reviewed',
      severity,
      timestamp: new Date(props.time).toISOString(),
      description: `Magnitude ${mag} earthquake at a focal depth of ${depth}. Tsunami status: ${props.tsunami ? 'Warning/Advisory Generated' : 'None'}. Felt reports: ${props.felt || 0}.`,
      details: {
        magnitude: mag,
        depth,
        significance: props.sig,
        usgsUrl: props.url,
        mmi: props.mmi,
        alertLevel: props.alert || 'green',
      },
      link: props.url,
      source: 'USGS Earthquake Hazards Program',
    };
  });
}

async function fetchLiveEonetServer(): Promise<any[]> {
  const res = await fetchWithTimeout(
    'https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=25',
    { headers: { Accept: 'application/json' } },
    HARD_SUPABASE_TIMEOUT_MS
  );
  if (!res.ok) throw new Error(`NASA EONET HTTP ${res.status}`);
  const data = await res.json();
  const items: any[] = [];
  for (const ev of data.events || []) {
    const latestGeometry = (ev.geometry || [])[ev.geometry.length - 1];
    if (!latestGeometry || !latestGeometry.coordinates) continue;
    const [lon, lat] = latestGeometry.coordinates;
    if (typeof lon !== 'number' || typeof lat !== 'number') continue;
    const categoryTitle = ev.categories?.[0]?.title || 'Natural Hazard';
    let severity = 'medium';
    if (categoryTitle.toLowerCase().includes('volcano') || categoryTitle.toLowerCase().includes('severe storm')) {
      severity = 'critical';
    } else if (categoryTitle.toLowerCase().includes('wildfire')) {
      severity = 'high';
    }
    items.push({
      id: `eonet_${ev.id}`,
      layer: 'natural',
      name: String(ev.title),
      coordinates: [lon, lat],
      category: categoryTitle,
      status: 'NASA Satellite Confirmed',
      severity,
      timestamp: latestGeometry.date || new Date().toISOString(),
      description: `Active ${categoryTitle} cataloged by NASA Earth Observatory. Event ID: ${ev.id}. Source links: ${(ev.sources || []).map((s: any) => s.id).join(', ') || 'NASA EOSDIS'}.`,
      details: {
        categories: ev.categories?.map((c: any) => c.title),
        eonetUrl: ev.link,
        sources: ev.sources,
      },
      link: ev.link,
      source: 'NASA EONET',
    });
  }
  return items;
}

async function fetchLiveWeatherServer(): Promise<any[]> {
  const res = await fetchWithTimeout(
    'https://api.weather.gov/alerts/active?status=actual&message_type=alert',
    { headers: { 'User-Agent': 'ManekshawVision/1.0 (https://www.manvis.tech)', Accept: 'application/geo+json' } },
    HARD_SUPABASE_TIMEOUT_MS
  );
  if (!res.ok) throw new Error(`NWS HTTP ${res.status}`);
  const data = await res.json();
  return (data.features || []).slice(0, 15).map((feat: any) => {
    const props = feat.properties;
    let coords: [number, number] = [-98.5, 39.8];
    if (feat.geometry?.coordinates) {
      if (feat.geometry.type === 'Polygon') {
        coords = feat.geometry.coordinates[0][0];
      } else if (feat.geometry.type === 'Point') {
        coords = feat.geometry.coordinates;
      }
    }
    let severity = 'medium';
    if (props.severity === 'Extreme') severity = 'critical';
    else if (props.severity === 'Severe') severity = 'high';

    return {
      id: `nws_${feat.id}`,
      layer: 'weather',
      name: `${props.event || 'Severe Weather'} - ${props.areaDesc?.split(';')[0] || 'US Region'}`,
      coordinates: [Number(coords[0]), Number(coords[1])],
      category: 'NWS Severe Weather',
      status: props.status || 'Actual',
      severity,
      timestamp: props.effective || new Date().toISOString(),
      description: props.headline || props.description?.slice(0, 200) || 'Active weather warning issued by National Weather Service.',
      details: {
        event: props.event,
        urgency: props.urgency,
        certainty: props.certainty,
        instruction: props.instruction?.slice(0, 300),
      },
      source: 'NOAA / National Weather Service',
    };
  });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=180');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://fahbbsdgurtwmfjhtxkh.supabase.co';
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
  const kind = String(req.query?.kind || '').toLowerCase();

  if (kind === 'status') {
    try {
      const { rows, totalBytes } = await listSnapshotStatuses(supabaseUrl, supabaseKey);
      return res.status(200).json({
        status: 'ok',
        totalBytes,
        rows,
        timestamp: new Date().toISOString(),
      });
    } catch (err: any) {
      return res.status(200).json({
        status: 'error',
        totalBytes: 0,
        rows: [],
        error: err?.message || 'Status unavailable',
        timestamp: new Date().toISOString(),
      });
    }
  }

  if (kind !== 'earthquakes' && kind !== 'eonet' && kind !== 'weather') {
    return res.status(400).json({
      status: 'error',
      error: 'Invalid kind parameter. Expected earthquakes, eonet, weather, or status.',
    });
  }

  const sensorKind: SensorKind = kind;
  const forceOutage = process.env.SNAPSHOT_TEST_FORCE_OUTAGE === '1';
  let items: any[] = [];
  let fetchedLive = false;

  if (!forceOutage) {
    try {
      if (sensorKind === 'earthquakes') items = await fetchLiveEarthquakesServer();
      else if (sensorKind === 'eonet') items = await fetchLiveEonetServer();
      else items = await fetchLiveWeatherServer();
      fetchedLive = true;
    } catch (err) {
      console.warn(`[API/sensors] Upstream ${sensorKind} fetch failed:`, err);
    }
  }

  let responseSource: SnapshotSource = fetchedLive ? 'live' : 'static-sample';
  let snapshotMeta: SnapshotMeta | undefined;

  if (!fetchedLive && supabaseKey) {
    const snap = await readSnapshotWithFallback(supabaseUrl, supabaseKey, sensorKind);
    if (snap && Array.isArray(snap.payload.items)) {
      responseSource = snap.source;
      snapshotMeta = snap.snapshot;
      items = snap.payload.items;
    }
  }

  if (!fetchedLive) {
    res.setHeader('Cache-Control', 'public, s-maxage=15, stale-while-revalidate=30');
  }

  const newestItemAt = fetchedLive ? findNewestItemAt(items) : (snapshotMeta?.newestItemAt ?? null);
  const stale = fetchedLive ? isLiveDataStale(newestItemAt) : false;

  const payload = {
    status: 'ok',
    success: true,
    kind: sensorKind,
    source: responseSource,
    dataSource: fetchedLive ? 'upstream' : responseSource === 'static-sample' ? 'fallback' : responseSource,
    isFallback: !fetchedLive,
    stale,
    ...(snapshotMeta ? { snapshot: snapshotMeta } : {}),
    count: items.length,
    timestamp: new Date().toISOString(),
    items,
  };

  if (fetchedLive && supabaseKey) {
    const writePromise = writeSnapshotThrough(supabaseUrl, supabaseKey, sensorKind, {
      source: 'live',
      dataSource: 'upstream',
      isFallback: false,
      payload: { items },
    }).catch(() => {});
    const waitUntil = (req as any)?.waitUntil || (globalThis as any)?.__vercel_waitUntil;
    if (typeof waitUntil === 'function') {
      waitUntil(writePromise);
    }
  }

  return res.status(200).json(payload);
}
