/**
 * Verified ground-truth copy and structured metadata for Manekshaw.Vision v2
 * editorial pages (/, /about, /sdgs, /faq).
 *
 * All counts verified against repository data files:
 * - config/news-sources.json: 129 sources (48 media, 36 official, 18 think-tank, 15 specialist, 5 wire, 4 analysis, 3 state-media)
 * - config/layers.json: 11 layers (2 live, 1 ingested, 7 static-sourced, 1 historical archive)
 * - src/data/countryIntel.ts: 25 full multi-line dossiers (+ 17 compact regional profiles = 42 countries)
 * - public/data/globe-analysis/chokepoints.json: 8 strategic maritime chokepoints (IMF PortWatch & US EIA)
 * - src/data/videoCatalogue.ts: 78 video news & analyst channels
 */

export const PRAGYA_URL = 'https://pragya.manvis.tech';
export const GITHUB_REPO_URL = 'https://github.com/Astra-Dynamics/Manekshaw.Vision';

export const LIVE_METRICS = {
  osintSources: 129,
  mapLayers: 11,
  liveLayers: 2,
  ingestedLayers: 1,
  referenceLayers: 7,
  archiveLayers: 1,
  fullDossiers: 25,
  totalCountries: 42,
  chokepoints: 8,
  videoChannels: 78,
} as const;

export const SAMPLE_DISPATCHES: Array<{
  category: string;
  tone: 'critical' | 'high' | 'info';
  text: string;
  age: string;
}> = [
  { category: 'MARITIME', tone: 'info', text: 'IMF PortWatch transit baselines refreshed across 8 global chokepoints', age: 'Sample' },
  { category: 'SEISMIC', tone: 'high', text: 'USGS M4.5+ weekly seismic feed streamed directly to the map canvas', age: 'Sample' },
  { category: 'OSINT', tone: 'info', text: '129 curated feeds deduplicated with SimHash before key-event triage', age: 'Sample' },
  { category: 'CARTOGRAPHY', tone: 'critical', text: 'SOI-aligned national boundaries stay unbroken across every zoom level', age: 'Sample' },
  { category: 'WEATHER', tone: 'high', text: 'NOAA / US NWS active severe-weather advisories polled every 3 minutes', age: 'Sample' },
  { category: 'RESEARCH', tone: 'info', text: 'Pragya pairs multi-step web synthesis with clickable [n] claim attribution', age: 'Sample' },
];

export const DASHBOARD_FEATURES: Array<{
  index: string;
  label: string;
  title: string;
  detail: string;
}> = [
  {
    index: '01',
    label: 'FEED',
    title: 'Key-Events Feed & 129 curated sources',
    detail:
      'AI relevance-gated, SimHash-deduplicated, place-first briefs across 48 media outlets, 36 official bodies, 18 think tanks, and wires — alongside 78 live news & analyst channels and resilient Supabase offline snapshots.',
  },
  {
    index: '02',
    label: 'LAYERS',
    title: '11 validated layers & SOI-aligned boundaries',
    detail:
      'Zod-validated layer registry with freshness and provenance chips: 2 live hazard feeds (USGS & NASA EONET, NOAA/NWS), 1 ingested hotspot layer, 7 curated reference overlays, and 1 Oct 2024 historical archive. India boundaries remain unbroken regardless of visitor IP.',
  },
  {
    index: '03',
    label: 'MARITIME',
    title: 'Globe Click-to-Analyze & 8 chokepoints',
    detail:
      'Inspect any coordinate or strategic strait — Hormuz, Malacca, Bab el-Mandeb, Suez, Bosporus, Danish Straits, Panama, and Cape of Good Hope — with live IMF PortWatch 7-day transit averages, 90-day trends, US EIA energy shares, and 25 full country dossiers (42 total profiles).',
  },
  {
    index: '04',
    label: 'ALERTS',
    title: 'Draw-a-Zone geofence alerting',
    detail:
      'Sketch custom polygons or radii anywhere on earth to trigger automated spatial alerts via Telegram, Discord, or email when seismic, hazard, or conflict signals cross your watch boundary.',
  },
  {
    index: '05',
    label: 'COPILOT',
    title: 'Ask ManVis tactical analyst',
    detail:
      'Streaming Gemini-powered assistant with grounded live lookups and direct map directives — fly to a theatre, drop a pin, measure a radius, or toggle layers straight from conversation.',
  },
  {
    index: '06',
    label: 'WORKFLOW',
    title: 'Multi-tab workspaces & Command Palette',
    detail:
      'Isolate regional views in parallel tabs, jump anywhere with Ctrl/Cmd+K (continent silhouettes & country flags), switch cleanly between dark and warm light themes, and share exact URL telemetry permalinks.',
  },
];

