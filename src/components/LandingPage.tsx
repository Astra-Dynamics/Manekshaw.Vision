import React, { useEffect, useState } from 'react';
import { ArrowRight, ArrowUpRight, ChevronRight, Hash, Lock, MessageSquare } from 'lucide-react';
import { IntelNewsItem, ThemeMode } from '../types';
import { fetchLiveNewsDispatches } from '../services/newsService';
import { useDraggableMarquee } from '../hooks/useDraggableMarquee';
import {
  CHOKEPOINT_NAMES,
  DASHBOARD_FEATURES,
  FORUMS_HIGHLIGHTS,
  LIVE_METRICS,
  PRAGYA_HIGHLIGHTS,
  PRAGYA_URL,
} from '../data/editorialContent';
import { EditorialShell } from './editorial/EditorialChrome';
import { useScrollReveal } from './editorial/useScrollReveal';
import { INDIA_SILHOUETTE_PATH } from './landing/cartographicPaths';

export interface LandingPageProps {
  onLaunchDashboard: () => void;
  onNavigateTheatre?: () => void;
  onOpenAuthModal?: () => void;
  onNavigateLogin?: (mode?: 'signin' | 'signup') => void;
  onNavigate?: (path: string) => void;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
}

// Seeded directly from supabase/migrations/011_theatre.sql
const SEEDED_FORUM_ROOMS: Array<{
  slug: string;
  name: string;
  kind: 'chat' | 'forum';
  description: string;
}> = [
  { slug: 'general', name: 'General Briefing', kind: 'chat', description: 'Open unclassified strategic discussion and platform updates.' },
  { slug: 'indo-pacific', name: 'Indo-Pacific', kind: 'chat', description: 'Maritime domain awareness, island chains, and naval posture.' },
  { slug: 'south-asia', name: 'South Asia', kind: 'chat', description: 'Regional border telemetry, LoC/LAC updates, and defense policy.' },
  { slug: 'middle-east', name: 'Middle East', kind: 'chat', description: 'Red Sea, Persian Gulf, Levant, and airspace corridor watch.' },
  { slug: 'europe', name: 'Europe', kind: 'chat', description: 'Black Sea, Eastern flank, NATO posture, and energy security.' },
  { slug: 'tech-and-cyber', name: 'Tech & Cyber', kind: 'forum', description: 'EW/GNSS interference, space assets, cyber advisories, and OSINT methods.' },
];

const CHAPTER_RAIL = [
  { id: 'hero', num: '00', label: 'Overview' },
  { id: 'dashboard', num: '01', label: 'Dashboard' },
  { id: 'forums', num: '02', label: 'Forums' },
  { id: 'pragya', num: '03', label: 'Pragya' },
  { id: 'purpose', num: '04', label: 'Purpose' },
  { id: 'entry', num: '05', label: 'Launch' },
] as const;

