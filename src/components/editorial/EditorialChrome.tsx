import React, { useEffect, useState } from 'react';
import { ArrowUpRight, Compass, Menu, Moon, Sun, X } from 'lucide-react';
import { ThemeMode } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { UserNav } from '../UserNav';
import { GITHUB_REPO_URL, PRAGYA_URL } from '../../data/editorialContent';
import { useScrollProgress } from './useScrollReveal';
import '../../styles/editorial.css';

export type EditorialRoute = '/' | '/about' | '/sdgs' | '/faq';

export interface EditorialShellProps {
  activeRoute: EditorialRoute;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onNavigate: (path: string) => void;
  onNavigateDashboard: () => void;
  onNavigateTheatre: () => void;
  onNavigateLogin: (mode?: 'signin' | 'signup') => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  label: string;
  href: string;
  route?: EditorialRoute | 'dashboard' | 'forums';
  external?: boolean;
}> = [
  { label: 'Dashboard', href: '/dashboard', route: 'dashboard' },
  { label: 'Forums', href: '/forums', route: 'forums' },
  { label: 'Pragya', href: PRAGYA_URL, external: true },
  { label: 'About', href: '/about', route: '/about' },
  { label: 'SDGs', href: '/sdgs', route: '/sdgs' },
  { label: 'FAQs', href: '/faq', route: '/faq' },
];

