import type {
  FortifiedBorderFeature,
  IntelHotspot,
  LayerKey,
  MapFeatureItem,
} from '../types';
import { LAYER_REGISTRY_MAP } from './layerRegistry';

export interface ManVisActionDirective {
  flyTo?: {
    lon: number;
    lat: number;
    zoom?: number;
    label?: string;
  };
  enableLayers?: string[];
  highlight?: {
    center?: { lon: number; lat: number };
    radiusKm?: number;
    keywords?: string[];
    countries?: string[];
    layerKeys?: string[];
  };
  briefing?: {
    title?: string;
    summary?: string;
    citations?: string[];
  };
}

export interface MatchedBriefingPin {
  id: string;
  name: string;
  layer: LayerKey;
  coordinates: [number, number];
  distanceKm?: number;
  meta?: string;
}

export interface AskManVisBriefing {
  title: string;
  summary: string;
  citations: string[];
  radiusKm?: number;
  center?: [number, number];
  enabledLayers: LayerKey[];
  matchedPins: MatchedBriefingPin[];
}

export interface ResolvedManVisAction {
  flyTo: { center: [number, number]; zoom: number } | null;
  enableLayers: LayerKey[];
  highlightedPinIds: string[];
  highlightRadius: { center: [number, number]; radiusKm: number; label?: string } | null;
  briefing: AskManVisBriefing | null;
}

