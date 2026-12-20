const EXPLICIT_LABELS: Record<string, string> = {
  weaponsUsed: 'Weapons Used',
  weapons_used: 'Weapons Used',
  attacker: 'Attacker',
  defender: 'Defender',
  casualties: 'Casualty Estimate',
  casualtyEst: 'Casualty Estimate',
  'Casualty Est': 'Casualty Estimate',
  date: 'Date',
  airActivity: 'Air Activity',
  navalDensity: 'Naval Density',
  gnssJamming: 'EW / GNSS Jamming',
  adizIncursions: 'ADIZ Incursions',
  operatorCode: 'Operator',
  assetCategory: 'Asset Category',
  geopolitical: 'Geopolitical',
  military: 'Military',
  cyber: 'Cyber',
  natural: 'Natural',
  economic: 'Economic',
  hotspots: 'Hotspots',
  iranAttacks: 'Iran Attacks',
  iranattacks: 'Iran Attacks',
  outages: 'Outages',
  waterways: 'Waterways',
  weather: 'Weather',
  nuclear: 'Nuclear',
  bases: 'Military Bases',
  conflicts: 'Conflicts',
  adiz: 'ADIZ',
  gpsJamming: 'GPS Jamming',
  fortifiedBorders: 'Fortified Borders',
  earthquakes: 'Earthquakes',
  eonet: 'Natural Events',
  sanctions: 'Sanctions',
  aircraft: 'Military Aircraft',
};

const ACRONYMS = new Set(['adiz', 'ew', 'gnss', 'isr', 'csg', 'csgs', 'us', 'uk', 'un', 'nato', 'mod', 'pib', 'osint', 'gps', 'id', 'url', 'api', 'hq']);

/**
 * Converts camelCase, snake_case, or lowercase category/detail keys into clean human-readable labels.
 */
export function formatHumanLabel(raw: string | undefined | null): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (EXPLICIT_LABELS[trimmed]) return EXPLICIT_LABELS[trimmed];

  const lower = trimmed.toLowerCase();
  if (EXPLICIT_LABELS[lower]) return EXPLICIT_LABELS[lower];

  // Split camelCase, underscores, hyphens, and spaces
  const spaced = trimmed
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return spaced
    .split(' ')
    .map((word) => {
      const stripped = word.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, '').toLowerCase();
      if (ACRONYMS.has(stripped)) {
        return word.replace(/[a-zA-Z]+/g, (m) => m.toUpperCase());
      }
      const wLower = word.toLowerCase();
      return wLower.charAt(0).toUpperCase() + wLower.slice(1);
    })
    .join(' ');
}
