import React, { useState, useMemo } from 'react';
import {
  Search,
  X,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Shield,
  Zap,
  Globe2,
  Swords,
  Check,
  Radio,
  Clock,
  AlertTriangle,
  Archive,
  Database,
  ExternalLink
} from 'lucide-react';
import { LayerKey, LayerMetadata, ThemeMode } from '../types';
import { getLayerColor } from '../utils/categoryColors';
import {
  LAYER_REGISTRY,
  CURATED_DISCLAIMER,
  formatAgeLabel,
  formatCompactMonthYear,
  formatPopoverDateLabel,
  type LayerFreshnessStatus,
  type LayerRegistryEntry,
  type LayerRuntimeState
} from '../lib/layerRegistry';


interface LayerDockProps {
  activeLayers: Record<LayerKey, boolean>;
  onToggleLayer: (layer: LayerKey) => void;
  onSetAllLayers: (enabled: boolean) => void;
  counts: Record<LayerKey, number>;
  runtimeStates?: Partial<Record<LayerKey, LayerRuntimeState>>;
  onOpenDataStatus?: () => void;
  theme?: ThemeMode;
}

export interface LayerCategoryDef {
  id: string;
  title: string;
  icon: string;
  accentColor: string;
  layerIds: LayerKey[];
}

export const LAYER_DEFINITIONS: Array<LayerMetadata & { registry: LayerRegistryEntry }> = LAYER_REGISTRY.map(
  (entry) => ({
    id: entry.id as LayerKey,
    label: entry.shortName,
    shortLabel: entry.shortLabel,
    icon: entry.icon,
    color: entry.color,
    description: entry.notes,
    registry: entry
  })
);

export const CATEGORIES: LayerCategoryDef[] = [
  {
    id: 'kinetic',
    title: 'Kinetic & Conflict',
    icon: '⚔️',
    accentColor: '#f43f5e',
    layerIds: LAYER_REGISTRY.filter((e) => e.category === 'kinetic').map((e) => e.id as LayerKey)
  },
  {
    id: 'military',
    title: 'Military & Strategic',
    icon: '🛡️',
    accentColor: '#06b6d4',
    layerIds: LAYER_REGISTRY.filter((e) => e.category === 'military').map((e) => e.id as LayerKey)
  },
  {
    id: 'infra',
    title: 'Infra & Environment',
    icon: '⚡',
    accentColor: '#10b981',
    layerIds: LAYER_REGISTRY.filter((e) => e.category === 'infra').map((e) => e.id as LayerKey)
  },
  {
    id: 'geo',
    title: 'Geo & Economics',
    icon: '🌐',
    accentColor: '#8b5cf6',
    layerIds: LAYER_REGISTRY.filter((e) => e.category === 'geo').map((e) => e.id as LayerKey)
  }
];

function getCompactStatusMark(
  reg: LayerRegistryEntry,
  rt: LayerRuntimeState | undefined,
  isLight: boolean
): {
  status: LayerFreshnessStatus;
  text: string;
  dotColor?: string;
  isOffline: boolean;
  isStale: boolean;
  textClass: string;
} {
  const status: LayerFreshnessStatus =
    rt?.status ||
    (reg.kind === 'archive'
      ? 'ARCHIVE'
      : reg.kind === 'static-sourced' || reg.kind === 'static-unsourced'
      ? 'STATIC'
      : 'UNAVAILABLE');

  if (status === 'FRESH') {
    return {
      status,
      text: formatAgeLabel(rt?.ageMinutes ?? 0),
      dotColor: '#22c55e',
      isOffline: false,
      isStale: false,
      textClass: isLight ? 'text-emerald-800' : 'text-emerald-300'
    };
  }
  if (status === 'DELAYED') {
    return {
      status,
      text: formatAgeLabel(rt?.ageMinutes ?? null),
      dotColor: '#f59e0b',
      isOffline: false,
      isStale: false,
      textClass: isLight ? 'text-amber-800' : 'text-amber-300'
    };
  }
  if (status === 'STALE') {
    return {
      status,
      text: formatAgeLabel(rt?.ageMinutes ?? null),
      dotColor: '#ef4444',
      isOffline: false,
      isStale: true,
      textClass: isLight ? 'text-rose-700' : 'text-rose-300'
    };
  }
  if (status === 'UNAVAILABLE') {
    return {
      status,
      text: 'offline',
      isOffline: true,
      isStale: false,
      textClass: isLight ? 'text-slate-600' : 'text-slate-400'
    };
  }
  if (status === 'ARCHIVE') {
    return {
      status,
      text: `Archive ${formatCompactMonthYear(reg.asOfDate)}`,
      isOffline: false,
      isStale: false,
      textClass: isLight ? 'text-amber-800' : 'text-amber-300/90'
    };
  }
  return {
    status: 'STATIC',
    text: formatCompactMonthYear(reg.asOfDate),
    isOffline: false,
    isStale: false,
    textClass: isLight ? 'text-slate-600' : 'text-slate-400'
  };
}

