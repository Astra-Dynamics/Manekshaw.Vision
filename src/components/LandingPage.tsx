import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Compass,
  Menu,
  Moon,
  Plus,
  Sun,
  X
} from 'lucide-react';
import { ThemeMode } from '../types';
import { FAQ_DATA } from '../config/schema';
import { useDraggableMarquee } from '../hooks/useDraggableMarquee';
import {
  INDIA_SILHOUETTE_PATH,
  INDIA_WORLD_HIGHLIGHT_PATH,
  WORLD_OUTLINE_PATH
} from './landing/cartographicPaths';
import './LandingPage.css';

const UserNav = React.lazy(() => import('./UserNav').then((m) => ({ default: m.UserNav })));

interface LandingPageProps {
  onLaunchDashboard: () => void;
  onNavigateTheatre?: () => void;
  onOpenAuthModal?: () => void;
  onNavigateLogin?: () => void;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
}

type TheaterId = 'indo' | 'mideast' | 'europe' | 'asia';

const SAMPLE_DISPATCHES: Array<{
  category: string;
  tone: 'critical' | 'high' | 'info';
  text: string;
  tag: string;
}> = [
  { category: 'MILITARY', tone: 'critical', text: 'PLA Eastern Theater exercises near Taiwan Strait median line', tag: 'Sample' },
  { category: 'MARITIME', tone: 'info', text: 'Strait of Hormuz commercial shipping under heightened watch', tag: 'Sample' },
  { category: 'SEISMIC', tone: 'high', text: 'USGS M4.5+ seismic feed active across Pacific Ring of Fire', tag: 'Live feed' },
  { category: 'DEFENSE', tone: 'critical', text: 'Northern border sectors mapped with SOI-aligned reference line', tag: 'Reference' },
  { category: 'HAZARDS', tone: 'info', text: 'NASA EONET volcanic and wildfire alerts monitored in browser', tag: 'Live feed' },
  { category: 'ARCHIVE', tone: 'high', text: 'Middle East Oct 2024 strikes preserved as dated historical layer', tag: 'Archive' }
];

const NAV_SECTIONS: Array<{ id: string; code: string; label: string }> = [
  { id: 'platform', code: '00', label: 'Overview' },
  { id: 'capabilities', code: '01', label: 'Capabilities' },
  { id: 'theaters', code: '02', label: 'Theaters' },
  { id: 'standard', code: '03', label: 'Standard' },
  { id: 'dedication', code: '04', label: 'Dedication' },
  { id: 'team', code: '05', label: 'Team' },
  { id: 'faq', code: '06', label: 'FAQ' },
  { id: 'launch', code: '07', label: 'Launch' }
];

const THEATERS: Array<{
  id: TheaterId;
  code: string;
  label: string;
  status: string;
  dotClass: string;
  name: string;
  coords: string;
  zoomLabel: string;
  description: string;
  layers: string[];
  /* Center coordinates on 1000x500 equirectangular projection */
  focusX: number;
  focusY: number;
  scale: number;
  markers: Array<{ x: number; y: number; label: string }>;
}> = [
  {
    id: 'indo',
    code: 'T-01',
    label: 'Indo-Pacific',
    status: 'High alert',
    dotClass: 'status-dot--alert',
    name: 'Indo-Pacific & Northern Borders',
    coords: '34.08° N, 74.79° E',
    zoomLabel: 'SECTOR 68°E–98°E',
    description:
      'Reference surveillance across Jammu & Kashmir (LoC, AGPL), Ladakh (LAC western sector), Arunachal Pradesh, and the Siliguri Corridor — rendered with SOI-aligned unbroken national boundaries.',
    layers: ['Fortified frontlines (static)', 'Military bases (static)', 'Nuclear sites (static)', 'Intel hotspots (ingested)'],
    focusX: 716,
    focusY: 186,
    scale: 2.55,
    markers: [
      { x: 708, y: 155, label: 'J&K / LoC' },
      { x: 718, y: 158, label: 'Ladakh / LAC' },
      { x: 762, y: 174, label: 'Arunachal' },
      { x: 742, y: 196, label: 'Siliguri' }
    ]
  },
  {
    id: 'mideast',
    code: 'T-02',
    label: 'Middle East',
    status: 'Elevated risk',
    dotClass: 'status-dot--elevated',
    name: 'Middle East & Levant Basin',
    coords: '29.31° N, 47.48° E',
    zoomLabel: 'SECTOR 32°E–62°E',
    description:
      'Historical Oct 2024 strike archive, reference base locations, and maritime chokepoint monitoring through the Strait of Hormuz, Bab el-Mandeb, and Suez Canal.',
    layers: ['Strikes archive (Oct 2024)', 'Maritime chokepoints (static)', 'Intel hotspots (ingested)', 'Nuclear sites (static)'],
    focusX: 628,
    focusY: 176,
    scale: 2.65,
    markers: [
      { x: 598, y: 162, label: 'Levant' },
      { x: 656, y: 176, label: 'Hormuz' },
      { x: 620, y: 214, label: 'Bab el-Mandeb' },
      { x: 590, y: 168, label: 'Suez' }
    ]
  },
  {
    id: 'europe',
    code: 'T-03',
    label: 'Eastern Europe',
    status: 'Active warzone',
    dotClass: 'status-dot--conflict',
    name: 'Eastern Europe & Black Sea',
    coords: '48.37° N, 31.16° E',
    zoomLabel: 'SECTOR 16°E–46°E',
    description:
      'Curated reference context for frontline zones, NATO eastern flank bases, sanctions regimes, and airspace identification corridors across Eastern Europe and the Baltic.',
    layers: ['Fortified frontlines (static)', 'Military bases (static)', 'ADIZ reference (static)', 'Sanctions regimes (static)'],
    focusX: 582,
    focusY: 112,
    scale: 2.75,
    markers: [
      { x: 586, y: 116, label: 'Ukraine' },
      { x: 556, y: 98, label: 'Baltic' },
      { x: 594, y: 132, label: 'Black Sea' }
    ]
  },
  {
    id: 'asia',
    code: 'T-04',
    label: 'East Asia',
    status: 'Strategic watch',
    dotClass: 'status-dot--watch',
    name: 'East Asia & Taiwan Strait',
    coords: '23.69° N, 120.96° E',
    zoomLabel: 'SECTOR 108°E–142°E',
    description:
      'Reference Air Defense Identification Zones, Korean DMZ demarcations, regional bases, and major financial centers across East Asia and the First Island Chain.',
    layers: ['ADIZ air defense (static)', 'Fortified frontlines (static)', 'Military bases (static)', 'Financial centers (static)'],
    focusX: 842,
    focusY: 170,
    scale: 2.55,
    markers: [
      { x: 836, y: 184, label: 'Taiwan Strait' },
      { x: 854, y: 144, label: 'Korean DMZ' },
      { x: 882, y: 150, label: 'Japan' }
    ]
  }
];

