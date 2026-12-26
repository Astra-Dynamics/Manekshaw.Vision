# Offline Snapshots Inventory & Architecture

## 1. Live Data Set Inventory

Every live data set shown on the dashboard, how it is fetched, how it fails today, and its fallback prior to this change:

| Data Set | Snapshot Key(s) | How It Is Fetched | How It Fails Today | Fallback Today (Before Snapshots) |
| :--- | :--- | :--- | :--- | :--- |
| **Intel Feed** (`6h`, `24h`, `7d`, `30d`, `1h`) | `feed:6h`, `feed:24h`, `feed:7d`, `feed:30d` (`feed:1h` on-demand) | `liveFeedAdapter.ts` -> `GET /api/feed?range=...&tz=...` -> Supabase PostgREST (`articles`, `clusters`, `hotspot_scores`) | Supabase timeout/5xx/unreachable, missing key, or `/api/feed` network error | `api/feed.ts` returns hard-coded `BASELINE_DISPATCHES`; if `/api/feed` fails, `liveFeedAdapter.ts` returns `BREAKING_INTEL_DISPATCHES` (`Offline Archive`) |
| **Header News Ticker & Breaking Dispatches** | Uses `feed:<range>` | Derived from `newsFeed` in `TacticalDashboard.tsx` (`Header.tsx` & `AlertTicker.tsx`) | Same as Intel Feed | Hard-coded `BREAKING_INTEL_DISPATCHES` |
| **Hotspot Scores** | Included in `feed:<range>` | `getLiveHotspotsWithMeta(timeRange)` via `GET /api/feed?range=...` -> `hotspot_scores` | Supabase `hotspot_scores` query fails or returns empty; `hotspotsFetchFailed: true` | Static `BASELINE_HOTSPOTS` / `INTEL_HOTSPOTS` scores |
| **Conflicts / Wars Tab** | Included in `feed:<range>` (`conflicts`) | `api/feed.ts` returns `BASELINE_CONFLICTS`; client renders `CONFLICT_ZONES` (`src/data/conflicts.ts`) | N/A (static dataset) | Static `CONFLICT_ZONES` |
| **Corroborated Clusters & Trend Clusters** | Included in `feed:<range>` | `api/feed.ts` queries `clusters` (and `trend_clusters` when `community=1`) | Supabase query failure or timeout | `cls_base_1` synthetic cluster in `api/feed.ts` |
| **Videos & Live-Stream Cards** | `streams` | `youtubeResolver.ts` & `StatusDiag.tsx` -> `GET /api/streams` -> Supabase `youtube_streams` | Supabase unreachable/error; `api/streams.ts` falls back to `BASELINE_STREAMS` | Hard-coded `BASELINE_STREAMS` / `VIDEO_CATALOGUE` |
| **Live YouTube Check (per channel)** | N/A (per-channel ephemeral) | `PlayerContext.tsx` / `youtubeResolver.ts` -> `GET /api/yt-live?channelId=...` | YouTube HTML/API timeout or quota | `youtube.com/embed/live_stream?channel=...` |
| **USGS Earthquakes (4.5+)** | `earthquakes` | `earthquakes.ts` -> `GET /api/sensors?kind=earthquakes` -> `earthquake.usgs.gov` | Upstream timeout, HTTP error, or network failure | Empty array `[]` |
| **NASA EONET Natural Events** | `eonet` | `nasaEonet.ts` -> `GET /api/sensors?kind=eonet` -> `eonet.gsfc.nasa.gov` | Upstream timeout (>6s), HTTP error, or network failure | Empty array `[]` |
| **NOAA / NWS Weather Alerts** | `weather` | `weatherAlerts.ts` -> `GET /api/sensors?kind=weather` -> `api.weather.gov` | Upstream timeout (>6s), HTTP error, or network failure | Empty array `[]` |
| **Maritime Chokepoints & Advisories** | Static JSON + `localStorage` | `TacticalDashboard.tsx` -> `/data/globe-analysis/chokepoints.json` & `advisories.json` | Fetch error | `localStorage` (`manvis_chokepoints_cache_v1`) with `isChokepointStale: true` |
| **Ingest Source Health** | Static JSON | `StatusDiag.tsx` -> `/data/ingest-health.json` | Fetch error | `null` (omits per-source ingest stats) |

## 2. Snapshot Architecture

1. **Storage (`supabase/migrations/015_feed_snapshots.sql`):** `public.feed_snapshots` keyed by `(key, slot)` where `slot IN ('current', 'previous')`. RLS is enabled with no policies, and all privileges are revoked from `anon` and `authenticated` so only the service role can read or write.
2. **Overwrite Guards:** `current` is rotated to `previous` and overwritten only when `isFallback === false`, `dataSource` is live, Zod schema validation passes, `item_count >= max(minItems, floor(0.5 * prevItemCount))` (unless `current` is older than 24h), no demo/baseline items are present, and the response was not itself served from a snapshot.
3. **Payload Cap:** Payloads are capped at `800 KB` (`819,200` bytes) by trimming the lowest-ranked items rather than truncating JSON.
4. **Fallback Chain:** Live source (6s hard Supabase timeout) -> `current` snapshot (validated) -> `previous` snapshot (validated) -> browser `localStorage` last-known-good cache -> static sample data.
5. **Writers:**
   - Scheduled GitHub Action (`.github/workflows/snapshot-feeds.yml`) every 10 minutes calling public endpoints and failing if any key's snapshot is older than 45 minutes.
   - Non-blocking write-through from `api/feed.ts`, `api/streams.ts`, and `api/sensors.ts` throttled to at most once every 5 minutes per key.