export const LayerDock: React.FC<LayerDockProps> = ({
  activeLayers,
  onToggleLayer,
  onSetAllLayers,
  counts,
  runtimeStates,
  onOpenDataStatus,
  theme = 'dark'
}) => {
  const isLight = theme === 'light';
  const [isOpen, setIsOpen] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [infoExpandedId, setInfoExpandedId] = useState<LayerKey | null>(null);

  // Drag-Resize State for Tactical Layers HUD (+24px desktop width for clean 1-line rows)
  const [dockWidth, setDockWidth] = useState<number>(274);
  const [dockHeight, setDockHeight] = useState<number | null>(null);
  const [isResizing, setIsResizing] = useState<'none' | 'x' | 'y' | 'corner'>('none');

  const handleStartResize = (direction: 'x' | 'y' | 'corner', e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsResizing(direction);

    const startX = e.clientX;
    const startY = e.clientY;
    const initialWidth = dockWidth;
    const initialHeight = dockHeight || 520;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (direction === 'x' || direction === 'corner') {
        const deltaX = moveEvent.clientX - startX;
        setDockWidth(Math.max(220, Math.min(420, initialWidth + deltaX)));
      }
      if (direction === 'y' || direction === 'corner') {
        const deltaY = moveEvent.clientY - startY;
        const maxHeight = window.innerHeight - 96;
        setDockHeight(Math.max(240, Math.min(maxHeight, initialHeight + deltaY)));
      }
    };

    const handleMouseUp = () => {
      setIsResizing('none');
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  // Accordion state: categories can be expanded or collapsed
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});

  const toggleCategoryCollapse = (catId: string) => {
    setCollapsedCategories((prev) => ({
      ...prev,
      [catId]: !prev[catId]
    }));
  };

  const unavailableIds = useMemo(() => {
    const set = new Set<LayerKey>();
    for (const entry of LAYER_REGISTRY) {
      const id = entry.id as LayerKey;
      const rt = runtimeStates?.[id];
      if ((entry.kind === 'live' || entry.kind === 'ingested') && (!rt || rt.status === 'UNAVAILABLE')) {
        set.add(id);
      }
    }
    return set;
  }, [runtimeStates]);

  const activeCount = LAYER_DEFINITIONS.filter((l) => !!activeLayers[l.id] && !unavailableIds.has(l.id)).length;
  const totalLayers = LAYER_DEFINITIONS.filter((l) => !unavailableIds.has(l.id)).length;

  const layerMap = useMemo(() => {
    const map = new Map<LayerKey, LayerMetadata>();
    LAYER_DEFINITIONS.forEach((l) => map.set(l.id, l));
    return map;
  }, []);

  // Filtered categories based on search
  const filteredCategories = useMemo(() => {
    if (!searchQuery.trim()) {
      return CATEGORIES.map((cat) => ({
        ...cat,
        layers: cat.layerIds.map((id) => layerMap.get(id)!).filter(Boolean)
      }));
    }

    const q = searchQuery.toLowerCase();
    return CATEGORIES.map((cat) => {
      const matched = cat.layerIds
        .map((id) => layerMap.get(id)!)
        .filter(
          (l) =>
            l &&
            (l.label.toLowerCase().includes(q) ||
              l.shortLabel.toLowerCase().includes(q) ||
              l.description.toLowerCase().includes(q) ||
              cat.title.toLowerCase().includes(q))
        );
      return {
        ...cat,
        layers: matched
      };
    }).filter((c) => c.layers.length > 0);
  }, [searchQuery, layerMap]);

  // When completely collapsed, show a sleek tactical pill on the map
  if (!isOpen) {
    return (
      <div
        className="select-none z-20"
        style={{
          position: 'absolute',
          top: '84px',
          left: '44px'
        }}
      >
        <button
          onClick={() => setIsOpen(true)}
          className={`flex items-center gap-2 px-2.5 py-1.2 rounded-[6px] font-mono text-xs shadow-xl transition-all group border ${
            isLight
              ? 'bg-white/95 text-[#0F172A] border-[#CBD5E1] hover:border-sky-500'
              : 'bg-[rgba(13,19,30,0.84)] text-slate-200 border-white/10 hover:border-sky-500/50'
          }`}
          style={{
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)'
          }}
          title="Open Tactical Layer Matrix"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#10b981]" />
          <span className="font-bold tracking-wider uppercase text-[11px]">LAYERS</span>
          <span className={`text-[9.5px] px-1 py-0.2 rounded font-bold border ${
            isLight
              ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border-[var(--accent)]/20'
              : 'bg-white/5 text-slate-400 border-white/10'
          }`}>
            {activeCount}/{totalLayers}
          </span>
          <ChevronDown size={11} className={`${isLight ? 'text-[var(--text-tertiary)]' : 'text-slate-400'} group-hover:text-[var(--accent-text)] transition-colors`} />
        </button>
      </div>
    );
  }

  return (
    <div
      className={`z-20 select-none overflow-hidden flex flex-col animate-fade-in shadow-2xl relative cq-panel ${
        isLight ? 'font-sans' : 'font-mono text-xs'
      }`}
      style={{
        position: 'absolute',
        top: '84px',
        left: '44px',
        width: `${dockWidth}px`,
        maxWidth: 'calc(100vw - 56px)',
        height: dockHeight ? `${dockHeight}px` : undefined,
        maxHeight: dockHeight ? `${dockHeight}px` : 'calc(100vh - 110px)',
        background: isLight ? 'var(--surface)' : 'rgba(13, 19, 30, 0.88)',
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
        border: isLight ? '1px solid var(--border-subtle)' : '1px solid rgba(255, 255, 255, 0.08)',
        borderRadius: isLight ? '12px' : '6px',
        boxShadow: isLight ? 'var(--shadow-md)' : '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
        boxSizing: 'border-box',
        transition: isResizing !== 'none' ? 'none' : 'width 0.15s ease, height 0.15s ease'
      }}
    >
      {/* 1. Header Bar: Title, Active Counter & Minimize */}
      <div
        onClick={() => setIsOpen(false)}
        className={`flex items-center justify-between cursor-pointer transition-colors ${
          isLight ? 'hover:bg-[var(--bg-sunken)]' : 'hover:bg-white/[0.04]'
        }`}
        style={{
          padding: isLight ? '8px 12px' : '6px 10px',
          background: isLight ? 'var(--bg-panel)' : 'rgba(255, 255, 255, 0.02)',
          borderBottom: isLight ? '1px solid var(--border-subtle)' : '1px solid rgba(255, 255, 255, 0.06)'
        }}
        title="Click to collapse Layer Matrix"
      >
        <div className={`flex items-center ${isLight ? 'gap-2' : 'gap-1.5'}`}>
          <span className={isLight ? "text-[13px] font-serif font-semibold text-[var(--text-primary)]" : "text-[10.5px] font-bold tracking-wider text-slate-200"}>
            TACTICAL LAYERS
          </span>
          <span
            className={`text-[9.5px] px-1.5 py-0.2 rounded font-bold ${isLight ? 'font-sans' : 'font-mono'}`}
            style={{
              background: isLight ? 'var(--accent-soft)' : 'rgba(14, 165, 233, 0.1)',
              color: isLight ? 'var(--accent-text)' : '#38BDF8',
              border: isLight ? '1px solid rgba(198, 97, 63, 0.25)' : '1px solid rgba(56, 189, 248, 0.25)'
            }}
          >
            {activeCount}/{totalLayers}
          </span>
        </div>

        <div className="flex items-center gap-1 text-slate-400">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_#10b981]" />
          <ChevronUp size={12} className={isLight ? 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]' : 'hover:text-white'} />
        </div>
      </div>

      {/* 2. Search & Bulk Actions Bar */}
      <div
        className="space-y-1.5"
        style={{
          padding: isLight ? '8px 12px' : '6px 10px',
          borderBottom: isLight ? '1px solid var(--border-subtle)' : '1px solid rgba(255, 255, 255, 0.06)',
          background: isLight ? 'var(--surface)' : undefined
        }}
      >
        <div
          className={`flex items-center gap-1.5 ${isLight ? 'px-2.5 py-1.5 rounded-lg' : 'px-2 py-1 rounded'} border transition-colors ${
            isLight
              ? 'border-[var(--border-strong)] bg-[var(--surface)] focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--focus-ring)]'
              : 'border-white/10 bg-white/[0.03] focus-within:border-sky-500/50'
          }`}
        >
          <Search size={11} className={isLight ? 'text-[var(--text-tertiary)] shrink-0' : 'text-slate-400 shrink-0'} />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter matrix..."
            className={`w-full bg-transparent border-none focus:outline-none ${
              isLight ? 'font-sans text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]' : 'font-mono text-[10.5px] text-slate-200 placeholder:text-slate-500'
            }`}
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className={`${isLight ? 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]' : 'text-slate-400 hover:text-white'} shrink-0 ml-1`}
            >
              <X size={10} />
            </button>
          )}
        </div>

        {/* Quick Bulk Action Links */}
        <div className={`flex items-center justify-between text-[10px] px-0.5 ${isLight ? 'text-[var(--text-tertiary)] font-sans' : 'text-slate-400 font-mono'}`}>
          <span className="uppercase tracking-wider font-semibold">Bulk:</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                for (const l of LAYER_DEFINITIONS) {
                  if (!unavailableIds.has(l.id) && !activeLayers[l.id]) {
                    onToggleLayer(l.id);
                  }
                }
              }}
              className={`${isLight ? 'text-[var(--accent-text)] hover:text-[var(--accent-hover)]' : 'hover:text-emerald-400'} transition-colors uppercase font-bold cursor-pointer`}
            >
              Select All
            </button>
            <span>•</span>
            <button
              type="button"
              onClick={() => {
                for (const l of LAYER_DEFINITIONS) {
                  if (!unavailableIds.has(l.id) && activeLayers[l.id]) {
                    onToggleLayer(l.id);
                  }
                }
              }}
              className={`${isLight ? 'text-[var(--sev-critical)] hover:opacity-80' : 'hover:text-rose-400'} transition-colors uppercase font-bold cursor-pointer`}
            >
              Clear All
            </button>
          </div>
        </div>

        {/* Single compact legend line */}
        <div
          className={`flex items-center gap-1.5 text-[10px] font-sans leading-tight pt-0.5 whitespace-nowrap ${
            isLight ? 'text-slate-600' : 'text-slate-400'
          }`}
          data-testid="layer-legend"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
          <span>live · date = static reference · Archive = historical</span>
        </div>
      </div>

      {/* 3. Categorized Layer List with Collapsible Accordions (Auto-reflows to 2x2 matrix when wide) */}
      <div className={`overflow-y-auto layers-scrollbar py-0.5 flex-1 ${
        dockWidth > 340 ? 'grid grid-cols-2 gap-1.5 p-1.5' : 'space-y-0.5'
      }`}>
        {filteredCategories.length === 0 ? (
          <div className="text-center py-6 text-slate-400 text-xs font-mono col-span-2">
            No matching layers found
          </div>
        ) : (
          filteredCategories.map((cat) => {
            const isCatCollapsed = !!collapsedCategories[cat.id];
            const catAvailable = cat.layers.filter((l) => !unavailableIds.has(l.id));
            const catActiveCount = catAvailable.filter((l) => !!activeLayers[l.id]).length;

            return (
              <div
                key={cat.id}
                className={`border-b border-white/[0.04] last:border-b-0 ${
                  dockWidth > 340 ? 'rounded border border-white/[0.06] bg-white/[0.02] overflow-hidden' : ''
                }`}
              >
                {/* Category Header with single-line guarantee (nowrap) */}
                <div
                  onClick={() => toggleCategoryCollapse(cat.id)}
                  className={`flex items-center justify-between cursor-pointer transition-colors ${
                    isLight ? 'hover:bg-[var(--bg-sunken)]' : 'hover:bg-white/[0.03]'
                  }`}
                  style={{
                    padding: '5px 12px',
                    boxSizing: 'border-box',
                    background: isLight ? 'var(--bg-sunken)' : 'rgba(255, 255, 255, 0.04)',
                    borderTop: isLight ? '1px solid var(--border-subtle)' : undefined,
                    borderBottom: isLight ? '1px solid var(--border-subtle)' : '1px solid rgba(255, 255, 255, 0.04)',
                    whiteSpace: 'nowrap'
                  }}
                >
                  <div className="flex items-center gap-1.5 min-w-0 pr-1">
                    <span className="text-[11px] shrink-0">{cat.icon}</span>
                    <span
                      className={`truncate uppercase ${
                        isLight
                          ? 'text-[11px] font-sans font-semibold tracking-[0.06em] text-[var(--text-tertiary)]'
                          : 'text-[9.5px] font-mono font-bold tracking-wider text-slate-200'
                      }`}
                      style={{ whiteSpace: 'nowrap' }}
                    >
                      {cat.title}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`text-[9.5px] px-1.5 py-0.2 rounded font-semibold ${
                        isLight
                          ? 'font-sans bg-[var(--surface)] text-[var(--text-tertiary)] border border-[var(--border-subtle)]'
                          : 'font-mono font-bold'
                      }`}
                      style={{
                        backgroundColor: isLight ? undefined : `${cat.accentColor}18`,
                        color: isLight ? undefined : cat.accentColor,
                        border: isLight ? undefined : `1px solid ${cat.accentColor}33`
                      }}
                    >
                      {catActiveCount}/{catAvailable.length}
                    </span>
                    <span className={`text-[9px] ${isLight ? 'text-[var(--text-tertiary)]' : 'text-slate-400'}`}>
                      {isCatCollapsed ? '▶' : '▼'}
                    </span>
                  </div>
                </div>

                {/* Category Layer Rows with tight padding */}
                {!isCatCollapsed && (
                  <div className={isLight ? 'divide-y divide-[var(--border-subtle)]' : 'divide-y divide-white/[0.03]'}>
                    {cat.layers.map((layer) => {
                      const reg = LAYER_REGISTRY.find((r) => r.id === layer.id)!;
                      const rt = runtimeStates?.[layer.id];
                      const mark = getCompactStatusMark(reg, rt, isLight);
                      const isDisabled = mark.isOffline;
                      const isActive = !isDisabled && !!activeLayers[layer.id];
                      const count = counts[layer.id];
                      const isInfoOpen = infoExpandedId === layer.id;
                      const layerColor = isLight ? getLayerColor(layer.id, 'light') : layer.color;
                      const isDimmed = isDisabled || mark.isStale || !isActive;
                      const dateMeta = formatPopoverDateLabel(reg, rt?.lastUpdated);

                      return (
                        <div
                          key={layer.id}
                          className="group"
                          onKeyDown={(e) => {
                            if (e.key === 'Escape' && isInfoOpen) {
                              setInfoExpandedId(null);
                            }
                          }}
                        >
                          <div
                            role="button"
                            tabIndex={isDisabled ? -1 : 0}
                            aria-disabled={isDisabled}
                            aria-pressed={isActive}
                            title={reg.fullName || reg.name}
                            onClick={() => {
                              if (!isDisabled) onToggleLayer(layer.id);
                            }}
                            onKeyDown={(e) => {
                              if (!isDisabled && (e.key === 'Enter' || e.key === ' ')) {
                                e.preventDefault();
                                onToggleLayer(layer.id);
                              }
                            }}
                            className={`flex items-center justify-between gap-2 min-h-[32px] py-1 px-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                              isDisabled ? 'cursor-not-allowed' : 'cursor-pointer'
                            } ${
                              isLight ? 'hover:bg-[var(--bg-sunken)]' : 'hover:bg-white/[0.04]'
                            } ${isDimmed ? 'opacity-60' : 'bg-transparent'}`}
                          >
                            {/* Left: Checkbox + Colour Dot + Short Name */}
                            <div className="flex items-center gap-1.5 min-w-0">
                              <div
                                className="w-3.5 h-3.5 rounded-[3px] flex items-center justify-center shrink-0 border"
                                style={{
                                  backgroundColor: isActive ? layerColor : (isLight ? 'var(--surface)' : 'rgba(255, 255, 255, 0.05)'),
                                  borderColor: isActive ? layerColor : (isLight ? 'var(--border-strong)' : 'rgba(255, 255, 255, 0.18)')
                                }}
                              >
                                {isActive && <Check size={9} strokeWidth={3.5} className="text-white" />}
                              </div>

                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: layerColor }}
                              />

                              <span
                                className={`whitespace-nowrap ${
                                  isLight
                                    ? `text-[12px] font-sans ${isActive ? 'text-[var(--text-primary)] font-medium' : 'text-[var(--text-secondary)]'}`
                                    : `text-[11px] font-sans ${isActive ? 'text-slate-100 font-medium' : 'text-slate-300'}`
                                }`}
                              >
                                {reg.shortName}
                              </span>
                            </div>

                            {/* Right: Compact Status Mark + Info Button */}
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span
                                className={`inline-flex items-center gap-1 text-[10px] font-mono tabular-nums whitespace-nowrap ${mark.textClass}`}
                                data-testid={`layer-status-${layer.id}`}
                              >
                                {mark.dotColor && (
                                  <span
                                    className="w-1.5 h-1.5 rounded-full shrink-0"
                                    style={{ backgroundColor: mark.dotColor }}
                                    aria-hidden="true"
                                  />
                                )}
                                {mark.isOffline && (
                                  <AlertTriangle size={10} className="shrink-0" aria-hidden="true" />
                                )}
                                <span>{mark.text}</span>
                              </span>

                              <button
                                type="button"
                                aria-expanded={isInfoOpen}
                                aria-label={`Inspect ${reg.fullName || reg.shortName} provenance`}
                                title="Inspect Layer Provenance & Freshness"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setInfoExpandedId(isInfoOpen ? null : layer.id);
                                }}
                                className={`min-w-[24px] min-h-[24px] flex items-center justify-center rounded text-[10px] font-serif transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                                  isLight ? 'hover:text-[var(--accent-text)]' : 'hover:text-[#38BDF8]'
                                }`}
                                style={{
                                  color: isInfoOpen
                                    ? (isLight ? 'var(--accent-text)' : '#38BDF8')
                                    : (isLight ? 'var(--text-tertiary)' : 'rgba(148, 163, 184, 0.7)'),
                                  background: 'transparent',
                                  border: 'none',
                                  padding: 0
                                }}
                              >
                                i
                              </button>
                            </div>
                          </div>

                          {/* Collapsible Provenance & Metadata Popover */}
                          {isInfoOpen && (
                            <div
                              role="region"
                              aria-label={`${reg.fullName || reg.shortName} details`}
                              className="text-[10.5px] space-y-1.5 font-sans leading-relaxed animate-fade-in"
                              style={{
                                padding: '8px 12px',
                                boxSizing: 'border-box',
                                background: isLight ? 'var(--bg-sunken)' : 'rgba(0, 0, 0, 0.42)',
                                borderTop: isLight ? '1px solid var(--border-subtle)' : '1px solid rgba(255, 255, 255, 0.06)',
                                color: isLight ? 'var(--text-secondary)' : '#CBD5E1'
                              }}
                            >
                              <div className="font-semibold text-[11px]" style={{ color: isLight ? 'var(--text-primary)' : '#F8FAFC' }}>
                                {reg.fullName || reg.name}
                              </div>
                              <p>{reg.notes}</p>
                              {reg.provenance === 'curated' && (
                                <p className="text-[10px] italic opacity-90">{CURATED_DISCLAIMER}</p>
                              )}
                              <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-[9.5px] pt-1 border-t border-white/10">
                                <span className="font-semibold opacity-75">Status:</span>
                                <span className="font-mono">{mark.status} ({mark.text})</span>
                                <span className="font-semibold opacity-75">Provider:</span>
                                {reg.provenance === 'upstream' && reg.sourceUrl ? (
                                  <a
                                    href={reg.sourceUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="inline-flex items-center gap-1 underline truncate hover:text-sky-400"
                                  >
                                    <span className="truncate">{reg.provider}</span>
                                    <ExternalLink size={8} className="shrink-0" />
                                  </a>
                                ) : (
                                  <span className="truncate">{reg.provider}</span>
                                )}
                                <span className="font-semibold opacity-75">Licence:</span>
                                <span className="truncate">{reg.licence}</span>
                                <span className="font-semibold opacity-75">Cadence:</span>
                                <span className="truncate">{reg.refreshCadence}</span>
                                <span className="font-semibold opacity-75">{dateMeta.label}:</span>
                                <span className="font-mono tabular-nums truncate">{dateMeta.value}</span>
                                <span className="font-semibold opacity-75">Records:</span>
                                <span className="font-mono tabular-nums">{typeof count === 'number' ? count : 0}</span>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* 4. Footer Branding */}
      <div
        className={`flex items-center justify-between text-[9px] shrink-0 ${isLight ? 'font-sans' : 'font-mono'}`}
        style={{
          padding: isLight ? '5px 12px' : '4px 10px',
          background: isLight ? 'var(--bg-panel)' : 'rgba(255, 255, 255, 0.02)',
          borderTop: isLight ? '1px solid var(--border-subtle)' : '1px solid rgba(255, 255, 255, 0.04)',
          color: isLight ? 'var(--text-tertiary)' : '#38bdf8'
        }}
      >
        <span className="truncate">© MANEKSHAW.VISION</span>
        <div className="flex items-center gap-2">
          {onOpenDataStatus && (
            <button
              type="button"
              onClick={onOpenDataStatus}
              className="underline hover:opacity-80 cursor-pointer"
            >
              Data Status
            </button>
          )}
          <span style={{ color: isLight ? 'var(--text-tertiary)' : '#64748B' }}>GEOINT v1.5</span>
        </div>
      </div>

      {/* Interactive Edge & Corner Drag-Resize Handles */}
      {/* Right Edge (↔) */}
      <div
        onMouseDown={(e) => handleStartResize('x', e)}
        className="absolute right-0 top-0 bottom-0 w-[6px] -translate-x-[1px] cursor-ew-resize select-none z-30 group"
        title="Drag horizontally to resize panel width (220px - 420px)"
      >
        <div
          className={`w-[2px] h-full ml-auto transition-all ${
            isResizing === 'x' || isResizing === 'corner'
              ? 'bg-[#38BDF8] shadow-[0_0_10px_#38BDF8]'
              : 'bg-transparent group-hover:bg-[#38BDF8]/60'
          }`}
        />
      </div>

      {/* Bottom Edge (↕) */}
      <div
        onMouseDown={(e) => handleStartResize('y', e)}
        className="absolute left-0 right-0 bottom-0 h-[6px] -translate-y-[1px] cursor-ns-resize select-none z-30 group"
        title="Drag vertically to resize panel height"
      >
        <div
          className={`h-[2px] w-full mt-auto transition-all ${
            isResizing === 'y' || isResizing === 'corner'
              ? 'bg-[#38BDF8] shadow-[0_0_10px_#38BDF8]'
              : 'bg-transparent group-hover:bg-[#38BDF8]/60'
          }`}
        />
      </div>

      {/* Bottom-Right Corner (↘) */}
      <div
        onMouseDown={(e) => handleStartResize('corner', e)}
        className="absolute right-0 bottom-0 w-3.5 h-3.5 cursor-nwse-resize select-none z-40 flex items-center justify-center group"
        title="Drag corner to resize width and height simultaneously"
      >
        <svg
          width="8"
          height="8"
          viewBox="0 0 8 8"
          fill="none"
          className={`transition-all ${
            isResizing === 'corner'
              ? 'text-sky-400 scale-110 drop-shadow-[0_0_6px_#38BDF8]'
              : 'text-slate-500 group-hover:text-sky-400'
          }`}
        >
          <path d="M7 1L1 7M7 4L4 7M7 7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      </div>
    </div>
  );
};