const CAPABILITIES: Array<{
  num: string;
  tag: string;
  status: string;
  statusTone: 'live' | 'static' | 'planned';
  title: string;
  copy: string;
  points: Array<{ x: number; y: number; label: string }>;
}> = [
  {
    num: '01',
    tag: 'FRONTLINES',
    status: 'Static + Archive',
    statusTone: 'static',
    title: 'Kinetic frontlines & dated archives',
    copy: 'Curated reference border demarcations — LoC, LAC, AGPL, Korean DMZ — plus the Oct 2024 Middle East strikes archive and OSINT hotspot escalation scores.',
    points: [
      { x: 716, y: 155, label: 'LoC / LAC' },
      { x: 586, y: 116, label: 'Donbas' },
      { x: 632, y: 162, label: 'Archive' },
      { x: 854, y: 144, label: 'DMZ' }
    ]
  },
  {
    num: '02',
    tag: 'DETERRENCE',
    status: 'Static reference',
    statusTone: 'static',
    title: 'Strategic garrisons, nuclear sites & ADIZ',
    copy: 'Hand-curated reference locations for major airbases, naval ports, nuclear facilities, and Air Defense Identification Zone polygons across 11 registered map overlays.',
    points: [
      { x: 712, y: 184, label: 'India' },
      { x: 838, y: 176, label: 'E. Asia ADIZ' },
      { x: 530, y: 108, label: 'NATO' },
      { x: 245, y: 142, label: 'CONUS' }
    ]
  },
  {
    num: '03',
    tag: 'SPECTRUM',
    status: 'Planned layer',
    statusTone: 'planned',
    title: 'Electronic warfare & GNSS interference',
    copy: 'Curated EW/GNSS status notes appear inside select intel hotspot dossiers today. A dedicated, live GNSS interference overlay is planned and not yet active.',
    points: [
      { x: 598, y: 162, label: 'E. Med (note)' },
      { x: 556, y: 98, label: 'Baltic (note)' },
      { x: 656, y: 176, label: 'Hormuz (note)' }
    ]
  },
  {
    num: '04',
    tag: 'MARITIME',
    status: 'Static reference',
    statusTone: 'static',
    title: 'Maritime chokepoints & financial hubs',
    copy: 'Reference geography for strategic shipping lanes — Hormuz, Malacca, Bab el-Mandeb, Suez — paired with global financial centers and sanctions summaries.',
    points: [
      { x: 656, y: 176, label: 'Hormuz' },
      { x: 782, y: 244, label: 'Malacca' },
      { x: 620, y: 214, label: 'Bab el-Mandeb' },
      { x: 590, y: 168, label: 'Suez' }
    ]
  },
  {
    num: '05',
    tag: 'DOSSIERS',
    status: '25 profiles',
    statusTone: 'static',
    title: 'Country dossiers & regional posture',
    copy: 'Curated security profiles covering 25 key nations with armed-forces posture, nuclear status, defense context, and alliance ties inside one drawer.',
    points: [
      { x: 716, y: 186, label: 'IN' },
      { x: 790, y: 158, label: 'CN' },
      { x: 640, y: 100, label: 'RU' },
      { x: 235, y: 145, label: 'US' },
      { x: 878, y: 150, label: 'JP' }
    ]
  },
  {
    num: '06',
    tag: 'HAZARDS',
    status: 'Live API',
    statusTone: 'live',
    title: 'Live seismic, volcanic & weather feeds',
    copy: 'Direct browser polling from USGS M4.5+ earthquakes (7d), NASA EONET volcanic and wildfire events, and NOAA / US NWS active severe-weather alerts.',
    points: [
      { x: 896, y: 196, label: 'Ring of Fire' },
      { x: 165, y: 165, label: 'NOAA' },
      { x: 788, y: 266, label: 'EONET' },
      { x: 300, y: 310, label: 'USGS' }
    ]
  }
];

