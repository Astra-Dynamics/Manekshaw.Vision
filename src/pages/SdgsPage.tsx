import React, { useEffect } from 'react';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { ThemeMode } from '../types';
import { GITHUB_REPO_URL, PRAGYA_URL, SDG_PILLARS } from '../data/editorialContent';
import { EditorialShell } from '../components/editorial/EditorialChrome';
import { useScrollReveal } from '../components/editorial/useScrollReveal';

export interface SdgsPageProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onNavigate: (path: string) => void;
  onNavigateDashboard: () => void;
  onNavigateTheatre: () => void;
  onNavigateLogin: (mode?: 'signin' | 'signup') => void;
}

export const SdgsPage: React.FC<SdgsPageProps> = ({
  theme,
  onToggleTheme,
  onNavigate,
  onNavigateDashboard,
  onNavigateTheatre,
  onNavigateLogin,
}) => {
  useScrollReveal('/sdgs');

  useEffect(() => {
    window.scrollTo(0, 0);
    document.title = 'UN Sustainable Development Goals — Manekshaw.Vision v2.0';
  }, []);

  const handleRouteClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    href: string,
    external?: boolean
  ) => {
    if (external) return;
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    if (href === '/dashboard') onNavigateDashboard();
    else if (href === '/forums') onNavigateTheatre();
    else onNavigate(href);
  };

  return (
    <EditorialShell
      activeRoute="/sdgs"
      theme={theme}
      onToggleTheme={onToggleTheme}
      onNavigate={onNavigate}
      onNavigateDashboard={onNavigateDashboard}
      onNavigateTheatre={onNavigateTheatre}
      onNavigateLogin={onNavigateLogin}
    >
      {/* Hero */}
      <section className="mv-ed-page-hero">
        <div className="mv-ed-container">
          <p className="mv-ed-eyebrow">
            <span className="mv-ed-eyebrow-num">SDGs //</span>
            <span>Civic &amp; Global Impact Alignment</span>
          </p>
          <h1 className="mv-ed-display" style={{ maxWidth: '17ch' }}>
            Open awareness serves peace and resilience.
          </h1>
          <p className="mv-ed-lede" style={{ marginTop: 22 }}>
            Accurate geospatial context and verifiable reporting are public goods. Below is how
            Manekshaw.Vision’s <em>shipped capabilities</em> align with six United Nations
            Sustainable Development Goals — without inflated impact claims or fabricated metrics.
          </p>
        </div>
      </section>

      {/* Open Editorial SDG Pillars (No Card Grids) */}
      <section className="mv-ed-page-section" style={{ paddingTop: 24 }}>
        <div className="mv-ed-container">
          {SDG_PILLARS.map((pillar) => (
            <article
              key={pillar.number}
              className="mv-ed-sdg-row"
              data-reveal=""
              style={
                {
                  '--sdg-dark': pillar.accentDark,
                  '--sdg-light': pillar.accentLight,
                } as React.CSSProperties
              }
            >
              <div className="mv-ed-sdg-num-wrap">
                <span className="mv-ed-sdg-num" aria-hidden="true">
                  {pillar.number}
                </span>
                <span className="mv-ed-sdg-bar" aria-hidden="true" />
                <span className="mv-ed-sdg-tag">{pillar.officialLabel}</span>
              </div>

              <div>
                <h2 className="mv-ed-h2" style={{ fontSize: 'clamp(1.65rem, 3vw, 2.35rem)' }}>
                  {pillar.title}
                </h2>
                <p style={{ marginTop: 14, fontSize: 16, lineHeight: 1.7, color: 'var(--ed-ink-2)', maxWidth: '64ch' }}>
                  {pillar.thesis}
                </p>

                <ul className="mv-ed-bullet-list" style={{ marginTop: 20 }}>
                  {pillar.features.map((feat) => (
                    <li key={feat}>{feat}</li>
                  ))}
                </ul>

                {pillar.route && (
                  <div style={{ marginTop: 24 }}>
                    <a
                      href={pillar.route.href}
                      target={pillar.route.external ? '_blank' : undefined}
                      rel={pillar.route.external ? 'noopener noreferrer' : undefined}
                      className="mv-ed-inline-link"
                      onClick={(e) => handleRouteClick(e, pillar.route!.href, pillar.route!.external)}
                    >
                      <span>{pillar.route.label}</span>
                      {pillar.route.external ? (
                        <ArrowUpRight size={14} strokeWidth={1.75} aria-hidden="true" />
                      ) : (
                        <ArrowRight size={14} strokeWidth={1.75} aria-hidden="true" />
                      )}
                    </a>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Pledge / Values */}
      <section className="mv-ed-page-section">
        <div className="mv-ed-container mv-ed-split" data-reveal="">
          <div>
            <p className="mv-ed-eyebrow">
              <span className="mv-ed-eyebrow-num">PLEDGE //</span>
              <span>How We Build</span>
            </p>
            <h2 className="mv-ed-h2">Accuracy over engagement. Access over paywalls.</h2>
          </div>

          <div className="mv-ed-hairline-list" style={{ marginTop: 0 }}>
            <div className="mv-ed-hairline-row">
              <span className="mv-ed-hairline-num">01</span>
              <div className="mv-ed-hairline-body">
                <h3 className="mv-ed-h3">No algorithmic outrage</h3>
                <p>
                  Neither the Key-Events Feed nor Forums ranks content for emotional provocation.
                  Reports cluster by verified place and relevance; rooms stay organized by theatre.
                </p>
              </div>
            </div>
            <div className="mv-ed-hairline-row">
              <span className="mv-ed-hairline-num">02</span>
              <div className="mv-ed-hairline-body">
                <h3 className="mv-ed-h3">Honest provenance &amp; fallbacks</h3>
                <p>
                  When a layer is curated reference data or an archive (such as Oct 2024 strikes),
                  we label it as such. When an upstream API slows or drops, offline snapshots and{' '}
                  <a
                    href="/status"
                    className="mv-ed-inline-link"
                    onClick={(e) => handleRouteClick(e, '/status')}
                  >
                    /status
                  </a>{' '}
                  make the gap visible.
                </p>
              </div>
            </div>
            <div className="mv-ed-hairline-row">
              <span className="mv-ed-hairline-num">03</span>
              <div className="mv-ed-hairline-body">
                <h3 className="mv-ed-h3">Openly inspectable by anyone</h3>
                <p>
                  Students, educators, and civic builders can read every layer schema, feed source,
                  and moderation safeguard in the public MIT-licensed repository.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="mv-ed-container" style={{ marginTop: 48 }}>
          <div className="mv-ed-action-strip" style={{ marginTop: 0 }}>
            <button type="button" className="mv-ed-btn-primary" onClick={onNavigateDashboard}>
              <span>Launch Dashboard</span>
              <ArrowRight size={15} strokeWidth={1.75} aria-hidden="true" />
            </button>
            <a href={PRAGYA_URL} target="_blank" rel="noopener noreferrer" className="mv-ed-btn-quiet">
              <span>Launch Pragya</span>
              <ArrowUpRight size={14} strokeWidth={1.75} aria-hidden="true" />
            </a>
            <a href={GITHUB_REPO_URL} target="_blank" rel="noopener noreferrer" className="mv-ed-inline-link">
              <span>Audit on GitHub</span>
              <ArrowUpRight size={14} strokeWidth={1.75} aria-hidden="true" />
            </a>
          </div>
        </div>
      </section>
    </EditorialShell>
  );
};
