export interface AffectedCountryEntry {
  country: string;
  role: 'Exporter' | 'Importer' | 'Transit';
  reason: string;
  source: string;
  sourceUrl: string;
}

export interface ChokepointMapping {
  id: string;
  name: string;
  kindLabel: 'Strait' | 'Canal' | 'Route';
  coordinates: [number, number]; // [lon, lat]
  keywords: string[];
  portwatchName: string;
  eiaLabel: string;
  eiaNote?: string;
  affectedCountries: AffectedCountryEntry[];
}

export const EIA_WOTC_URL =
  'https://www.eia.gov/international/analysis/special-topics/World_Oil_Transit_Chokepoints';
export const PORTWATCH_URL = 'https://portwatch.imf.org/';
export const NGA_NAV_WARNINGS_URL = 'https://msi.nga.mil/NavWarnings';

export const CHOKEPOINT_MAPPINGS: ChokepointMapping[] = [
  {
    id: 'choke_hormuz',
    name: 'Strait of Hormuz',
    kindLabel: 'Strait',
    coordinates: [56.25, 26.56],
    keywords: ['hormuz', 'persian gulf', 'iranian navy'],
    portwatchName: 'Strait of Hormuz',
    eiaLabel: 'Strait of Hormuz',
    affectedCountries: [
      {
        country: 'Saudi Arabia, Iraq, UAE, Kuwait, Qatar',
        role: 'Exporter',
        reason: 'Primary maritime export outlet for Persian Gulf crude oil and Qatari LNG.',
        source: 'US EIA — World Oil Transit Chokepoints',
        sourceUrl: EIA_WOTC_URL,
      },
      {
        country: 'China, India, Japan, South Korea',
        role: 'Importer',
        reason: 'Major Asian crude and LNG importers sourcing Persian Gulf cargoes.',
        source: 'US EIA — World Oil Transit Chokepoints',
        sourceUrl: EIA_WOTC_URL,
      },
    ],
  },
  {
    id: 'choke_malacca',
    name: 'Strait of Malacca',
    kindLabel: 'Strait',
    coordinates: [101.5, 2.5],
    keywords: ['malacca', 'singapore strait'],
    portwatchName: 'Malacca Strait',
    eiaLabel: 'Strait of Malacca',
    affectedCountries: [
      {
        country: 'China, Japan, South Korea',
        role: 'Importer',
        reason: 'Primary maritime corridor connecting Indian Ocean crude suppliers to East Asia.',
        source: 'US EIA — World Oil Transit Chokepoints',
        sourceUrl: EIA_WOTC_URL,
      },
      {
        country: 'Singapore, Malaysia, Indonesia',
        role: 'Transit',
        reason: 'Littoral refining, bunkering, and transshipment hubs along the strait.',
        source: 'IMF PortWatch',
        sourceUrl: PORTWATCH_URL,
      },
    ],
  },
  {
    id: 'choke_bab_el_mandeb',
    name: 'Bab el-Mandeb',
    kindLabel: 'Strait',
    coordinates: [43.33, 12.58],
    keywords: ['bab el-mandeb', 'bab el mandeb', 'red sea', 'houthi'],
    portwatchName: 'Bab el-Mandeb Strait',
    eiaLabel: 'Bab el-Mandeb',
    affectedCountries: [
      {
        country: 'Egypt, Djibouti, Yemen',
        role: 'Transit',
        reason: 'Southern Red Sea maritime gateway feeding Suez Canal traffic and port revenues.',
        source: 'IMF PortWatch',
        sourceUrl: PORTWATCH_URL,
      },
      {
        country: 'Europe, India, Saudi Arabia',
        role: 'Importer',
        reason: 'Shortest crude and refined-product route between the Arabian Sea and Mediterranean.',
        source: 'US EIA — World Oil Transit Chokepoints',
        sourceUrl: EIA_WOTC_URL,
      },
    ],
  },
  {
    id: 'choke_suez',
    name: 'Suez Canal',
    kindLabel: 'Canal',
    coordinates: [32.34, 30.58],
    keywords: ['suez', 'suez canal', 'sumed'],
    portwatchName: 'Suez Canal',
    eiaLabel: 'Suez Canal and SUMED Pipeline',
    eiaNote: 'EIA figure includes SUMED Pipeline.',
    affectedCountries: [
      {
        country: 'Egypt',
        role: 'Transit',
        reason: 'Major sovereign transit corridor linking the Red Sea and Mediterranean.',
        source: 'IMF PortWatch',
        sourceUrl: PORTWATCH_URL,
      },
      {
        country: 'EU Member States, United Kingdom, India',
        role: 'Importer',
        reason: 'Key conduit for refined products, crude oil, and containerized freight.',
        source: 'US EIA — World Oil Transit Chokepoints',
        sourceUrl: EIA_WOTC_URL,
      },
    ],
  },
  {
    id: 'choke_bosporus',
    name: 'Bosporus',
    kindLabel: 'Strait',
    coordinates: [29.05, 41.12],
    keywords: ['bosporus', 'bosphorus', 'turkish straits', 'black sea'],
    portwatchName: 'Bosporus Strait',
    eiaLabel: 'Turkish Straits (Dardanelles)',
    eiaNote: 'EIA reports combined Turkish Straits.',
    affectedCountries: [
      {
        country: 'Russia, Kazakhstan, Azerbaijan',
        role: 'Exporter',
        reason: 'Black Sea crude oil exports moving toward Mediterranean markets.',
        source: 'US EIA — World Oil Transit Chokepoints',
        sourceUrl: EIA_WOTC_URL,
      },
      {
        country: 'Turkey',
        role: 'Transit',
        reason: 'Administers transit under the Montreux Convention.',
        source: 'IMF PortWatch',
        sourceUrl: PORTWATCH_URL,
      },
    ],
  },
  {
    id: 'choke_danish',
    name: 'Danish Straits',
    kindLabel: 'Strait',
    coordinates: [12.5, 55.9],
    keywords: ['danish straits', 'oresund', 'storebaelt', 'baltic sea'],
    portwatchName: 'Oresund Strait',
    eiaLabel: 'Danish Straits',
    eiaNote: 'Excludes Kiel Canal; PortWatch tracks Oresund Strait.',
    affectedCountries: [
      {
        country: 'Russia',
        role: 'Exporter',
        reason: 'Primary maritime outlet for Baltic Sea crude oil and product shipments.',
        source: 'US EIA — World Oil Transit Chokepoints',
        sourceUrl: EIA_WOTC_URL,
      },
      {
        country: 'Denmark, Sweden, Germany',
        role: 'Transit',
        reason: 'Littoral states managing Baltic maritime safety and environmental risk.',
        source: 'IMF PortWatch',
        sourceUrl: PORTWATCH_URL,
      },
    ],
  },
  {
    id: 'choke_panama',
    name: 'Panama Canal',
    kindLabel: 'Canal',
    coordinates: [-79.68, 9.08],
    keywords: ['panama canal', 'panama'],
    portwatchName: 'Panama Canal',
    eiaLabel: 'Panama Canal',
    eiaNote: 'EIA reports by fiscal year (Oct 1–Sep 30).',
    affectedCountries: [
      {
        country: 'United States, Japan, South Korea, China',
        role: 'Exporter',
        reason: 'US Gulf Coast LNG, LPG, and petroleum products transiting to Asia.',
        source: 'US EIA — World Oil Transit Chokepoints',
        sourceUrl: EIA_WOTC_URL,
      },
      {
        country: 'Panama',
        role: 'Transit',
        reason: 'Operates canal locks and toll revenue tied to rainfall and Gatun Lake levels.',
        source: 'IMF PortWatch',
        sourceUrl: PORTWATCH_URL,
      },
    ],
  },
  {
    id: 'choke_cape',
    name: 'Cape of Good Hope',
    kindLabel: 'Route',
    coordinates: [18.47, -34.36],
    keywords: ['cape of good hope', 'south africa'],
    portwatchName: 'Cape of Good Hope',
    eiaLabel: 'Cape of Good Hope',
    eiaNote: 'Alternative route, not a strait.',
    affectedCountries: [
      {
        country: 'South Africa',
        role: 'Transit',
        reason: 'Alternative open-ocean route absorbing vessels rerouted away from Red Sea/Suez.',
        source: 'IMF PortWatch',
        sourceUrl: PORTWATCH_URL,
      },
      {
        country: 'Europe, Asia, West Africa',
        role: 'Importer',
        reason: 'Longer voyage times and higher freight/insurance costs when Suez is bypassed.',
        source: 'US EIA — World Oil Transit Chokepoints',
        sourceUrl: EIA_WOTC_URL,
      },
    ],
  },
];

export function getChokepointMappingById(id: string): ChokepointMapping | undefined {
  return CHOKEPOINT_MAPPINGS.find((m) => m.id === id);
}

export function normalizeEiaLabel(label: string): string {
  return label
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[ab]$/i, '')
    .trim()
    .toLowerCase();
}
