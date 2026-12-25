# Chokepoints Data Diagnosis (`Redesign-v2`, Phase 3)

## Root Cause Diagnosis (Before Phase 3)

Every chokepoint card previously showed `"No data"` for oil flow, ship transits/capacity, and navigational advisories. Tracing `ChokepointImpactCard.tsx` → `public/data/globe-analysis/chokepoints.json` & `advisories.json` → `scripts/build-globe-data.ts`:

| Field / Source | Affected Chokepoints | Root Cause | Live Probe Status (2026-12-25) |
| --- | --- | --- | --- |
| **Ship transits, capacity, 90d sparkline** (IMF PortWatch) | All 8 | `scripts/build-globe-data.ts` had **2 bugs**: (1) prior run was rate-limited / returned 0 rows and overwrote `chokepoints.json` with `null` instead of keeping last good data; (2) **`choke_danish`** queried `['Danish Straits', 'Oresund', 'Storebaelt']`, none of which match PortWatch's actual `portname`: **`Oresund Strait`**. | **HTTP 200 OK** — all 8/8 chokepoints live on `services9.arcgis.com/.../Daily_Chokepoints_Data/FeatureServer/0/query` (latest row `2026-12-20`, Public / IMF Open Data). |
| **Oil flow, baseline, % change, world share** (US EIA) | All 8 | No fetcher existed (`build-globe-data.ts` hardcoded `null` with note `"no live API feed"`). | **HTTP 200 OK** — Table 1 directly published in HTML on `eia.gov/international/analysis/special-topics/World_Oil_Transit_Chokepoints` (Public Domain, US Govt, no API key required). Covers all 8/8 chokepoints + `World maritime oil trade` (`2020–1H25`, STEO Feb 2026). Note: EIA publishes annual / half-year (`1H25`) periods here, not quarterly — UI will display the exact published period (`1H25`) and pre-disruption baseline (`2023`). |
| **Navigational advisories** (NGA / UKMTO / MARAD) | All 8 | `msi.nga.mil/api/publications/broadcast-warn?output=json` returns HTTP `503`. | **Unavailable**: NGA `503`, UKMTO `403` (Cloudflare bot check — not bypassed), MARAD `403` (Akamai Access Denied — not bypassed). UI displays honest `"Source unavailable"` with reason instead of generic `"No data"`, and preserves last good advisories if ever fetched. |

## Verified Source Mapping (8/8 Chokepoints)

| Our ID | Display Name | IMF PortWatch `portname` | US EIA Table 1 Label | Caveat |
| --- | --- | --- | --- | --- |
| `choke_hormuz` | Strait of Hormuz | `Strait of Hormuz` | `Strait of Hormuz` | — |
| `choke_malacca` | Strait of Malacca | `Malacca Strait` | `Strait of Malacca` | — |
| `choke_bab_el_mandeb` | Bab el-Mandeb | `Bab el-Mandeb Strait` | `Bab el-Mandeb` | — |
| `choke_suez` | Suez Canal | `Suez Canal` | `Suez Canal and SUMED Pipeline` | Includes SUMED Pipeline |
| `choke_bosporus` | Bosporus | `Bosporus Strait` | `Turkish Straits (Dardanelles)` | EIA reports Turkish Straits |
| `choke_danish` | Danish Straits | `Oresund Strait` | `Danish Straits` | Excludes Kiel Canal; PortWatch uses Oresund Strait |
| `choke_panama` | Panama Canal | `Panama Canal` | `Panama Canal` | EIA fiscal year (Oct–Sep) |
| `choke_cape` | Cape of Good Hope | `Cape of Good Hope` | `Cape of Good Hope` | Route, not a strait |

## Licence & Terms Summary
- **IMF PortWatch** (`https://portwatch.imf.org/`): Public ArcGIS FeatureServer; IMF open data terms, attribution required. AIS gaps and GNSS jamming can undercount vessel transits.
- **US EIA World Oil Transit Chokepoints** (`https://www.eia.gov/international/analysis/special-topics/World_Oil_Transit_Chokepoints`): Public Domain (U.S. Government / EIA), attribution required.
- **NGA Broadcast Warnings** (`https://msi.nga.mil/NavWarnings`): Public Domain (U.S. Government / NGA). Currently returning HTTP `503`.
- **UKMTO & MARAD MSCI**: Public websites currently return HTTP `403` to automated HTTP requests; bot checks are never bypassed.
