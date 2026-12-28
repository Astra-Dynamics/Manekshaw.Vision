import React, { useEffect } from 'react';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { ThemeMode } from '../types';
import {
  DATA_SOURCES,
  EVOLUTION_TIMELINE,
  GITHUB_REPO_URL,
  LIVE_METRICS,
  PRAGYA_URL,
} from '../data/editorialContent';
import { EditorialShell } from '../components/editorial/EditorialChrome';
import { useScrollReveal } from '../components/editorial/useScrollReveal';
import { INDIA_SILHOUETTE_PATH } from '../components/landing/cartographicPaths';

export interface AboutPageProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onNavigate: (path: string) => void;
  onNavigateDashboard: () => void;
  onNavigateTheatre: () => void;
  onNavigateLogin: (mode?: 'signin' | 'signup') => void;
}

export const AboutPage: React.FC<AboutPageProps> = ({
  theme,
  onToggleTheme,
  onNavigate,
  onNavigateDashboard,
  onNavigateTheatre,
  onNavigateLogin,
}) => {
  useScrollReveal('/about');

  useEffect(() => {
    window.scrollTo(0, 0);
    document.title = 'About & Methodology — Manekshaw.Vision v2.0';
  }, []);

  return (
    <EditorialShell
      activeRoute="/about"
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
            <span className="mv-ed-eyebrow-num">01 //</span>
            <span>About &amp; Origin</span>
          </p>
          <h1 className="mv-ed-display" style={{ maxWidth: '18ch' }}>
            Built for clarity over spectacle.
          </h1>
          <p className="mv-ed-lede" style={{ marginTop: 22 }}>
            Manekshaw.Vision is an independent, non-commercial open-source situational awareness
            and geopolitical monitoring suite engineered by <strong>Team Astra Dynamics</strong> in
            India — combining {LIVE_METRICS.osintSources} curated OSINT sources,{' '}
            {LIVE_METRICS.mapLayers} validated map layers, real-time moderated Forums, and
            citation-verified deep research through Pragya.
          </p>
        </div>
      </section>

      {/* Mission & Team */}
      <section className="mv-ed-page-section" id="team">
        <div className="mv-ed-container mv-ed-split" data-reveal="">
          <div>
            <p className="mv-ed-eyebrow">
              <span className="mv-ed-eyebrow-num">02 //</span>
              <span>Mission &amp; Origin</span>
            </p>
            <h2 className="mv-ed-h2">From a student AI initiative to a three-surface suite.</h2>
          </div>

          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 18, marginBottom: 24 }}>
              <img
                src="/adyn-logo.webp"
                width="64"
                height="96"
                alt="Team Astra Dynamics emblem"
                style={{ width: 52, height: 'auto', opacity: 0.94, borderRadius: 8 }}
              />
              <div>
                <p style={{ fontSize: 17, fontWeight: 600, color: 'var(--ed-ink)' }}>
                  Team Astra Dynamics
                </p>
                <p style={{ fontFamily: 'var(--ed-mono)', fontSize: 12, color: 'var(--ed-ink-3)' }}>
                  ADYN · Independent Student Engineering Collective
                </p>
              </div>
            </div>

            <p style={{ fontSize: 15.5, lineHeight: 1.75, color: 'var(--ed-ink-2)' }}>
              The project began as a Class XII AI &amp; geospatial experiment with a simple
              question: how far can a small team take public, unclassified news feeds, live
              hazard APIs, and an honest map? Rather than scatter readers across ten noisy tabs,
              we unified live cartography, sober discussion, and citation-checked research into
              one calm reading surface.
            </p>

            <dl className="mv-ed-hero-ledger" style={{ marginTop: 28 }}>
              <div className="mv-ed-ledger-row">
                <dt>License</dt>
                <dd>MIT (Open Source)</dd>
              </div>
              <div className="mv-ed-ledger-row">
                <dt>Curated OSINT Registry</dt>
                <dd>{LIVE_METRICS.osintSources} sources</dd>
              </div>
              <div className="mv-ed-ledger-row">
                <dt>Country Profiles</dt>
                <dd>{LIVE_METRICS.fullDossiers} full · {LIVE_METRICS.totalCountries} total</dd>
              </div>
              <div className="mv-ed-ledger-row">
                <dt>Live Video &amp; Analyst Desk</dt>
                <dd>{LIVE_METRICS.videoChannels} channels</dd>
              </div>
            </dl>
          </div>
        </div>
      </section>

      {/* Dedication */}
      <section className="mv-ed-page-section" id="dedication">
        <div className="mv-ed-container mv-ed-split" data-reveal="">
          <figure style={{ margin: 0, maxWidth: 280 }}>
            <div style={{ borderRadius: 10, overflow: 'hidden', boxShadow: 'var(--ed-shadow-media)' }}>
              <img
                src="/logo.webp"
                width="317"
                height="391"
                alt="Portrait of Field Marshal Sam Manekshaw, MC"
                style={{ width: '100%', height: 'auto', display: 'block' }}
              />
            </div>
            <figcaption
              style={{
                marginTop: 14,
                fontFamily: 'var(--ed-mono)',
                fontSize: 12,
                color: 'var(--ed-ink-3)',
                lineHeight: 1.5,
              }}
            >
              Field Marshal Sam Manekshaw, MC
              <br />
              1914 — 2008
            </figcaption>
          </figure>

          <div>
            <p className="mv-ed-eyebrow">
              <span className="mv-ed-eyebrow-num">03 //</span>
              <span>Namesake &amp; Ethos</span>
            </p>
            <h2 className="mv-ed-h2" style={{ marginBottom: 28 }}>
              In honor of Field Marshal Sam Manekshaw.
            </h2>

            <blockquote className="mv-ed-tribute-quote">
              “Professional knowledge and professional competence are the main attributes of
              leadership. Unless you know, and the men you command know that you know your job,
              you will never be a leader.”
              <cite className="mv-ed-tribute-cite">— Field Marshal Sam Manekshaw, MC</cite>
            </blockquote>

            <p style={{ marginTop: 28, fontSize: 15.5, lineHeight: 1.75, color: 'var(--ed-ink-2)' }}>
              Remembered as <strong>“Sam Bahadur”</strong>, India’s first Field Marshal served
              four decades across five wars and led the Indian Armed Forces as Chief of the Army
              Staff during the 1971 Liberation War. His insistence on thorough preparation,
              clarity of judgment, and calm candor shapes how this platform weighs sources,
              labels uncertainty, and strips away sensationalism.
            </p>
          </div>
        </div>
      </section>

      {/* Build Timeline */}
      <section className="mv-ed-page-section" id="timeline">
        <div className="mv-ed-container" data-reveal="">
          <p className="mv-ed-eyebrow">
            <span className="mv-ed-eyebrow-num">04 //</span>
            <span>Platform Evolution &amp; Build Log</span>
          </p>
          <h2 className="mv-ed-h2">v1.0 → v1.5 → v2.0 + Pragya</h2>
          <p className="mv-ed-lede" style={{ marginTop: 14 }}>
            Grounded strictly in milestones shipped in the public repository — no roadmap
            promises dressed up as finished software.
          </p>

          <div className="mv-ed-timeline">
            {EVOLUTION_TIMELINE.map((entry) => (
              <div className="mv-ed-timeline-row" key={entry.phase}>
                <div>
                  <p className="mv-ed-timeline-phase">{entry.phase}</p>
                  <p className="mv-ed-timeline-period">{entry.period}</p>
                </div>
                <div>
                  <h3 className="mv-ed-h3">{entry.title}</h3>
                  <p style={{ marginTop: 8, fontSize: 15, lineHeight: 1.68, color: 'var(--ed-ink-2)' }}>
                    {entry.summary}
                  </p>
                  <ul className="mv-ed-bullet-list">
                    {entry.milestones.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Principles, SOI Cartography & Data Sources */}
      <section className="mv-ed-page-section" id="cartography">
        <div className="mv-ed-container mv-ed-split" data-reveal="">
          <div className="mv-ed-sticky">
            <p className="mv-ed-eyebrow">
              <span className="mv-ed-eyebrow-num">05 //</span>
              <span>Cartographic Integrity &amp; Transparency</span>
            </p>
            <h2 className="mv-ed-h2">
              Boundaries never shift by IP address.
            </h2>
            <p style={{ marginTop: 18, fontSize: 15, lineHeight: 1.72, color: 'var(--ed-ink-2)' }}>
              Manekshaw.Vision overlays unbroken boundary geometry aligned with Survey of India
              (SOI) demarcations across Jammu &amp; Kashmir, Ladakh, and Arunachal Pradesh on top
              of standard vector tiles. We track zero behavioral advertising pixels and expose
              feed freshness openly at{' '}
              <a
                href="/status"
                className="mv-ed-inline-link"
                onClick={(e) => {
                  if (!e.ctrlKey && !e.metaKey && !e.shiftKey && e.button === 0) {
                    e.preventDefault();
                    onNavigate('/status');
                  }
                }}
              >
                /status
              </a>
              .
            </p>

            <div style={{ marginTop: 32 }}>
              <svg
                className="mv-ed-soi-svg"
                viewBox="0 0 360 390"
                fill="none"
                role="img"
                aria-label="Decorative SOI-aligned silhouette outline of India"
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

          <div>
            <h3 className="mv-ed-h3" style={{ marginBottom: 8 }}>
              Authoritative open data sources
            </h3>
            <p style={{ fontSize: 14.5, color: 'var(--ed-ink-2)' }}>
              Every layer’s cadence, licence, and provenance is declared in{' '}
              <code style={{ fontFamily: 'var(--ed-mono)', fontSize: 13 }}>config/layers.json</code>{' '}
              and checked by Zod at build time.
            </p>

            <div className="mv-ed-hairline-list" style={{ marginTop: 22 }}>
              {DATA_SOURCES.map((src) => (
                <div
                  key={src.name}
                  style={{
                    padding: '20px 0',
                    borderBottom: '1px solid var(--ed-rule)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
                    <a
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mv-ed-inline-link"
                      style={{ color: 'var(--ed-ink)', fontSize: 15.5 }}
                    >
                      <span>{src.name}</span>
                      <ArrowUpRight size={13} strokeWidth={1.75} aria-hidden="true" />
                    </a>
                    <span style={{ fontFamily: 'var(--ed-mono)', fontSize: 11.5, color: 'var(--ed-accent-text)' }}>
                      {src.cadence}
                    </span>
                  </div>
                  <p style={{ fontSize: 14, lineHeight: 1.62, color: 'var(--ed-ink-2)' }}>
                    {src.role}
                  </p>
                </div>
              ))}
            </div>

            <div className="mv-ed-action-strip">
              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="mv-ed-btn-quiet"
              >
                <span>Inspect Source on GitHub</span>
                <ArrowUpRight size={15} strokeWidth={1.75} aria-hidden="true" />
              </a>
              <a
                href="/status"
                className="mv-ed-inline-link"
                onClick={(e) => {
                  if (!e.ctrlKey && !e.metaKey && !e.shiftKey && e.button === 0) {
                    e.preventDefault();
                    onNavigate('/status');
                  }
                }}
              >
                <span>Open Data Status</span>
                <ArrowRight size={14} strokeWidth={1.75} aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Closing Launch Bar */}
      <section className="mv-ed-page-section">
        <div className="mv-ed-container" data-reveal="">
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 24 }}>
            <div>
              <h2 className="mv-ed-h2">Explore the suite.</h2>
              <p className="mv-ed-lede" style={{ marginTop: 10 }}>
                No affiliation with any government or defense agency. Free and browser-native.
              </p>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
              <button type="button" className="mv-ed-btn-primary" onClick={onNavigateDashboard}>
                <span>Launch Dashboard</span>
                <ArrowRight size={15} strokeWidth={1.75} aria-hidden="true" />
              </button>
              <button type="button" className="mv-ed-btn-quiet" onClick={onNavigateTheatre}>
                Open Forums
              </button>
              <a href={PRAGYA_URL} target="_blank" rel="noopener noreferrer" className="mv-ed-btn-quiet">
                <span>Launch Pragya</span>
                <ArrowUpRight size={14} strokeWidth={1.75} aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      </section>
    </EditorialShell>
  );
};