export const FORUMS_HIGHLIGHTS: Array<{
  index: string;
  title: string;
  detail: string;
}> = [
  {
    index: '01',
    title: 'Real-time regional & thematic rooms',
    detail:
      'Discord-style chat channels and threaded forum discussions powered by Cloudflare Durable Objects WebSockets — organized by theatre, not algorithmic outrage.',
  },
  {
    index: '02',
    title: 'Multi-layer moderation built for factual debate',
    detail:
      'English, Hindi, and Hinglish blocklists, AI moderation tuned to permit sober conflict reporting while stopping abuse, rate limiting, and community report auto-hide.',
  },
  {
    index: '03',
    title: 'Accountability without noise',
    detail:
      'Transparent room rules, user blocking, age and conduct confirmation, and persistent moderation audit logs keep every discussion verifiable and calm.',
  },
];

export const PRAGYA_HIGHLIGHTS: Array<{
  index: string;
  title: string;
  detail: string;
}> = [
  {
    index: '01',
    title: 'Quick & deep multi-step research',
    detail:
      'Parallel search synthesis backed by Tavily with automatic Exa fallback and resilient Gemini model routing — built for complex geopolitical questions, not single-shot summaries.',
  },
  {
    index: '02',
    title: 'Verifiable inline citations & claim checks',
    detail:
      'Individual clickable [n] source links, "Claimed by <publisher>" attribution, and automated pruning of uncited or hallucinated links before any brief reaches the reader.',
  },
  {
    index: '03',
    title: 'Three-stage interactive knowledge map',
    detail:
      'Move effortlessly from Research Tasks to vetted Sources to an interactive React Flow map preview — then share read-only briefings or launch directly from Dashboard dispatches.',
  },
];

export const CHOKEPOINT_NAMES = [
  'Strait of Hormuz',
  'Strait of Malacca',
  'Bab el-Mandeb',
  'Suez Canal',
  'Bosporus',
  'Danish Straits',
  'Panama Canal',
  'Cape of Good Hope',
] as const;

