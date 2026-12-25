import React, { useEffect } from 'react';
import { X, Anchor, AlertTriangle, ExternalLink, Newspaper, ShieldAlert } from 'lucide-react';
import type { IntelNewsItem, ThemeMode } from '../types';
import type { AdvisoryRecord } from '../lib/geoAnalysis';
import { greatCircleDistanceKm } from '../lib/geoAnalysis';

export interface ChokepointDataRecord {
  id: string;
  name: string;
  kindLabel: 'Strait' | 'Canal' | 'Route';
  coordinates: [number, number];
  keywords: string[];
  affectedCountries: Array<{
    country: string;
    role: 'Exporter' | 'Importer' | 'Transit';
    reason: string;
    source: string;
    sourceUrl: string;
  }>;
  oilFlow: {
    latestQuarterMbpd: number | null;
    latestQuarterPeriod: string | null;
    baselineMbpd: number | null;
    baselinePeriod: string | null;
    pctChange: number | null;
    worldMaritimeSharePct: number | null;
    worldSharePeriod: string | null;
    status?: 'live' | 'stale' | 'unavailable' | 'not-published';
    statusReason?: string;
    updatedAt?: string | null;
    note?: string;
    source: string;
    sourceUrl: string;
  };
  shipTraffic: {
    avg7dTransits: number | null;
    yoy7dTransits: number | null;
    avg7dCapacityMt: number | null;
    yoy7dCapacityMt: number | null;
    sparkline90d: Array<{ date: string; transits: number }>;
    asOfDate: string | null;
    status?: 'live' | 'stale' | 'unavailable' | 'not-published';
    statusReason?: string;
    updatedAt?: string | null;
    source: string;
    sourceUrl: string;
    caveat: string;
  };
}

interface ChokepointImpactCardProps {
  chokepoint: ChokepointDataRecord;
  allChokepoints: ChokepointDataRecord[];
  onSelectChokepoint: (cp: ChokepointDataRecord) => void;
  advisories: AdvisoryRecord[];
  news: IntelNewsItem[];
  isStale?: boolean;
  onClose: () => void;
  theme?: ThemeMode;
}

