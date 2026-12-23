import React, { useEffect, useState } from 'react';
import { X, Crosshair, Anchor, Plane, Cable, ShieldAlert, Info, ExternalLink } from 'lucide-react';
import { CONFLICT_CLUSTERING_RULE, type LonLat, type NearestEntityResult } from '../lib/geoAnalysis';
import type { GlobeAnalysisResponse } from '../workers/globeAnalysis.worker';
import type { ThemeMode } from '../types';

interface GlobeAnalysisPanelProps {
  center: LonLat;
  radiusKm: number;
  onChangeRadiusKm: (km: number) => void;
  analysis: GlobeAnalysisResponse | null;
  loading: boolean;
  onClose: () => void;
  theme?: ThemeMode;
}

function EntityRow({
  icon,
  label,
  item,
  emptyLabel = 'No data',
}: {
  icon: React.ReactNode;
  label: string;
  item: NearestEntityResult | null;
  emptyLabel?: string;
}) {
  return (
    <div
      className="p-2.5 rounded border space-y-1"
      style={{
        background: 'var(--bg-surface-elevated)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
          {icon}
          <span>{label}</span>
        </span>
        {item ? (
          <span className="text-[10.5px] font-mono tabular-nums font-semibold text-[var(--accent-text)]">
            {item.distanceKm.toLocaleString()} km ({item.distanceNmi.toLocaleString()} nmi) · {item.bearingDeg}° {item.bearingCompass}
          </span>
        ) : (
          <span className="text-[10.5px] font-mono text-[var(--text-muted)]">{emptyLabel}</span>
        )}
      </div>

      {item ? (
        <div className="space-y-0.5">
          <div className="text-xs font-semibold break-words" style={{ color: 'var(--text-primary)' }}>
            {item.name}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-[var(--text-muted)]">
            <span>{item.meta || `${item.coordinates[1].toFixed(2)}°, ${item.coordinates[0].toFixed(2)}°`}</span>
            {item.sourceUrl && (
              <a
                href={item.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 underline hover:opacity-80"
              >
                <span>{item.source || 'Source'}</span>
                <ExternalLink size={9} />
              </a>
            )}
          </div>
        </div>
      ) : (
        <div className="text-[11px] text-[var(--text-muted)]">
          No data available from configured public source.
        </div>
      )}
    </div>
  );
}

export const GlobeAnalysisPanel: React.FC<GlobeAnalysisPanelProps> = ({
  center,
  radiusKm,
  onChangeRadiusKm,
  analysis,
  loading,
  onClose,
  theme = 'dark',
}) => {
  const isLight = theme === 'light';
  const [showFormula, setShowFormula] = useState(true);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const risk = analysis?.risk;
  const riskBadgeStyle =
    !risk || risk.level === 'NO DATA'
      ? 'bg-slate-500/15 text-slate-400 border-slate-500/30'
      : risk.level === 'HIGH'
      ? 'bg-rose-500/15 text-rose-400 border-rose-500/35'
      : risk.level === 'ELEVATED'
      ? 'bg-orange-500/15 text-orange-400 border-orange-500/35'
      : risk.level === 'MODERATE'
      ? 'bg-amber-500/15 text-amber-400 border-amber-500/35'
      : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35';

  return (
    <aside
      role="dialog"
      aria-label="Click-to-Analyze Spatial Assessment"
      className="fixed z-40 flex flex-col overflow-hidden shadow-2xl border max-sm:inset-x-0 max-sm:bottom-0 max-sm:top-auto max-sm:h-[62vh] max-sm:rounded-t-xl sm:top-[76px] sm:right-0 sm:bottom-0 sm:w-[390px] sm:max-w-[92vw]"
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
          <Crosshair size={15} className="text-[var(--accent-text)] shrink-0" />
          <div className="min-w-0">
            <h2 className="text-xs font-mono font-bold uppercase tracking-wider truncate">
              Click-to-Analyze
            </h2>
            <p className="text-[10.5px] font-mono tabular-nums text-[var(--text-muted)]">
              {center[1].toFixed(4)}°, {center[0].toFixed(4)}°
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close spatial analysis"
          className="p-1.5 rounded hover:bg-white/10 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <X size={15} />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
        {/* Geodesic Radius Slider */}
        <div
          className="p-2.5 rounded border space-y-1.5"
          style={{
            background: 'var(--bg-surface-elevated)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center justify-between text-[11px] font-mono">
            <span className="uppercase text-[var(--text-muted)]">Geodesic Risk Radius</span>
            <span className="font-bold tabular-nums">{radiusKm} km</span>
          </div>
          <input
            type="range"
            min={50}
            max={1000}
            step={25}
            value={radiusKm}
            onChange={(e) => onChangeRadiusKm(Number(e.target.value))}
            aria-label="Geodesic risk circle radius in kilometers"
            className="w-full accent-[var(--accent)] cursor-pointer"
          />
          <div className="flex justify-between text-[9.5px] font-mono text-[var(--text-muted)]">
            <span>50 km</span>
            <span>250 km</span>
            <span>1000 km</span>
          </div>
        </div>

        {/* Indicative Risk Level */}
        <div
          className="p-3 rounded border space-y-2"
          style={{
            background: 'var(--bg-surface-elevated)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
              Indicative Risk Level
            </span>
            <span className={`px-2 py-0.5 rounded border text-[10.5px] font-mono font-bold ${riskBadgeStyle}`}>
              {loading ? 'COMPUTING...' : risk?.level || 'NO DATA'}
              {risk && risk.score !== null ? ` (${risk.score}/100)` : ''}
            </span>
          </div>

          <div className="text-[10px] font-mono text-amber-400/90">
            Indicative, not operational guidance
          </div>

          <button
            type="button"
            onClick={() => setShowFormula((v) => !v)}
            className="inline-flex items-center gap-1 text-[10.5px] font-mono underline text-[var(--accent-text)] cursor-pointer"
          >
            <Info size={11} />
            <span>{showFormula ? 'Hide "Why this score?"' : 'Why this score?'}</span>
          </button>

          {showFormula && risk && (
            <div className="pt-1.5 border-t border-white/10 text-[10.5px] space-y-1 text-[var(--text-secondary)]">
              {!risk.hasConflictData ? (
                <p>
                  <strong>No conflict event data loaded:</strong> UCDP GED requires a token or offline download; no-data never defaults to Low risk.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-1 font-mono text-[10px]">
                  <span>Events in {radiusKm} km:</span>
                  <span className="text-right tabular-nums">{risk.eventCount}</span>
                  <span>Fatalities:</span>
                  <span className="text-right tabular-nums">{risk.fatalities}</span>
                  <span>Recency weight sum:</span>
                  <span className="text-right tabular-nums">{risk.weightedRecencySum}</span>
                  <span>Nearby advisories:</span>
                  <span className="text-right tabular-nums">{risk.nearbyAdvisoryCount}</span>
                </div>
              )}
              <p className="text-[9.5px] font-mono text-[var(--text-muted)] break-words">
                {risk.formulaDescription}
              </p>
            </div>
          )}
        </div>

        {/* Nearest Entities */}
        <div className="space-y-2">
          <EntityRow
            icon={<Plane size={11} />}
            label="Nearest Airbase"
            item={analysis?.nearestAirbase || null}
          />
          <EntityRow
            icon={<Anchor size={11} />}
            label="Nearest Port"
            item={analysis?.nearestPort || null}
          />
          <EntityRow
            icon={<Cable size={11} />}
            label="Nearest Subsea Cable"
            item={analysis?.nearestCable || null}
            emptyLabel="No data (OSM ODbL incomplete)"
          />
          <EntityRow
            icon={<ShieldAlert size={11} />}
            label="Nearest Conflict Zone"
            item={analysis?.nearestConflictZone || null}
          />
          <p className="text-[9.5px] font-mono text-[var(--text-muted)] px-0.5">
            Clustering rule: {CONFLICT_CLUSTERING_RULE}
          </p>
        </div>

        {/* Attribution & Dataset Freshness */}
        {analysis?.manifest && (
          <div
            className="p-2.5 rounded border space-y-1 text-[10px]"
            style={{
              background: 'var(--bg-surface-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-muted)',
            }}
          >
            <div className="font-mono font-bold uppercase text-[9.5px]">Data Sources & Terms</div>
            {Object.entries(analysis.manifest.datasets).map(([k, ds]) => (
              <div key={k} className="flex items-center justify-between gap-2">
                <a
                  href={ds.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline truncate hover:opacity-80"
                >
                  {ds.source}
                </a>
                <span className="font-mono shrink-0">
                  {ds.status === 'ok' ? `${ds.recordCount} (${ds.asOfDate || 'n/a'})` : 'No data'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
};