const VALID_LAYER_KEYS = new Set<LayerKey>([
  'natural',
  'weather',
  'hotspots',
  'iranAttacks',
  'fortifiedBorders',
  'adizZones',
  'bases',
  'nuclear',
  'waterways',
  'economic',
  'sanctions',
]);

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function parseManVisActionReply(rawReply: string): {
  cleanReply: string;
  directive: ManVisActionDirective | null;
} {
  const closedRegex = /```manvis_action\s*([\s\S]*?)```/i;
  const match = rawReply.match(closedRegex);
  if (match) {
    const cleanReply = rawReply.replace(closedRegex, '').trim();
    try {
      const parsed = JSON.parse(match[1].trim());
      if (parsed && typeof parsed === 'object') {
        return { cleanReply, directive: parsed as ManVisActionDirective };
      }
    } catch {
      // Ignore malformed JSON directive and still return clean text
    }
    return { cleanReply, directive: null };
  }

  // Also strip truncated/unclosed ```manvis_action block so raw JSON never leaks to UI
  const unclosedRegex = /```manvis_action[\s\S]*$/i;
  if (unclosedRegex.test(rawReply)) {
    return { cleanReply: rawReply.replace(unclosedRegex, '').trim(), directive: null };
  }

  return { cleanReply: rawReply.trim(), directive: null };
}

const REGION_PRESETS: {
  patterns: RegExp[];
  label: string;
  lon: number;
  lat: number;
  zoom: number;
}[] = [
  { patterns: [/red sea/i, /bab el-mandeb/i, /aden/i], label: 'Red Sea & Bab el-Mandeb', lon: 42.5, lat: 14.5, zoom: 5.2 },
  { patterns: [/hormuz/i, /persian gulf/i], label: 'Strait of Hormuz', lon: 56.3, lat: 26.5, zoom: 6.0 },
  { patterns: [/taiwan/i], label: 'Taiwan Strait', lon: 120.5, lat: 24.0, zoom: 5.8 },
  { patterns: [/south china sea/i, /spratly/i, /scarborough/i], label: 'South China Sea', lon: 114.0, lat: 12.5, zoom: 4.8 },
  { patterns: [/black sea/i, /crimea/i], label: 'Black Sea', lon: 34.0, lat: 43.5, zoom: 5.5 },
  { patterns: [/india.*china/i, /china.*india/i, /\blac\b/i, /ladakh/i, /aksai/i, /arunachal/i], label: 'India–China LAC', lon: 82.5, lat: 32.5, zoom: 4.6 },
  { patterns: [/\bloc\b/i, /kashmir/i, /india.*pakistan/i], label: 'Line of Control (LoC)', lon: 74.8, lat: 34.1, zoom: 6.2 },
  { patterns: [/middle east/i, /levant/i, /israel/i, /iran/i], label: 'Middle East Theater', lon: 44.0, lat: 30.5, zoom: 4.6 },
  { patterns: [/ukraine/i, /donbas/i], label: 'Eastern Europe / Ukraine', lon: 33.5, lat: 48.5, zoom: 5.2 },
];

export function inferManVisDirectiveFromPrompt(prompt: string): ManVisActionDirective | null {
  const lower = prompt.toLowerCase();
  const radiusMatch = prompt.match(/within\s+(\d{2,4})\s*km/i);
  const radiusKm = radiusMatch ? Number(radiusMatch[1]) : undefined;

  const region = REGION_PRESETS.find((r) => r.patterns.some((p) => p.test(prompt)));

  const layers = new Set<LayerKey>();
  const keywords: string[] = [];
  const countries: string[] = [];

  if (/naval|base|airbase|fleet|port|military/i.test(lower)) {
    layers.add('bases');
    keywords.push('naval', 'base');
  }
  if (/gps|gnss|jamming|spoofing|ew|electronic|telemetry|hotspot/i.test(lower)) {
    layers.add('hotspots');
    keywords.push('gps', 'gnss', 'jamming', 'ew');
  }
  if (/border|frontline|lac|loc|demarcation|dmz/i.test(lower)) {
    layers.add('fortifiedBorders');
    layers.add('hotspots');
    keywords.push('lac', 'border', 'ladakh', 'aksai', 'arunachal', 'loc');
  }
  if (/adiz|air defense|airspace/i.test(lower)) layers.add('adizZones');
  if (/nuclear|enrichment|reactor|warhead/i.test(lower)) layers.add('nuclear');
  if (/strait|chokepoint|waterway|shipping|canal/i.test(lower)) layers.add('waterways');
  if (/strike|missile|iran/i.test(lower)) layers.add('iranAttacks');

  for (const c of ['India', 'China', 'Pakistan', 'Iran', 'Israel', 'Russia', 'Ukraine', 'Taiwan']) {
    if (lower.includes(c.toLowerCase())) countries.push(c);
  }

  if (!region && layers.size === 0 && !radiusKm) return null;

  const enableLayers = Array.from(layers);
  if (enableLayers.length === 0) enableLayers.push('hotspots', 'bases');

  return {
    flyTo: region
      ? { lon: region.lon, lat: region.lat, zoom: region.zoom, label: region.label }
      : undefined,
    enableLayers,
    highlight: {
      center: region ? { lon: region.lon, lat: region.lat } : undefined,
      radiusKm,
      keywords,
      countries,
      layerKeys: enableLayers,
    },
    briefing: {
      title: region
        ? `${region.label}${radiusKm ? ` (${radiusKm} km)` : ''}`
        : 'Tactical Map Briefing',
      summary: `Showing ${enableLayers.join(', ')} telemetry${
        region ? ` around ${region.label}` : ''
      }${radiusKm ? ` within ${radiusKm} km` : ''}.`,
      citations: enableLayers,
    },
  };
}

function sanitizeLayerKeys(keys?: string[]): LayerKey[] {
  if (!Array.isArray(keys)) return [];
  const out: LayerKey[] = [];
  for (const k of keys) {
    if (VALID_LAYER_KEYS.has(k as LayerKey) && !out.includes(k as LayerKey)) {
      out.push(k as LayerKey);
    }
  }
  return out;
}

function zoomForRadius(radiusKm: number): number {
  if (radiusKm <= 150) return 7.2;
  if (radiusKm <= 350) return 6.0;
  if (radiusKm <= 650) return 5.2;
  if (radiusKm <= 1200) return 4.3;
  return 3.4;
}

export function resolveManVisDirective(
  directive: ManVisActionDirective | null,
  data: {
    features: MapFeatureItem[];
    hotspots: IntelHotspot[];
    fortifiedBorders?: FortifiedBorderFeature[];
  }
): ResolvedManVisAction | null {
  if (!directive) return null;

  const enableLayers = sanitizeLayerKeys(directive.enableLayers);
  const targetLayerKeys = sanitizeLayerKeys(directive.highlight?.layerKeys);
  const layerFilterSet = new Set<LayerKey>(
    targetLayerKeys.length > 0 ? targetLayerKeys : enableLayers
  );

  const keywords = (directive.highlight?.keywords || [])
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);
  const countries = (directive.highlight?.countries || [])
    .map((c) => c.trim().toLowerCase())
    .filter(Boolean);

  const centerObj =
    directive.highlight?.center &&
    typeof directive.highlight.center.lon === 'number' &&
    typeof directive.highlight.center.lat === 'number'
      ? directive.highlight.center
      : directive.flyTo &&
        typeof directive.flyTo.lon === 'number' &&
        typeof directive.flyTo.lat === 'number'
      ? { lon: directive.flyTo.lon, lat: directive.flyTo.lat }
      : null;

  const radiusKm =
    typeof directive.highlight?.radiusKm === 'number' && directive.highlight.radiusKm > 0
      ? Math.min(5000, directive.highlight.radiusKm)
      : undefined;

  const matchedPins: MatchedBriefingPin[] = [];
  const seenIds = new Set<string>();

  const matchesText = (haystack: string): boolean => {
    if (keywords.length === 0 && countries.length === 0) return true;
    const lower = haystack.toLowerCase();
    const countryHit = countries.length === 0 || countries.some((c) => lower.includes(c));
    const kwHit = keywords.length === 0 || keywords.some((kw) => lower.includes(kw));
    if (countries.length > 0 && keywords.length > 0) {
      return countryHit || kwHit;
    }
    return countryHit && kwHit;
  };

  // 1. Match MapFeatureItems (bases, nuclear, waterways, iranAttacks, natural, weather, economic, sanctions)
  for (const f of data.features) {
    if (layerFilterSet.size > 0 && !layerFilterSet.has(f.layer)) continue;
    const [lon, lat] = f.coordinates || [0, 0];
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;

    let dist: number | undefined;
    if (centerObj && radiusKm) {
      dist = haversineKm(centerObj.lat, centerObj.lon, lat, lon);
      if (dist > radiusKm) continue;
    }

    const haystack = [
      f.name,
      f.category,
      f.status,
      f.description,
      f.source,
      JSON.stringify(f.details || {}),
    ]
      .filter(Boolean)
      .join(' ');

    // Within a tight radius query, keep all items of the requested layers unless specific sub-type keywords match
    const subTypeMatched =
      radiusKm && layerFilterSet.size > 0
        ? keywords.length === 0 || matchesText(haystack) || f.layer !== 'bases'
        : matchesText(haystack);

    if (!subTypeMatched) continue;

    if (!seenIds.has(f.id)) {
      seenIds.add(f.id);
      matchedPins.push({
        id: f.id,
        name: f.name,
        layer: f.layer,
        coordinates: [lon, lat],
        distanceKm: dist !== undefined ? Math.round(dist) : undefined,
        meta: f.category || f.status || f.severity,
      });
    }
  }

  // 2. Match IntelHotspots (includes GNSS/GPS jamming, airActivity, navalDensity telemetry)
  if (layerFilterSet.size === 0 || layerFilterSet.has('hotspots')) {
    for (const h of data.hotspots) {
      const [lon, lat] = h.coordinates || [0, 0];
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;

      let dist: number | undefined;
      if (centerObj && radiusKm) {
        dist = haversineKm(centerObj.lat, centerObj.lon, lat, lon);
        if (dist > radiusKm) continue;
      }

      const gnss = h.telemetry?.gnssJamming || '';
      const haystack = [
        h.name,
        h.region,
        h.countryCode,
        h.description,
        gnss,
        h.telemetry?.airActivity,
        h.telemetry?.navalDensity,
      ]
        .filter(Boolean)
        .join(' ');

      if (!matchesText(haystack)) continue;

      if (!seenIds.has(h.id)) {
        seenIds.add(h.id);
        matchedPins.push({
          id: h.id,
          name: h.name,
          layer: 'hotspots',
          coordinates: [lon, lat],
          distanceKm: dist !== undefined ? Math.round(dist) : undefined,
          meta: gnss ? `EW/GPS: ${gnss}` : `LVL ${h.escalationScore}`,
        });
      }
    }
  }

  // Sort matched pins by distance (if radius) or layer/name
  matchedPins.sort((a, b) => {
    if (a.distanceKm !== undefined && b.distanceKm !== undefined) {
      return a.distanceKm - b.distanceKm;
    }
    return a.name.localeCompare(b.name);
  });

  // 3. Determine flyTo camera
  let flyTo: { center: [number, number]; zoom: number } | null = null;
  if (
    directive.flyTo &&
    typeof directive.flyTo.lon === 'number' &&
    typeof directive.flyTo.lat === 'number'
  ) {
    flyTo = {
      center: [directive.flyTo.lon, directive.flyTo.lat],
      zoom:
        typeof directive.flyTo.zoom === 'number'
          ? directive.flyTo.zoom
          : radiusKm
          ? zoomForRadius(radiusKm)
          : 5.0,
    };
  } else if (matchedPins.length > 0) {
    const avgLon =
      matchedPins.reduce((acc, p) => acc + p.coordinates[0], 0) / matchedPins.length;
    const avgLat =
      matchedPins.reduce((acc, p) => acc + p.coordinates[1], 0) / matchedPins.length;
    flyTo = { center: [avgLon, avgLat], zoom: radiusKm ? zoomForRadius(radiusKm) : 4.8 };
  }

  // 4. Build citations from directive + matched layers + fortified borders
  const citationSet = new Set<string>(directive.briefing?.citations || []);
  for (const lk of enableLayers) {
    const entry = LAYER_REGISTRY_MAP[lk];
    if (entry) citationSet.add(entry.name);
  }
  for (const p of matchedPins) {
    const entry = LAYER_REGISTRY_MAP[p.layer];
    if (entry) citationSet.add(entry.name);
  }
  if (data.fortifiedBorders && enableLayers.includes('fortifiedBorders')) {
    for (const fb of data.fortifiedBorders) {
      const fbText = `${fb.name} ${fb.theater} ${fb.forces.join(' ')} ${fb.description}`;
      if (matchesText(fbText)) {
        citationSet.add(`Frontline: ${fb.name}`);
      }
    }
  }

  const briefing: AskManVisBriefing | null = directive.briefing
    ? {
        title: directive.briefing.title || directive.flyTo?.label || 'Tactical Briefing',
        summary: directive.briefing.summary || '',
        citations: Array.from(citationSet).slice(0, 6),
        radiusKm,
        center: centerObj ? [centerObj.lon, centerObj.lat] : undefined,
        enabledLayers:
          enableLayers.length > 0
            ? enableLayers
            : Array.from(new Set(matchedPins.map((p) => p.layer))),
        matchedPins: matchedPins.slice(0, 18),
      }
    : null;

  return {
    flyTo,
    enableLayers,
    highlightedPinIds: matchedPins.map((p) => p.id),
    highlightRadius:
      centerObj && radiusKm
        ? {
            center: [centerObj.lon, centerObj.lat],
            radiusKm,
            label: directive.flyTo?.label,
          }
        : null,
    briefing,
  };
}