export const EVOLUTION_TIMELINE: Array<{
  phase: string;
  period: string;
  title: string;
  summary: string;
  milestones: string[];
}> = [
  {
    phase: 'v1.0',
    period: 'OCT — DEC 2026',
    title: 'Foundations & Sovereign Cartography',
    summary:
      'Started as a student AI & geospatial initiative by Team Astra Dynamics to unify public news feeds, live streams, and a reliable map into one calm surface.',
    milestones: [
      'MapLibre GL tactical workstation with Survey of India-aligned boundary overlays.',
      'Multi-tab workspace state, warm editorial light-mode palette, and dark obsidian command view.',
      'Automated GitHub Actions OSINT ingestion pipeline and Supabase Auth (OAuth & email/password).',
      'Curated 78-channel live video & analyst desk plus route-level SEO pre-rendering.',
    ],
  },
  {
    phase: 'v1.5',
    period: 'DEC 2026',
    title: 'Intelligence Rigor & Spatial Telemetry',
    summary:
      'Hardened every data boundary from raw wire scraping into a structured, validated, and resilient intelligence pipeline.',
    milestones: [
      '129-source curated OSINT registry with conditional-GET ingestion and SimHash deduplication.',
      'Zod-validated 11-layer registry with live freshness heartbeats and public /status diagnostics.',
      'Key-Events Feed triage, Ask ManVis streaming assistant, and Globe Click-to-Analyze.',
      'IMF PortWatch & US EIA maritime chokepoints (8), Draw-a-Zone alerts, and offline Supabase snapshots.',
      'Real-time Theatre community chat prototype backed by Cloudflare Durable Objects.',
    ],
  },
  {
    phase: 'v2.0 + Pragya',
    period: 'DEC 2026 — CURRENT',
    title: 'Unified Editorial Ecosystem & Deep Research',
    summary:
      'Brought the Dashboard, Discord-style Forums, and citation-verified deep research together under one cohesive visual and editorial standard.',
    milestones: [
      'Rebuilt public story landing page and dedicated About, SDGs, and FAQs pages with zero-FOUT dark/light parity.',
      'Upgraded Forums (/forums, alias /theatre) with threaded discussions, Hindi/Hinglish/English safety layers, and theme parity.',
      'Modernized Command Palette, first-paint skeleton states, and WCAG AA contrast checks in CI.',
      'Launched standalone companion app Pragya (pragya.manvis.tech) for citation-enforced deep research and knowledge maps.',
    ],
  },
];

export const DATA_SOURCES: Array<{
  name: string;
  role: string;
  cadence: string;
  url: string;
}> = [
  {
    name: 'USGS Earthquake Hazards Program',
    role: 'Weekly M4.5+ global seismic GeoJSON feed with magnitude, focal depth, and coordinates.',
    cadence: 'Live · 3m poll',
    url: 'https://earthquake.usgs.gov',
  },
  {
    name: 'NASA EONET',
    role: 'Earth Observatory Natural Event Tracker for active volcanoes, wildfires, and severe storms.',
    cadence: 'Live · 3m poll',
    url: 'https://eonet.gsfc.nasa.gov',
  },
  {
    name: 'NOAA / US National Weather Service',
    role: 'Active severe weather watches, advisories, and atmospheric warnings.',
    cadence: 'Live · 3m poll',
    url: 'https://api.weather.gov',
  },
  {
    name: 'Curated OSINT Registry (129 Sources)',
    role: '48 media, 36 official, 18 think-tank, 15 specialist, 5 wire, 4 analysis, and 3 state-media feeds with SimHash dedupe.',
    cadence: 'Ingested · 30m cron',
    url: 'https://github.com/Astra-Dynamics/Manekshaw.Vision/blob/main/config/news-sources.json',
  },
  {
    name: 'IMF PortWatch & US EIA',
    role: 'Daily vessel transit counts, 90-day baselines, and energy flow shares across 8 strategic maritime chokepoints.',
    cadence: 'Refreshed · automated',
    url: 'https://portwatch.imf.org/',
  },
  {
    name: 'Carto Vector Basemaps & SOI Overlays',
    role: 'Open vector tiles paired with Survey of India-aligned boundary overlays across Jammu & Kashmir, Ladakh, and Arunachal Pradesh.',
    cadence: 'Reference',
    url: 'https://www.openstreetmap.org',
  },
];

export interface SdgPillar {
  number: string;
  title: string;
  officialLabel: string;
  accentDark: string;
  accentLight: string;
  thesis: string;
  features: string[];
  route?: { label: string; href: string; external?: boolean };
}