export const EditorialShell: React.FC<EditorialShellProps> = ({
  activeRoute,
  theme,
  onToggleTheme,
  onNavigate,
  onNavigateDashboard,
  onNavigateTheatre,
  onNavigateLogin,
  children,
}) => {
  const { user } = useAuth();
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const scrollProgress = useScrollProgress();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 10);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    const onResize = () => {
      if (window.innerWidth > 960) setMobileOpen(false);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  const handleNavClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    item: (typeof NAV_ITEMS)[number]
  ) => {
    if (item.external) {
      setMobileOpen(false);
      return;
    }
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    setMobileOpen(false);
    if (item.route === 'dashboard') {
      onNavigateDashboard();
    } else if (item.route === 'forums') {
      onNavigateTheatre();
    } else {
      onNavigate(item.href);
    }
  };

  const handleFooterNav = (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    if (href.startsWith('http')) return;
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    if (href === '/dashboard') {
      onNavigateDashboard();
    } else if (href === '/forums') {
      onNavigateTheatre();
    } else {
      onNavigate(href);
    }
  };

  const prefetchDashboard = () => {
    void import('../TacticalDashboard');
  };

  return (
    <div className={`mv-ed ${theme === 'light' ? 'mv-ed--light' : 'mv-ed--dark'}`}>
      <a className="mv-ed-skip" href="#main-content">
        Skip to content
      </a>

      {/* Delicate scroll-linked cartographic backdrop */}
      <div className="mv-ed-backdrop" aria-hidden="true">
        <div className="mv-ed-backdrop-glow" />
        <svg
          className="mv-ed-backdrop-svg"
          viewBox="0 0 1440 1000"
          preserveAspectRatio="xMidYMid slice"
          fill="none"
          style={{ transform: `translate3d(0, ${(-scrollProgress * 46).toFixed(1)}px, 0)` }}
        >
          <g stroke="var(--ed-graticule)" strokeWidth="1">
            <line x1="180" y1="0" x2="180" y2="1000" />
            <line x1="480" y1="0" x2="480" y2="1000" />
            <line x1="780" y1="0" x2="780" y2="1000" />
            <line x1="1080" y1="0" x2="1080" y2="1000" />
            <line x1="1320" y1="0" x2="1320" y2="1000" />
            <line x1="0" y1="180" x2="1440" y2="180" />
            <line x1="0" y1="460" x2="1440" y2="460" />
            <line x1="0" y1="740" x2="1440" y2="740" />
          </g>
          <g stroke="var(--ed-graticule-arc)" strokeWidth="1" strokeDasharray="3 7">
            <path d="M-80 620 Q 460 120, 1080 340 T 1560 220" />
            <path d="M120 960 Q 720 440, 1480 680" />
          </g>
          <g stroke="var(--ed-graticule-arc)" strokeWidth="1">
            <path d="M474 180 h12 M480 174 v12" />
            <path d="M1074 460 h12 M1080 454 v12" />
            <path d="M774 740 h12 M780 734 v12" />
          </g>
        </svg>
      </div>

      {/* Unified Sticky Header */}
      <header className={`mv-ed-header${scrolled ? ' is-scrolled' : ''}`}>
        <div className="mv-ed-header-inner">
          <a
            href="/"
            className="mv-ed-brand"
            aria-label="Manekshaw.Vision home"
            onClick={(e) => {
              if (!e.ctrlKey && !e.metaKey && !e.shiftKey && e.button === 0) {
                e.preventDefault();
                setMobileOpen(false);
                onNavigate('/');
              }
            }}
          >
            <Compass className="mv-ed-brand-mark" size={20} strokeWidth={1.75} aria-hidden="true" />
            <span className="mv-ed-brand-word">
              MANEKSHAW<span className="mv-ed-brand-dot">.</span>VISION
            </span>
          </a>

          <nav className="mv-ed-nav" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => {
              const isActive = item.route === activeRoute;
              return (
                <a
                  key={item.label}
                  href={item.href}
                  className={`mv-ed-nav-link${isActive ? ' is-active' : ''}`}
                  aria-current={isActive ? 'page' : undefined}
                  target={item.external ? '_blank' : undefined}
                  rel={item.external ? 'noopener noreferrer' : undefined}
                  onMouseEnter={item.route === 'dashboard' ? prefetchDashboard : undefined}
                  onFocus={item.route === 'dashboard' ? prefetchDashboard : undefined}
                  onClick={(e) => handleNavClick(e, item)}
                >
                  <span>{item.label}</span>
                  {item.external && <ArrowUpRight size={13} strokeWidth={1.75} aria-hidden="true" />}
                </a>
              );
            })}
          </nav>

          <div className="mv-ed-header-actions">
            <button
              type="button"
              className="mv-ed-icon-btn"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {theme === 'dark' ? <Sun size={15} strokeWidth={1.75} /> : <Moon size={15} strokeWidth={1.75} />}
            </button>

            {user ? (
              <UserNav onNavigateLogin={() => onNavigateLogin('signin')} theme={theme} />
            ) : (
              <div className="mv-ed-auth-group">
                <button
                  type="button"
                  className="mv-ed-auth-link"
                  onClick={() => onNavigateLogin('signin')}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  className="mv-ed-auth-signup"
                  onClick={() => onNavigateLogin('signup')}
                >
                  Sign Up
                </button>
              </div>
            )}

            <button
              type="button"
              className="mv-ed-icon-btn mv-ed-burger"
              aria-expanded={mobileOpen}
              aria-controls="mv-ed-mobile-drawer"
              aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
              onClick={() => setMobileOpen((prev) => !prev)}
            >
              {mobileOpen ? <X size={16} strokeWidth={1.75} /> : <Menu size={16} strokeWidth={1.75} />}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="mv-ed-drawer" id="mv-ed-mobile-drawer" role="dialog" aria-label="Mobile menu">
          <nav className="mv-ed-drawer-nav" aria-label="Mobile navigation">
            {NAV_ITEMS.map((item) => {
              const isActive = item.route === activeRoute;
              return (
                <a
                  key={item.label}
                  href={item.href}
                  className={`mv-ed-drawer-link${isActive ? ' is-active' : ''}`}
                  target={item.external ? '_blank' : undefined}
                  rel={item.external ? 'noopener noreferrer' : undefined}
                  onClick={(e) => handleNavClick(e, item)}
                >
                  <span>{item.label}</span>
                  {item.external && <ArrowUpRight size={15} strokeWidth={1.75} aria-hidden="true" />}
                </a>
              );
            })}
          </nav>

          <div className="mv-ed-drawer-actions">
            {user ? (
              <div className="flex items-center justify-between pt-1">
                <span style={{ fontFamily: 'var(--ed-mono)', fontSize: '12px', color: 'var(--ed-ink-2)' }}>
                  Signed in
                </span>
                <UserNav onNavigateLogin={() => onNavigateLogin('signin')} theme={theme} />
              </div>
            ) : (
              <>
                <button
                  type="button"
                  className="mv-ed-btn-primary"
                  onClick={() => {
                    setMobileOpen(false);
                    onNavigateLogin('signup');
                  }}
                >
                  Sign Up
                </button>
                <button
                  type="button"
                  className="mv-ed-btn-quiet"
                  onClick={() => {
                    setMobileOpen(false);
                    onNavigateLogin('signin');
                  }}
                >
                  Sign In
                </button>
              </>
            )}
          </div>
        </div>
      )}

      <main className="mv-ed-main" id="main-content">
        {children}
      </main>

      {/* Unified Open Editorial Footer */}
      <footer className="mv-ed-footer">
        <div className="mv-ed-container">
          <div className="mv-ed-footer-grid">
            <div>
              <span className="mv-ed-brand-word">
                MANEKSHAW<span className="mv-ed-brand-dot">.</span>VISION
              </span>
              <p style={{ marginTop: 14, fontSize: 14, lineHeight: 1.65, color: 'var(--ed-ink-2)', maxWidth: 320 }}>
                An independent, open-source geopolitical situational awareness suite built by Team Astra Dynamics, India.
              </p>
            </div>

            <div>
              <h2 className="mv-ed-footer-heading">Surfaces</h2>
              <ul className="mv-ed-footer-list">
                <li>
                  <a href="/dashboard" className="mv-ed-footer-link" onClick={(e) => handleFooterNav(e, '/dashboard')}>
                    Dashboard
                  </a>
                </li>
                <li>
                  <a href="/forums" className="mv-ed-footer-link" onClick={(e) => handleFooterNav(e, '/forums')}>
                    Forums
                  </a>
                </li>
                <li>
                  <a href={PRAGYA_URL} target="_blank" rel="noopener noreferrer" className="mv-ed-footer-link">
                    <span>Pragya</span>
                    <ArrowUpRight size={13} strokeWidth={1.75} aria-hidden="true" />
                  </a>
                </li>
                <li>
                  <a href="/status" className="mv-ed-footer-link" onClick={(e) => handleFooterNav(e, '/status')}>
                    Data Status
                  </a>
                </li>
              </ul>
            </div>

            <div>
              <h2 className="mv-ed-footer-heading">Project</h2>
              <ul className="mv-ed-footer-list">
                <li>
                  <a href="/about" className="mv-ed-footer-link" onClick={(e) => handleFooterNav(e, '/about')}>
                    About Us
                  </a>
                </li>
                <li>
                  <a href="/sdgs" className="mv-ed-footer-link" onClick={(e) => handleFooterNav(e, '/sdgs')}>
                    UN SDGs
                  </a>
                </li>
                <li>
                  <a href="/faq" className="mv-ed-footer-link" onClick={(e) => handleFooterNav(e, '/faq')}>
                    FAQs
                  </a>
                </li>
                <li>
                  <a href={GITHUB_REPO_URL} target="_blank" rel="noopener noreferrer" className="mv-ed-footer-link">
                    <span>GitHub</span>
                    <ArrowUpRight size={13} strokeWidth={1.75} aria-hidden="true" />
                  </a>
                </li>
              </ul>
            </div>

            <div>
              <h2 className="mv-ed-footer-heading">Legal</h2>
              <ul className="mv-ed-footer-list">
                <li>
                  <a href="/privacy" className="mv-ed-footer-link" onClick={(e) => handleFooterNav(e, '/privacy')}>
                    Privacy Policy
                  </a>
                </li>
                <li>
                  <a href="/terms" className="mv-ed-footer-link" onClick={(e) => handleFooterNav(e, '/terms')}>
                    Terms of Service
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <p className="mv-ed-footer-note">
            Manekshaw.Vision aggregates public, unclassified open-source information for educational and research awareness. It is not operational intelligence and must not be used for operational or tactical decision-making. Indian boundary overlays align with Survey of India (SOI) statutory standards. Not affiliated with any government, armed forces, or defense agency.
          </p>

          <div className="mv-ed-footer-bottom">
            <span>© 2026 Manekshaw.Vision · MIT License</span>
            <span>Built for clarity, grounded in peace</span>
          </div>
        </div>

        {/* Quiet Peace Horizon Silhouette */}
        <div className="mv-ed-peace" aria-hidden="true">
          <p className="mv-ed-peace-caption">We watch the horizon so the quiet may endure.</p>
          <svg
            className="mv-ed-peace-svg"
            viewBox="0 0 1200 100"
            preserveAspectRatio="xMidYMax slice"
            fill="none"
          >
            <path
              d="M0 86 Q 320 74, 600 82 T 1200 84 L 1200 100 L 0 100 Z"
              fill="var(--ed-bg-soft)"
            />
            <path
              d="M0 86 Q 320 74, 600 82 T 1200 84"
              stroke="var(--ed-rule)"
              strokeWidth="1"
            />
            <g transform="translate(566, 8)">
              <path
                d="M34 74 C34 58, 33 48, 34 36 M34 50 C27 43, 21 38, 18 32 M34 46 C41 38, 46 34, 51 28"
                stroke="var(--ed-ink-3)"
                strokeWidth="1.8"
                strokeLinecap="round"
                opacity="0.55"
              />
              <g className="mv-ed-peace-sway" style={{ transformOrigin: '34px 36px' }}>
                <ellipse cx="34" cy="24" rx="20" ry="13" fill="var(--ed-ok)" opacity="0.16" />
                <ellipse cx="23" cy="30" rx="12" ry="9" fill="var(--ed-accent-text)" opacity="0.13" />
                <ellipse cx="45" cy="29" rx="12" ry="9" fill="var(--ed-ok)" opacity="0.13" />
              </g>
            </g>
          </svg>
        </div>
      </footer>
    </div>
  );
};
