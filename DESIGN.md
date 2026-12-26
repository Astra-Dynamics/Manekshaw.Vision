# DESIGN.md — Manekshaw.Vision Landing Page Contract

Extracted from the existing `redesign-v2-landing` landing page (`src/components/LandingPage.tsx` and `src/components/LandingPage.css`). This file is the refinement contract: **do not** swap the palette, typefaces, dashboard, routes, or map boundary data.

> Note: Open Design MCP daemon was not running when this contract was authored, so it was derived directly from the existing source tokens.

## 1. Themes & Palette (Unchanged Base System)

### Dark Theme (default — Obsidian & Steel-Cobalt)
| Token | Value | Role |
|---|---|---|
| `--bg-app` | `#090B0F` | Continuous base canvas |
| `--bg-panel` | `#0F1218` | Subtle tonal lift |
| `--bg-sunken` | `#151922` | Recessed surface |
| `--bg-surface-subtle` | `#11151E` | Soft wash (ticker / tonal shifts) |
| `--surface` | `#131720` | Elevated card / viewport chrome |
| `--border-subtle` | `rgba(255, 255, 255, 0.08)` | Hairline edges (use sparingly) |
| `--border-strong` | `rgba(255, 255, 255, 0.16)` | Interactive hover edges |
| `--border-accent` | `rgba(96, 165, 250, 0.4)` | Focused/active accent edge |
| `--text-primary` | `#F1F5F9` | Primary headings & body |
| `--text-secondary` | `#94A3B8` | Supporting copy |
| `--text-tertiary` | `#64748B` → raised to `#8C9BAE` for WCAG AA ≥ 4.5:1 on `#090B0F`/`#131720` | Metadata, eyebrows, captions |
| `--accent` | `#3B82F6` | Primary action fill / indicator |
| `--accent-hover` | `#60A5FA` | Primary hover |
| `--accent-text` | `#60A5FA` | Accent monospace labels & links |
| `--accent-soft` | `rgba(59, 130, 246, 0.14)` | Soft accent wash |
| `--sev-critical` | `#F87171` | High alert / active conflict |
| `--sev-high` | `#FBBF24` | Elevated risk |
| `--sev-info` | `#60A5FA` | Strategic watch / info |
| `--sev-ok` | `#4ADE80` | Online / nominal |

### Light Theme (Warm Editorial Cream)
| Token | Value | Role |
|---|---|---|
| `--bg-app` | `#FAF9F5` | Continuous base canvas |
| `--bg-panel` | `#F5F4ED` | Subtle tonal lift |
| `--bg-sunken` | `#EFEDE4` | Recessed surface |
| `--bg-surface-subtle` | `#EFEDE4` | Soft wash |
| `--surface` | `#FFFFFF` | Elevated chrome |
| `--border-subtle` | `#E8E6DC` | Hairline edges |
| `--border-strong` | `#D6D3C6` | Interactive hover edges |
| `--border-accent` | `#C6613F` | Focused/active accent edge |
| `--text-primary` | `#1F1E1D` | Primary headings & body |
| `--text-secondary` | `#5E5D59` | Supporting copy |
| `--text-tertiary` | `#75746E` → darkened to `#615F59` for WCAG AA ≥ 4.5:1 on `#FAF9F5`/`#EFEDE4` | Metadata, eyebrows, captions |
| `--accent` | `#C6613F` | Terracotta primary action |
| `--accent-hover` | `#B5552F` | Primary hover |
| `--accent-text` | `#A6492A` | Terracotta labels & links |
| `--accent-soft` | `#F6E3DA` | Soft terracotta wash |
| `--sev-critical` | `#B42318` | High alert / active conflict |
| `--sev-high` | `#B54708` | Elevated risk |
| `--sev-info` | `#2F6F8F` | Strategic watch / info |
| `--sev-ok` | `#2E7D5B` | Online / nominal |

