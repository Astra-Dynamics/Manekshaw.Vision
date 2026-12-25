# Theme Parity Audit (`Redesign-v2`, Phase 1)

## Rule
Dark and light themes share the **exact same DOM structure, features, layout, density, typography, spacing, and map rendering rules**. Only the CSS design tokens (colours, shadows, overlays, focus ring), the map basemap style URL, the theme-toggle icon, and `color-scheme` may differ between themes.

No component may use `isLight` or `theme === 'light'` to:
- swap fonts (no `font-serif` / `Source Serif 4` vs `font-sans` / `font-mono` switching),
- add, remove, or reorder JSX elements,
- change card geometry, padding, border radius, or row heights,
- change map clustering, marker visibility, popup layout, or layer z-order.

This invariant is guarded by `src/lib/__tests__/themeParity.test.ts` (WCAG contrast test, JSX structural divergence source scan, and accessible-tree parity render tests).

## Audit Table

| Component / File | What Differed Between Dark & Light | Decision |
| --- | --- | --- |
| `src/styles/index.css` | Light used terracotta (`#C6613F`) / warm-editorial overrides, 8px scrollbars vs 4px, rounded 12px feed cards with margins vs flat bordered rows, `bracket-*` hidden in light, different popup/control radii and paddings, serif helper classes. | **Unified** — single token system under `:root[data-theme="dark"]` and `:root[data-theme="light"]`, matching dark's structure/density/radii/scrollbars; only palette, shadows, overlay, and `color-scheme` differ. |
| `src/components/TacticalDashboard.tsx` | Only toggled `body.light-theme` class without `data-theme` attribute on `document.documentElement`. | **Unified** — sets `data-theme="dark\|light"` on `<html>` alongside `light-theme`/`dark-theme` body class; layout identical. |
| `src/components/MapComponent.tsx` | Light mode clustered `natural` (earthquakes & volcanoes) into numbered bubbles (`natural-clusters`, `natural-cluster-count`, `natural-unclustered`) while dark drew separate glowing markers. Light popups used `Source Serif 4` and different HTML layout. Map button active states used hardcoded terracotta/sky/orange. | **Unified** — both themes render the exact same **unclustered** `points-core` markers (consistent with dark reference, keeping individual events visible and directly clickable; popups use `font-sans` + `font-mono` and identical HTML structure). Only basemap style URL and paint/marker colours differ. |
| `src/components/LayerDock.tsx` | Light used `font-serif` header (`13px`), `12px` radius, `8px 12px` padding, `rounded-lg` search box, `font-sans` helper/footer rows, and different borders/backgrounds. | **Unified** — dark's compact layout, density, `font-sans`/`font-mono` pairing, padding, radius, and header structure used in both themes via CSS tokens. |
| `src/components/RightIntelligencePanel.tsx` | Light used `font-serif` for panel title, feed headlines, hotspot titles, and dossier titles; rounded `12px` feed cards with `mb-3` and **no severity left accent bar**; different header icon/button colors, different section dividers, and `bg-[var(--bg-panel)]` bento grid wrapper. | **Unified** — flat dispatch rows with severity left accent bar, `font-sans` headlines, `font-mono` micro-labels/counts, and identical spacing/radius across both themes. |
| `src/components/Header.tsx` | Light used `font-serif` wordmark and different control button classes/borders/spacing. | **Colour only** (after unifying `font-sans`/`font-mono` and control geometry via tokens). |
| `src/components/AskManVis.tsx` | Theme ternaries on header, messages, input bar, launcher, and context pill. | **Unified** — same structure, radius, typography; colours via tokens. |
| `src/components/LiveStreamCard.tsx` | Theme ternaries for card chrome, live indicator, and text colours. | **Colour only** — unified via tokens. |
| `src/components/CountryBriefModal.tsx` | Light used `font-serif` country title and `12px` radius vs `4px`, plus hidden corner brackets in light. | **Unified** — same `font-sans` title, radius, padding, and bracket elements (token-coloured). |
| `src/components/UserNav.tsx` | Light used `font-serif` display name and `12px` popover radius vs `rounded-xl`. | **Unified** — same typography, padding, and radius via tokens. |
| `src/components/IntelWorkspaceDrawer.tsx` | Theme ternaries for drawer chrome and borders. | **Colour only** — unified via tokens. |
| `src/components/PersistentPlayerHost.tsx` | Theme ternaries for mini-player surface/border/text. | **Colour only** — unified via tokens. |
| `src/components/CommandPalette.tsx` | Theme ternaries for modal chrome and typography. | **Unified** — same typography, radius, and padding via tokens. |
| `src/components/NowPlayingMiniBar.tsx` | Theme ternaries for mini-bar surface/border/text. | **Colour only** — unified via tokens. |
| `src/components/ChokepointImpactCard.tsx` | Token-based already; minor `isLight` class check. | **Colour only**. |
| `src/components/GlobeAnalysisPanel.tsx` | Token-based already; minor `isLight` class check. | **Colour only**. |
| `src/components/WorkspaceTabBar.tsx` | Single `isLight` check for tab styling. | **Colour only**. |
| `src/pages/StatusDiag.tsx` | Single `isLight` check for surface/border styling. | **Colour only**. |
| `src/utils/categoryColors.ts` | Returns light/dark hex colors per layer and severity. | **Colour only** — keeps semantic layer colours legible on both `#F5F2EC` and `#0A0E14`. |
