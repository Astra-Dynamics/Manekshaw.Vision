import React, { useEffect } from 'react';
import { ShieldAlert, ArrowLeft, Radio, Sun, Moon } from 'lucide-react';
import { ThemeMode } from '../types';

interface NotFoundPageProps {
  onNavigateHome: () => void;
  onNavigateDashboard: () => void;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
}

export const NotFoundPage: React.FC<NotFoundPageProps> = ({
  onNavigateHome,
  onNavigateDashboard,
  theme = 'dark',
  onToggleTheme
}) => {
  useEffect(() => {
    document.title = 'Manekshaw.Vision';
    let metaRobots = document.querySelector('meta[name="robots"]');
    if (!metaRobots) {
      metaRobots = document.createElement('meta');
      metaRobots.setAttribute('name', 'robots');
      document.head.appendChild(metaRobots);
    }
    metaRobots.setAttribute('content', 'noindex, follow');

    return () => {
      metaRobots?.setAttribute('content', 'index, follow');
    };
  }, []);

  return (
    <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col justify-between font-mono selection:bg-[var(--accent-soft)] selection:text-[var(--text-primary)] transition-colors">
      <header className="border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] px-4 sm:px-8 h-14 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-bold tracking-wider text-[var(--text-primary)]">
          <span className="text-[var(--sev-critical)]">●</span>
          <span>MANEKSHAW.VISION</span>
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
            onClick={onNavigateHome}
            className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors flex items-center gap-1.5 cursor-pointer py-1.5 px-2.5 rounded-lg hover:bg-[var(--bg-sunken)]"
          >
            <ArrowLeft size={13} strokeWidth={1.75} />
            <span>RETURN HOME</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4">
        <div className="max-w-md w-full p-8 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface)] text-center space-y-6 shadow-md">
          <div className="w-14 h-14 rounded-full bg-[var(--sev-critical-bg)] border border-[var(--badge-border-critical)] mx-auto flex items-center justify-center text-[var(--sev-critical)]">
            <ShieldAlert size={26} strokeWidth={1.75} />
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-bold text-[var(--sev-critical)] tracking-widest uppercase">
              SECTOR 404 // RECON TARGET UNRESOLVED
            </div>
            <h1 className="text-3xl font-semibold text-[var(--text-primary)] tracking-tight font-sans">
              Coordinates Not Found
            </h1>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed font-sans">
              The tactical intelligence route or sector requested is not cataloged in the active registry. Return to sovereign airspace or open the primary dashboard.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
            <button
              onClick={onNavigateHome}
              className="px-4 py-2.5 rounded-lg bg-[var(--bg-panel)] hover:bg-[var(--bg-sunken)] text-xs font-semibold text-[var(--text-primary)] border border-[var(--border-strong)] transition-colors cursor-pointer flex items-center justify-center gap-2"
            >
              <ArrowLeft size={13} strokeWidth={1.75} />
              <span>RETURN TO BASE</span>
            </button>
            <button
              onClick={onNavigateDashboard}
              className="px-4 py-2.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--on-accent)] text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-2"
            >
              <Radio size={13} strokeWidth={1.75} />
              <span>OPEN DASHBOARD</span>
            </button>
          </div>
        </div>
      </main>

      <footer className="border-t border-[var(--border-subtle)] py-6 px-4 text-center text-xs text-[var(--text-tertiary)]">
        Built by Team Astra Dynamics
      </footer>
    </div>
  );
};
