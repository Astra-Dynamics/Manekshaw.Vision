import React, { useState, useEffect } from 'react';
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

const LIVE_TICKERS: Array<{ category: string; tone: 'critical' | 'high' | 'info'; text: string; age: string }> = [
  { category: 'MILITARY', tone: 'critical', text: 'PLA Eastern Theater exercises detected near Taiwan Strait median line', age: '14m ago' },
  { category: 'CYBER', tone: 'info', text: 'Red Sea subsea telecommunication cable consortium reports stable telemetry', age: '28m ago' },
  { category: 'SEISMIC', tone: 'high', text: 'USGS detects M5.4 seismic anomaly along Pacific Ring of Fire', age: '42m ago' },
  { category: 'DEFENSE', tone: 'critical', text: 'Indian Army surveillance deployed along LAC northern sectors', age: '1h ago' },
  { category: 'MARITIME', tone: 'info', text: 'Strait of Hormuz commercial maritime convoy operating under heightened naval watch', age: '1h ago' },
  { category: 'RADAR', tone: 'high', text: 'Active GNSS spoofing detected over Eastern Mediterranean airspace', age: '2h ago' }
];

const THEATERS: Array<{
  id: TheaterId;
  code: string;
  label: string;
  status: string;
  dotClass: string;
  name: string;
  coords: string;
  description: string;
  layers: string[];
}> = [
  {
    id: 'indo',
    code: 'T-01',
    label: 'Indo-Pacific',
    status: 'High alert',
    dotClass: 'status-dot--alert',
    name: 'Indo-Pacific & Northern Borders',
    coords: '34.08° N, 74.79° E',
    description:
      'Continuous surveillance across Jammu & Kashmir (LoC, AGPL), Ladakh (LAC western sector), Arunachal Pradesh, and the Siliguri Corridor — with unbroken Survey of India border adherence.',
    layers: ['Fortified frontlines', 'Military bases', 'Nuclear sites', 'Strategic deployments']
  },
  {
    id: 'mideast',
    code: 'T-02',
    label: 'Middle East',
    status: 'Elevated risk',
    dotClass: 'status-dot--elevated',
    name: 'Middle East & Levant Basin',
    coords: '29.31° N, 47.48° E',
    description:
      'Ballistic missile trajectory reporting, counter-battery operations, naval carrier task groups in the Arabian Sea, and transit monitoring through the Strait of Hormuz and Bab el-Mandeb.',
    layers: ['Missile reporting', 'Maritime chokepoints', 'Intel hotspots', 'Frontlines']
  },
  {
    id: 'europe',
    code: 'T-03',
    label: 'Eastern Europe',
    status: 'Active warzone',
    dotClass: 'status-dot--conflict',
    name: 'Eastern Europe & Black Sea',
    coords: '48.37° N, 31.16° E',
    description:
      'Dynamic frontline polygons, mechanized operations across the Donbas, electronic-warfare jamming corridors over the Baltic, and NATO air-policing alerts.',
    layers: ['Frontlines & wars', 'Electronic warfare', 'Grid disruption', 'Sanctions regimes']
  },
  {
    id: 'asia',
    code: 'T-04',
    label: 'East Asia',
    status: 'Strategic watch',
    dotClass: 'status-dot--watch',
    name: 'East Asia & Taiwan Strait',
    coords: '23.69° N, 120.96° E',
    description:
      "Air Defense Identification Zone monitoring, First Island Chain naval deployments, and vulnerability tracking across the region's semiconductor centers.",
    layers: ['ADIZ air defense', 'Naval task forces', 'Economic centers', 'Subsea cables']
  }
];

