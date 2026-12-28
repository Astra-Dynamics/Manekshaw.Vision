# Manekshaw.Vision

[![Live Site](https://img.shields.io/badge/Live-www.manvis.tech-0284c7?style=flat&logo=google-chrome&logoColor=white)](https://www.manvis.tech)
[![GitHub Repository](https://img.shields.io/badge/GitHub-Astra--Dynamics%2FManekshaw.Vision-181717?style=flat&logo=github&logoColor=white)](https://github.com/Astra-Dynamics/Manekshaw.Vision)
[![Last Updated](https://img.shields.io/github/last-commit/Astra-Dynamics/Manekshaw.Vision?style=flat&color=2ea44f&label=last%20updated)](https://github.com/Astra-Dynamics/Manekshaw.Vision/commits/main)
[![Ask DeepWiki](https://img.shields.io/badge/Ask%20DeepWiki-Manekshaw.Vision-007ec6?style=flat&logo=gitbook&logoColor=white)](https://deepwiki.com/Astra-Dynamics/Manekshaw.Vision)
[![Architecture diagram](https://img.shields.io/badge/GitDiagram-Architecture-7c3aed?style=flat&logo=mermaid&logoColor=white)](https://gitdiagram.com/astra-dynamics/manekshaw.vision?utm_source=readme&utm_medium=badge)

**Manekshaw.Vision (ManVis) v2.0** is an independent, open-source geopolitical monitoring and situational awareness platform. It brings together a MapLibre GL map, 11 validated map layers, 129 curated OSINT news sources, maritime chokepoint telemetry, moderated community Forums, geofence Alert Zones, and an AI assistant inside one browser interface.

Dedicated to **Field Marshal Sam Hormusji Framji Jamshedji Manekshaw, MC (1914–2008)**, Chief of the Army Staff during the 1971 Liberation War and India's first Field Marshal.

---

## Live Links

| Surface | URL |
| --- | --- |
| Site (Landing Page) | https://www.manvis.tech |
| Tactical Dashboard | https://www.manvis.tech/dashboard |
| Forums (Community Chat) | https://www.manvis.tech/forums |
| Data Status & Feed Health | https://www.manvis.tech/status |
| About & Methodology | https://www.manvis.tech/about |
| Privacy Policy | https://www.manvis.tech/privacy |
| Terms of Service | https://www.manvis.tech/terms |
| Pragya (Companion Research App) | https://pragya.manvis.tech |

> Note: `https://manvis.tech/` permanently redirects (`308`) to `https://www.manvis.tech/`. Pragya is hosted separately as its own companion app at `https://pragya.manvis.tech`.

---

## Features (v2.0)

- **MapLibre GL Dashboard (`/dashboard`)**
  - Switchable multi-theater views, `Ctrl+K` command palette with continent/flag icons, dual dark and warm light themes, and multi-tab workspace state.
  - India boundary overlays aligned with **Survey of India (SOI)** demarcations across Jammu & Kashmir, Ladakh, and Arunachal Pradesh.
  - Click-to-analyze point inspections and draggable **Chokepoints (8)** cards powered by IMF PortWatch and US EIA data.
- **11 Validated Map Layers (`config/layers.json`)**
  - **Live (2):** Earthquakes & Volcanoes (`natural`: USGS M4.5+ & NASA EONET), Severe Weather (`weather`: NOAA / US NWS).
  - **Ingested (1):** Intel Hotspots (`hotspots`: escalation scores computed from ingested OSINT articles).
  - **Reference / Archive (8):** Fortified Frontlines (`fortifiedBorders`), Air Defense / ADIZ (`adizZones`), Military Bases (`bases`), Nuclear Sites (`nuclear`), Maritime Chokepoints (`waterways`), Financial Centers (`economic`), Sanctions Regimes (`sanctions`), and Middle East Strikes Oct 2024 Archive (`iranAttacks`).
- **129-Source OSINT Pipeline & Key-Events Feed**
  - Curated registry (`config/news-sources.json` + `config/feeds.lock.json`) with conditional-GET ingestion, SimHash deduplication, relevance/key-event judging, freshness heartbeat monitoring, and Supabase offline snapshot fallbacks.
- **Ask ManVis Assistant**
  - Signed-in tactical assistant (`api/chat.ts`) with SSE streaming, map camera/layer directives, and grounded live lookups.
- **Alert Zones (Draw-a-Zone)**
  - Signed-in geofence drawing and spatial alerts (`scripts/zone-alerts.ts`, `api/alert-channels.ts`, `api/telegram-webhook.ts`) with Telegram, Discord, and email notification channels.
- **Forums (`/forums`, alias `/theatre`)**
  - Moderated real-time community chat and discussion channels (`api/theatre.ts`) backed by Cloudflare Durable Objects (`realtime/`).

---

## Tech Stack

- **Frontend:** React 18, TypeScript 5.6, Vite 6, Tailwind CSS v4, MapLibre GL 5, Lucide React, `lz-string`, `@fontsource/inter`, `@fontsource/jetbrains-mono`, `@fontsource-variable/source-serif-4`
- **Backend & Storage:** Vercel Serverless Functions (`api/`), Supabase Postgres + Auth + Row Level Security (`@supabase/supabase-js`)
- **Realtime & Cron:** Cloudflare Workers + Durable Objects (`realtime/`), GitHub Actions (`.github/workflows/`)
- **Ingestion & Validation:** Node.js (`tsx`, `zod`, `fast-xml-parser`), Python (`scripts/ingest.py`, `scripts/ingest_trends.py`)
- **Testing:** Vitest, Playwright (`@axe-core/playwright`)

---

## Local Setup

### Prerequisites
- Node.js 20+ (Node 18+ minimum)
- npm 9+

```bash
# Clone the repository
git clone https://github.com/Astra-Dynamics/Manekshaw.Vision.git
cd Manekshaw.Vision

# Install dependencies
npm install

# Copy example environment file and fill in your values
cp .env.example .env.local

# Start local dev server
npm run dev

# Typecheck, test, and build
npm run typecheck
npm test
npm run build
```

For the optional Cloudflare Durable Objects worker in `realtime/`:

```bash
cd realtime
npm install
npm run typecheck
```

---

## Environment Variables (Names Only)

Configure only the variables needed for your environment (`.env.local` locally, Vercel Project Settings, GitHub Actions Secrets, or Cloudflare Worker secrets). Never commit secret values.

- **Client / Frontend (`VITE_*`):**
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_ANON_KEY`
  - `VITE_THEATRE_WORKER_URL`
  - `VITE_YOUTUBE_API_KEY` (optional)
- **Supabase & Core API (`api/`, `scripts/`):**
  - `SUPABASE_URL`
  - `SUPABASE_ANON_KEY`
  - `SUPABASE_SERVICE_ROLE_KEY`
  - `YOUTUBE_API_KEY`
  - `GITHUB_DISPATCH_TOKEN`
- **AI / Classification / Moderation:**
  - `GEMINI_API_KEY`
  - `GROQ_API_KEY`
  - `OPENAI_API_KEY`
  - `JUDGE_ALLOW_RULE_KEEPS` (optional)
  - `JUDGE_LLM_BUDGET` (optional)
- **Forums Realtime Worker (`realtime/`):**
  - `THEATRE_WORKER_URL`
  - `THEATRE_WORKER_SECRET`
  - `THEATRE_FROM_EMAIL` (optional)
- **Alert Zones & Notifications:**
  - `TELEGRAM_BOT_TOKEN`
  - `TELEGRAM_BOT_USERNAME`
  - `TELEGRAM_WEBHOOK_SECRET`
  - `BREVO_API_KEY`
  - `RESEND_API_KEY`
  - `ALERT_FROM_EMAIL`
  - `ALERT_FROM_NAME`
  - `ACLED_EMAIL` (optional)
  - `ACLED_PASSWORD` (optional)
  - `UCDP_TOKEN` (optional)
- **CI / Snapshots (optional overrides):**
  - `SNAPSHOT_BASE_URL`
  - `SNAPSHOT_TEST_FORCE_OUTAGE`
  - `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_TOKEN`, `GH_TOKEN`

---

## Data Sources

| Source | Type | Usage |
| --- | --- | --- |
| [USGS Earthquake Hazards Program](https://earthquake.usgs.gov) | Live | Weekly M4.5+ earthquake GeoJSON feed |
| [NASA EONET](https://eonet.gsfc.nasa.gov) | Live | Active natural hazards (volcanoes, wildfires, storms) |
| [NOAA / US National Weather Service](https://api.weather.gov) | Live | Active severe weather alerts |
| Curated OSINT News Registry (`config/news-sources.json`) | Ingested | 129 sources ingested into Supabase with offline snapshots |
| [IMF PortWatch](https://portwatch.imf.org/) & [US EIA](https://www.eia.gov/international/analysis/special-topics/World_Oil_Transit_Chokepoints) | Refreshed | Maritime chokepoint transit and oil-flow baselines |
| Carto Vector Basemaps & Survey of India-aligned overlays | Map | Base vector tiles with SOI-aligned India boundaries |

Every layer's provenance, cadence, and source metadata are declared in `config/layers.json` and validated at build time by `scripts/validate-layers.ts`.

---

## Version History

- **v2.0 (Dec 2026):** Redesigned landing page and Auth page, Forums (renamed from Theatre) with Discord-style layout, theme parity across dark and warm light palettes, draggable Chokepoints (8) with live PortWatch/EIA data, Alert Zones redesign, modernized Command Palette, first-paint skeleton loading, feed freshness heartbeat, and offline snapshot fallbacks.
- **v1.5 (Dec 2026, archived as `Archive-v1.55`):** 129-source curated OSINT registry, SimHash deduplication, Zod-validated 11-layer registry, `/status` Data Status page, Ask ManVis assistant, Globe Click-to-Analyze, Theatre community chat (Cloudflare Durable Objects), key-events feed triage, and Draw-a-Zone alerts.
- **v1.0 (Oct–Dec 2026):** Initial MapLibre dashboard, Survey of India boundary overlays, Python/GitHub Actions ingestion pipeline, Supabase schema and auth (Google/GitHub OAuth + email/password), light/dark themes, and route pre-rendering.

---

## Disclaimer & License

- **Operational Disclaimer:** Manekshaw.Vision is an independent, non-commercial open-source research project based in India. It is not affiliated with, endorsed by, or operated on behalf of any government, armed forces, or defense agency, and is not intended for operational or tactical decision-making.
- **Cartography:** India boundary overlays align with Survey of India (SOI) demarcations across Jammu & Kashmir, Ladakh, and Arunachal Pradesh.
- **License:** MIT License. Copyright (c) 2026 Team Astra Dynamics. See [LICENSE](LICENSE).