function formatUtcClock(date: Date): string {
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `UTC ${hh}:${mm}:${ss}`;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onLaunchDashboard,
  onNavigateTheatre,
  onOpenAuthModal,
  onNavigateLogin,
  theme,
  onToggleTheme
}) => {
  const [internalTheme, setInternalTheme] = useState<ThemeMode>(() => {
    try {
      return (localStorage.getItem('manvis_theme_mode') as ThemeMode) || 'dark';
    } catch {
      return 'dark';
    }
  });
  const activeTheme = theme ?? internalTheme;
  const handleToggleTheme =
    onToggleTheme ??
    (() => {
      setInternalTheme((prev) => {
        const next = prev === 'dark' ? 'light' : 'dark';
        try {
          localStorage.setItem('manvis_theme_mode', next);
        } catch {
          // ignore storage errors
        }
        return next;
      });
    });

  const [activeTheater, setActiveTheater] = useState<TheaterId>('indo');
  const [activeCapIndex, setActiveCapIndex] = useState<number>(0);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(null);
  const [scrolledPastTop, setScrolledPastTop] = useState(false);
  const [atTop, setAtTop] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [activeSectionId, setActiveSectionId] = useState<string>('platform');
  const [utcClock, setUtcClock] = useState(() => formatUtcClock(new Date()));

  const rootRef = useRef<HTMLDivElement>(null);
  const { trackRef: tickerTrackRef, isDragging: tickerDragging, trackHandlers: tickerHandlers } =
    useDraggableMarquee(90, true);

  useEffect(() => {
    window.scrollTo(0, 0);
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let rafId = 0;

    const updateScrollVars = () => {
      rafId = 0;
      const y = window.scrollY;
      setScrolledPastTop(y > 8);
      setAtTop(y <= 16);

      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const progress = Math.min(1, Math.max(0, y / maxScroll));
      if (rootRef.current) {
        rootRef.current.style.setProperty('--scroll-progress', progress.toFixed(4));
        if (!reducedMotion) {
          rootRef.current.style.setProperty('--carto-shift-y', `${(-progress * 110).toFixed(1)}px`);
          rootRef.current.style.setProperty('--carto-shift-x', `${(progress * 28).toFixed(1)}px`);
        }
      }
    };

    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(updateScrollVars);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    updateScrollVars();

    // Active section tracking for left-edge progress rail
    const sectionObserver = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]?.target?.id) {
          setActiveSectionId(visible[0].target.id);
        }
      },
      { rootMargin: '-28% 0px -48% 0px', threshold: [0.1, 0.25, 0.5] }
    );

    for (const sec of NAV_SECTIONS) {
      const el = document.getElementById(sec.id);
      if (el) sectionObserver.observe(el);
    }

    // Subtle below-the-fold reveal (transform/opacity only)
    const revealEls = Array.from(document.querySelectorAll('.mv-reveal'));
    let revealObserver: IntersectionObserver | null = null;
    if (reducedMotion || !('IntersectionObserver' in window)) {
      revealEls.forEach((el) => el.classList.add('is-visible'));
    } else {
      revealObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              entry.target.classList.add('is-visible');
              revealObserver?.unobserve(entry.target);
            }
          }
        },
        { rootMargin: '0px 0px -4% 0px', threshold: 0.02 }
      );
      revealEls.forEach((el) => revealObserver?.observe(el));
    }

    const clockTimer = window.setInterval(() => {
      setUtcClock(formatUtcClock(new Date()));
    }, 1000);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileNavOpen(false);
    };
    const onResize = () => {
      if (window.innerWidth > 760) setMobileNavOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);

    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
      window.clearInterval(clockTimer);
      if (rafId) window.cancelAnimationFrame(rafId);
      sectionObserver.disconnect();
      revealObserver?.disconnect();
    };
  }, []);

  const prefetchDashboard = () => {
    void import('./TacticalDashboard');
  };

  const currentTheater = THEATERS.find((t) => t.id === activeTheater) ?? THEATERS[0];
  const currentCap = CAPABILITIES[activeCapIndex] ?? CAPABILITIES[0];

  /* Viewport pan/zoom transform keeping the focused theater centered in a 1000x500 SVG */
  const tx = (500 - currentTheater.focusX * currentTheater.scale).toFixed(1);
  const ty = (250 - currentTheater.focusY * currentTheater.scale).toFixed(1);
  const theaterMapTransform = `translate(${tx}px, ${ty}px) scale(${currentTheater.scale})`;

  return (
    <div
      ref={rootRef}
      className={`mv-landing ${activeTheme === 'light' ? 'mv-landing--light' : 'mv-landing--dark'}`}
    >
      <a className="skip-link" href="#platform">Skip to content</a>

      {/* CONTINUOUS CARTOGRAPHIC MOTIF (fixed subtle graticule & arcs behind whole page) */}
      <div className="carto-backdrop" aria-hidden="true">
        <svg
          className="carto-svg"
          viewBox="0 0 1440 1200"
          preserveAspectRatio="xMidYMin slice"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <g className="carto-lines" stroke="currentColor" strokeWidth="1">
            {/* Meridians */}
            <line x1="180" y1="0" x2="180" y2="1200" />
            <line x1="420" y1="0" x2="420" y2="1200" />
            <line x1="720" y1="0" x2="720" y2="1200" strokeDasharray="3 8" />
            <line x1="1020" y1="0" x2="1020" y2="1200" />
            <line x1="1260" y1="0" x2="1260" y2="1200" />
            {/* Parallels */}
            <line x1="0" y1="180" x2="1440" y2="180" />
            <line x1="0" y1="420" x2="1440" y2="420" strokeDasharray="2 10" />
            <line x1="0" y1="680" x2="1440" y2="680" />
            <line x1="0" y1="940" x2="1440" y2="940" />
          </g>
          {/* Subtle range arcs */}
          <g className="carto-arcs" stroke="currentColor" strokeWidth="1">
            <circle cx="960" cy="420" r="240" strokeDasharray="4 10" />
            <circle cx="960" cy="420" r="420" />
            <path d="M180 680 Q 620 260 1260 510" strokeDasharray="3 9" />
            <path d="M310 180 Q 760 540 1220 260" />
          </g>
          {/* Faint coordinate labels */}
          <g className="carto-labels" fill="currentColor" fontFamily="var(--font-mono)" fontSize="11">
            <text x="188" y="172">30°E</text>
            <text x="428" y="172">60°E</text>
            <text x="728" y="172">75°E // 30°N</text>
            <text x="1028" y="172">90°E</text>
            <text x="188" y="672">20°N</text>
            <text x="1028" y="672">105°E</text>
            <text x="428" y="932">08°N</text>
          </g>
        </svg>
      </div>

      {/* THIN LEFT-EDGE PROGRESS RAIL (00–07, hidden on compact viewports) */}
      <aside className="section-rail" aria-label="Section progress">
        <div className="section-rail-track" aria-hidden="true">
          <div className="section-rail-fill" />
        </div>
        <ol className="section-rail-list">
          {NAV_SECTIONS.map((sec) => {
            const isActive = activeSectionId === sec.id;
            return (
              <li key={sec.id}>
                <a
                  href={`#${sec.id}`}
                  className={`section-rail-link${isActive ? ' is-active' : ''}`}
                  aria-current={isActive ? 'location' : undefined}
                  aria-label={`${sec.code} ${sec.label}`}
                >
                  <span className="section-rail-pip" aria-hidden="true" />
                  <span className="section-rail-code">{sec.code}</span>
                </a>
              </li>
            );
          })}
        </ol>
      </aside>

      <header className={`site-header${scrolledPastTop ? ' is-scrolled' : ''}`}>
        <div className="container header-inner">
          <a className="brand" href="#platform" aria-label="Manekshaw.Vision home">
            <Compass className="brand-mark" size={20} strokeWidth={1.75} aria-hidden="true" />
            <span className="brand-word">MANEKSHAW<span className="brand-dot">.</span>VISION</span>
          </a>

          <nav className={`nav${mobileNavOpen ? ' is-open' : ''}`} id="primaryNav" aria-label="Primary">
            <a href="#platform" onClick={() => setMobileNavOpen(false)}>Platform</a>
            <a href="#capabilities" onClick={() => setMobileNavOpen(false)}>Capabilities</a>
            <a href="#theaters" onClick={() => setMobileNavOpen(false)}>Theaters</a>
            {onNavigateTheatre && (
              <a
                href="/forums"
                onClick={(e) => {
                  if (!e.ctrlKey && !e.metaKey && !e.shiftKey && e.button === 0) {
                    e.preventDefault();
                    setMobileNavOpen(false);
                    onNavigateTheatre();
                  }
                }}
              >
                Forums
              </a>
            )}
            <a href="#dedication" onClick={() => setMobileNavOpen(false)}>Dedication</a>
            <a href="#team" onClick={() => setMobileNavOpen(false)}>Team</a>
            <a href="#faq" onClick={() => setMobileNavOpen(false)}>FAQ</a>
          </nav>

          <div className="header-actions">
            <button
              type="button"
              className="theme-btn"
              onClick={handleToggleTheme}
              aria-label={activeTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={activeTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {activeTheme === 'dark' ? <Sun size={15} strokeWidth={1.75} /> : <Moon size={15} strokeWidth={1.75} />}
            </button>
            {(onOpenAuthModal || onNavigateLogin) && (
              <React.Suspense fallback={null}>
                <UserNav onOpenAuthModal={onOpenAuthModal} onNavigateLogin={onNavigateLogin} />
              </React.Suspense>
            )}
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onMouseEnter={prefetchDashboard}
              onFocus={prefetchDashboard}
              onClick={onLaunchDashboard}
            >
              <span>Open dashboard</span>
              <ArrowRight size={14} strokeWidth={1.75} aria-hidden="true" />
            </button>
            <button
              className="nav-toggle"
              type="button"
              aria-expanded={mobileNavOpen}
              aria-controls="primaryNav"
              aria-label={mobileNavOpen ? 'Close menu' : 'Open menu'}
              onClick={() => setMobileNavOpen((v) => !v)}
            >
              {mobileNavOpen ? <X size={16} strokeWidth={1.75} /> : <Menu size={16} strokeWidth={1.75} />}
            </button>
          </div>
        </div>
      </header>

      {/* SAMPLE DISPATCH STRIP (clearly labeled non-live preview strip) */}
      <div
        className={`ticker-strip${atTop ? '' : ' is-hidden'}`}
        role="region"
        aria-label="Example dispatch strip"
        aria-hidden={!atTop}
      >
        <div className="ticker-label">
          <span className="ticker-dot" aria-hidden="true" />
          <span>PREVIEW</span>
        </div>
        <div className="ticker-track-wrap">
          <div
            ref={tickerTrackRef}
            {...tickerHandlers}
            className={tickerDragging ? 'ticker-track is-dragging' : 'ticker-track'}
            style={{
              display: 'flex',
              width: 'max-content',
              willChange: 'transform',
              cursor: tickerDragging ? 'grabbing' : 'grab',
              userSelect: 'none',
              touchAction: 'pan-y',
            }}
          >
            {[...SAMPLE_DISPATCHES, ...SAMPLE_DISPATCHES].map((item, idx) => (
              <span className="ticker-item" key={`${item.category}-${idx}`}>
                <span className={`ticker-cat ticker-cat--${item.tone}`}>{item.category}</span>
                <span className="ticker-headline">{item.text}</span>
                <span className="ticker-meta">{item.tag}</span>
              </span>
            ))}
          </div>
        </div>
      </div>

      <main className="mv-main">
        {/* 00 // HERO */}
        <section className="hero" id="platform">
          <div className="container">
            <div className="hero-layout">
              <div>
                <p className="eyebrow">
                  <span className="eyebrow-code">00 //</span>
                  Open-source geospatial intelligence
                </p>
                <h1 className="hero-title">See the world<br />as it is.</h1>
                <p className="hero-lede">
                  Manekshaw.Vision brings together live seismic and weather feeds,
                  ingested OSINT news, and curated reference layers for frontlines,
                  bases, and maritime chokepoints — in one calm, browser-native view.
                </p>
                <div className="hero-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onMouseEnter={prefetchDashboard}
                    onFocus={prefetchDashboard}
                    onClick={onLaunchDashboard}
                  >
                    <span>Launch dashboard</span>
                    <ArrowRight size={15} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                  <a className="btn btn-ghost" href="#capabilities">Read the architecture</a>
                </div>
                <div className="hero-meta">
                  <span className="status-pill">
                    <span className="status-dot" aria-hidden="true" />
                    2 live feeds · 1 ingested · 8 ref/archive
                  </span>
                  <span className="meta-sep" aria-hidden="true">/</span>
                  <span>{utcClock}</span>
                  <span className="meta-sep" aria-hidden="true">/</span>
                  <span>Zero sign-up</span>
                </div>
              </div>

              <aside className="posture-card" aria-label="Operational posture summary">
                <div className="posture-head">
                  <span className="posture-label">SYSTEM POSTURE</span>
                  <span className="posture-badge">ONLINE</span>
                </div>
                <dl className="posture-list">
                  <div className="posture-row">
                    <dt>Theaters covered</dt>
                    <dd>04 presets</dd>
                  </div>
                  <div className="posture-row">
                    <dt>Country dossiers</dt>
                    <dd>25 profiles</dd>
                  </div>
                  <div className="posture-row">
                    <dt>Registered layers</dt>
                    <dd>11 overlays</dd>
                  </div>
                  <div className="posture-row">
                    <dt>Boundary standard</dt>
                    <dd>SOI-aligned</dd>
                  </div>
                  <div className="posture-row">
                    <dt>Live public APIs</dt>
                    <dd>USGS · NASA · NOAA</dd>
                  </div>
                </dl>
                <div className="posture-foot">
                  <span>Client-side WebGL</span>
                  <span>Open source</span>
                </div>
              </aside>
            </div>

            {/* Dashboard preview bleeding softly into Capabilities */}
            <figure className="viewport-frame">
              <div className="viewport-bar">
                <div className="viewport-bar-left">
                  <span className="viewport-led" aria-hidden="true" />
                  <span>manvis.tech/dashboard</span>
                </div>
                <div className="viewport-bar-right">
                  <span className="viewport-tag">GLOBAL / INDIA</span>
                  <span className="viewport-tag">11 LAYERS</span>
                </div>
              </div>
              <div className="viewport-media">
                <img
                  className="viewport-img"
                  src="/dashboard-preview.jpg"
                  alt="The Manekshaw.Vision tactical dashboard showing India's unbroken SOI-aligned boundary, registered layers panel, dispatch ticker, and Intelligence Desk feed."
                />
                <div className="viewport-bleed" aria-hidden="true" />
              </div>
              <figcaption className="viewport-caption">
                <span>FIG 01 —</span> Tactical dashboard preview with SOI-aligned boundaries, 11 registered overlays (live hazards + static/archive reference), and the Intelligence Desk feed.
              </figcaption>
            </figure>
          </div>
        </section>

        {/* 01 // CAPABILITIES (open list linked to contextual map visual) */}
        <section className="section section-wash-a" id="capabilities">
          <div className="container">
            <div className="section-header-split mv-reveal">
              <div>
                <p className="eyebrow"><span className="eyebrow-code">01 //</span>Capabilities</p>
                <h2 className="section-title">Six capabilities, eleven map layers.</h2>
              </div>
              <p className="section-lede">
                Live hazard feeds and curated defense reference layers share one map
                surface. Hover or select any capability to highlight its theater footprint.
              </p>
            </div>

            <div className="cap-split mv-reveal">
              <div className="cap-list" role="list">
                {CAPABILITIES.map((cap, idx) => {
                  const isActive = activeCapIndex === idx;
                  return (
                    <button
                      key={cap.num}
                      type="button"
                      className={`cap-row${isActive ? ' is-active' : ''}`}
                      onMouseEnter={() => setActiveCapIndex(idx)}
                      onFocus={() => setActiveCapIndex(idx)}
                      onClick={() => setActiveCapIndex(idx)}
                      aria-pressed={isActive}
                    >
                      <div className="cap-row-meta">
                        <span className="cap-num">{cap.num}</span>
                        <span className="cap-tag">{cap.tag}</span>
                        <span className={`cap-status cap-status--${cap.statusTone}`}>
                          {cap.status}
                        </span>
                      </div>
                      <h3 className="cap-title">{cap.title}</h3>
                      <p className="cap-copy">{cap.copy}</p>
                    </button>
                  );
                })}
              </div>

              <div className="cap-map-wrap">
                <div className="cap-map-sticky">
                  <div className="cap-map-head">
                    <span className="cap-map-code">{currentCap.num} // {currentCap.tag}</span>
                    <span className={`cap-status cap-status--${currentCap.statusTone}`}>
                      {currentCap.status}
                    </span>
                  </div>
                  <div className="cap-map-stage">
                    <svg
                      viewBox="80 55 880 340"
                      className="cap-map-svg"
                      role="img"
                      aria-label={`Illustrative footprint for ${currentCap.title}`}
                    >
                      <g className="map-graticule" stroke="currentColor" strokeWidth="0.6">
                        <line x1="80" y1="150" x2="960" y2="150" />
                        <line x1="80" y1="250" x2="960" y2="250" />
                        <line x1="80" y1="350" x2="960" y2="350" />
                        <line x1="250" y1="55" x2="250" y2="395" />
                        <line x1="500" y1="55" x2="500" y2="395" />
                        <line x1="750" y1="55" x2="750" y2="395" />
                      </g>
                      <path d={WORLD_OUTLINE_PATH} className="map-land" />
                      <path d={INDIA_WORLD_HIGHLIGHT_PATH} className="map-india-accent" />
                      {currentCap.points.map((pt, i) => (
                        <g key={`${currentCap.num}-${pt.label}`} className="map-marker">
                          <circle
                            cx={pt.x}
                            cy={pt.y}
                            r="11"
                            className={`map-marker-ring map-marker-ring--${currentCap.statusTone}`}
                            style={{ animationDelay: `${i * 0.25}s` }}
                          />
                          <circle
                            cx={pt.x}
                            cy={pt.y}
                            r="3.8"
                            className={`map-marker-dot map-marker-dot--${currentCap.statusTone}`}
                          />
                          <text
                            x={pt.x + 8}
                            y={pt.y + 4}
                            className="map-marker-label"
                          >
                            {pt.label}
                          </text>
                        </g>
                      ))}
                    </svg>
                  </div>
                  <p className="cap-map-note">
                    Illustrative positions showing how {currentCap.title.toLowerCase()} maps onto the global viewport.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 02 // THEATERS (tabs pan/zoom a map viewport) */}
        <section className="section section-wash-b" id="theaters">
          <div className="container">
            <div className="section-header-split mv-reveal">
              <div>
                <p className="eyebrow"><span className="eyebrow-code">02 //</span>Operational theaters</p>
                <h2 className="section-title">Read a region in one viewport.</h2>
              </div>
              <p className="section-lede">
                Select a theater preset to reposition the viewport and inspect which layers apply — static reference and live feeds clearly labeled.
              </p>
            </div>

            <div className="theater-shell mv-reveal">
              <div className="theater-tabs" role="tablist" aria-label="Operational theaters">
                {THEATERS.map((theater) => (
                  <button
                    key={theater.id}
                    type="button"
                    role="tab"
                    id={`tab-${theater.id}`}
                    aria-selected={activeTheater === theater.id}
                    aria-controls={`panel-${theater.id}`}
                    className="theater-tab"
                    onClick={() => setActiveTheater(theater.id)}
                  >
                    <span className="tab-code">{theater.code}</span>
                    <span className="tab-label">{theater.label}</span>
                  </button>
                ))}
              </div>

              <div
                className="theater-panel"
                id={`panel-${currentTheater.id}`}
                role="tabpanel"
                aria-labelledby={`tab-${currentTheater.id}`}
              >
                <div className="theater-viewport" aria-label={`Map viewport focused on ${currentTheater.name}`}>
                  <div className="theater-viewport-hud">
                    <span>{currentTheater.zoomLabel}</span>
                    <span>{currentTheater.coords}</span>
                  </div>
                  <svg viewBox="0 0 1000 500" className="theater-map-svg">
                    <g
                      className="theater-map-camera"
                      style={{ transform: theaterMapTransform }}
                    >
                      <g className="map-graticule" stroke="currentColor" strokeWidth="0.4">
                        <line x1="0" y1="125" x2="1000" y2="125" />
                        <line x1="0" y1="250" x2="1000" y2="250" />
                        <line x1="0" y1="375" x2="1000" y2="375" />
                        <line x1="250" y1="0" x2="250" y2="500" />
                        <line x1="500" y1="0" x2="500" y2="500" />
                        <line x1="750" y1="0" x2="750" y2="500" />
                      </g>
                      <path d={WORLD_OUTLINE_PATH} className="map-land" />
                      <path d={INDIA_WORLD_HIGHLIGHT_PATH} className="map-india-accent" />
                      {currentTheater.markers.map((m) => (
                        <g key={m.label}>
                          <circle cx={m.x} cy={m.y} r="3.2" className="theater-marker-dot" />
                          <circle cx={m.x} cy={m.y} r="7.5" className="theater-marker-ring" />
                          <text
                            x={m.x + 5.5}
                            y={m.y + 2}
                            className="theater-marker-label"
                          >
                            {m.label}
                          </text>
                        </g>
                      ))}
                    </g>
                    {/* Centered subtle reticle */}
                    <g className="theater-reticle" stroke="currentColor" strokeWidth="0.8" fill="none">
                      <line x1="484" y1="250" x2="494" y2="250" />
                      <line x1="506" y1="250" x2="516" y2="250" />
                      <line x1="500" y1="234" x2="500" y2="244" />
                      <line x1="500" y1="256" x2="500" y2="266" />
                    </g>
                  </svg>
                </div>

                <div className="theater-info">
                  <p className="theater-status">
                    <span className={`status-dot ${currentTheater.dotClass}`} aria-hidden="true" />
                    {currentTheater.status}
                  </p>
                  <h3 className="theater-name">{currentTheater.name}</h3>
                  <p className="theater-coords">{currentTheater.coords}</p>
                  <p className="theater-desc">{currentTheater.description}</p>
                  <ul className="chip-list" aria-label="Relevant layers">
                    {currentTheater.layers.map((layer) => (
                      <li className="chip" key={layer}>{layer}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 03 // CARTOGRAPHIC STANDARD (large quiet boundary drawing behind statement) */}
        <section className="standard section-wash-c" id="standard" aria-labelledby="standard-title">
          <div className="standard-boundary-bg" aria-hidden="true">
            <svg viewBox="0 0 360 390" className="standard-boundary-svg" fill="none">
              <path
                d={INDIA_SILHOUETTE_PATH}
                className="standard-boundary-path"
              />
            </svg>
          </div>
          <div className="container standard-grid mv-reveal">
            <div>
              <p className="eyebrow"><span className="eyebrow-code">03 //</span>Cartographic standard</p>
              <h2 className="standard-title" id="standard-title">
                The map does not redraw India to suit a visitor's location.
              </h2>
            </div>
            <div className="standard-body">
              <p>
                Commercial mapping engines often dash Jammu &amp; Kashmir and Arunachal
                Pradesh depending on where you connect from. Manekshaw.Vision renders
                unbroken national boundaries aligned with Survey of India reference geometry.
              </p>
              <p className="standard-badge">
                <Check size={14} strokeWidth={2} aria-hidden="true" />
                SOI-aligned · unbroken boundaries
              </p>
            </div>
          </div>
        </section>

        {/* 04 // DEDICATION (editorial layout with generous space around quote) */}
        <section className="section section-dedication" id="dedication">
          <div className="container">
            <div className="dedication-editorial mv-reveal">
              <div className="dedication-lead">
                <p className="eyebrow"><span className="eyebrow-code">04 //</span>A noble dedication</p>
                <h2 className="section-title">In honor of Sam Manekshaw.</h2>
              </div>

              <blockquote className="quote">
                <p>
                  “Professional knowledge and professional competence are the main attributes of leadership. Unless you know, and the men you command know that you know your job, you will never be a leader.”
                </p>
                <cite>— Field Marshal Sam Manekshaw, MC · 1914–2008</cite>
              </blockquote>

              <div className="dedication-grid">
                <figure className="portrait">
                  <div className="portrait-frame">
                    <img
                      src="/logo.webp"
                      width="317"
                      height="391"
                      alt="Portrait of Field Marshal Sam Manekshaw."
                      loading="lazy"
                    />
                  </div>
                  <figcaption className="portrait-caption">
                    Field Marshal Sam Manekshaw, MC
                    <span>1914 — 2008</span>
                  </figcaption>
                </figure>

                <div className="dedication-text">
                  <p>
                    Known as <strong>“Sam Bahadur”</strong> — Sam the Brave — he served
                    four decades and five wars. As Chief of the Army Staff in 1971, his
                    planning and combined-arms doctrine led to the unconditional surrender
                    of Pakistani forces in thirteen days, and to the birth of Bangladesh.
                  </p>
                  <p>
                    Manekshaw.Vision is built in his ethos: prepared before acting,
                    calm under pressure, and free of spectacle.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 05 // TEAM (fewer borders) */}
        <section className="section section-wash-a" id="team">
          <div className="container">
            <div className="section-header-split mv-reveal">
              <div>
                <p className="eyebrow"><span className="eyebrow-code">05 //</span>Engineering origins</p>
                <h2 className="section-title">Built by Team Astra Dynamics.</h2>
              </div>
              <p className="section-lede">
                Four students, one open repository. Read every line if you like.
              </p>
            </div>

            <div className="team-grid mv-reveal">
              <div className="team-identity">
                <div className="team-logo">
                  <img src="/adyn-logo.webp" width="203" height="304" alt="Team Astra Dynamics mark." loading="lazy" />
                </div>
                <p className="team-name">Astra Dynamics <span>ADYN</span></p>
                <p className="team-role">Student engineering collective</p>
              </div>

              <div className="team-copy">
                <p>
                  Manekshaw.Vision started as a school AI project. We wanted to see how much one small team could do with public news feeds, live hazard APIs, and a map: bring the reporting into one place so you don't need ten tabs to follow what's happening.
                </p>
                <p>
                  It is named after Field Marshal Sam Manekshaw, India's first Field Marshal.
                </p>

                <dl className="spec">
                  <div className="spec-row"><dt>Team</dt><dd>Team Astra Dynamics</dd></div>
                  <div className="spec-row"><dt>Started as</dt><dd>A Class XII school AI project</dd></div>
                  <div className="spec-row"><dt>Built with</dt><dd>React, Vite, TypeScript, MapLibre</dd></div>
                  <div className="spec-row"><dt>Source</dt><dd>Open on GitHub</dd></div>
                </dl>

                <a
                  className="text-link"
                  href="https://github.com/Astra-Dynamics/Manekshaw.Vision"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <span>View the source on GitHub</span>
                  <ArrowUpRight size={14} strokeWidth={1.75} aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* 06 // FAQ */}
        <section className="section" id="faq">
          <div className="container faq-grid mv-reveal">
            <div className="faq-head">
              <p className="eyebrow"><span className="eyebrow-code">06 //</span>Questions</p>
              <h2 className="section-title">Understanding the platform.</h2>
              <p className="section-lede">Cartographic alignment, feed cadence, and how the system is built.</p>
            </div>

            <div className="faq-list">
              {FAQ_DATA.map((item, idx) => {
                const isOpen = openFaqIndex === idx;
                return (
                  <div className="faq-item" key={item.question}>
                    <h3>
                      <button
                        className="faq-question"
                        type="button"
                        aria-expanded={isOpen}
                        aria-controls={`faq-${idx + 1}`}
                        onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                      >
                        <span>{item.question}</span>
                        <Plus size={16} strokeWidth={1.75} className="faq-icon" aria-hidden="true" />
                      </button>
                    </h3>
                    {isOpen && (
                      <div className="faq-answer" id={`faq-${idx + 1}`}>
                        <p>{item.answer}</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 07 // CLOSING SCENE (CTA + Footer unified over the tree and horizon) */}
        <section className="closing-scene" id="launch">
          <div className="closing-glow" aria-hidden="true" />
          <div className="container closing-cta">
            <div className="closing-cta-copy">
              <p className="eyebrow"><span className="eyebrow-code">07 //</span>Deployment</p>
              <h2 className="cta-title">Enter the command center.</h2>
              <p className="cta-lede">Free and browser-native. No account required to inspect the map.</p>
            </div>
            <button type="button" className="btn btn-primary" onClick={onLaunchDashboard}>
              <span>Open the dashboard</span>
              <ArrowRight size={15} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>

          <footer className="site-footer">
            <div className="container">
              <div className="footer-top">
                <div className="footer-brand">
                  <span className="brand-word">MANEKSHAW<span className="brand-dot">.</span>VISION</span>
                  <p>Open-source situational awareness.<br />Built by Team Astra Dynamics, India.</p>
                </div>
                <nav className="footer-nav" aria-label="Footer">
                  <a href="#platform">Platform</a>
                  <a href="#capabilities">Capabilities</a>
                  <a href="#theaters">Theaters</a>
                  <a href="#dedication">Dedication</a>
                  <a href="#faq">FAQ</a>
                  <a href="/about">About</a>
                  <a href="/status">Status</a>
                  <a href="/privacy">Privacy</a>
                  <a href="/terms">Terms</a>
                  <a href="https://github.com/Astra-Dynamics/Manekshaw.Vision" target="_blank" rel="noopener noreferrer">GitHub</a>
                </nav>
              </div>

              <p className="footer-disclaimer">
                Manekshaw.Vision aggregates open-source information from public sources alongside
                curated static and historical reference datasets. It is not operational intelligence
                and must not be used for operational decisions. Data may be delayed, incomplete, or
                inaccurate. Indian boundary demarcations are aligned with Survey of India (SOI)
                reference geometry. Not affiliated with any government, armed forces, or defense agency.
              </p>

              <div className="footer-bottom">
                <span>© 2026 Manekshaw.Vision · Team Astra Dynamics</span>
                <span>Built for clarity, grounded in peace</span>
              </div>
            </div>

            {/* PEACE HORIZON: Atmospheric Tree & Flowing Grass */}
            <div className="peace-horizon" aria-hidden="true">
              <p className="peace-caption">We watch the horizon so the quiet may endure.</p>
              <svg
                className="peace-svg"
                viewBox="0 0 1200 130"
                preserveAspectRatio="xMidYMax slice"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M0 112 Q 300 98, 600 107 T 1200 110 L 1200 130 L 0 130 Z"
                  fill="currentColor"
                  style={{ color: 'var(--bg-panel)' }}
                />
                <path
                  d="M0 112 Q 300 98, 600 107 T 1200 110"
                  stroke="currentColor"
                  strokeWidth="1"
                  style={{ color: 'var(--border-subtle)' }}
                />

                {/* Calm Tree Silhouette */}
                <g transform="translate(566, 16)">
                  <path
                    d="M34 94 C34 76, 33 64, 34 48 M34 64 C27 56, 21 50, 17 43 M34 58 C41 50, 47 45, 52 38 M34 48 C31 40, 28 34, 27 27"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    style={{ color: 'var(--text-tertiary)' }}
                  />
                  <g className="tree-canopy">
                    <ellipse cx="34" cy="29" rx="22" ry="15" fill="currentColor" opacity="0.18" style={{ color: 'var(--sev-ok)' }} />
                    <ellipse cx="22" cy="36" rx="14" ry="11" fill="currentColor" opacity="0.14" style={{ color: 'var(--accent)' }} />
                    <ellipse cx="47" cy="35" rx="14" ry="10" fill="currentColor" opacity="0.15" style={{ color: 'var(--sev-ok)' }} />
                    <circle cx="34" cy="26" r="11" fill="currentColor" opacity="0.12" style={{ color: 'var(--text-secondary)' }} />
                  </g>
                </g>

                <g className="grass-wave-a" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" style={{ color: 'var(--text-tertiary)', opacity: 0.48 }}>
                  <path d="M90 112 Q 94 98, 99 90" />
                  <path d="M104 112 Q 107 101, 111 94" />
                  <path d="M210 107 Q 214 95, 219 86" />
                  <path d="M222 107 Q 225 97, 228 90" />
                  <path d="M350 104 Q 354 92, 358 84" />
                  <path d="M470 107 Q 474 96, 478 89" />
                  <path d="M532 108 Q 535 96, 540 88" />
                  <path d="M668 108 Q 672 96, 676 89" />
                  <path d="M760 106 Q 765 94, 770 86" />
                  <path d="M890 108 Q 894 96, 899 88" />
                  <path d="M1030 110 Q 1034 98, 1038 90" />
                  <path d="M1115 110 Q 1119 99, 1124 92" />
                </g>

                <g className="grass-wave-b" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" style={{ color: 'var(--sev-ok)', opacity: 0.36 }}>
                  <path d="M145 110 Q 148 98, 152 91" />
                  <path d="M275 105 Q 279 94, 283 87" />
                  <path d="M415 105 Q 418 94, 422 86" />
                  <path d="M582 109 Q 585 99, 588 92" />
                  <path d="M622 109 Q 626 98, 630 91" />
                  <path d="M715 107 Q 719 96, 723 88" />
                  <path d="M830 107 Q 834 96, 838 89" />
                  <path d="M960 109 Q 964 97, 968 90" />
                  <path d="M1070 110 Q 1074 99, 1078 92" />
                </g>
              </svg>
            </div>
          </footer>
        </section>
      </main>
    </div>
  );
};
