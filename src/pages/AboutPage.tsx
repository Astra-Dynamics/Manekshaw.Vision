import React, { useEffect } from 'react';
import {
  Shield,
  ArrowLeft,
  ExternalLink,
  Cpu,
  Award,
  Globe2,
  Database,
  Radio,
  CheckCircle2,
  Sun,
  Moon
} from 'lucide-react';
import { SITE_CONFIG } from '../config/site';
import { ThemeMode } from '../types';

interface AboutPageProps {
  onNavigateHome: () => void;
  onNavigateDashboard: () => void;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
}

export const AboutPage: React.FC<AboutPageProps> = ({
  onNavigateHome,
  onNavigateDashboard,
  theme = 'dark',
  onToggleTheme
}) => {
  useEffect(() => {
    window.scrollTo(0, 0);
    document.title = 'Manekshaw.Vision';
  }, []);

  const sources = [
    {
      name: 'USGS Earthquake Hazards Program',
      category: 'Seismic Telemetry',
      url: 'https://earthquake.usgs.gov',
      desc: 'Real-time global seismic feeds detailing magnitude, focal depth, coordinates, and tsunami risk thresholds.'
    },
    {
      name: 'NASA EONET (Earth Observatory Natural Event Tracker)',
      category: 'Natural Hazards',
      url: 'https://eonet.gsfc.nasa.gov',
      desc: 'Severe storms, volcanic eruptions, wildfire complexes, and extreme environmental events.'
    },
    {
      name: 'NASA FIRMS (Fire Information for Resource Management System)',
      category: 'Thermal Sensors',
      url: 'https://firms.modaps.eosdis.nasa.gov',
      desc: 'Near real-time MODIS and VIIRS satellite active fire thermal anomaly detections.'
    },
    {
      name: 'ACLED (Armed Conflict Location & Event Data)',
      category: 'Conflict Analysis',
      url: 'https://acleddata.com',
      desc: 'Standardized conflict event reporting, political violence documentation, and demonstration tracking.'
    },
    {
      name: 'OpenStreetMap & Carto Basemaps',
      category: 'Cartography',
      url: 'https://www.openstreetmap.org',
      desc: 'Open spatial vector tile infrastructure styled to strictly respect official Survey of India (SOI) boundaries.'
    },
    {
      name: 'National Weather Service (NOAA)',
      category: 'Atmospheric Hazards',
      url: 'https://api.weather.gov',
      desc: 'Official coastal gale, cyclone, and atmospheric hazard telemetry.'
    }
  ];

  return (
    <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] font-sans selection:bg-[var(--accent-soft)] selection:text-[var(--text-primary)] transition-colors">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-50 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={onNavigateHome}
              className="flex items-center gap-1.5 text-xs font-mono font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer py-2 px-2.5 rounded-lg hover:bg-[var(--bg-sunken)]"
              aria-label="Return to homepage"
            >
              <ArrowLeft size={14} strokeWidth={1.75} />
              <span>HOME</span>
            </button>
            <span className="text-[var(--border-strong)]">/</span>
            <span className="text-xs font-mono text-[var(--accent-text)] font-bold uppercase tracking-wider">
              ABOUT &amp; METHODOLOGY
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                className="p-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
              >
                {theme === 'dark' ? <Sun size={14} strokeWidth={1.75} /> : <Moon size={14} strokeWidth={1.75} />}
              </button>
            )}
            <button
              onClick={onNavigateDashboard}
              className="flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-[var(--accent-soft)] border border-[var(--border-accent)] text-[var(--accent-text)] hover:opacity-90 font-mono text-xs font-semibold transition-all cursor-pointer"
            >
              <Radio size={12} strokeWidth={1.75} />
              <span>LAUNCH DASHBOARD</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-14">
        {/* Hero Section */}
        <div className="space-y-4 text-center sm:text-left">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[var(--accent-soft)] border border-[var(--border-accent)] text-[var(--accent-text)] text-xs font-mono font-semibold tracking-wider uppercase">
            <Shield size={13} strokeWidth={1.75} />
            <span>OPEN-SOURCE SITUATIONAL AWARENESS</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-semibold text-[var(--text-primary)] tracking-tight leading-tight">
            About <span className="text-[var(--accent-text)]">Manekshaw.Vision</span>
          </h1>
          <p className="text-base sm:text-lg text-[var(--text-secondary)] leading-relaxed max-w-3xl">
            Manekshaw.Vision is an independent, non-commercial open-source intelligence (OSINT) and geopolitical situational awareness platform engineered by <strong className="text-[var(--text-primary)]">Team Astra Dynamics</strong>.
          </p>
        </div>

        {/* Section: Team Astra Dynamics */}
        <section id="team" className="p-6 sm:p-8 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] shadow-sm space-y-5">
          <div className="flex items-center gap-2.5 text-[var(--accent-text)] font-mono text-xs font-bold uppercase tracking-wider">
            <Cpu size={16} strokeWidth={1.75} />
            <span>ENGINEERING TEAM</span>
          </div>
          <div className="space-y-3">
            <h2 className="text-2xl font-semibold text-[var(--text-primary)] tracking-tight">
              Team Astra Dynamics (ADYN)
            </h2>
            <p className="text-[var(--text-secondary)] leading-relaxed">
              {SITE_CONFIG.team.description} Competing in the <strong className="text-[var(--text-primary)]">{SITE_CONFIG.team.competition}</strong> category, the team designs autonomous platforms, computer vision algorithms, and high-performance tactical monitoring dashboards built on modern web standards.
            </p>
          </div>
        </section>

        {/* Section: Namesake & Ethos */}
        <section className="p-6 sm:p-8 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] space-y-4">
          <div className="flex items-center gap-2.5 text-[var(--accent-text)] font-mono text-xs font-bold uppercase tracking-wider">
            <Award size={16} strokeWidth={1.75} />
            <span>NAMESAKE &amp; ETHOS</span>
          </div>
          <h2 className="text-2xl font-semibold text-[var(--text-primary)] tracking-tight">
            Field Marshal Sam Hormusji Framji Jamshedji Manekshaw, MC (1914–2008)
          </h2>
          <p className="text-[var(--text-secondary)] leading-relaxed">
            The platform is named in honor of Field Marshal Sam Manekshaw, Chief of the Army Staff during the 1971 Liberation War and India's first Field Marshal. His uncompromising leadership, professional competence, and moral courage embody the ideals of sovereign preparedness and unwavering vigilance.
          </p>
          <blockquote className="border-l-2 border-[var(--accent)] pl-4 py-1 text-base italic text-[var(--text-primary)] font-serif">
            &ldquo;Professional knowledge and professional competence are the main attributes of leadership. Unless you know, and the men you command know that you know your job, you will never be a leader.&rdquo;
            <span className="block text-xs font-mono font-normal text-[var(--accent-text)] not-italic mt-1.5">— Field Marshal Sam Manekshaw</span>
          </blockquote>
        </section>

        {/* Section: Cartographic Sovereignty */}
        <section className="space-y-4">
          <div className="flex items-center gap-2 text-[var(--sev-ok)] font-mono text-xs font-bold uppercase tracking-wider">
            <Globe2 size={15} strokeWidth={1.75} />
            <span>CARTOGRAPHIC INTEGRITY</span>
          </div>
          <h2 className="text-2xl font-semibold text-[var(--text-primary)] tracking-tight">
            Survey of India (SOI) Compliance
          </h2>
          <p className="text-[var(--text-secondary)] leading-relaxed">
            Unlike commercial map APIs that fragment or misrepresent Indian sovereign frontiers, Manekshaw.Vision enforces 100% adherence to official statutory Survey of India (SOI) demarcations. All territories of the Union of India—including Jammu &amp; Kashmir, Ladakh, Aksai Chin, and Arunachal Pradesh—are accurately integrated and rendered as unbroken sovereign territory.
          </p>
        </section>

        {/* Section: Telemetry Sources & Methodology */}
        <section id="methodology" className="space-y-6">
          <div className="flex items-center gap-2 text-[var(--accent-text)] font-mono text-xs font-bold uppercase tracking-wider">
            <Database size={15} strokeWidth={1.75} />
            <span>TELEMETRY ARCHITECTURE &amp; SOURCES</span>
          </div>
          <h2 className="text-2xl font-semibold text-[var(--text-primary)] tracking-tight">
            Authoritative Data Ingestion Pipeline
          </h2>
          <p className="text-[var(--text-secondary)] leading-relaxed">
            Live telemetry is continuously collected via an automated 30-minute GitHub Actions ingestion workflow (<code className="text-[var(--accent-text)] font-mono text-xs">ingest-intel.yml</code>) combined with client-side upstream REST APIs:
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            {sources.map((src, i) => (
              <div key={i} className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] hover:border-[var(--border-strong)] transition-colors space-y-2 shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-mono text-[var(--accent-text)] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[var(--accent-soft)] border border-[var(--border-accent)]">
                    {src.category}
                  </span>
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[var(--text-tertiary)] hover:text-[var(--accent-text)] transition-colors"
                    aria-label={`Visit ${src.name}`}
                  >
                    <ExternalLink size={13} strokeWidth={1.75} />
                  </a>
                </div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  <a href={src.url} target="_blank" rel="noopener noreferrer" className="hover:text-[var(--accent-text)] transition-colors">
                    {src.name}
                  </a>
                </h3>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {src.desc}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Section: Disclaimers & Non-Affiliation */}
        <section className="p-6 rounded-xl border border-[var(--badge-border-critical)] bg-[var(--sev-critical-bg)] space-y-3">
          <div className="flex items-center gap-2 text-[var(--sev-critical)] font-mono text-xs font-bold uppercase tracking-wider">
            <CheckCircle2 size={15} strokeWidth={1.75} />
            <span>STATUTORY &amp; OPERATIONAL DISCLAIMER</span>
          </div>
          <p className="text-xs sm:text-sm text-[var(--text-primary)] leading-relaxed">
            {SITE_CONFIG.disclaimer} All intelligence reports, conflict polygons, flight trajectories, and maritime chokepoints displayed on this dashboard are derived entirely from publicly accessible, unclassified open-source channels.
          </p>
        </section>
      </main>

      {/* Semantic Footer */}
      <footer className="border-t border-[var(--border-subtle)] py-8 px-4 sm:px-6 lg:px-8 bg-[var(--bg-panel)] text-xs font-mono text-[var(--text-tertiary)]">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-[var(--text-primary)]">MANEKSHAW.VISION</span>
            <span>•</span>
            <span className="text-[var(--accent-text)]">Built by Team Astra Dynamics</span>
            <span>•</span>
            <a href="/privacy" className="text-[var(--text-secondary)] hover:text-[var(--accent-text)] transition-colors">Privacy</a>
            <span>•</span>
            <a href="/terms" className="text-[var(--text-secondary)] hover:text-[var(--accent-text)] transition-colors">Terms</a>
            <span>•</span>
            <a href="/status" className="text-[var(--text-secondary)] hover:text-[var(--accent-text)] transition-colors">Status</a>
          </div>

          <div className="text-center sm:text-right text-[11px] text-[var(--text-tertiary)]">
            Indian boundary demarcations strictly adhere to official Survey of India (SOI) statutory standards.
          </div>
        </div>
      </footer>
    </div>
  );
};
