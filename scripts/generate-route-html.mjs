import fs from 'fs';
import path from 'path';

const distDir = path.resolve('dist');

if (!fs.existsSync(distDir)) {
  console.error('Error: dist directory does not exist. Run vite build first.');
  process.exit(1);
}

const baseHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');

// Find exact template split points
const rootOpen = '<div id="root">';
const bodyClose = '</body>';
const rootIndex = baseHtml.indexOf(rootOpen);
const bodyIndex = baseHtml.indexOf(bodyClose, rootIndex);
const rootCloseIndex = baseHtml.indexOf('</div>', rootIndex);

if (rootIndex === -1 || bodyIndex === -1 || rootCloseIndex === -1) {
  console.error('Error finding root split boundaries in baseHtml');
  process.exit(1);
}

const htmlBeforeRoot = baseHtml.slice(0, rootIndex);
const landingRootContent = baseHtml.slice(rootIndex, rootCloseIndex + 6);
const htmlAfterRoot = baseHtml.slice(rootCloseIndex + 6);

// Route metadata configurations (50-60 char titles where practical, 120-160 char descriptions)
const routes = [
  {
    path: '',
    dir: '',
    title: 'Manekshaw.Vision — Live Geopolitical & OSINT Dashboard',
    description: 'Manekshaw.Vision v2.0: real-time geospatial intelligence, 11 map layers, 129 OSINT sources, maritime chokepoints, and SOI-aligned India borders.',
    h1: 'Manekshaw.Vision — Live Geospatial Intelligence Dashboard',
    robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
    isLanding: true,
  },
  {
    path: 'dashboard',
    dir: 'dashboard',
    title: 'Dashboard — Manekshaw.Vision v2.0 Geospatial OSINT Map',
    description: 'Interactive MapLibre GL v2.0 dashboard with 11 map layers, 129 curated OSINT sources, PortWatch/EIA chokepoints, Ask ManVis, and Alert Zones.',
    h1: 'Manekshaw.Vision v2.0 Tactical Operations Workstation',
    robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
    summary: `
      <main style="max-width:960px;margin:0 auto;padding:48px 24px;font-family:monospace;color:#e2e8f0;background:#0b0e14;min-height:100vh;">
        <header style="margin-bottom:32px;border-bottom:1px solid rgba(255,255,255,0.08);padding-bottom:24px;">
          <a href="/" style="color:#60a5fa;text-decoration:none;font-weight:700;font-size:14px;">← RETURN TO HOMEPAGE</a>
          <h1 style="font-size:28px;color:#fff;margin:16px 0 8px 0;letter-spacing:-0.01em;">Manekshaw.Vision v2.0 Tactical Operations Workstation</h1>
          <p style="color:#94a3b8;font-size:14px;line-height:1.6;margin:0;">
            Interactive MapLibre GL situational awareness dashboard combining 11 map layers, 129 curated OSINT sources, maritime chokepoints, and live hazard telemetry.
          </p>
        </header>
        <section style="margin-bottom:32px;">
          <h2 style="font-size:18px;color:#60a5fa;margin-bottom:12px;">Core v2.0 Capabilities</h2>
          <ul style="color:#cbd5e1;line-height:1.8;font-size:13px;">
            <li><strong>11 Map Layers:</strong> 2 live hazard layers (USGS earthquakes / NASA EONET, NOAA/NWS weather), 1 ingested layer (intel hotspots), and 8 reference/archive layers (frontlines, ADIZ, bases, nuclear sites, chokepoints, financial centers, sanctions, Oct 2024 strikes archive).</li>
            <li><strong>Curated OSINT Feed:</strong> 129 registered sources with deduplication, key-event triage, freshness heartbeats, and offline snapshot fallbacks.</li>
            <li><strong>Spatial Analysis &amp; Alerts:</strong> Click-to-analyze point inspections, PortWatch/EIA maritime chokepoint cards, Alert Zones geofencing, and signed-in Ask ManVis assistant.</li>
            <li><strong>SOI-Aligned Cartography:</strong> India boundary overlays aligned with Survey of India (SOI) demarcations across Jammu &amp; Kashmir, Ladakh, and Arunachal Pradesh.</li>
          </ul>
        </section>
        <footer style="margin-top:48px;padding-top:24px;border-top:1px solid rgba(255,255,255,0.08);color:#64748b;font-size:11px;text-align:center;">
          Built by Team Astra Dynamics · Dedicated to Field Marshal Sam Manekshaw
        </footer>
      </main>
    `,
  },
  {
    path: 'theatre',
    dir: 'theatre',
    title: 'Forums — Manekshaw.Vision Community Discussions',
    description: 'Moderated community chat channels and analytical forum threads for signed-in Manekshaw.Vision users.',
    h1: 'Manekshaw.Vision Forums — Moderated Community Chat & Discussions',
    robots: 'noindex, follow',
    summary: `
      <main style="max-width:960px;margin:0 auto;padding:48px 24px;font-family:monospace;color:#e2e8f0;background:#0b0e14;min-height:100vh;">
        <header style="margin-bottom:32px;border-bottom:1px solid rgba(255,255,255,0.08);padding-bottom:24px;">
          <a href="/" style="color:#60a5fa;text-decoration:none;font-weight:700;font-size:14px;">← RETURN TO HOMEPAGE</a>
          <h1 style="font-size:28px;color:#fff;margin:16px 0 8px 0;">Manekshaw.Vision Forums — Moderated Community Chat &amp; Discussions</h1>
          <p style="color:#94a3b8;font-size:14px;line-height:1.6;margin:0;">
            Signed-in discussion channels and analytical threads for regional OSINT, maritime chokepoints, and technical telemetry.
          </p>
        </header>
      </main>
    `,
  },
  {
    path: 'forums',
    dir: 'forums',
    title: 'Forums — Manekshaw.Vision Community Discussions',
    description: 'Moderated community chat channels and analytical forum threads for signed-in Manekshaw.Vision users.',
    h1: 'Manekshaw.Vision Forums — Moderated Community Chat & Discussions',
    robots: 'noindex, follow',
    summary: `
      <main style="max-width:960px;margin:0 auto;padding:48px 24px;font-family:monospace;color:#e2e8f0;background:#0b0e14;min-height:100vh;">
        <header style="margin-bottom:32px;border-bottom:1px solid rgba(255,255,255,0.08);padding-bottom:24px;">
          <a href="/" style="color:#60a5fa;text-decoration:none;font-weight:700;font-size:14px;">← RETURN TO HOMEPAGE</a>
          <h1 style="font-size:28px;color:#fff;margin:16px 0 8px 0;">Manekshaw.Vision Forums — Moderated Community Chat &amp; Discussions</h1>
          <p style="color:#94a3b8;font-size:14px;line-height:1.6;margin:0;">
            Signed-in discussion channels and analytical threads for regional OSINT, maritime chokepoints, and technical telemetry.
          </p>
        </header>
      </main>
    `,
  },
  {
    path: 'about',
    dir: 'about',
    title: 'About & Methodology — Manekshaw.Vision v2.0 Platform',
    description: 'Learn how Team Astra Dynamics builds Manekshaw.Vision v2.0, its 129 OSINT sources, SOI-aligned India borders, and Field Marshal Sam Manekshaw tribute.',
    h1: 'About Manekshaw.Vision — Builders, Vision & Methodology',
    robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
    summary: `
      <main style="max-width:960px;margin:0 auto;padding:48px 24px;font-family:sans-serif;color:#e2e8f0;background:#0b0e14;min-height:100vh;">
        <header style="margin-bottom:32px;border-bottom:1px solid rgba(255,255,255,0.08);padding-bottom:24px;">
          <a href="/" style="color:#60a5fa;text-decoration:none;font-weight:700;font-size:14px;font-family:monospace;">← MANEKSHAW.VISION HOME</a>
          <h1 style="font-size:32px;font-weight:800;color:#fff;margin:16px 0 8px 0;">About Manekshaw.Vision — Builders, Vision &amp; Methodology</h1>
          <p style="color:#94a3b8;font-size:15px;line-height:1.6;margin:0;">
            Independent open-source geopolitical monitoring and situational awareness platform built by <strong>Team Astra Dynamics</strong>.
          </p>
        </header>

        <section id="team" style="margin-bottom:40px;">
          <h2 style="font-size:22px;color:#fff;margin-bottom:12px;">Team Astra Dynamics (ADYN)</h2>
          <p style="color:#cbd5e1;line-height:1.7;font-size:14px;">
            Team Astra Dynamics is an independent engineering team building open-source situational awareness and software architecture projects.
          </p>
        </section>

        <section id="dedication" style="margin-bottom:40px;">
          <h2 style="font-size:22px;color:#f59e0b;margin-bottom:12px;">Dedication to Field Marshal Sam Manekshaw, MC (1914–2008)</h2>
          <p style="color:#cbd5e1;line-height:1.7;font-size:14px;">
            The platform is named in honor of Field Marshal Sam Manekshaw, India's first Field Marshal and Chief of the Army Staff during the 1971 Liberation War.
          </p>
        </section>

        <section id="cartography" style="margin-bottom:40px;">
          <h2 style="font-size:22px;color:#fff;margin-bottom:12px;">Survey of India (SOI) Cartographic Alignment</h2>
          <p style="color:#cbd5e1;line-height:1.7;font-size:14px;">
            Manekshaw.Vision overlays India boundaries aligned with official Survey of India (SOI) demarcations across Jammu &amp; Kashmir, Ladakh, and Arunachal Pradesh on top of standard vector basemaps.
          </p>
        </section>

        <footer style="margin-top:48px;padding-top:24px;border-top:1px solid rgba(255,255,255,0.08);color:#64748b;font-size:12px;font-family:monospace;text-align:center;">
          <p style="margin-bottom:8px;">Built by Team Astra Dynamics</p>
          <p><a href="/dashboard" style="color:#60a5fa;text-decoration:none;">Launch Dashboard</a> • <a href="/privacy" style="color:#60a5fa;text-decoration:none;">Privacy</a> • <a href="/terms" style="color:#60a5fa;text-decoration:none;">Terms</a> • <a href="/status" style="color:#60a5fa;text-decoration:none;">Status</a></p>
        </footer>
      </main>
    `,
  },
  {
    path: 'sdgs',
    dir: 'sdgs',
    title: 'UN Sustainable Development Goals — Manekshaw.Vision v2.0',
    description: 'How Manekshaw.Vision v2.0 aligns with UN SDGs 16, 13, 11, 09, 04, and 17 through open OSINT, live hazards, chokepoints, and citation-verified research.',
    h1: 'Open awareness serves peace and resilience.',
    robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
    summary: `
      <main style="max-width:960px;margin:0 auto;padding:48px 24px;font-family:sans-serif;color:#e2e8f0;background:#090b0f;min-height:100vh;">
        <header style="margin-bottom:32px;border-bottom:1px solid rgba(255,255,255,0.08);padding-bottom:24px;">
          <a href="/" style="color:#60a5fa;text-decoration:none;font-weight:700;font-size:14px;font-family:monospace;">← MANEKSHAW.VISION HOME</a>
          <h1 style="font-size:32px;font-weight:800;color:#fff;margin:16px 0 8px 0;">UN Sustainable Development Goals Alignment</h1>
          <p style="color:#94a3b8;font-size:15px;line-height:1.6;margin:0;">How Manekshaw.Vision v2.0 supports SDGs 16, 13, 11, 09, 04, and 17 strictly through shipped open-source features.</p>
        </header>
        <ul style="color:#cbd5e1;line-height:1.9;font-size:14px;">
          <li><strong>SDG 16 — Peace, Justice &amp; Strong Institutions:</strong> 129 curated OSINT sources, public /status diagnostics, moderated Forums, and citation-enforced Pragya briefings.</li>
          <li><strong>SDG 13 — Climate Action:</strong> Live NASA EONET natural hazards and NOAA/NWS severe weather alerts.</li>
          <li><strong>SDG 11 — Sustainable Cities &amp; Communities:</strong> USGS M4.5+ seismic tracking and Draw-a-Zone geofence alerting.</li>
          <li><strong>SDG 09 — Industry, Innovation &amp; Infrastructure:</strong> IMF PortWatch &amp; US EIA monitoring of 8 maritime chokepoints.</li>
          <li><strong>SDG 04 — Quality Education:</strong> Free access to 25 full country dossiers (42 total) and 78 curated news/analyst channels.</li>
          <li><strong>SDG 17 — Partnerships for the Goals:</strong> MIT-licensed repository and public-good open datasets.</li>
        </ul>
      </main>
    `,
  },
  {
    path: 'faq',
    dir: 'faq',
    title: 'FAQs — Manekshaw.Vision v2.0 Platform & Methodology',
    description: 'Frequently asked questions about Manekshaw.Vision v2.0, Dashboard, Forums, Pragya deep research, 129 OSINT sources, SOI boundaries, and privacy.',
    h1: 'Understanding the platform.',
    robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
    summary: `
      <main style="max-width:960px;margin:0 auto;padding:48px 24px;font-family:sans-serif;color:#e2e8f0;background:#090b0f;min-height:100vh;">
        <header style="margin-bottom:32px;border-bottom:1px solid rgba(255,255,255,0.08);padding-bottom:24px;">
          <a href="/" style="color:#60a5fa;text-decoration:none;font-weight:700;font-size:14px;font-family:monospace;">← MANEKSHAW.VISION HOME</a>
          <h1 style="font-size:32px;font-weight:800;color:#fff;margin:16px 0 8px 0;">Frequently Asked Questions — Manekshaw.Vision v2.0</h1>
          <p style="color:#94a3b8;font-size:15px;line-height:1.6;margin:0;">Platform ecosystem, 129 OSINT source curation, SOI-aligned cartography, privacy, and open-source support.</p>
        </header>
        <section style="color:#cbd5e1;line-height:1.75;font-size:14px;">
          <h2 style="font-size:18px;color:#fff;">How do Dashboard, Forums, and Pragya work together?</h2>
          <p>Start on the Tactical Dashboard (/dashboard) for spatial situational awareness, debate developing theatres in moderated Forums (/forums), and launch Pragya (pragya.manvis.tech) for citation-verified deep research and knowledge maps.</p>
          <h2 style="font-size:18px;color:#fff;">Why SOI-aligned unbroken boundaries?</h2>
          <p>Manekshaw.Vision overlays unbroken boundary geometry aligned with Survey of India (SOI) demarcations across Jammu &amp; Kashmir, Ladakh, and Arunachal Pradesh for every visitor.</p>
          <h2 style="font-size:18px;color:#fff;">Is Manekshaw.Vision affiliated with any government or defense agency?</h2>
          <p>No. It is an independent, non-commercial MIT-licensed research project built by Team Astra Dynamics in India.</p>
        </section>
      </main>
    `,
  },
  {
    path: 'privacy',
    dir: 'privacy',
    title: 'Privacy Policy — Manekshaw.Vision Data & Security',
    description: 'Privacy Policy for Manekshaw.Vision v2.0, operated by Team Astra Dynamics. No third-party ad trackers, Supabase RLS isolation, and user data controls.',
    h1: 'Privacy Policy — Manekshaw.Vision',
    robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
    summary: `
      <main style="max-width:960px;margin:0 auto;padding:48px 24px;font-family:sans-serif;color:#e2e8f0;background:#0b0e14;min-height:100vh;">
        <header style="margin-bottom:32px;border-bottom:1px solid rgba(255,255,255,0.08);padding-bottom:24px;">
          <a href="/" style="color:#60a5fa;text-decoration:none;font-weight:700;font-size:14px;font-family:monospace;">← MANEKSHAW.VISION HOME</a>
          <h1 style="font-size:32px;font-weight:800;color:#fff;margin:16px 0 8px 0;">Privacy Policy — Manekshaw.Vision</h1>
          <p style="color:#94a3b8;font-size:14px;line-height:1.6;margin:0;">Platform: Manekshaw.Vision (www.manvis.tech) • Operated by Team Astra Dynamics</p>
        </header>

        <section style="margin-bottom:32px;">
          <h2 style="font-size:20px;color:#fff;margin-bottom:12px;">No Behavioral Advertising Trackers</h2>
          <p style="color:#cbd5e1;line-height:1.7;font-size:14px;">
            Manekshaw.Vision does not use third-party behavioral advertising pixels (such as Facebook Pixel or Google Ads) and does not sell user browsing data.
          </p>
        </section>

        <section style="margin-bottom:32px;">
          <h2 style="font-size:20px;color:#fff;margin-bottom:12px;">Authentication &amp; Row Level Security (RLS)</h2>
          <p style="color:#cbd5e1;line-height:1.7;font-size:14px;">
            Optional accounts use Supabase Auth with PostgreSQL Row Level Security (RLS) so signed-in users can access only their own saved data and alert zones.
          </p>
        </section>

        <footer style="margin-top:48px;padding-top:24px;border-top:1px solid rgba(255,255,255,0.08);color:#64748b;font-size:12px;font-family:monospace;text-align:center;">
          Built by Team Astra Dynamics · <a href="/terms" style="color:#60a5fa;text-decoration:none;">Terms of Service</a>
        </footer>
      </main>
    `,
  },
  {
    path: 'terms',
    dir: 'terms',
    title: 'Terms of Service — Manekshaw.Vision Guidelines',
    description: 'Terms of Service for Manekshaw.Vision v2.0. Educational OSINT scope, SOI-aligned boundary policy, and acceptable use guidelines.',
    h1: 'Terms of Service — Manekshaw.Vision Operating Guidelines',
    robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
    summary: `
      <main style="max-width:960px;margin:0 auto;padding:48px 24px;font-family:sans-serif;color:#e2e8f0;background:#0b0e14;min-height:100vh;">
        <header style="margin-bottom:32px;border-bottom:1px solid rgba(255,255,255,0.08);padding-bottom:24px;">
          <a href="/" style="color:#60a5fa;text-decoration:none;font-weight:700;font-size:14px;font-family:monospace;">← MANEKSHAW.VISION HOME</a>
          <h1 style="font-size:32px;font-weight:800;color:#fff;margin:16px 0 8px 0;">Terms of Service — Manekshaw.Vision Operating Guidelines</h1>
          <p style="color:#94a3b8;font-size:14px;line-height:1.6;margin:0;">Platform: Manekshaw.Vision (www.manvis.tech) • Operated by Team Astra Dynamics</p>
        </header>

        <section style="margin-bottom:32px;">
          <h2 style="font-size:20px;color:#fff;margin-bottom:12px;">Cartographic Integrity</h2>
          <p style="color:#cbd5e1;line-height:1.7;font-size:14px;">
            Territorial boundary overlays for the Republic of India on Manekshaw.Vision align with Survey of India (SOI) cartographic standards.
          </p>
        </section>

        <section style="margin-bottom:32px;">
          <h2 style="font-size:20px;color:#fff;margin-bottom:12px;">Educational &amp; Research Scope</h2>
          <p style="color:#cbd5e1;line-height:1.7;font-size:14px;">
            Manekshaw.Vision is an independent, non-commercial open-source research project aggregating public OSINT data. It is not intended for operational or tactical military decision-making.
          </p>
        </section>

        <footer style="margin-top:48px;padding-top:24px;border-top:1px solid rgba(255,255,255,0.08);color:#64748b;font-size:12px;font-family:monospace;text-align:center;">
          Built by Team Astra Dynamics · <a href="/privacy" style="color:#60a5fa;text-decoration:none;">Privacy Policy</a>
        </footer>
      </main>
    `,
  },
  {
    path: 'status',
    dir: 'status',
    title: 'Data Status & Feed Health — Manekshaw.Vision v2.0',
    description: 'Live status for Manekshaw.Vision v2.0 data feeds: USGS seismic, NASA EONET, NOAA/NWS weather, 129-source OSINT pipeline, and offline snapshots.',
    h1: 'Data Status & Telemetry Feed Health',
    robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
    summary: `
      <main style="max-width:960px;margin:0 auto;padding:48px 24px;font-family:monospace;color:#e2e8f0;background:#0b0e14;min-height:100vh;">
        <header style="margin-bottom:32px;border-bottom:1px solid rgba(255,255,255,0.08);padding-bottom:24px;">
          <a href="/" style="color:#60a5fa;text-decoration:none;font-weight:700;font-size:14px;">← MANEKSHAW.VISION HOME</a>
          <h1 style="font-size:28px;color:#fff;margin:16px 0 8px 0;">Data Status &amp; Telemetry Feed Health</h1>
          <p style="color:#94a3b8;font-size:14px;line-height:1.6;margin:0;">Feed freshness, offline snapshot status, and ingestion pipeline diagnostics.</p>
        </header>

        <section style="margin-bottom:32px;">
          <h2 style="font-size:18px;color:#60a5fa;margin-bottom:12px;">Monitored Pipelines &amp; Sensors</h2>
          <ul style="color:#cbd5e1;line-height:1.8;font-size:13px;">
            <li><strong>USGS Earthquakes:</strong> Live M4.5+ weekly GeoJSON seismic feed.</li>
            <li><strong>NASA EONET:</strong> Live natural hazard events (volcanoes, wildfires, storms).</li>
            <li><strong>NOAA / US NWS:</strong> Live active severe weather alerts.</li>
            <li><strong>OSINT News Pipeline:</strong> Automated ingestion across 129 registered sources with Supabase offline snapshots.</li>
            <li><strong>Maritime Chokepoints:</strong> IMF PortWatch and US EIA data refresh workflow.</li>
          </ul>
        </section>

        <footer style="margin-top:48px;padding-top:24px;border-top:1px solid rgba(255,255,255,0.08);color:#64748b;font-size:11px;text-align:center;">
          Built by Team Astra Dynamics · <a href="/dashboard" style="color:#60a5fa;text-decoration:none;">Dashboard</a>
        </footer>
      </main>
    `,
  },
  {
    path: 'login',
    dir: 'login',
    title: 'Sign In — Manekshaw.Vision Account Portal',
    description: 'Sign in to Manekshaw.Vision to access Alert Zones, Ask ManVis, Forums, and saved dashboard workspaces.',
    h1: 'Sign In to Manekshaw.Vision',
    robots: 'noindex, follow',
    summary: `
      <main style="max-width:480px;margin:80px auto;padding:32px 24px;font-family:monospace;color:#e2e8f0;background:#0f1218;border:1px solid rgba(96,165,250,0.25);border-radius:4px;text-align:center;">
        <h1 style="font-size:20px;color:#fff;margin-bottom:8px;">Sign In to Manekshaw.Vision</h1>
        <p style="color:#94a3b8;font-size:13px;line-height:1.6;margin-bottom:24px;">Sign in with your account or OAuth provider to access Alert Zones, Ask ManVis, and Forums.</p>
        <p><a href="/" style="color:#60a5fa;text-decoration:none;font-size:13px;">← Return to Homepage</a> • <a href="/signup" style="color:#60a5fa;text-decoration:none;font-size:13px;">Create Account</a></p>
      </main>
    `,
  },
  {
    path: 'signup',
    dir: 'signup',
    title: 'Create Account — Manekshaw.Vision Portal',
    description: 'Create a free Manekshaw.Vision account to save Alert Zones, participate in Forums, and use Ask ManVis.',
    h1: 'Create a Manekshaw.Vision Account',
    robots: 'noindex, follow',
    summary: `
      <main style="max-width:480px;margin:80px auto;padding:32px 24px;font-family:monospace;color:#e2e8f0;background:#0f1218;border:1px solid rgba(96,165,250,0.25);border-radius:4px;text-align:center;">
        <h1 style="font-size:20px;color:#fff;margin-bottom:8px;">Create a Manekshaw.Vision Account</h1>
        <p style="color:#94a3b8;font-size:13px;line-height:1.6;margin-bottom:24px;">Register to configure Alert Zones, join Forums, and save multi-tab dashboard views.</p>
        <p><a href="/" style="color:#60a5fa;text-decoration:none;font-size:13px;">← Return to Homepage</a> • <a href="/login" style="color:#60a5fa;text-decoration:none;font-size:13px;">Sign In</a></p>
      </main>
    `,
  },
];