export const SDG_PILLARS: SdgPillar[] = [
  {
    number: '16',
    title: 'Peace, Justice & Strong Institutions',
    officialLabel: 'SDG 16',
    accentDark: '#60A5FA',
    accentLight: '#1D4E89',
    thesis:
      'Transparent, verifiable information counters the fog of rumor and escalatory sensationalism during fast-moving geopolitical events.',
    features: [
      '129 curated OSINT sources with explicit source tiers and state-affiliation markers rather than opaque reposts.',
      'Public /status feed diagnostics exposing freshness, pipeline health, and fallback snapshot status openly.',
      'Moderated, theatre-organized Forums (/forums) built for calm factual analysis with full audit logging.',
      'Citation-enforced "Claimed by <publisher>" attribution and dead-link pruning inside Pragya.',
    ],
    route: { label: 'Inspect Data Status', href: '/status' },
  },
  {
    number: '13',
    title: 'Climate Action',
    officialLabel: 'SDG 13',
    accentDark: '#4ADE80',
    accentLight: '#2E7D5B',
    thesis:
      'Environmental shocks rarely stay confined to one jurisdiction. Seeing hazard telemetry alongside regional reporting helps surface climate stress earlier.',
    features: [
      'Direct NASA EONET tracking of wildfires, volcanic eruptions, and severe storms across continents.',
      'Live NOAA / US NWS atmospheric advisories polled every 3 minutes without paywalls or API barriers.',
      'Geolocated news correlation linking climate-driven disasters to neighboring population and shipping context.',
    ],
    route: { label: 'Open Live Hazard Map', href: '/dashboard' },
  },
  {
    number: '11',
    title: 'Sustainable Cities & Communities',
    officialLabel: 'SDG 11',
    accentDark: '#FBBF24',
    accentLight: '#9E4306',
    thesis:
      'Resilient awareness tools should let individuals, researchers, and local watchers monitor the specific regions they care about — not scroll passively through noise.',
    features: [
      'Weekly USGS M4.5+ earthquake tracking displaying magnitude, depth, and epicenter context directly on the map.',
      'User-drawn Draw-a-Zone geofence alerts dispatching region-specific notifications via Telegram, Discord, or email.',
      'Offline Supabase snapshot fallbacks ensuring core regional context remains readable during upstream API outages.',
    ],
    route: { label: 'Configure Alert Zones', href: '/dashboard' },
  },
  {
    number: '09',
    title: 'Industry, Innovation & Infrastructure',
    officialLabel: 'SDG 09',
    accentDark: '#FB923C',
    accentLight: '#B5502E',
    thesis:
      'Global trade depends on a handful of narrow maritime arteries. Open monitoring demystifies supply-chain fragility for students, builders, and analysts alike.',
    features: [
      'Dedicated tracking of 8 strategic maritime chokepoints powered by IMF PortWatch transit data and US EIA energy shares.',
      '90-day transit trend visibility highlighting rerouting pressures across Hormuz, Bab el-Mandeb, Suez, Malacca, and Panama.',
      'Lightweight, browser-native open-source stack (React, MapLibre GL, Zod, Cloudflare Durable Objects) running without heavy proprietary software.',
    ],
    route: { label: 'Explore Chokepoints', href: '/dashboard' },
  },
  {
    number: '04',
    title: 'Quality Education',
    officialLabel: 'SDG 04',
    accentDark: '#F87171',
    accentLight: '#A42828',
    thesis:
      'Geopolitical and media literacy should not sit behind institutional terminal subscriptions. Every educational dossier and synthesis workflow stays free to inspect.',
    features: [
      '25 full structured country dossiers (42 total country profiles) summarizing defense posture, leadership, economy, and risk indicators.',
      '78 curated live news, defense, and think-tank channels organized by theatre and analytical category.',
      'Pragya deep-research workspace exposing its Research Tasks and Sources step-by-step so students learn how conclusions are verified.',
    ],
    route: { label: 'Launch Pragya Research', href: PRAGYA_URL, external: true },
  },
  {
    number: '17',
    title: 'Partnerships for the Goals',
    officialLabel: 'SDG 17',
    accentDark: '#93C5FD',
    accentLight: '#28527A',
    thesis:
      'Open-source transparency invites scrutiny, collaboration, and reuse. Every layer schema, source list, and boundary rule lives in the public repository.',
    features: [
      'MIT-licensed repository on GitHub where contributors can audit feeds, inspect Zod schemas, and flag errors.',
      'Builds atop public-good datasets from USGS, NASA, NOAA, IMF PortWatch, US EIA, and OpenStreetMap.',
      'Moderated community Forums welcoming constructive, source-backed exchange across geographies.',
    ],
    route: { label: 'View GitHub Repository', href: GITHUB_REPO_URL, external: true },
  },
];