## 2. Typography (Unchanged Typefaces)
- **Sans (`--font-sans`)**: `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`
- **Serif (`--font-serif`)**: `'Source Serif 4 Variable', 'Source Serif 4', Georgia, serif` (used for dedication quote & peace horizon caption)
- **Mono (`--font-mono`)**: `'JetBrains Mono', 'Roboto Mono', monospace` (used for eyebrows, coordinates, index codes, metadata, badges)

Scale & Readability Floor:
- Hero H1: `clamp(40px, 5.8vw, 68px)`, line-height `1.04`, tracking `-0.035em`
- Section H2: `clamp(28px, 3.6vw, 40px)`, line-height `1.14`, tracking `-0.025em`
- Body / lede: `15px–16.5px`, line-height `1.65–1.72`
- Small mono metadata floor: `>= 11.5px`–`12px` (never tiny unreadable grey below AA contrast)

## 3. Spacing & Layout Grid
- Max container width: `1180px` (`width: min(1180px, calc(100% - 48px))`)
- Radii: `--radius: 10px`, `--radius-sm: 6px`
- Section padding: generous vertical rhythm (`96px–120px` desktop, `64px–80px` mobile) with **no hard `border-top` divider lines** or alternating solid background bands. Sections flow through overlapping radial/linear tonal washes over `--bg-app`.
- Single connecting motif: a faint fixed cartographic SVG layer (graticule lines, degree ticks, subtle range arcs) shifting slowly with scroll (`transform`/`opacity` only), paired with a thin right-edge (or left-edge) section progress rail tracking `00`–`07`. (Positioned away from the Vercel toolbar edge.)

## 4. Motion System
- Transform and opacity only (compositor-friendly, zero layout thrash).
- Scroll-linked cartographic drift and soft section reveal via `IntersectionObserver` + throttled `requestAnimationFrame` scroll progress.
- Transition easing: `cubic-bezier(0.22, 1, 0.36, 1)`.
- Respects `@media (prefers-reduced-motion: reduce)`: disables ambient sway, marquee, scroll parallax, and fade/translate reveals immediately.

## 5. Section Flow (00–07 — Continuous Descent)
0. **00 Hero (`#platform`)**: Global view intro, posture summary, dashboard preview (`FIG 01`) bleeding softly into Capabilities via bottom gradient fade.
1. **01 Capabilities (`#capabilities`)**: Open hairline list linked to a compact contextual map visual (replaces six equal boxed cards).
2. **02 Theaters (`#theaters`)**: Interactive theater tabs that smoothly pan/zoom a map viewport SVG across `T-01`–`T-04`.
3. **03 Cartographic Standard (`#standard`)**: Large, quiet Survey of India–aligned boundary drawing behind the statement.
4. **04 Dedication (`#dedication`)**: Editorial layout with generous whitespace around the Sam Manekshaw quote and portrait.
5. **05 Team (`#team`)**: Border-light origin narrative crediting only Team Astra Dynamics.
6. **06 FAQ (`#faq`)**: Quiet open accordion using existing `FAQ_DATA`.
7. **07 Closing Scene (`#launch` + footer)**: Unified CTA and footer rising into the atmospheric tree and grass peace horizon.

## 6. Verified Accuracy Ledger
- **Registered map layers**: 11 (`config/layers.json`): 2 `live` (`natural`, `weather`), 1 `ingested` (`hotspots`), 7 `static-sourced` reference layers, 1 `archive` (`iranAttacks`, Oct 2024).
- **Country dossiers**: 25 profiles in `src/data/countryIntel.ts` (not 195).
- **Primary feeds**: USGS, NASA EONET, NOAA/NWS, and OSINT news feeds. (ACLED, FIRMS, and live military transponders are NOT wired.)
- **EW / GNSS interference**: Static curated text notes inside `src/data/hotspots.ts` (12 hotspots), NOT a live EW/GNSS layer. Marked as planned / curated notes.
- **Ticker dispatches**: Hardcoded sample items on the landing page — labeled `SAMPLE`, not `LIVE`.
- **Boundary wording**: `SOI-aligned` (uses `src/data/indiaOfficialBoundary.ts`), not `SOI-verified`.