console.log('Generating route-specific HTML files in dist/...');

for (const route of routes) {
  const rootContent = route.isLanding
    ? landingRootContent
    : `<div id="root">\n${route.summary.trim()}\n    </div>`;

  let html = htmlBeforeRoot + rootContent + htmlAfterRoot;

  // 1. Replace browser tab Title uniformly (Pragya is a separate app)
  html = html.replace(/<title>[\s\S]*?<\/title>/i, '<title>Manekshaw.Vision</title>');

  // 2. Replace Description
  html = html.replace(
    /<meta name="description" content="[\s\S]*?" \/>/i,
    `<meta name="description" content="${route.description}" />`
  );

  // 3. Replace Canonical
  const canonicalUrl = route.path ? `https://www.manvis.tech/${route.path}` : 'https://www.manvis.tech/';
  html = html.replace(
    /<link rel="canonical" href="[\s\S]*?" \/>/i,
    `<link rel="canonical" href="${canonicalUrl}" />`
  );

  // 4. Replace Robots
  html = html.replace(
    /<meta name="robots" content="[\s\S]*?" \/>/i,
    `<meta name="robots" content="${route.robots}" />`
  );

  // 5. Replace Open Graph tags
  html = html.replace(
    /<meta property="og:title" content="[\s\S]*?" \/>/i,
    `<meta property="og:title" content="${route.title}" />`
  );
  html = html.replace(
    /<meta property="og:description" content="[\s\S]*?" \/>/i,
    `<meta property="og:description" content="${route.description}" />`
  );
  html = html.replace(
    /<meta property="og:url" content="[\s\S]*?" \/>/i,
    `<meta property="og:url" content="${canonicalUrl}" />`
  );

  // 6. Replace Twitter tags
  html = html.replace(
    /<meta name="twitter:title" content="[\s\S]*?" \/>/i,
    `<meta name="twitter:title" content="${route.title}" />`
  );
  html = html.replace(
    /<meta name="twitter:description" content="[\s\S]*?" \/>/i,
    `<meta name="twitter:description" content="${route.description}" />`
  );
  html = html.replace(
    /<meta name="twitter:url" content="[\s\S]*?" \/>/i,
    `<meta name="twitter:url" content="${canonicalUrl}" />`
  );

  // Determine output path
  let targetPath;
  if (!route.dir) {
    targetPath = path.join(distDir, 'index.html');
  } else {
    const targetDir = path.join(distDir, route.dir);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
    targetPath = path.join(targetDir, 'index.html');
  }

  fs.writeFileSync(targetPath, html, 'utf8');
  console.log(` Emitted ${targetPath.replace(distDir, 'dist')} (Title: "${route.title}" [${route.title.length} chars])`);
}