export type FaqCategory =
  | 'All'
  | 'Platform & Ecosystem'
  | 'Intelligence & Verification'
  | 'Cartography & Boundaries'
  | 'Privacy & Access'
  | 'Open Source & Support';

export const FAQ_CATEGORIES: FaqCategory[] = [
  'All',
  'Platform & Ecosystem',
  'Intelligence & Verification',
  'Cartography & Boundaries',
  'Privacy & Access',
  'Open Source & Support',
];

export interface FaqEntry {
  category: Exclude<FaqCategory, 'All'>;
  question: string;
  answer: string;
}

export const V2_FAQ_DATA: FaqEntry[] = [
  // Platform & Ecosystem
  {
    category: 'Platform & Ecosystem',
    question: 'What is Manekshaw.Vision (ManVis)?',
    answer:
      'Manekshaw.Vision v2.0 is an independent, open-source geopolitical monitoring and situational awareness platform. It unifies a MapLibre GL map, 11 validated tactical layers, 129 curated OSINT sources, 8 maritime chokepoints, 78 video news channels, moderated Forums, and a companion deep-research workspace (Pragya) in one browser-based ecosystem.',
  },
  {
    category: 'Platform & Ecosystem',
    question: 'How do Dashboard, Forums, and Pragya work together?',
    answer:
      'Each surface handles one stage of understanding. Start in the Tactical Dashboard (/dashboard) to see where events are unfolding and inspect live telemetry. Move to Forums (/forums) to debate developing theatres in calm, moderated real-time rooms. Launch Pragya (pragya.manvis.tech) whenever a dispatch warrants multi-step, citation-verified deep research and an interactive knowledge map.',
  },
  {
    category: 'Platform & Ecosystem',
    question: 'Do I need to install anything or pay to use Manekshaw.Vision?',
    answer:
      'No. Every core viewing surface runs directly in modern desktop and mobile browsers at zero cost. Optional free accounts unlock interactive features like Alert Zones, Ask ManVis, and posting in Forums.',
  },
  // Intelligence & Verification
  {
    category: 'Intelligence & Verification',
    question: 'How are the 129 OSINT sources curated and deduplicated?',
    answer:
      'All sources live in a public registry (config/news-sources.json) spanning 48 media outlets, 36 official bodies, 18 think tanks, 15 specialist feeds, 5 wires, 4 analysis publications, and 3 explicitly tagged state-media feeds. Ingestion uses conditional HTTP requests and SimHash similarity deduplication to collapse syndicated wire floods before articles reach the UI.',
  },
  {
    category: 'Intelligence & Verification',
    question: 'How does the Key-Events Feed work?',
    answer:
      'Instead of dumping every raw headline in chronological order, the ingestion pipeline runs relevance gating, deduplication, and place-first geolocation so high-signal dispatches cluster cleanly around concrete locations and map coordinates.',
  },
  {
    category: 'Intelligence & Verification',
    question: 'How fresh is the data, and what happens during upstream outages?',
    answer:
      'Live hazard layers (USGS M4.5+ earthquakes, NASA EONET natural hazards, and NOAA/NWS severe weather) poll every 3 minutes directly from upstream APIs. The OSINT news pipeline runs on a 30-minute GitHub Actions schedule. When upstream feeds fail or throttle, cached Supabase offline snapshots preserve recent readings, and /status reports live health and staleness transparently.',
  },
  {
    category: 'Intelligence & Verification',
    question: 'How does Pragya verify citations and prevent fabricated links?',
    answer:
      'Pragya executes multi-step search synthesis via Tavily (with automatic Exa fallback) and Gemini model resilience. Every factual statement is paired with clickable inline [n] citations and "Claimed by <publisher>" attribution, and an automated pruning pass removes uncited or unverified links before rendering.',
  },
  // Cartography & Boundaries
  {
    category: 'Cartography & Boundaries',
    question: 'Why does Manekshaw.Vision use SOI-aligned unbroken boundaries?',
    answer:
      'Many global mapping APIs dynamically redraw or dash India’s borders depending on the viewer’s IP address. Manekshaw.Vision layers unbroken boundary geometry aligned with Survey of India (SOI) demarcations across Jammu & Kashmir, Ladakh, and Arunachal Pradesh consistently for every visitor.',
  },
  {
    category: 'Cartography & Boundaries',
    question: 'What are the 11 tactical layers and 8 maritime chokepoints?',
    answer:
      'The Zod-validated registry (config/layers.json) includes 2 live hazard layers (Earthquakes & Volcanoes, Severe Weather), 1 ingested layer (Intel Hotspots), 7 curated reference layers (Fortified Frontlines, ADIZ, Military Bases, Nuclear Sites, Maritime Chokepoints, Financial Centers, Sanctions Regimes), and 1 historical archive (Middle East Strikes, Oct 2024). The 8 chokepoints cover Hormuz, Malacca, Bab el-Mandeb, Suez, Bosporus, Danish Straits, Panama, and Cape of Good Hope using IMF PortWatch and US EIA data.',
  },
  {
    category: 'Cartography & Boundaries',
    question: 'How many country profiles are included?',
    answer:
      'src/data/countryIntel.ts currently provides 25 full multi-line country dossiers plus 17 compact regional summary profiles (42 countries total), covering leadership, defense posture, instability indicators, economic metrics, and strategic trade notes.',
  },
  // Privacy & Access
  {
    category: 'Privacy & Access',
    question: 'What features require signing in?',
    answer:
      'Browsing the landing page, public editorial pages, interactive map layers, country dossiers, chokepoint cards, and live OSINT feed requires no account. Signing in via email/password, Google, or GitHub OAuth unlocks personalized and write-enabled tools: Ask ManVis tactical chat, Draw-a-Zone Alert Zones (Telegram/Discord/email delivery), saved workspace preferences, and posting in Forums.',
  },
  {
    category: 'Privacy & Access',
    question: 'Is Manekshaw.Vision affiliated with any government or defense agency?',
    answer:
      'No. Manekshaw.Vision is an independent, non-commercial open-source research initiative built in India. It is not affiliated with, endorsed by, or operated on behalf of any government, armed forces, or intelligence agency, and must not be used for operational or tactical decision-making.',
  },
  {
    category: 'Privacy & Access',
    question: 'Does Manekshaw.Vision track visitors with advertising pixels?',
    answer:
      'No. We do not embed third-party behavioral advertising trackers or sell user browsing data. Account data is isolated in Supabase Postgres using Row Level Security (RLS) so signed-in users access only their own saved preferences and alert zones.',
  },
  // Open Source & Support
  {
    category: 'Open Source & Support',
    question: 'Who built Manekshaw.Vision and why the name?',
    answer:
      'It is engineered by Team Astra Dynamics (ADYN), starting as a student AI and geospatial project. The platform honors Field Marshal Sam Hormusji Framji Jamshedji Manekshaw, MC (1914–2008), India’s first Field Marshal and Chief of the Army Staff during the 1971 Liberation War.',
  },
  {
    category: 'Open Source & Support',
    question: 'How can I inspect the source code, verify a feed, or report an issue?',
    answer:
      'The complete codebase, layer registry, news-source list, and ingestion scripts are MIT-licensed on GitHub at github.com/Astra-Dynamics/Manekshaw.Vision. You can check live pipeline health anytime at /status or open an issue directly on GitHub for bug reports, feed corrections, or boundary reviews.',
  },
];
