import React, { useState, useEffect, useMemo, useRef, useDeferredValue } from 'react';
import {
  Search,
  Globe,
  Mountain,
  MountainSnow,
  Compass,
  Landmark,
  Building2,
  Trees,
  Waves,
  Snowflake,
  Navigation,
  Ship,
  Anchor,
  Radar,
  Crosshair,
  Radiation,
  Route,
  AlertTriangle,
  Cable,
  Flame,
  ShieldAlert,
  Shield,
  ShieldCheck,
  Eye,
  Sun,
  Moon,
  ChevronRight,
  MapPin,
  Command,
  X,
} from 'lucide-react';
import { TheaterView, ThemeMode, LayerKey } from '../types';
import { COUNTRY_INTEL_DATABASE, CountryIntelDetails } from '../data/countryIntel';
import { INTEL_HOTSPOTS } from '../data/hotspots';

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectCountry: (code: string, name: string) => void;
  onSelectView: (view: TheaterView) => void;
  onCenterMap: (coords: [number, number], zoom?: number) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onToggleLayer: (layer: LayerKey) => void;
}

interface PaletteItem {
  id: string;
  title: string;
  subtitle: string;
  category: 'Country' | 'Conflict' | 'Hotspot' | 'Action' | 'Theater';
  searchText: string;
  titleLower: string;
  icon: React.ReactNode;
  action: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  onSelectCountry,
  onSelectView,
  onCenterMap,
  theme,
  onToggleTheme,
}) => {
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [resultsReady, setResultsReady] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const isLight = theme === 'light';

  // Paint shell + focused input first, then render results on the next frame
  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setResultsReady(false);
      const id = requestAnimationFrame(() => {
        inputRef.current?.focus();
        setResultsReady(true);
      });
      return () => cancelAnimationFrame(id);
    }
    setResultsReady(false);
  }, [isOpen]);

  // Build searchable items with pre-lowercased fields for instant filtering
  const items: PaletteItem[] = useMemo(() => {
    const list: PaletteItem[] = [];

    const theaters: { id: TheaterView; name: string }[] = [
      { id: 'global', name: 'Global Command View' },
      { id: 'asia', name: 'Asia Continental Theater' },
      { id: 'africa', name: 'Africa Continental Theater' },
      { id: 'europe', name: 'Europe Continental Theater' },
      { id: 'north-america', name: 'North America Continental Theater' },
      { id: 'south-america', name: 'South America Continental Theater' },
      { id: 'oceania', name: 'Oceania Continental Theater' },
      { id: 'antarctica', name: 'Antarctica Polar Theater' },
    ];

    const theaterIconMap: Partial<Record<TheaterView, React.ReactNode>> = {
      global: <Globe size={14} style={{ color: isLight ? '#A6492A' : '#60A5FA' }} />,
      asia: <Mountain size={14} style={{ color: isLight ? '#B45309' : '#F59E0B' }} />,
      africa: <Compass size={14} style={{ color: isLight ? '#C2410C' : '#FB923C' }} />,
      europe: <Landmark size={14} style={{ color: isLight ? '#1D4ED8' : '#818CF8' }} />,
      'north-america': <Building2 size={14} style={{ color: isLight ? '#0369A1' : '#38BDF8' }} />,
      'south-america': <Trees size={14} style={{ color: isLight ? '#047857' : '#34D399' }} />,
      oceania: <Waves size={14} style={{ color: isLight ? '#0E7490' : '#22D3EE' }} />,
      antarctica: <Snowflake size={14} style={{ color: isLight ? '#475569' : '#CBD5E1' }} />,
    };

    const hotspotIconMap: Record<string, React.ReactNode> = {
      taiwan_strait: <Navigation size={14} style={{ color: isLight ? '#B91C1C' : '#F87171' }} />,
      strait_of_hormuz: <Ship size={14} style={{ color: isLight ? '#C2410C' : '#FB923C' }} />,
      red_sea_bab_el_mandeb: <Anchor size={14} style={{ color: isLight ? '#B45309' : '#FBBF24' }} />,
      eastern_ladakh_lac: <MountainSnow size={14} style={{ color: isLight ? '#0369A1' : '#38BDF8' }} />,
      south_china_sea: <Radar size={14} style={{ color: isLight ? '#0E7490' : '#22D3EE' }} />,
      korean_dmz: <Crosshair size={14} style={{ color: isLight ? '#B91C1C' : '#F87171' }} />,
      zaporizhzhia_npp: <Radiation size={14} style={{ color: isLight ? '#A16207' : '#FACC15' }} />,
      golan_lebanon_border: <Flame size={14} style={{ color: isLight ? '#C2410C' : '#FB923C' }} />,
      suwalki_gap: <Route size={14} style={{ color: isLight ? '#4338CA' : '#818CF8' }} />,
      malacca_andaman_chokepoint: <Waves size={14} style={{ color: isLight ? '#0E7490' : '#22D3EE' }} />,
      sahel_burkina_mali_niger: <AlertTriangle size={14} style={{ color: isLight ? '#B45309' : '#F59E0B' }} />,
      baltic_critical_infra: <Cable size={14} style={{ color: isLight ? '#0369A1' : '#60A5FA' }} />,
    };

    const countryRiskIconMap: Record<CountryIntelDetails['ciiRiskLevel'], React.ReactNode> = {
      Critical: <ShieldAlert size={14} style={{ color: isLight ? '#B91C1C' : '#F87171' }} />,
      High: <AlertTriangle size={14} style={{ color: isLight ? '#C2410C' : '#FB923C' }} />,
      Elevated: <Shield size={14} style={{ color: isLight ? '#B45309' : '#FBBF24' }} />,
      Watchlist: <Eye size={14} style={{ color: isLight ? '#1D4ED8' : '#60A5FA' }} />,
      Stable: <ShieldCheck size={14} style={{ color: isLight ? '#047857' : '#34D399' }} />,
    };

    theaters.forEach((th) => {
      const subtitle = 'Theater preset camera';
      list.push({
        id: `theater_${th.id}`,
        title: th.name,
        subtitle,
        category: 'Theater',
        titleLower: th.name.toLowerCase(),
        searchText: `${th.name} ${subtitle} theater`.toLowerCase(),
        icon: theaterIconMap[th.id] || <Globe size={14} style={{ color: isLight ? '#A6492A' : '#60A5FA' }} />,
        action: () => {
          onSelectView(th.id);
          onClose();
        },
      });
    });

    list.push({
      id: 'action_theme',
      title: `Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode`,
      subtitle: `Current theme: ${theme === 'dark' ? 'Dark' : 'Light'}`,
      category: 'Action',
      titleLower: `switch to ${theme === 'dark' ? 'light' : 'dark'} mode`,
      searchText: `toggle switch theme ${theme === 'dark' ? 'light' : 'dark'} mode appearance`,
      icon:
        theme === 'dark' ? (
          <Sun size={14} style={{ color: '#FBBF24' }} />
        ) : (
          <Moon size={14} style={{ color: '#5E5D59' }} />
        ),
      action: () => {
        onToggleTheme();
        onClose();
      },
    });

    Object.values(COUNTRY_INTEL_DATABASE).forEach((c: CountryIntelDetails) => {
      const title = `${c.name} (${c.code})`;
      const subtitle = `${c.capital} · CII ${c.ciiScore}/100 (${c.ciiRiskLevel})`;
      list.push({
        id: `country_${c.code}`,
        title,
        subtitle,
        category: 'Country',
        titleLower: c.name.toLowerCase(),
        searchText: `${c.name} ${c.code} ${c.capital} country dossier`.toLowerCase(),
        icon: countryRiskIconMap[c.ciiRiskLevel] || (
          <MapPin size={14} style={{ color: isLight ? '#5E5D59' : '#94A3B8' }} />
        ),
        action: () => {
          onSelectCountry(c.code, c.name);
          if (c.bounds) {
            const centerLon = (c.bounds[0] + c.bounds[2]) / 2;
            const centerLat = (c.bounds[1] + c.bounds[3]) / 2;
            onCenterMap([centerLon, centerLat], 4.5);
          }
          onClose();
        },
      });
    });

    INTEL_HOTSPOTS.forEach((hs) => {
      const subtitle = `Level ${hs.escalationScore}/5 flashpoint · ${hs.escalationTrend}`;
      list.push({
        id: `hotspot_${hs.id}`,
        title: hs.name,
        subtitle,
        category: 'Hotspot',
        titleLower: hs.name.toLowerCase(),
        searchText: `${hs.name} ${subtitle} hotspot`.toLowerCase(),
        icon: hotspotIconMap[hs.id] || <Flame size={14} style={{ color: isLight ? '#B45309' : '#F59E0B' }} />,
        action: () => {
          onCenterMap(hs.coordinates, 6.5);
          onClose();
        },
      });
    });

    return list;
  }, [theme, isLight, onSelectView, onClose, onToggleTheme, onSelectCountry, onCenterMap]);

  // Ranked instant search: prefix matches first, then contains (deferred for smooth typing)
  const filtered = useMemo(() => {
    if (!resultsReady) return [];
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return items.slice(0, 12);
    const prefix: PaletteItem[] = [];
    const other: PaletteItem[] = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.titleLower.startsWith(q)) {
        prefix.push(it);
      } else if (it.searchText.includes(q)) {
        other.push(it);
      }
      if (prefix.length >= 15) break;
    }
    return prefix.concat(other).slice(0, 15);
  }, [items, deferredQuery, resultsReady]);

  // Keyboard navigation + auto-scroll active item into view
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => {
          const next = (prev + 1) % Math.max(1, filtered.length);
          itemRefs.current[next]?.scrollIntoView({ block: 'nearest' });
          return next;
        });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => {
          const next = (prev - 1 + Math.max(1, filtered.length)) % Math.max(1, filtered.length);
          itemRefs.current[next]?.scrollIntoView({ block: 'nearest' });
          return next;
        });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        filtered[selectedIndex]?.action();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, filtered, selectedIndex, onClose]);

  if (!isOpen) return null;

  const ui = isLight
    ? {
        backdrop: 'rgba(31, 30, 29, 0.35)',
        panel: '#FFFFFF',
        panelBorder: '#E8E6DC',
        shadow: '0 24px 64px -16px rgba(31, 30, 29, 0.22), 0 0 0 1px rgba(31, 30, 29, 0.04)',
        headerBg: '#FFFFFF',
        divider: '#E8E6DC',
        text: '#1F1E1D',
        muted: '#5E5D59',
        faint: '#75746E',
        accent: '#A6492A',
        rowActive: '#F5F4ED',
        rowActiveBorder: '#D6D3C6',
        iconBox: '#FAF9F5',
        badgeBg: '#FAF9F5',
        footerBg: '#FAF9F5',
        kbdBg: '#F5F4ED',
      }
    : {
        backdrop: 'rgba(5, 7, 11, 0.62)',
        panel: '#0F1218',
        panelBorder: 'rgba(255, 255, 255, 0.10)',
        shadow: '0 28px 80px -20px rgba(0, 0, 0, 0.85), 0 0 0 1px rgba(255, 255, 255, 0.04)',
        headerBg: '#0F1218',
        divider: 'rgba(255, 255, 255, 0.08)',
        text: '#F1F5F9',
        muted: '#94A3B8',
        faint: '#64748B',
        accent: '#60A5FA',
        rowActive: 'rgba(255, 255, 255, 0.06)',
        rowActiveBorder: 'rgba(255, 255, 255, 0.10)',
        iconBox: '#151922',
        badgeBg: 'rgba(255, 255, 255, 0.04)',
        footerBg: '#0B0E14',
        kbdBg: 'rgba(255, 255, 255, 0.06)',
      };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1200,
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingTop: '11vh',
        paddingLeft: '16px',
        paddingRight: '16px',
        backgroundColor: ui.backdrop,
        userSelect: 'none',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search countries, hotspots, theaters, and commands"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '600px',
          backgroundColor: ui.panel,
          border: `1px solid ${ui.panelBorder}`,
          borderRadius: '14px',
          boxShadow: ui.shadow,
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          color: ui.text,
        }}
      >
        {/* Search Input Row */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            padding: '14px 16px',
            borderBottom: `1px solid ${ui.divider}`,
            backgroundColor: ui.headerBg,
          }}
        >
          <Search size={16} style={{ color: ui.faint, flexShrink: 0 }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            placeholder="Search countries, hotspots, theaters, or commands…"
            style={{
              flex: 1,
              minWidth: 0,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              fontSize: '14px',
              color: ui.text,
              fontFamily: 'var(--font-sans)',
            }}
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setSelectedIndex(0);
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '4px',
                borderRadius: '6px',
                color: ui.faint,
                cursor: 'pointer',
                background: 'transparent',
                border: 'none',
              }}
            >
              <X size={14} />
            </button>
          )}
          <kbd
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: '10px',
              fontWeight: 600,
              padding: '3px 7px',
              borderRadius: '5px',
              backgroundColor: ui.kbdBg,
              border: `1px solid ${ui.divider}`,
              color: ui.faint,
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            ESC
          </kbd>
        </div>

        {/* Results */}
        <div
          style={{
            maxHeight: '360px',
            overflowY: 'auto',
            padding: '8px',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
          }}
        >
          {!resultsReady ? (
            <div style={{ padding: '16px', fontSize: '12px', fontFamily: 'var(--font-mono)', color: ui.faint }}>
              Loading…
            </div>
          ) : filtered.length === 0 ? (
            <div
              style={{
                padding: '40px 16px',
                textAlign: 'center',
                fontSize: '12px',
                fontFamily: 'var(--font-mono)',
                color: ui.faint,
              }}
            >
              No matching countries, hotspots, or commands.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const isSelected = idx === selectedIndex;
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  onClick={() => item.action()}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    padding: '9px 10px',
                    borderRadius: '9px',
                    border: `1px solid ${isSelected ? ui.rowActiveBorder : 'transparent'}`,
                    backgroundColor: isSelected ? ui.rowActive : 'transparent',
                    cursor: 'pointer',
                    textAlign: 'left',
                    transition: 'background-color 80ms ease',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '11px', minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        width: '30px',
                        height: '30px',
                        borderRadius: '8px',
                        backgroundColor: ui.iconBox,
                        border: `1px solid ${ui.divider}`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {item.icon}
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          fontSize: '13px',
                          fontWeight: 500,
                          color: ui.text,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {item.title}
                      </div>
                      <div
                        style={{
                          fontSize: '11.5px',
                          color: ui.muted,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {item.subtitle}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                    <span
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: '9.5px',
                        fontWeight: 600,
                        letterSpacing: '0.04em',
                        textTransform: 'uppercase',
                        padding: '2px 6px',
                        borderRadius: '5px',
                        backgroundColor: ui.badgeBg,
                        border: `1px solid ${ui.divider}`,
                        color: ui.muted,
                      }}
                    >
                      {item.category}
                    </span>
                    <ChevronRight
                      size={13}
                      style={{ color: isSelected ? ui.accent : ui.faint, flexShrink: 0 }}
                    />
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '9px 16px',
            borderTop: `1px solid ${ui.divider}`,
            backgroundColor: ui.footerBg,
            fontFamily: 'var(--font-mono)',
            fontSize: '10.5px',
            color: ui.faint,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <span>↑↓ Navigate</span>
            <span>↵ Open</span>
            <span>ESC Close</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', color: ui.accent }}>
            <Command size={11} />
            <span>Navigator</span>
          </div>
        </div>
      </div>
    </div>
  );
};