const CAPABILITIES = [
  {
    num: '01',
    tag: 'FRONTLINES',
    title: 'Kinetic frontlines & active conflicts',
    copy: 'Maps active combat zones, fortified border demarcations — LoC, LAC, AGPL, DMZ — and reported strike coordinates across global flashpoints.'
  },
  {
    num: '02',
    tag: 'DETERRENCE',
    title: 'Strategic garrisons & nuclear posture',
    copy: 'Tracks major airbases, naval ports, known nuclear facilities, and sovereign Air Defense Identification Zones.'
  },
  {
    num: '03',
    tag: 'SPECTRUM',
    title: 'Electronic warfare & GNSS interference',
    copy: 'Visualizes reported GPS and GLONASS interference zones, spoofing corridors, and airspace advisories across contested regions.'
  },
  {
    num: '04',
    tag: 'MARITIME',
    title: 'Maritime chokepoints & infrastructure',
    copy: 'Monitors strategic shipping lanes — Hormuz, Malacca, Bab el-Mandeb, Suez — subsea cable routes, and major connectivity disruptions.'
  },
  {
    num: '05',
    tag: 'DOSSIERS',
    title: 'Country dossiers & instability scoring',
    copy: 'National security profiles with a Country Instability Index, armed-forces posture, nuclear status, defense spending, and alliance ties.'
  },
  {
    num: '06',
    tag: 'HAZARDS',
    title: 'Live hazard & seismic feeds',
    copy: 'Direct telemetry from USGS seismic sensors, NASA EONET volcanic and wildfire detection, and NOAA severe-weather watches.'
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
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(null);
  const [scrolledPastTop, setScrolledPastTop] = useState(false);
  const [atTop, setAtTop] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [utcClock, setUtcClock] = useState(() => formatUtcClock(new Date()));
  const { trackRef: tickerTrackRef, isDragging: tickerDragging, trackHandlers: tickerHandlers } =
    useDraggableMarquee(90, true);

  useEffect(() => {
    window.scrollTo(0, 0);
    const onScroll = () => {
      const y = window.scrollY;
      setScrolledPastTop(y > 8);
      setAtTop(y <= 16);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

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
    };
  }, []);

  const prefetchDashboard = () => {
    void import('./TacticalDashboard');
  };

  const currentTheater = THEATERS.find((t) => t.id === activeTheater) ?? THEATERS[0];

  return (
    <div className={`mv-landing ${activeTheme === 'light' ? 'mv-landing--light' : 'mv-landing--dark'}`}>
      <a className="skip-link" href="#platform">Skip to content</a>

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

      {/* MOVING UPDATES TICKER (Matches Dashboard AlertTicker) */}
      <div
        className={`ticker-strip${atTop ? '' : ' is-hidden'}`}
        role="region"
        aria-label="Live telemetry dispatches"
        aria-hidden={!atTop}
      >
        <div className="ticker-label">
          <span className="ticker-dot animate-pulse" aria-hidden="true" />
          <span>DISPATCH</span>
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
            {[...LIVE_TICKERS, ...LIVE_TICKERS].map((item, idx) => (
              <span className="ticker-item" key={`${item.category}-${idx}`}>
                <span className={`ticker-cat ticker-cat--${item.tone}`}>{item.category}</span>
                <span className="ticker-headline">{item.text}</span>
                <span className="ticker-meta">{item.age} ›</span>
              </span>
            ))}
          </div>
        </div>
      </div>

      <main>
        {/* HERO */}
        <section className="hero" id="platform">
          <div className="hero-grid-bg" aria-hidden="true" />
          <div className="container">
            <div className="hero-layout">
              <div>
                <p className="eyebrow">
                  <span className="eyebrow-code">00 //</span>
                  Open-source geospatial intelligence
                </p>
                <h1 className="hero-title">See the world<br />as it is.</h1>
                <p className="hero-lede">
                  Manekshaw.Vision maps active frontlines, military installations,
                  air-defense zones, and maritime chokepoints from verified open
                  sources — in one calm, browser-native view.
                </p>
                <div className="hero-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onMouseEnter={prefetchDashboard}
                    onFocus={prefetchDashboard}
                    onClick={onLaunchDashboard}
                  >
                    <span>Launch live dashboard</span>
                    <ArrowRight size={15} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                  <a className="btn btn-ghost" href="#capabilities">Read the architecture</a>
                </div>
                <div className="hero-meta">
                  <span className="status-pill">
                    <span className="status-dot" aria-hidden="true" />
                    Telemetry online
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
                  <span className="posture-badge">LIVE</span>
                </div>
                <dl className="posture-list">
                  <div className="posture-row">
                    <dt>Theaters watched</dt>
                    <dd>04 active</dd>
                  </div>
                  <div className="posture-row">
                    <dt>Country dossiers</dt>
                    <dd>195 profiles</dd>
                  </div>
                  <div className="posture-row">
                    <dt>Tactical layers</dt>
                    <dd>11 overlays</dd>
                  </div>
                  <div className="posture-row">
                    <dt>Boundary standard</dt>
                    <dd>SOI statutory</dd>
                  </div>
                  <div className="posture-row">
                    <dt>Primary feeds</dt>
                    <dd>USGS · NASA · ACLED · FIRMS</dd>
                  </div>
                </dl>
                <div className="posture-foot">
                  <span>Client-side WebGL</span>
                  <span>No tracking</span>
                </div>
              </aside>
            </div>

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
                  alt="The Manekshaw.Vision live tactical dashboard showing India's unbroken Survey of India boundary, tactical layers panel, live alert ticker, and the Intelligence Desk feed."
                />
              </div>
              <figcaption className="viewport-caption">
                <span>FIG 01 —</span> Live tactical dashboard with Survey of India boundaries, tactical layers, maritime chokepoints, and intelligence feeds.
              </figcaption>
            </figure>
          </div>
        </section>

        {/* CAPABILITIES */}
        <section className="section" id="capabilities">
          <div className="container">
            <div className="section-header-split">
              <div>
                <p className="eyebrow"><span className="eyebrow-code">01 //</span>Capabilities</p>
                <h2 className="section-title">Six layers, one reading surface.</h2>
              </div>
              <p className="section-lede">
                Static defense infrastructure and live hazard telemetry, composed onto
                a single map so the operational picture holds together without noise.
              </p>
            </div>

            <div className="cap-grid">
              {CAPABILITIES.map((cap) => (
                <article className="cap-card" key={cap.num}>
                  <div className="cap-top">
                    <span className="cap-num">{cap.num}</span>
                    <span className="cap-tag">{cap.tag}</span>
                  </div>
                  <h3 className="cap-title">{cap.title}</h3>
                  <p className="cap-copy">{cap.copy}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* THEATERS */}
        <section className="section section-surface" id="theaters">
          <div className="container">
            <div className="section-header-split">
              <div>
                <p className="eyebrow"><span className="eyebrow-code">02 //</span>Operational theaters</p>
                <h2 className="section-title">Read a region in one panel.</h2>
              </div>
              <p className="section-lede">
                Pre-configured viewports for the theaters that matter, with active layers surfaced cleanly.
              </p>
            </div>

            <div className="theater-shell">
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
                <div>
                  <p className="theater-status">
                    <span className={`status-dot ${currentTheater.dotClass}`} aria-hidden="true" />
                    {currentTheater.status}
                  </p>
                  <h3 className="theater-name">{currentTheater.name}</h3>
                  <p className="theater-coords">{currentTheater.coords}</p>
                </div>
                <div className="theater-body">
                  <p>{currentTheater.description}</p>
                  <ul className="chip-list" aria-label="Active layers">
                    {currentTheater.layers.map((layer) => (
                      <li className="chip" key={layer}>{layer}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SOI STANDARD */}
        <section className="standard" aria-labelledby="standard-title">
          <div className="container standard-grid">
            <div>
              <p className="eyebrow"><span className="eyebrow-code">03 //</span>Cartographic standard</p>
              <h2 className="standard-title" id="standard-title">
                The map does not redraw India to suit a visitor's location.
              </h2>
            </div>
            <div className="standard-body">
              <p>
                Commercial mapping engines still dash Jammu &amp; Kashmir and Arunachal
                Pradesh depending on where you connect from. Manekshaw.Vision renders
                unbroken national boundaries, compliant with the statutory cartographic
                standards of the Survey of India.
              </p>
              <p className="standard-badge">
                <Check size={14} strokeWidth={2} aria-hidden="true" />
                SOI-verified · unbroken boundaries
              </p>
            </div>
          </div>
        </section>

        {/* DEDICATION */}
        <section className="section" id="dedication">
          <div className="container">
            <div className="section-header-split">
              <div>
                <p className="eyebrow"><span className="eyebrow-code">04 //</span>A noble dedication</p>
                <h2 className="section-title">In honor of Sam Manekshaw.</h2>
              </div>
              <p className="section-lede">
                Prepared before acting, decisive when it counts, and watching over the horizon without theatrics.
              </p>
            </div>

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

              <div>
                <blockquote className="quote">
                  <p>
                    “Professional knowledge and professional competence are the main attributes of leadership. Unless you know, and the men you command know that you know your job, you will never be a leader.”
                  </p>
                  <cite>— Field Marshal Sam Manekshaw</cite>
                </blockquote>
                <div className="dedication-text">
                  <p>
                    Known as <strong>“Sam Bahadur”</strong> — Sam the Brave — he served
                    four decades and five wars. As Chief of the Army Staff in 1971, his
                    planning and combined-arms doctrine led to the unconditional surrender
                    of Pakistani forces in thirteen days, and to the birth of Bangladesh.
                  </p>
                  <p>
                    Manekshaw.Vision is built in his ethos: grounded in verifiable facts,
                    calm under pressure, and free of spectacle.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* TEAM */}
        <section className="section section-surface" id="team">
          <div className="container">
            <div className="section-header-split">
              <div>
                <p className="eyebrow"><span className="eyebrow-code">05 //</span>Engineering origins</p>
                <h2 className="section-title">Built by Team Astra Dynamics.</h2>
              </div>
              <p className="section-lede">
                Four students, one open repo. Read every line if you like.
              </p>
            </div>

            <div className="team-grid">
              <div className="team-identity">
                <div className="team-logo">
                  <img src="/adyn-logo.webp" width="203" height="304" alt="Team Astra Dynamics mark." loading="lazy" />
                </div>
                <p className="team-name">Astra Dynamics <span>ADYN</span></p>
                <p className="team-role">Student engineering collective</p>
              </div>

              <div className="team-copy">
                <p>
                  Manekshaw.Vision started as a school AI project. We wanted to see how much one small team could do with public news feeds, live streams and a map: bring the reporting into one place so you don't need ten tabs to follow what's happening.
                </p>
                <p>
                  It's named after Field Marshal Sam Manekshaw, India's first Field Marshal.
                </p>

                <dl className="spec">
                  <div className="spec-row"><dt>Team</dt><dd>Astra Dynamics</dd></div>
                  <div className="spec-row"><dt>Started as</dt><dd>A Class XII school AI project</dd></div>
                  <div className="spec-row"><dt>Built with</dt><dd>React, Vite, TypeScript</dd></div>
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

        {/* FAQ */}
        <section className="section" id="faq">
          <div className="container faq-grid">
            <div className="faq-head">
              <p className="eyebrow"><span className="eyebrow-code">06 //</span>Questions</p>
              <h2 className="section-title">Understanding the platform.</h2>
              <p className="section-lede">Cartographic compliance, feed latency, and how the system is built.</p>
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

        {/* CTA */}
        <section className="cta-section">
          <div className="container">
            <div className="cta">
              <div>
                <p className="eyebrow"><span className="eyebrow-code">07 //</span>Live deployment</p>
                <h2 className="cta-title">Enter the command center.</h2>
                <p className="cta-lede">Free, browser-native, and live now. No account, no tracking.</p>
              </div>
              <button type="button" className="btn btn-primary" onClick={onLaunchDashboard}>
                <span>Open the live dashboard</span>
                <ArrowRight size={15} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      </main>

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
            Manekshaw.Vision aggregates open-source information from public sources. It is
            not operational intelligence and must not be used for operational decisions.
            Data may be delayed, incomplete, or wrong. Indian boundary demarcations strictly
            adhere to official Survey of India (SOI) statutory standards. Not affiliated with
            any government, armed forces, or defense agency.
          </p>

          <div className="footer-bottom">
            <span>© 2026 Manekshaw.Vision</span>
            <span>Built for clarity, grounded in peace</span>
          </div>
        </div>

        {/* PEACE HORIZON: Atmospheric Tree & Flowing Grass */}
        <div className="peace-horizon" aria-hidden="true">
          <p className="peace-caption">We watch the horizon so the quiet may endure.</p>
          <svg
            className="peace-svg"
            viewBox="0 0 1200 120"
            preserveAspectRatio="xMidYMax slice"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            {/* Horizon ground */}
            <path
              d="M0 106 Q 300 94, 600 102 T 1200 104 L 1200 120 L 0 120 Z"
              fill="currentColor"
              style={{ color: 'var(--bg-panel)' }}
            />
            <path
              d="M0 106 Q 300 94, 600 102 T 1200 104"
              stroke="currentColor"
              strokeWidth="1"
              style={{ color: 'var(--border-subtle)' }}
            />

            {/* Calm Tree Silhouette */}
            <g transform="translate(566, 12)">
              {/* Trunk & Branches */}
              <path
                d="M34 92 C34 74, 33 62, 34 46 M34 62 C27 54, 21 48, 17 41 M34 56 C41 48, 47 43, 52 36 M34 46 C31 38, 28 32, 27 25"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                style={{ color: 'var(--text-tertiary)' }}
              />
              {/* Organic Canopy */}
              <g className="tree-canopy">
                <ellipse cx="34" cy="27" rx="22" ry="15" fill="currentColor" opacity="0.16" style={{ color: 'var(--sev-ok)' }} />
                <ellipse cx="22" cy="34" rx="14" ry="11" fill="currentColor" opacity="0.14" style={{ color: 'var(--accent)' }} />
                <ellipse cx="47" cy="33" rx="14" ry="10" fill="currentColor" opacity="0.14" style={{ color: 'var(--sev-ok)' }} />
                <circle cx="34" cy="24" r="11" fill="currentColor" opacity="0.12" style={{ color: 'var(--text-secondary)' }} />
              </g>
            </g>

            {/* Flowing Grass Blades — Wave A */}
            <g className="grass-wave-a" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" style={{ color: 'var(--text-tertiary)', opacity: 0.45 }}>
              <path d="M90 106 Q 94 92, 99 84" />
              <path d="M104 106 Q 107 95, 111 88" />
              <path d="M210 101 Q 214 89, 219 80" />
              <path d="M222 101 Q 225 91, 228 84" />
              <path d="M350 98 Q 354 86, 358 78" />
              <path d="M470 101 Q 474 90, 478 83" />
              <path d="M532 102 Q 535 90, 540 82" />
              <path d="M668 102 Q 672 90, 676 83" />
              <path d="M760 100 Q 765 88, 770 80" />
              <path d="M890 102 Q 894 90, 899 82" />
              <path d="M1030 104 Q 1034 92, 1038 84" />
              <path d="M1115 104 Q 1119 93, 1124 86" />
            </g>

            {/* Flowing Grass Blades — Wave B */}
            <g className="grass-wave-b" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" style={{ color: 'var(--sev-ok)', opacity: 0.35 }}>
              <path d="M145 104 Q 148 92, 152 85" />
              <path d="M275 99 Q 279 88, 283 81" />
              <path d="M415 99 Q 418 88, 422 80" />
              <path d="M582 103 Q 585 93, 588 86" />
              <path d="M622 103 Q 626 92, 630 85" />
              <path d="M715 101 Q 719 90, 723 82" />
              <path d="M830 101 Q 834 90, 838 83" />
              <path d="M960 103 Q 964 91, 968 84" />
              <path d="M1070 104 Q 1074 93, 1078 86" />
            </g>
          </svg>
        </div>
      </footer>
    </div>
  );
};