export const LandingPage: React.FC<LandingPageProps> = ({
  onLaunchDashboard,
  onNavigateTheatre,
  onOpenAuthModal,
  onNavigateLogin,
  onNavigate,
  theme,
  onToggleTheme,
}) => {
  const [fallbackTheme, setFallbackTheme] = useState<ThemeMode>(() => {
    try {
      return (localStorage.getItem('manvis_theme_mode') as ThemeMode) || 'dark';
    } catch {
      return 'dark';
    }
  });
  const activeTheme = theme ?? fallbackTheme;
  const handleToggleTheme =
    onToggleTheme ??
    (() => {
      setFallbackTheme((prev) => {
        const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
        try {
          localStorage.setItem('manvis_theme_mode', next);
        } catch {
          // ignore storage errors
        }
        return next;
      });
    });

  const handleNavigate = (path: string) => {
    if (onNavigate) {
      onNavigate(path);
      return;
    }
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.scrollTo(0, 0);
  };

  const handleTheatre = () => {
    if (onNavigateTheatre) {
      onNavigateTheatre();
      return;
    }
    handleNavigate('/forums');
  };

  const handleLogin = (mode: 'signin' | 'signup' = 'signin') => {
    if (onNavigateLogin) {
      onNavigateLogin(mode);
      return;
    }
    if (onOpenAuthModal) {
      onOpenAuthModal();
    }
  };

  const [activeRoomSlug, setActiveRoomSlug] = useState(SEEDED_FORUM_ROOMS[1].slug);
  const [activeChapter, setActiveChapter] = useState('hero');
  const [liveDispatches, setLiveDispatches] = useState<IntelNewsItem[]>([]);
  const [dispatchesLoaded, setDispatchesLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    fetchLiveNewsDispatches('7d')
      .then((items) => {
        if (!active) return;
        const parseTs = (iso?: string) => {
          const ms = iso ? Date.parse(iso) : NaN;
          return Number.isFinite(ms) ? ms : 0;
        };
        const sorted = [...(items || [])].sort(
          (a, b) => parseTs(b.publishedAt) - parseTs(a.publishedAt)
        );
        setLiveDispatches(sorted.slice(0, 14));
      })
      .catch(() => {
        if (!active) return;
        setLiveDispatches([]);
      })
      .finally(() => {
        if (active) setDispatchesLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const marqueeDurationSec = Math.max(120, liveDispatches.length * 16);
  const marqueeEnabled = liveDispatches.length > 0;
  const { trackRef: tickerTrackRef, isDragging: tickerDragging, trackHandlers: tickerHandlers } =
    useDraggableMarquee(marqueeDurationSec, marqueeEnabled);
  const activeRoom =
    SEEDED_FORUM_ROOMS.find((r) => r.slug === activeRoomSlug) ?? SEEDED_FORUM_ROOMS[0];

  useScrollReveal('/');

  useEffect(() => {
    document.title = 'Manekshaw.Vision';

    const sections = CHAPTER_RAIL.map((c) => document.getElementById(c.id)).filter(
      (el): el is HTMLElement => Boolean(el)
    );
    if (sections.length === 0 || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]?.target.id) {
          setActiveChapter(visible[0].target.id);
        }
      },
      { rootMargin: '-28% 0px -48% 0px', threshold: [0.05, 0.25, 0.5] }
    );
    sections.forEach((s) => observer.observe(s));
    return () => observer.disconnect();
  }, []);

  const prefetchDashboard = () => {
    void import('./TacticalDashboard');
  };

  const internalLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    handleNavigate(path);
  };

  return (
    <EditorialShell
      activeRoute="/"
      theme={activeTheme}
      onToggleTheme={handleToggleTheme}
      onNavigate={handleNavigate}
      onNavigateDashboard={onLaunchDashboard}
      onNavigateTheatre={handleTheatre}
      onNavigateLogin={handleLogin}
    >
      {/* Slim Left-Edge Chapter Rail (wide desktop only, clears right edge) */}
      <nav className="mv-ed-rail" aria-label="Story chapters">
        {CHAPTER_RAIL.map((item) => {
          const isActive = activeChapter === item.id;
          return (
            <a
              key={item.id}
              href={`#${item.id}`}
              className={`mv-ed-rail-item${isActive ? ' is-active' : ''}`}
              title={`${item.num} ${item.label}`}
              aria-current={isActive ? 'location' : undefined}
            >
              <span className="mv-ed-rail-tick" aria-hidden="true" />
              <span>{item.num}</span>
            </a>
          );
        })}
      </nav>

      {/* Live Dispatch Ticker (Editorial theme + dual-theme Instagram-style skeleton) */}
      <div className="mv-ed-ticker" role="region" aria-label="Live telemetry dispatches">
        <span className="mv-ed-ticker-label">
          <span
            className={`mv-ed-ticker-dot${liveDispatches.length > 0 ? ' is-live' : ''}`}
            aria-hidden="true"
          />
          <span>DISPATCH</span>
        </span>
        <div className="mv-ed-ticker-viewport">
          {liveDispatches.length > 0 ? (
            <div
              ref={tickerTrackRef}
              {...tickerHandlers}
              className={`mv-ed-ticker-track${tickerDragging ? ' is-dragging' : ''}`}
              style={{
                touchAction: 'pan-y',
                cursor: tickerDragging ? 'grabbing' : 'grab',
              }}
            >
              {liveDispatches.concat(liveDispatches).map((item, idx) => {
                const tone =
                  item.severity === 'critical'
                    ? 'critical'
                    : item.severity === 'high'
                    ? 'high'
                    : 'info';
                return (
                  <button
                    key={`${item.id}-${idx}`}
                    type="button"
                    onClick={onLaunchDashboard}
                    className="mv-ed-ticker-item mv-ed-ticker-item--btn"
                  >
                    <span className={`mv-ed-ticker-cat mv-ed-ticker-cat--${tone}`}>
                      {item.category}
                    </span>
                    <span className="mv-ed-ticker-headline">{item.title}</span>
                    <span className="mv-ed-ticker-meta">
                      {item.source} · {item.timeAgo}
                    </span>
                    <ChevronRight size={12} className="mv-ed-ticker-chevron" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          ) : !dispatchesLoaded ? (
            <div
              className="mv-ed-ticker-skeletons"
              role="status"
              aria-label="Loading live dispatches"
            >
              {[220, 260, 190, 240, 200].map((w, i) => (
                <div key={i} className="mv-ed-ticker-skeleton-item" aria-hidden="true">
                  <span className="mv-skeleton mv-ed-skel-cat" />
                  <span className="mv-skeleton mv-ed-skel-title" style={{ width: w }} />
                  <span className="mv-skeleton mv-ed-skel-meta" />
                </div>
              ))}
            </div>
          ) : (
            <div className="mv-ed-ticker-empty">
              Live dispatch stream temporarily unavailable — launch dashboard to retry.
            </div>
          )}
        </div>
      </div>

      {/* Chapter 00 — Hero: From Noise to Clarity */}
      <section className="mv-ed-hero" id="hero">
        <div className="mv-ed-container">
          <div className="mv-ed-hero-grid">
            <div>
              <p className="mv-ed-eyebrow">
                <span className="mv-ed-eyebrow-num">00 //</span>
                <span>Manekshaw.Vision v2.0 · Open-Source Intelligence Suite</span>
              </p>
              <h1 className="mv-ed-display">From global noise to spatial clarity.</h1>
              <p className="mv-ed-lede" style={{ marginTop: 22 }}>
                Breaking crises scatter across hundreds of feeds, maps redraw borders by IP
                address, and wire floods bury signal. Manekshaw.Vision unites live geospatial
                awareness, moderated regional discourse, and citation-verified deep research in
                one calm, browser-native suite.
              </p>

              <div className="mv-ed-hero-actions">
                <button
                  type="button"
                  className="mv-ed-btn-primary"
                  onMouseEnter={prefetchDashboard}
                  onFocus={prefetchDashboard}
                  onClick={onLaunchDashboard}
                >
                  <span>Launch Dashboard</span>
                  <ArrowRight size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
                <a href="#dashboard" className="mv-ed-inline-link">
                  <span>Read the story</span>
                  <ArrowRight size={14} strokeWidth={1.75} aria-hidden="true" />
                </a>
              </div>

              <div className="mv-ed-chapter-pills" aria-label="Suite chapters">
                <a href="#dashboard" className="mv-ed-chapter-pill">
                  <span style={{ color: 'var(--ed-accent-text)' }}>01</span>
                  <span>Dashboard</span>
                </a>
                <span aria-hidden="true">·</span>
                <a href="#forums" className="mv-ed-chapter-pill">
                  <span style={{ color: 'var(--ed-accent-text)' }}>02</span>
                  <span>Forums</span>
                </a>
                <span aria-hidden="true">·</span>
                <a href="#pragya" className="mv-ed-chapter-pill">
                  <span style={{ color: 'var(--ed-accent-text)' }}>03</span>
                  <span>Pragya</span>
                </a>
              </div>
            </div>

            <dl className="mv-ed-hero-ledger" aria-label="Verified platform scope">
              <div className="mv-ed-ledger-row">
                <dt>Curated OSINT sources</dt>
                <dd>{LIVE_METRICS.osintSources} feeds</dd>
              </div>
              <div className="mv-ed-ledger-row">
                <dt>Validated map layers</dt>
                <dd>{LIVE_METRICS.mapLayers} overlays</dd>
              </div>
              <div className="mv-ed-ledger-row">
                <dt>Maritime chokepoints</dt>
                <dd>{LIVE_METRICS.chokepoints} PortWatch / EIA</dd>
              </div>
              <div className="mv-ed-ledger-row">
                <dt>Country dossiers</dt>
                <dd>{LIVE_METRICS.fullDossiers} full ({LIVE_METRICS.totalCountries} total)</dd>
              </div>
              <div className="mv-ed-ledger-row">
                <dt>Live video desk</dt>
                <dd>{LIVE_METRICS.videoChannels} channels</dd>
              </div>
              <div className="mv-ed-ledger-row">
                <dt>Boundary standard</dt>
                <dd>SOI-aligned</dd>
              </div>
            </dl>
          </div>

          {/* Hero Product Showcase — Real v2 Dashboard capture (Dark & Light parity) */}
          <figure style={{ margin: 0 }}>
            <div className="mv-ed-stage">
              <div className="mv-ed-stage-chrome">
                <span className="mv-ed-stage-url">
                  <span className="mv-ed-stage-led" aria-hidden="true" />
                  <span>www.manvis.tech/dashboard</span>
                </span>
                <span>11 LAYERS · SOI-ALIGNED</span>
              </div>
              <div className="mv-ed-stage-media">
                <img
                  className="mv-ed-img-dark"
                  src="/v2-shots/dashboard-dark.webp"
                  width="1440"
                  height="900"
                  fetchPriority="high"
                  decoding="async"
                  alt="Manekshaw.Vision v2.0 tactical dashboard in dark mode showing India's unbroken SOI-aligned boundary, 11 tactical layers, maritime chokepoints, and live Intelligence Desk feed."
                />
                <img
                  className="mv-ed-img-light"
                  src="/v2-shots/dashboard-light.webp"
                  width="1440"
                  height="900"
                  fetchPriority="high"
                  decoding="async"
                  alt="Manekshaw.Vision v2.0 tactical dashboard in warm light mode showing India's unbroken SOI-aligned boundary, 11 tactical layers, maritime chokepoints, and live Intelligence Desk feed."
                />
              </div>
            </div>
            <figcaption className="mv-ed-stage-caption">
              <span>FIG 01 — Real v2.0 capture · Dark &amp; warm light parity</span>
              <span>No sign-up required to inspect live maps</span>
            </figcaption>
          </figure>
        </div>
      </section>

      {/* Chapter 01 — See the World on One Map (Dashboard) */}
      <section className="mv-ed-chapter mv-ed-chapter--wash" id="dashboard">
        <div className="mv-ed-container mv-ed-split" data-reveal="">
          <div className="mv-ed-sticky">
            <p className="mv-ed-eyebrow">
              <span className="mv-ed-eyebrow-num">01 //</span>
              <span>Tactical Dashboard · /dashboard</span>
            </p>
            <h2 className="mv-ed-h2">See the world on one map.</h2>
            <p className="mv-ed-lede" style={{ marginTop: 18 }}>
              First establish spatial ground truth: anchor every developing event to concrete
              coordinates, validated data layers, and unbroken Survey of India-aligned
              boundaries that never shift by visitor location.
            </p>

            <div className="mv-ed-action-strip">
              <button
                type="button"
                className="mv-ed-btn-primary"
                onMouseEnter={prefetchDashboard}
                onFocus={prefetchDashboard}
                onClick={onLaunchDashboard}
              >
                <span>Launch Dashboard</span>
                <ArrowRight size={15} strokeWidth={1.75} aria-hidden="true" />
              </button>
              <a
                href="/status"
                className="mv-ed-inline-link"
                onClick={(e) => internalLinkClick(e, '/status')}
              >
                <span>Data Status</span>
                <ArrowUpRight size={14} strokeWidth={1.75} aria-hidden="true" />
              </a>
            </div>

            <p className="mv-ed-chokepoint-list">
              <strong style={{ color: 'var(--ed-ink-2)' }}>8 Tracked Chokepoints: </strong>
              {CHOKEPOINT_NAMES.join(' · ')}
            </p>
          </div>

          <div className="mv-ed-hairline-list" style={{ marginTop: 0 }}>
            {DASHBOARD_FEATURES.map((feat) => (
              <div className="mv-ed-hairline-row" key={feat.index}>
                <span className="mv-ed-hairline-num">{feat.index}</span>
                <div className="mv-ed-hairline-body">
                  <p
                    style={{
                      margin: 0,
                      fontFamily: 'var(--ed-mono)',
                      fontSize: 11,
                      fontWeight: 600,
                      letterSpacing: '0.1em',
                      color: 'var(--ed-ink-3)',
                    }}
                  >
                    {feat.label}
                  </p>
                  <h3 className="mv-ed-h3" style={{ marginTop: 4 }}>
                    {feat.title}
                  </h3>
                  <p>{feat.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Chapter 02 — Analyze & Debate in Real Time (Forums) */}
      <section className="mv-ed-chapter" id="forums">
        <div className="mv-ed-container mv-ed-split mv-ed-split--reverse" data-reveal="">
          <div className="mv-ed-split-visual">
            <div className="mv-ed-stage">
              <div className="mv-ed-stage-chrome">
                <span className="mv-ed-stage-url">
                  <Lock size={12} strokeWidth={1.75} aria-hidden="true" />
                  <span>www.manvis.tech/forums</span>
                </span>
                <span>PREVIEW · SIGN-IN TO POST</span>
              </div>
              <div className="mv-ed-rooms-shell">
                <div className="mv-ed-rooms-rail" role="tablist" aria-label="Seeded Forum rooms">
                  <span className="mv-ed-rooms-cat">Seeded Rooms</span>
                  {SEEDED_FORUM_ROOMS.map((room) => {
                    const isActive = room.slug === activeRoom.slug;
                    return (
                      <button
                        key={room.slug}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        className={`mv-ed-room-btn${isActive ? ' is-active' : ''}`}
                        onClick={() => setActiveRoomSlug(room.slug)}
                      >
                        {room.kind === 'chat' ? (
                          <Hash size={14} strokeWidth={1.75} aria-hidden="true" />
                        ) : (
                          <MessageSquare size={14} strokeWidth={1.75} aria-hidden="true" />
                        )}
                        <span>{room.name}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="mv-ed-rooms-pane" role="tabpanel">
                  <div>
                    <p
                      style={{
                        fontFamily: 'var(--ed-mono)',
                        fontSize: 11.5,
                        color: 'var(--ed-accent-text)',
                        letterSpacing: '0.08em',
                        textTransform: 'uppercase',
                      }}
                    >
                      {activeRoom.kind === 'chat' ? 'Realtime WebSocket Channel' : 'Threaded Forum Channel'}
                    </p>
                    <h3 className="mv-ed-h2" style={{ fontSize: '1.65rem', marginTop: 10 }}>
                      {activeRoom.name}
                    </h3>
                    <p style={{ marginTop: 10, fontSize: 15, lineHeight: 1.68, color: 'var(--ed-ink-2)' }}>
                      {activeRoom.description}
                    </p>
                    <p
                      style={{
                        marginTop: 18,
                        fontFamily: 'var(--ed-mono)',
                        fontSize: 12,
                        color: 'var(--ed-ink-3)',
                      }}
                    >
                      Room slug: #{activeRoom.slug} · 18+ verified operator access
                    </p>
                  </div>

                  <div className="mv-ed-rooms-pipeline" aria-label="Moderation pipeline">
                    <span>EN/HI/Hinglish Blocklist</span>
                    <span className="mv-ed-pipe-sep" aria-hidden="true">→</span>
                    <span>AI Conflict-Aware Check</span>
                    <span className="mv-ed-pipe-sep" aria-hidden="true">→</span>
                    <span>Rate Limit</span>
                    <span className="mv-ed-pipe-sep" aria-hidden="true">→</span>
                    <span>Audit Log</span>
                  </div>
                </div>
              </div>
            </div>
            <p className="mv-ed-stage-caption">
              <span>FIG 02 — Exact 6 seeded rooms from 011_theatre.sql</span>
              <span>Cloudflare Durable Objects</span>
            </p>
          </div>

          <div>
            <p className="mv-ed-eyebrow">
              <span className="mv-ed-eyebrow-num">02 //</span>
              <span>Community Forums · /forums</span>
            </p>
            <h2 className="mv-ed-h2">Analyze &amp; debate in real time.</h2>
            <p className="mv-ed-lede" style={{ marginTop: 18 }}>
              A map shows <em>what</em> happened; understanding <em>why</em> takes sober,
              noise-free discussion with people watching the same theatres.
            </p>

            <div className="mv-ed-hairline-list">
              {FORUMS_HIGHLIGHTS.map((item) => (
                <div className="mv-ed-hairline-row" key={item.index}>
                  <span className="mv-ed-hairline-num">{item.index}</span>
                  <div className="mv-ed-hairline-body">
                    <h3 className="mv-ed-h3">{item.title}</h3>
                    <p>{item.detail}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="mv-ed-action-strip">
              <button type="button" className="mv-ed-btn-primary" onClick={handleTheatre}>
                <span>Open Forums</span>
                <ArrowRight size={15} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Chapter 03 — Verify Claims & Map Deep Context (Pragya) */}
      <section className="mv-ed-chapter mv-ed-chapter--wash" id="pragya">
        <div className="mv-ed-container mv-ed-split" data-reveal="">
          <div>
            <p className="mv-ed-eyebrow">
              <span className="mv-ed-eyebrow-num">03 //</span>
              <span>Deep Research · pragya.manvis.tech</span>
            </p>
            <h2 className="mv-ed-h2">Verify claims &amp; map deep context.</h2>
            <p className="mv-ed-lede" style={{ marginTop: 18 }}>
              When a breaking dispatch or forum thread calls for real sourcing, step into{' '}
              <strong>Pragya (प्रज्ञा)</strong> — ManVis’s dedicated citation-verified
              deep-research companion.
            </p>

            <div className="mv-ed-flow-strip" aria-label="Pragya workspace stages">
              <span className="mv-ed-flow-step">Research Tasks</span>
              <span style={{ color: 'var(--ed-ink-3)' }} aria-hidden="true">→</span>
              <span className="mv-ed-flow-step">Vetted Sources</span>
              <span style={{ color: 'var(--ed-ink-3)' }} aria-hidden="true">→</span>
              <span className="mv-ed-flow-step">Interactive Map Preview</span>
            </div>

            <div className="mv-ed-hairline-list">
              {PRAGYA_HIGHLIGHTS.map((item) => (
                <div className="mv-ed-hairline-row" key={item.index}>
                  <span className="mv-ed-hairline-num">{item.index}</span>
                  <div className="mv-ed-hairline-body">
                    <h3 className="mv-ed-h3">{item.title}</h3>
                    <p>{item.detail}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="mv-ed-action-strip">
              <a
                href={PRAGYA_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="mv-ed-btn-primary"
              >
                <span>Launch Pragya</span>
                <ArrowUpRight size={15} strokeWidth={1.75} aria-hidden="true" />
              </a>
            </div>
          </div>

          <div className="mv-ed-sticky">
            <div className="mv-ed-stage">
              <div className="mv-ed-stage-chrome">
                <span className="mv-ed-stage-url">
                  <span className="mv-ed-stage-led" aria-hidden="true" />
                  <span>pragya.manvis.tech</span>
                </span>
                <span>QUICK (4) · DEEP (8)</span>
              </div>
              <div className="mv-ed-stage-media">
                <img
                  className="mv-ed-img-dark"
                  src="/v2-shots/pragya-dark.webp"
                  width="1440"
                  height="900"
                  decoding="async"
                  alt="Pragya deep-research workspace in dark mode with Quick (4) and Deep (8) parallel search modes."
                />
                <img
                  className="mv-ed-img-light"
                  src="/v2-shots/pragya-light.webp"
                  width="1440"
                  height="900"
                  decoding="async"
                  alt="Pragya deep-research workspace in warm light mode with Quick (4) and Deep (8) parallel search modes."
                />
              </div>
            </div>
            <p className="mv-ed-stage-caption">
              <span>FIG 03 — Live capture of pragya.manvis.tech</span>
              <span>Shared dark / light aesthetic parity</span>
            </p>
          </div>
        </div>
      </section>

      {/* Chapter 04 — Editorial Bridge */}
      <section className="mv-ed-chapter" id="purpose">
        <div className="mv-ed-container mv-ed-split" data-reveal="">
          <div>
            <p className="mv-ed-eyebrow">
              <span className="mv-ed-eyebrow-num">04 //</span>
              <span>Purpose &amp; Ethos</span>
            </p>
            <h2 className="mv-ed-h2">
              Built on discipline, cartographic integrity &amp; purpose.
            </h2>
            <p className="mv-ed-lede" style={{ marginTop: 18 }}>
              Named in honor of Field Marshal Sam Manekshaw, MC — built in India as an open,
              non-commercial project committed to unbroken SOI-aligned boundaries, honest source
              provenance, and UN Sustainable Development Goals alignment.
            </p>

            <div style={{ marginTop: 32 }}>
              <svg
                className="mv-ed-soi-svg"
                viewBox="0 0 360 390"
                fill="none"
                style={{ maxWidth: 210, opacity: 0.65 }}
                aria-hidden="true"
              >
                <path
                  d={INDIA_SILHOUETTE_PATH}
                  fill="var(--ed-accent-soft)"
                  stroke="currentColor"
                  strokeWidth="1.25"
                />
              </svg>
            </div>
          </div>

          <div className="mv-ed-bridge-links" style={{ marginTop: 0 }}>
            <a
              href="/about"
              className="mv-ed-bridge-row"
              onClick={(e) => internalLinkClick(e, '/about')}
            >
              <div>
                <p className="mv-ed-bridge-title">Read About Us &amp; Build History</p>
                <p className="mv-ed-bridge-meta">
                  Team Astra Dynamics · Field Marshal tribute · v1.0 → v2.0 + Pragya
                </p>
              </div>
              <ArrowRight size={20} strokeWidth={1.75} aria-hidden="true" />
            </a>

            <a
              href="/sdgs"
              className="mv-ed-bridge-row"
              onClick={(e) => internalLinkClick(e, '/sdgs')}
            >
              <div>
                <p className="mv-ed-bridge-title">Explore Our SDG Commitment</p>
                <p className="mv-ed-bridge-meta">
                  SDGs 16, 13, 11, 09, 04 &amp; 17 mapped directly to shipped features
                </p>
              </div>
              <ArrowRight size={20} strokeWidth={1.75} aria-hidden="true" />
            </a>

            <a
              href="/faq"
              className="mv-ed-bridge-row"
              onClick={(e) => internalLinkClick(e, '/faq')}
            >
              <div>
                <p className="mv-ed-bridge-title">Browse FAQs</p>
                <p className="mv-ed-bridge-meta">
                  Source curation, SOI boundaries, Pragya verification &amp; privacy
                </p>
              </div>
              <ArrowRight size={20} strokeWidth={1.75} aria-hidden="true" />
            </a>
          </div>
        </div>
      </section>

      {/* Chapter 05 — Finale: Choose Your Entry Point */}
      <section className="mv-ed-chapter mv-ed-chapter--wash" id="entry">
        <div className="mv-ed-container" data-reveal="">
          <p className="mv-ed-eyebrow">
            <span className="mv-ed-eyebrow-num">05 //</span>
            <span>Choose Your Entry Point</span>
          </p>
          <h2 className="mv-ed-h2" style={{ maxWidth: '18ch' }}>
            Three focused surfaces, one reading discipline.
          </h2>

          <div className="mv-ed-triptych">
            <div className="mv-ed-triptych-col">
              <div>
                <p className="mv-ed-eyebrow" style={{ marginBottom: 10 }}>
                  <span className="mv-ed-eyebrow-num">01</span>
                  <span>Map &amp; Telemetry</span>
                </p>
                <h3 className="mv-ed-h3">Tactical Dashboard</h3>
                <p>
                  Real-time map, {LIVE_METRICS.osintSources} sources, {LIVE_METRICS.mapLayers}{' '}
                  layers, {LIVE_METRICS.chokepoints} chokepoints, Ask ManVis, and Alert Zones.
                </p>
              </div>
              <div>
                <button
                  type="button"
                  className="mv-ed-btn-primary"
                  onMouseEnter={prefetchDashboard}
                  onFocus={prefetchDashboard}
                  onClick={onLaunchDashboard}
                >
                  <span>Launch Dashboard</span>
                  <ArrowRight size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="mv-ed-triptych-col">
              <div>
                <p className="mv-ed-eyebrow" style={{ marginBottom: 10 }}>
                  <span className="mv-ed-eyebrow-num">02</span>
                  <span>Moderated Discourse</span>
                </p>
                <h3 className="mv-ed-h3">Community Forums</h3>
                <p>
                  Six seeded real-time geopolitical rooms with multi-layer moderation and zero
                  algorithmic outrage ranking.
                </p>
              </div>
              <div>
                <button type="button" className="mv-ed-btn-quiet" onClick={handleTheatre}>
                  <span>Open Forums</span>
                  <ArrowRight size={15} strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="mv-ed-triptych-col">
              <div>
                <p className="mv-ed-eyebrow" style={{ marginBottom: 10 }}>
                  <span className="mv-ed-eyebrow-num">03</span>
                  <span>Cited Synthesis</span>
                </p>
                <h3 className="mv-ed-h3">Pragya (प्रज्ञा)</h3>
                <p>
                  Citation-verified deep research, claim attribution, and interactive knowledge
                  maps grounded strictly in retrieved sources.
                </p>
              </div>
              <div>
                <a
                  href={PRAGYA_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mv-ed-btn-quiet"
                >
                  <span>Launch Pragya</span>
                  <ArrowUpRight size={15} strokeWidth={1.75} aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>
    </EditorialShell>
  );
};