// Generate real 404.html in dist
const notFoundRoot = `<div id="root">
      <main style="max-width:540px;margin:100px auto;padding:40px 24px;font-family:monospace;color:#e2e8f0;background:#0b0e14;border:1px solid rgba(244,63,94,0.3);border-radius:4px;text-align:center;">
        <span style="display:inline-block;padding:3px 8px;border-radius:2px;background:rgba(244,63,94,0.15);border:1px solid rgba(244,63,94,0.3);color:#fb7185;font-size:11px;font-weight:700;margin-bottom:16px;">
          ERROR 404 // SECTOR NOT FOUND
        </span>
        <h1 style="font-size:24px;color:#fff;margin-bottom:8px;">Target Coordinate Does Not Exist</h1>
        <p style="color:#94a3b8;font-size:13px;line-height:1.6;margin-bottom:24px;">The requested route is not mapped on Manekshaw.Vision.</p>
        <p>
          <a href="/" style="display:inline-block;padding:10px 20px;background:#60a5fa;color:#0b0e14;font-weight:700;text-decoration:none;border-radius:3px;font-size:12px;letter-spacing:0.05em;margin-right:8px;">RETURN TO HOMEPAGE</a>
          <a href="/dashboard" style="display:inline-block;padding:10px 20px;border:1px solid rgba(255,255,255,0.2);color:#60a5fa;font-weight:700;text-decoration:none;border-radius:3px;font-size:12px;letter-spacing:0.05em;">LAUNCH DASHBOARD</a>
        </p>
      </main>
    </div>`;

let notFoundHtml = htmlBeforeRoot + notFoundRoot + htmlAfterRoot;
notFoundHtml = notFoundHtml
  .replace(/<title>[\s\S]*?<\/title>/i, '<title>404 Sector Not Found — Manekshaw.Vision</title>')
  .replace(/<meta name="description" content="[\s\S]*?" \/>/i, '<meta name="description" content="The requested route does not exist. Return to Manekshaw.Vision." />')
  .replace(/<meta name="robots" content="[\s\S]*?" \/>/i, '<meta name="robots" content="noindex, nofollow" />');

fs.writeFileSync(path.join(distDir, '404.html'), notFoundHtml, 'utf8');
console.log(' Emitted dist/404.html (Dedicated 404 handler with noindex, nofollow)');

console.log('All per-route HTML files successfully generated!');