function Sparkline({ points }: { points: Array<{ date: string; transits: number }> }) {
  if (!points || points.length < 2) {
    return (
      <div className="h-10 flex items-center justify-center text-[10px] font-mono text-[var(--text-muted)] border border-dashed border-white/10 rounded">
        No data (90-day transit series unavailable)
      </div>
    );
  }
  const w = 300;
  const h = 44;
  const vals = points.map((p) => p.transits);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const d = points
    .map((p, idx) => {
      const x = (idx / (points.length - 1)) * w;
      const y = h - 4 - ((p.transits - min) / span) * (h - 8);
      return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-11 overflow-visible" aria-label="90-day ship transits sparkline">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.8" className="text-sky-400" />
    </svg>
  );
}

export const ChokepointImpactCard: React.FC<ChokepointImpactCardProps> = ({
  chokepoint,
  allChokepoints,
  onSelectChokepoint,
  advisories,
  news,
  isStale = false,
  onClose,
  theme = 'dark',
}) => {
  const isLight = theme === 'light';

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const nearbyAdvisories = advisories.filter(
    (adv) => adv.coordinates && greatCircleDistanceKm(chokepoint.coordinates, adv.coordinates) <= 600
  );

  const matchingNews = news
    .filter((item) => {
      const txt = `${item.title} ${item.summary || ''}`.toLowerCase();
      return chokepoint.keywords.some((kw) => txt.includes(kw.toLowerCase()));
    })
    .slice(0, 6);

  const { oilFlow, shipTraffic } = chokepoint;
  const samePeriodForShare =
    oilFlow.worldMaritimeSharePct !== null &&
    oilFlow.worldSharePeriod &&
    oilFlow.latestQuarterPeriod &&
    oilFlow.worldSharePeriod === oilFlow.latestQuarterPeriod;

  return (
    <aside
      role="dialog"
      aria-label={`Chokepoint Impact Card: ${chokepoint.name}`}
      className="fixed z-40 flex flex-col overflow-hidden shadow-2xl border max-sm:inset-x-0 max-sm:bottom-0 max-sm:top-auto max-sm:h-[68vh] max-sm:rounded-t-xl sm:top-[76px] sm:right-0 sm:bottom-0 sm:w-[410px] sm:max-w-[94vw]"
      style={{
        background: 'var(--bg-surface)',
        borderColor: 'var(--border-medium)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between gap-2 px-4 py-3 border-b shrink-0"
        style={{
          background: isLight ? 'var(--bg-panel)' : 'var(--bg-surface-elevated)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Anchor size={15} className="text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="text-xs font-mono font-bold uppercase tracking-wider truncate">
                {chokepoint.name}
              </h2>
              <span className="px-1.5 py-0.5 rounded text-[9.5px] font-mono uppercase bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                {chokepoint.kindLabel}
              </span>
              {isStale && (
                <span className="px-1.5 py-0.5 rounded text-[9.5px] font-mono uppercase bg-amber-500/15 text-amber-400 border border-amber-500/30">
                  stale
                </span>
              )}
            </div>
            <p className="text-[10px] font-mono tabular-nums text-[var(--text-muted)]">
              {chokepoint.coordinates[1].toFixed(2)}°, {chokepoint.coordinates[0].toFixed(2)}°
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close chokepoint card"
          className="p-1.5 rounded hover:bg-white/10 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <X size={15} />
        </button>
      </div>

      {/* Keyboard-accessible Chokepoint Switcher */}
      <div
        className="px-3 py-2 border-b flex items-center gap-1.5 overflow-x-auto shrink-0"
        style={{ borderColor: 'var(--border-subtle)' }}
        role="tablist"
        aria-label="Chokepoints list"
      >
        {allChokepoints.map((cp) => {
          const active = cp.id === chokepoint.id;
          return (
            <button
              key={cp.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectChokepoint(cp)}
              className={`px-2 py-1 rounded text-[10px] font-mono whitespace-nowrap border cursor-pointer transition-colors ${
                active
                  ? 'bg-sky-500/20 text-sky-400 border-sky-500/40 font-bold'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/5'
              }`}
            >
              {cp.name}
            </button>
          );
        })}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
        {/* a & b) Oil Flows & Share */}
        <section
          className="p-2.5 rounded border space-y-1.5"
          style={{ background: 'var(--bg-surface-elevated)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
              Oil Flow (million bbl/day)
            </span>
            <a
              href={oilFlow.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[9.5px] font-mono underline text-[var(--text-muted)]"
            >
              <span>US EIA</span>
              <ExternalLink size={9} />
            </a>
          </div>

          {oilFlow.status === 'stale' && (
            <div className="text-[9.5px] font-mono text-[var(--sev-high)] bg-[var(--sev-high-bg)] px-2 py-0.5 rounded">
              Stale: last updated {oilFlow.updatedAt ? oilFlow.updatedAt.slice(0, 10) : 'unknown'} ({oilFlow.statusReason || 'refresh failed'})
            </div>
          )}
          {oilFlow.status === 'unavailable' && (
            <div className="text-[10px] font-mono text-[var(--text-muted)]">
              Source unavailable{oilFlow.statusReason ? `: ${oilFlow.statusReason}` : ''}
            </div>
          )}
          {oilFlow.status === 'not-published' && (
            <div className="text-[10px] font-mono text-[var(--text-muted)]">
              Not published for this chokepoint.
            </div>
          )}

          <div className="grid grid-cols-3 gap-2 font-mono text-[10.5px]">
            <div>
              <div className="text-[9.5px] text-[var(--text-muted)]">Latest Period</div>
              <div className="font-bold tabular-nums">
                {oilFlow.latestQuarterMbpd !== null ? `${oilFlow.latestQuarterMbpd} mb/d` : '—'}
              </div>
              {oilFlow.latestQuarterPeriod && (
                <div className="text-[9px] text-[var(--text-muted)]">{oilFlow.latestQuarterPeriod}</div>
              )}
            </div>
            <div>
              <div className="text-[9.5px] text-[var(--text-muted)]">Pre-Disruption</div>
              <div className="font-bold tabular-nums">
                {oilFlow.baselineMbpd !== null ? `${oilFlow.baselineMbpd} mb/d` : '—'}
              </div>
              {oilFlow.baselinePeriod && (
                <div className="text-[9px] text-[var(--text-muted)]">{oilFlow.baselinePeriod}</div>
              )}
            </div>
            <div>
              <div className="text-[9.5px] text-[var(--text-muted)]">% Change</div>
              <div className="font-bold tabular-nums">
                {oilFlow.pctChange !== null ? `${oilFlow.pctChange > 0 ? '+' : ''}${oilFlow.pctChange}%` : '—'}
              </div>
            </div>
          </div>

          <div className="pt-1 border-t border-[var(--border-subtle)] flex items-center justify-between text-[10.5px] font-mono">
            <span className="text-[var(--text-muted)]">Share of world maritime oil trade:</span>
            <span className="font-bold tabular-nums">
              {samePeriodForShare ? `${oilFlow.worldMaritimeSharePct}% (${oilFlow.worldSharePeriod})` : '—'}
            </span>
          </div>
          {(oilFlow.note || oilFlow.updatedAt) && (
            <div className="flex items-center justify-between gap-2 text-[9px] text-[var(--text-muted)]">
              <span>{oilFlow.note || ''}</span>
              {oilFlow.updatedAt && <span className="font-mono shrink-0">updated {oilFlow.updatedAt.slice(0, 10)}</span>}
            </div>
          )}
        </section>

        {/* c) Ship Transits & Cargo + 90d Sparkline */}
        <section
          className="p-2.5 rounded border space-y-2"
          style={{ background: 'var(--bg-surface-elevated)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
              Ship Transits & Capacity (7d Avg vs YoY)
            </span>
            <a
              href={shipTraffic.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[9.5px] font-mono underline text-[var(--text-muted)]"
            >
              <span>IMF PortWatch</span>
              <ExternalLink size={9} />
            </a>
          </div>

          {shipTraffic.status === 'stale' && (
            <div className="text-[9.5px] font-mono text-[var(--sev-high)] bg-[var(--sev-high-bg)] px-2 py-0.5 rounded">
              Stale: last updated {shipTraffic.updatedAt ? shipTraffic.updatedAt.slice(0, 10) : 'unknown'} ({shipTraffic.statusReason || 'refresh failed'})
            </div>
          )}
          {shipTraffic.status === 'unavailable' && (
            <div className="text-[10px] font-mono text-[var(--text-muted)]">
              Source unavailable{shipTraffic.statusReason ? `: ${shipTraffic.statusReason}` : ''}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 font-mono text-[10.5px]">
            <div>
              <div className="text-[9.5px] text-[var(--text-muted)]">7d Avg Transits / Day</div>
              <div className="font-bold tabular-nums">
                {shipTraffic.avg7dTransits !== null ? shipTraffic.avg7dTransits : '—'}
                {shipTraffic.yoy7dTransits !== null ? ` (YoY: ${shipTraffic.yoy7dTransits})` : ''}
              </div>
            </div>
            <div>
              <div className="text-[9.5px] text-[var(--text-muted)]">Est. Capacity (7d Avg)</div>
              <div className="font-bold tabular-nums">
                {shipTraffic.avg7dCapacityMt !== null ? `${shipTraffic.avg7dCapacityMt.toLocaleString()} M DWT` : '—'}
                {shipTraffic.yoy7dCapacityMt !== null ? ` (YoY: ${shipTraffic.yoy7dCapacityMt.toLocaleString()})` : ''}
              </div>
            </div>
          </div>

          <Sparkline points={shipTraffic.sparkline90d} />

          <div className="flex items-center justify-between gap-2 text-[9.5px] text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1">
              <AlertTriangle size={10} className="text-amber-400 shrink-0" />
              <span>{shipTraffic.caveat}</span>
            </span>
            {shipTraffic.asOfDate && <span className="font-mono shrink-0">as of {shipTraffic.asOfDate}</span>}
          </div>
        </section>

        {/* d) Most Affected Countries */}
        <section
          className="p-2.5 rounded border space-y-1.5"
          style={{ background: 'var(--bg-surface-elevated)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
            Most Affected Countries
          </div>
          <div className="space-y-1.5">
            {chokepoint.affectedCountries.map((c, idx) => (
              <div key={idx} className="text-[11px] space-y-0.5 pb-1.5 border-b border-white/5 last:border-b-0 last:pb-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{c.country}</span>
                  <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-white/5 text-[var(--text-muted)]">
                    {c.role}
                  </span>
                </div>
                <p className="text-[10.5px] text-[var(--text-secondary)]">{c.reason}</p>
                <a
                  href={c.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[9.5px] font-mono underline text-[var(--text-muted)]"
                >
                  <span>Source: {c.source}</span>
                  <ExternalLink size={9} />
                </a>
              </div>
            ))}
          </div>
        </section>

        {/* e) Official Advisories (Separate from News) */}
        <section
          className="p-2.5 rounded border space-y-1.5"
          style={{ background: 'var(--bg-surface-elevated)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
            <ShieldAlert size={11} className="text-amber-400" />
            <span>Official Navigational Advisories (UKMTO / MARAD / NGA)</span>
          </div>
          {nearbyAdvisories.length === 0 ? (
            <div className="text-[10.5px] text-[var(--text-muted)]">
              Source unavailable: NGA Broadcast Warnings returned HTTP 503; UKMTO and MARAD MSCI return HTTP 403 to automated requests.
            </div>
          ) : (
            <div className="space-y-1.5">
              {nearbyAdvisories.slice(0, 5).map((adv) => (
                <div key={adv.id} className="text-[10.5px] space-y-0.5">
                  <a
                    href={adv.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium underline hover:text-sky-400 inline-flex items-center gap-1"
                  >
                    <span>{adv.title}</span>
                    <ExternalLink size={9} />
                  </a>
                  <div className="text-[9.5px] font-mono text-[var(--text-muted)]">
                    {adv.issuer} · Issued {adv.issuedAt}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Separate "News" section */}
        <section
          className="p-2.5 rounded border space-y-1.5"
          style={{ background: 'var(--bg-surface-elevated)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
              <Newspaper size={11} className="text-sky-400" />
              <span>News</span>
            </span>
            <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400">
              Intel Feed (not an advisory)
            </span>
          </div>

          {matchingNews.length === 0 ? (
            <div className="text-[11px] text-[var(--text-muted)]">No matching recent news items.</div>
          ) : (
            <div className="space-y-1.5">
              {matchingNews.map((item) => (
                <div key={item.id} className="text-[10.5px] pb-1.5 border-b border-white/5 last:border-b-0 last:pb-0">
                  {item.sourceUrl || item.link ? (
                    <a
                      href={item.sourceUrl || item.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium hover:text-sky-400 inline-flex items-center gap-1"
                    >
                      <span>{item.title}</span>
                      <ExternalLink size={9} className="shrink-0" />
                    </a>
                  ) : (
                    <span className="font-medium">{item.title}</span>
                  )}
                  <div className="text-[9.5px] font-mono text-[var(--text-muted)]">
                    {item.source} · {item.timeAgo}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </aside>
  );
};
