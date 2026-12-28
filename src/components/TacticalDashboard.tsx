import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import LZString from 'lz-string';
import { Radio, GripVertical, Anchor } from 'lucide-react';
import { Header } from './Header';
import { AlertTicker } from './AlertTicker';
import { LayerDock } from './LayerDock';
import { RightIntelligencePanel } from './RightIntelligencePanel';
import { WorkspaceTabBar } from './WorkspaceTabBar';
import { GlobeAnalysisPanel } from './GlobeAnalysisPanel';
import { ChokepointImpactCard, type ChokepointDataRecord } from './ChokepointImpactCard';
import type { AdvisoryRecord } from '../lib/geoAnalysis';
import type { GlobeAnalysisResponse } from '../workers/globeAnalysis.worker';
import { useAuth } from '../context/AuthContext';
import { useZoneAlerts } from './zones/useZoneAlerts';
import { shapeCentroid, zoneBBox, type ZoneShape } from '../lib/geofence';
import type { DrawMode } from '../lib/zoneDrawing';
import { PlayerProvider } from '../context/PlayerContext';
import { useDraggable } from '../hooks/useDraggable';

// Code-split / Lazy-loaded modal & heavy components
const MapComponent = React.lazy(() => import('./MapComponent').then(m => ({ default: m.MapComponent })));
const ZonesPanel = React.lazy(() => import('./zones/ZonesPanel').then(m => ({ default: m.ZonesPanel })));
const AskManVis = React.lazy(() => import('./AskManVis').then(m => ({ default: m.AskManVis })));
const CountryBriefModal = React.lazy(() => import('./CountryBriefModal').then(m => ({ default: m.CountryBriefModal })));
const loadCommandPalette = () => import('./CommandPalette').then(m => ({ default: m.CommandPalette }));
const CommandPalette = React.lazy(loadCommandPalette);
const IntelWorkspaceDrawer = React.lazy(() => import('./IntelWorkspaceDrawer').then(m => ({ default: m.IntelWorkspaceDrawer })));
const AuthModal = React.lazy(() => import('./AuthModal').then(m => ({ default: m.AuthModal })));

import { filterByTimeRange, getLiveHotspotsWithMeta, fetchNextFeedPage, getLiveFeedPaginationMeta, getFeedStatusMeta, invalidateFeedCache } from '../services/liveFeedAdapter';
import type { SnapshotStatusMeta } from '../services/sensorAdapter';
import { getCountryIntel, CountryIntelDetails } from '../data/countryIntel';
import {
  LayerKey,
  TheaterView,
  MapFeatureItem,
  IntelHotspot,
  ConflictZoneFeature,
  StrategicFeature,
  IntelNewsItem,
  ThemeMode,
  WorkspaceTab,
  WorkspaceDrawerItem,
  WorkspaceDrawerTab,
  WorkspaceRow,
  WorkspaceTabIntelDeskState,
  WorkspaceTabRightDrawerState,
  createDefaultIntelDeskState,
  createDefaultRightDrawerState
} from '../types';

// Curated & Reference Datasets (Static-Sourced & Archive)
import { INTEL_HOTSPOTS } from '../data/hotspots';
import { MILITARY_BASES } from '../data/militaryBases';
import { NUCLEAR_SITES } from '../data/nuclearSites';
import { STRATEGIC_WATERWAYS } from '../data/waterways';
import { SANCTIONS_REGIMES } from '../data/sanctions';
import { ECONOMIC_CENTERS } from '../data/economic';
import { IRAN_ATTACKS } from '../data/iranAttacks';
import { ADIZ_ZONES } from '../data/adizZones';
import { FORTIFIED_BORDERS } from '../data/fortifiedBorders';
import {
  LAYER_REGISTRY,
  LAYER_REGISTRY_MAP,
  computeLayerFreshness,
  type LayerRuntimeState
} from '../lib/layerRegistry';
import {
  resolveManVisDirective,
  type AskManVisBriefing,
  type ManVisActionDirective
} from '../lib/askManVisActions';

// Real-Time Live Data Feeds
import { fetchLiveEarthquakes } from '../services/earthquakes';
import { fetchNasaEonetEvents } from '../services/nasaEonet';
import { fetchWeatherAlerts } from '../services/weatherAlerts';
import { BREAKING_INTEL_DISPATCHES } from '../services/newsService';
import { getAggregatedOsintFeed } from '../services/osintFeedService';

export interface TacticalDashboardProps {
  onNavigateHome: () => void;
  onNavigateLogin?: (mode?: 'signin' | 'signup') => void;
}

const ALL_LAYER_KEYS: LayerKey[] = LAYER_REGISTRY.map((entry) => entry.id as LayerKey);

// Bitmask encoding: active layers fit into bitmask -> hex characters
const DEFAULT_LAYER_MASK = ALL_LAYER_KEYS.reduce((mask, key, idx) => {
  return LAYER_REGISTRY_MAP[key]?.defaultEnabled ? mask | (1 << idx) : mask;
}, 0);

export const encodeLayersToHex = (layers: Record<LayerKey, boolean>): string => {
  let mask = 0;
  ALL_LAYER_KEYS.forEach((key, idx) => {
    if (layers[key]) {
      mask |= (1 << idx);
    }
  });
  return mask.toString(16);
};

export const decodeLayersFromHex = (hex: string): Record<LayerKey, boolean> => {
  const mask = parseInt(hex, 16);
  const obj = {} as Record<LayerKey, boolean>;
  ALL_LAYER_KEYS.forEach((key, idx) => {
    obj[key] = isNaN(mask) ? true : Boolean((mask >> idx) & 1);
  });
  return obj;
};

// YouTube-Style Saved Workspace Config Helpers
export const DEFAULT_MAP_CENTER: [number, number] = [86.35, 25.06];
export const DEFAULT_MAP_ZOOM = 3.5;

export const createBrandNewDefaultWorkspace = (view: TheaterView = 'global') => {
  const defaultLayers = ALL_LAYER_KEYS.reduce((acc, k) => {
    acc[k] = LAYER_REGISTRY_MAP[k]?.defaultEnabled ?? true;
    return acc;
  }, {} as Record<LayerKey, boolean>);

  const defaultTab: WorkspaceTab = {
    id: 'tab_main',
    title: view !== 'global' ? `${view.charAt(0).toUpperCase() + view.slice(1)} Ops` : 'Main',
    lat: 25.06,
    lon: 86.35,
    zoom: 3.5,
    view: view,
    timeRange: '7d',
    activeLayers: defaultLayers,
    intelDesk: createDefaultIntelDeskState(view),
    rightDrawer: createDefaultRightDrawerState()
  };

  return {
    tabs: [defaultTab],
    activeTabId: 'tab_main',
    mapCenter: DEFAULT_MAP_CENTER,
    mapZoom: DEFAULT_MAP_ZOOM,
    currentView: view,
    timeRange: '7d',
    activeLayers: defaultLayers,
    isRightPanelOpen: true,
    deskWidth: 380
  };
};

export const getSavedWorkspaceConfig = (userId?: string) => {
  const key = userId ? `manvis_saved_workspace_${userId}` : 'manvis_saved_workspace_guest';
  try {
    let raw = localStorage.getItem(key);
    if (!raw && userId) {
      raw = localStorage.getItem('manvis_saved_workspace_guest');
    }
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.tabs) && parsed.tabs.length > 0) {
      return parsed;
    }
  } catch (e) {
    console.warn('Failed to parse saved workspace config:', e);
  }
  return null;
};



const TacticalDashboardInner: React.FC<TacticalDashboardProps> = ({ onNavigateHome, onNavigateLogin }) => {

  const { user } = useAuth();
  const savedWorkspaceKey = user?.id ? `manvis_saved_workspace_${user.id}` : 'manvis_saved_workspace_guest';

  // Check initial saved configuration
  const initialSavedConfig = useMemo(() => {
    return getSavedWorkspaceConfig(user?.id);
  }, [user?.id]);

  const [isWorkspaceSaved, setIsWorkspaceSaved] = useState<boolean>(() => Boolean(initialSavedConfig));

  // Parse URL Parameters (Supporting micro coordinates and deep workspace configs)
  const urlParams = useMemo(() => new URLSearchParams(window.location.search), []);

  // Decompress shared full workspace configuration from ?cfg=...
  const sharedConfig = useMemo(() => {
    const cfgParam = urlParams.get('cfg');
    if (!cfgParam) return null;
    try {
      const decompressed = LZString.decompressFromEncodedURIComponent(cfgParam);
      if (decompressed) {
        return JSON.parse(decompressed) as {
          tabs?: WorkspaceTab[];
          activeTabId?: string;
          deskWidth?: number;
          isRightPanelOpen?: boolean;
        };
      }
    } catch (err) {
      console.warn('Failed to decompress shared configuration from URL:', err);
    }
    return null;
  }, [urlParams]);

  // Micro coordinates format: ?c=25.06,86.35,3.5
  const cParam = urlParams.get('c');
  const [cLat, cLon, cZoom] = cParam ? cParam.split(',') : [null, null, null];

  const initialLat = cLat ? parseFloat(cLat) : parseFloat(urlParams.get('lat') || '25.06');
  const initialLon = cLon ? parseFloat(cLon) : parseFloat(urlParams.get('lon') || '86.35');
  const initialZoom = cZoom ? parseFloat(cZoom) : parseFloat(urlParams.get('zoom') || urlParams.get('z') || '3.5');
  const initialView = (urlParams.get('v') || urlParams.get('view') || 'global') as TheaterView;
  const initialTimeRange = urlParams.get('t') || urlParams.get('timeRange') || '7d';

  const initialLayersHex = urlParams.get('l');
  const initialLegacyLayers = urlParams.get('layers');

  const initialActiveLayers = useMemo((): Record<LayerKey, boolean> => {
    if (initialLayersHex) {
      return decodeLayersFromHex(initialLayersHex);
    }
    if (initialLegacyLayers) {
      const activeList = initialLegacyLayers.split(',');
      const obj = {} as Record<LayerKey, boolean>;
      ALL_LAYER_KEYS.forEach((k) => {
        obj[k] = activeList.includes(k);
      });
      return obj;
    }
    const obj = {} as Record<LayerKey, boolean>;
    ALL_LAYER_KEYS.forEach((k) => {
      obj[k] = LAYER_REGISTRY_MAP[k]?.defaultEnabled ?? true;
    });
    return obj;
  }, [initialLayersHex, initialLegacyLayers]);

  // Routing State: '/' for Landing Page, '/dashboard' for live map
  const [currentPath, setCurrentPath] = useState<string>(() => window.location.pathname);

  // Canonical casing & duplicate redirects
  useEffect(() => {
    if (window.location.pathname === '/Dashboard') {
      window.history.replaceState({}, '', '/dashboard');
      setCurrentPath('/dashboard');
    }
    if (window.location.pathname.toLowerCase() === '/methodology') {
      window.history.replaceState({}, '', '/about');
      setCurrentPath('/about');
    }
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setCurrentPath(window.location.pathname);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const isDashboard = currentPath.toLowerCase().startsWith('/dashboard');
  const isAuthPage = ['/login', '/signin', '/signup', '/auth'].includes(currentPath.toLowerCase());

  // Mark /login and /signup as noindex, follow without blocking in robots.txt
  useEffect(() => {
    let robotsMeta = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    if (isAuthPage) {
      if (!robotsMeta) {
        robotsMeta = document.createElement('meta');
        robotsMeta.setAttribute('name', 'robots');
        document.head.appendChild(robotsMeta);
      }
      robotsMeta.setAttribute('content', 'noindex, follow');
    } else if (robotsMeta) {
      robotsMeta.setAttribute('content', 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1');
    }
  }, [isAuthPage]);

  // Handle OAuth redirect callback (Google / GitHub)
  useEffect(() => {
    if (currentPath.toLowerCase().startsWith('/auth/callback')) {
      const timer = setTimeout(() => {
        window.history.replaceState({}, '', '/dashboard');
        setCurrentPath('/dashboard');
      }, 300);
      return () => clearTimeout(timer);
    }
    document.title = 'Manekshaw.Vision';
  }, [currentPath]);

  const handleLaunchDashboard = () => {
    const saved = getSavedWorkspaceConfig(user?.id);
    window.history.pushState({}, '', '/dashboard');
    setCurrentPath('/dashboard');
    if (!saved) {
      setMapCenter([86.35, 25.06]);
      setMapZoom(3.5);
    }
  };

  const handleNavigateHome = () => {
    onNavigateHome();
  };

  const handleNavigateLogin = (mode: 'signin' | 'signup' = 'signin') => {
    if (onNavigateLogin) {
      onNavigateLogin(mode);
    } else {
      handleOpenAuth(mode);
    }
  };

  // Auth Modal State (Fallback / Quick access)
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'signin' | 'signup'>('signin');

  const handleOpenAuth = (mode: 'signin' | 'signup' = 'signin') => {
    setAuthModalMode(mode);
    setIsAuthModalOpen(true);
  };

  // ---- Draw-a-Zone (alert zones) ----
  const [zonesOpen, setZonesOpen] = useState(() => {
    try {
      if (sessionStorage.getItem('manvis_restore_zones') === '1') {
        sessionStorage.removeItem('manvis_restore_zones');
        return true;
      }
    } catch {
      // Ignore storage errors
    }
    return false;
  });
  const [zoneDrawMode, setZoneDrawMode] = useState<DrawMode | null>(null);
  const [draftZone, setDraftZone] = useState<ZoneShape | null>(null);
  const zoneAlerts = useZoneAlerts(Boolean(user));
  const handleStartZoneDraw = useCallback((mode: DrawMode) => {
    setDraftZone(null);
    setZoneDrawMode(mode);
  }, []);
  const handleZoneDrawn = useCallback((shape: ZoneShape) => {
    setZoneDrawMode(null);
    setDraftZone(shape);
    setZonesOpen(true);
  }, []);
  const handleCancelZoneDraw = useCallback(() => setZoneDrawMode(null), []);
  const handleToggleZones = useCallback(() => {
    setZonesOpen((open) => {
      if (open) setZoneDrawMode(null);
      return !open;
    });
  }, []);


  // -------------------------------------------------------------
  // Multi-Tab Tactical Workspace State
  // -------------------------------------------------------------
  const [tabs, setTabs] = useState<WorkspaceTab[]>(() => {
    if (sharedConfig?.tabs && Array.isArray(sharedConfig.tabs) && sharedConfig.tabs.length > 0) {
      return sharedConfig.tabs;
    }
    if (initialSavedConfig?.tabs && initialSavedConfig.tabs.length > 0) {
      return initialSavedConfig.tabs;
    }
    const defaultTab: WorkspaceTab = {
      id: 'tab_main',
      title:
        initialView && initialView !== 'global'
          ? `${initialView.charAt(0).toUpperCase() + initialView.slice(1)} Ops`
          : 'Main',
      lat: initialLat,
      lon: initialLon,
      zoom: initialZoom,
      view: initialView,
      timeRange: initialTimeRange,
      activeLayers: initialActiveLayers,
      intelDesk: createDefaultIntelDeskState(initialView),
      rightDrawer: createDefaultRightDrawerState()
    };
    return [defaultTab];
  });

  const [activeTabId, setActiveTabId] = useState<string>(() => {
    if (sharedConfig?.activeTabId) return sharedConfig.activeTabId;
    if (initialSavedConfig?.activeTabId) return initialSavedConfig.activeTabId;
    return 'tab_main';
  });

  // State
  const [mapCenter, setMapCenter] = useState<[number, number]>(() => {
    if (initialSavedConfig?.mapCenter) return initialSavedConfig.mapCenter;
    return [initialLon, initialLat];
  });

  const [mapZoom, setMapZoom] = useState<number>(() => {
    if (initialSavedConfig?.mapZoom) return initialSavedConfig.mapZoom;
    return initialZoom;
  });

  const handleFlyToZone = useCallback((shape: ZoneShape) => {
    const [minLon, minLat, maxLon, maxLat] = zoneBBox(shape);
    const span = Math.max(maxLon - minLon, (maxLat - minLat) * 1.4, 0.2);
    setMapCenter(shapeCentroid(shape));
    setMapZoom(Math.max(2, Math.min(9, Math.log2(360 / span) - 0.6)));
  }, []);

  const [currentView, setCurrentView] = useState<TheaterView>(() => {
    if (initialSavedConfig?.currentView) return initialSavedConfig.currentView;
    return initialView;
  });

  const [timeRange, setTimeRange] = useState<string>(() => {
    if (initialSavedConfig?.timeRange) return initialSavedConfig.timeRange;
    return initialTimeRange;
  });

  const [activeLayers, setActiveLayers] = useState<Record<LayerKey, boolean>>(() => {
    if (initialSavedConfig?.activeLayers) return initialSavedConfig.activeLayers;
    return initialActiveLayers;
  });

  // Synchronize active tab snapshot whenever state changes
  useEffect(() => {
    setTabs((prevTabs) => {
      return prevTabs.map((t) =>
        t.id === activeTabId
          ? {
              ...t,
              lon: mapCenter[0],
              lat: mapCenter[1],
              zoom: mapZoom,
              view: currentView,
              timeRange: timeRange,
              activeLayers: { ...activeLayers }
            }
          : t
      );
    });
  }, [activeTabId, mapCenter, mapZoom, currentView, timeRange, activeLayers]);

  // Tab interaction handlers
  const handleSelectTab = useCallback(
    (targetTabId: string) => {
      if (targetTabId === activeTabId) return;

      const targetTab = tabs.find((t) => t.id === targetTabId);
      if (!targetTab) return;

      setActiveTabId(targetTabId);
      setMapCenter([targetTab.lon, targetTab.lat]);
      setMapZoom(targetTab.zoom);
      setCurrentView(targetTab.view);
      setTimeRange(targetTab.timeRange);
      setActiveLayers(targetTab.activeLayers);
    },
    [activeTabId, tabs]
  );

  const handleNewTab = useCallback(() => {
    const nextNum = tabs.length + 1;
    const newTabId = `tab_${Date.now()}`;
    const newTab: WorkspaceTab = {
      id: newTabId,
      title: `Sector ${nextNum}`,
      lon: mapCenter[0],
      lat: mapCenter[1],
      zoom: mapZoom,
      view: currentView,
      timeRange: timeRange,
      activeLayers: { ...activeLayers },
      intelDesk: createDefaultIntelDeskState(currentView),
      rightDrawer: createDefaultRightDrawerState()
    };

    const nextTabs = [...tabs, newTab];
    setTabs(nextTabs);
    setActiveTabId(newTabId);
  }, [tabs, mapCenter, mapZoom, currentView, timeRange, activeLayers]);

  const handleCloseTab = useCallback(
    (tabIdToClose: string) => {
      if (tabs.length <= 1) return; // Prevent closing if only 1 tab remains

      const closeIndex = tabs.findIndex((t) => t.id === tabIdToClose);
      if (closeIndex === -1) return;

      const remainingTabs = tabs.filter((t) => t.id !== tabIdToClose);

      if (tabIdToClose === activeTabId) {
        const nextIndex = closeIndex === 0 ? 0 : closeIndex - 1;
        const nextTab = remainingTabs[nextIndex];

        setActiveTabId(nextTab.id);
        setMapCenter([nextTab.lon, nextTab.lat]);
        setMapZoom(nextTab.zoom);
        setCurrentView(nextTab.view);
        setTimeRange(nextTab.timeRange);
        setActiveLayers(nextTab.activeLayers);
      }

      setTabs(remainingTabs);
    },
    [tabs, activeTabId]
  );

  const handleRenameTab = useCallback((tabId: string, newTitle: string) => {
    setTabs((prevTabs) => {
      return prevTabs.map((t) => (t.id === tabId ? { ...t, title: newTitle } : t));
    });
  }, []);

  // Theme Management (Always load in Dark Mode by default)
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const urlTheme = urlParams.get('theme') as ThemeMode | null;
      if (urlTheme === 'light' || urlTheme === 'dark') return urlTheme;
    } catch {}
    return 'dark';
  });
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState<boolean>(false);
  const [shouldMountMap, setShouldMountMap] = useState<boolean>(false);

  // Paint the lightweight dashboard shell + skeleton first, then initialize MapLibre
  useEffect(() => {
    let cancelled = false;
    let timerId: number | null = null;
    const rafId = requestAnimationFrame(() => {
      timerId = window.setTimeout(() => {
        if (!cancelled) setShouldMountMap(true);
      }, 0);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
      document.documentElement.classList.remove('light');
      document.body.classList.add('dark-theme');
      document.body.classList.remove('light-theme');
    } else {
      document.documentElement.classList.add('light');
      document.documentElement.classList.remove('dark');
      document.body.classList.add('light-theme');
      document.body.classList.remove('dark-theme');
    }
    try {
      localStorage.setItem('manvis_theme', theme);
    } catch {}
  }, [theme]);

  const handleToggleTheme = () => {
    const root = document.documentElement;
    root.classList.add('theme-switching');
    React.startTransition(() => {
      setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
    });
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        root.classList.remove('theme-switching');
      });
    });
  };

  // Preload CommandPalette chunk when idle so Ctrl+K opens immediately
  useEffect(() => {
    const win = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (win.requestIdleCallback) {
      const id = win.requestIdleCallback(() => { void loadCommandPalette(); }, { timeout: 2000 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(() => { void loadCommandPalette(); }, 1000);
    return () => window.clearTimeout(timer);
  }, []);

  // Keyboard shortcut for Command Palette (Cmd+K / Ctrl+K)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // UI Panels
  const [isRightPanelOpen, setIsRightPanelOpen] = useState<boolean>(() => {
    if (sharedConfig?.isRightPanelOpen !== undefined) return sharedConfig.isRightPanelOpen;
    return true;
  });
  const [isLayerDockOpen, setIsLayerDockOpen] = useState<boolean>(true);
  const [selectedFeature, setSelectedFeature] = useState<StrategicFeature | null>(null);
  const [selectedCountry, setSelectedCountry] = useState<CountryIntelDetails | null>(null);

  // Feature 1 & 2: Click-to-Analyze + Chokepoint Impact Cards
  const [analysisCenter, setAnalysisCenter] = useState<[number, number] | null>(null);
  const [analysisRadiusKm, setAnalysisRadiusKm] = useState<number>(250);
  const [analysisResult, setAnalysisResult] = useState<GlobeAnalysisResponse | null>(null);
  const [analysisLoading, setAnalysisLoading] = useState<boolean>(false);
  const analysisWorkerRef = useRef<Worker | null>(null);
  const analysisReqIdRef = useRef<number>(0);

  const [chokepointsData, setChokepointsData] = useState<ChokepointDataRecord[]>([]);
  const [advisoriesData, setAdvisoriesData] = useState<AdvisoryRecord[]>([]);
  const [isChokepointStale, setIsChokepointStale] = useState<boolean>(false);
  const [selectedChokepoint, setSelectedChokepoint] = useState<ChokepointDataRecord | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [cpRes, advRes] = await Promise.all([
          fetch('/data/globe-analysis/chokepoints.json'),
          fetch('/data/globe-analysis/advisories.json').catch(() => null),
        ]);
        if (!cpRes.ok) throw new Error(`Chokepoints HTTP ${cpRes.status}`);
        const cpJson = (await cpRes.json()) as ChokepointDataRecord[];
        const advJson = advRes && advRes.ok ? ((await advRes.json()) as AdvisoryRecord[]) : [];
        if (!mounted) return;
        setChokepointsData(cpJson);
        setAdvisoriesData(advJson);
        setIsChokepointStale(false);
        try {
          localStorage.setItem('manvis_chokepoints_cache_v1', JSON.stringify({ cpJson, advJson }));
        } catch {}
      } catch {
        if (!mounted) return;
        try {
          const cached = localStorage.getItem('manvis_chokepoints_cache_v1');
          if (cached) {
            const parsed = JSON.parse(cached);
            setChokepointsData(parsed.cpJson || []);
            setAdvisoriesData(parsed.advJson || []);
            setIsChokepointStale(true);
          }
        } catch {}
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const prevAnalysisCenterRef = useRef<[number, number] | null>(null);

  useEffect(() => {
    if (!analysisCenter) {
      prevAnalysisCenterRef.current = null;
      return;
    }
    if (!analysisWorkerRef.current) {
      analysisWorkerRef.current = new Worker(
        new URL('../workers/globeAnalysis.worker.ts', import.meta.url),
        { type: 'module' }
      );
      analysisWorkerRef.current.onmessage = (
        ev: MessageEvent<{ requestId: number; result: GlobeAnalysisResponse }>
      ) => {
        if (ev.data.requestId === analysisReqIdRef.current) {
          setAnalysisResult(ev.data.result);
          setAnalysisLoading(false);
        }
      };
    }

    const centerChanged =
      !prevAnalysisCenterRef.current ||
      prevAnalysisCenterRef.current[0] !== analysisCenter[0] ||
      prevAnalysisCenterRef.current[1] !== analysisCenter[1];
    prevAnalysisCenterRef.current = analysisCenter;

    const dispatchToWorker = () => {
      const reqId = ++analysisReqIdRef.current;
      setAnalysisLoading(true);
      analysisWorkerRef.current?.postMessage({
        requestId: reqId,
        center: analysisCenter,
        radiusKm: analysisRadiusKm,
      });
    };

    if (centerChanged) {
      dispatchToWorker();
      return;
    }

    // Debounce radius slider changes so dragging stays smooth
    const timer = window.setTimeout(dispatchToWorker, 100);
    return () => window.clearTimeout(timer);
  }, [analysisCenter, analysisRadiusKm]);

  const handleAnalyzePoint = useCallback((coords: [number, number]) => {
    setSelectedChokepoint(null);
    setSelectedCountry(null);
    setAnalysisCenter(coords);
  }, []);

  const handleSelectChokepointById = useCallback(
    (id: string) => {
      const found = chokepointsData.find((c) => c.id === id);
      if (found) {
        setAnalysisCenter(null);
        setSelectedCountry(null);
        setSelectedChokepoint(found);
        setMapCenter(found.coordinates);
        setMapZoom(4.5);
      }
    },
    [chokepointsData]
  );

  const handleMapViewChange = useCallback((c: [number, number], z: number) => {
    setMapCenter(c);
    setMapZoom(z);
  }, []);

  useEffect(() => {
    return () => {
      analysisWorkerRef.current?.terminate();
      analysisWorkerRef.current = null;
    };
  }, []);
  const [highlightedPinIds, setHighlightedPinIds] = useState<string[]>([]);
  const [highlightRadius, setHighlightRadius] = useState<{ center: [number, number]; radiusKm: number; label?: string } | null>(null);
  const [askBriefing, setAskBriefing] = useState<AskManVisBriefing | null>(null);

  // -------------------------------------------------------------
  // Rightmost Intel Workspace Drawer State & Multi-Tab Logic (Isolated Per-Tab)
  // -------------------------------------------------------------
  const activeTab = useMemo(() => {
    return tabs.find((t) => t.id === activeTabId) || tabs[0];
  }, [tabs, activeTabId]);

  const activeIntelDesk = activeTab.intelDesk || createDefaultIntelDeskState(activeTab.view);
  const activeRightDrawer = activeTab.rightDrawer || createDefaultRightDrawerState();

  const [isDraggingIntel, setIsDraggingIntel] = useState<boolean>(false);

  // Reset drag state on window dragend
  useEffect(() => {
    const handleDragEnd = () => setIsDraggingIntel(false);
    window.addEventListener('dragend', handleDragEnd);
    return () => window.removeEventListener('dragend', handleDragEnd);
  }, []);

  const updateActiveTabIntelDesk = useCallback(
    (updates: Partial<WorkspaceTabIntelDeskState>) => {
      setTabs((prevTabs) => {
        return prevTabs.map((t) =>
          t.id === activeTabId
            ? {
                ...t,
                intelDesk: {
                  ...(t.intelDesk || createDefaultIntelDeskState(t.view)),
                  ...updates
                }
              }
            : t
        );
      });
    },
    [activeTabId]
  );

  const updateActiveTabRightDrawer = useCallback(
    (updates: Partial<WorkspaceTabRightDrawerState>) => {
      setTabs((prevTabs) => {
        return prevTabs.map((t) =>
          t.id === activeTabId
            ? {
                ...t,
                rightDrawer: {
                  ...(t.rightDrawer || createDefaultRightDrawerState()),
                  ...updates
                }
              }
            : t
        );
      });
    },
    [activeTabId]
  );

  const handleOpenInWorkspace = useCallback(
    (item: WorkspaceDrawerItem) => {
      setTabs((prevTabs) => {
        const currentTab = prevTabs.find((t) => t.id === activeTabId) || prevTabs[0];
        if (!currentTab) return prevTabs;

        const currentDrawer = currentTab.rightDrawer || createDefaultRightDrawerState();
        let targetDrawerTabId = currentDrawer.activeDrawerTabId;
        let targetDrawerTab = currentDrawer.drawerTabs.find((t) => t.id === targetDrawerTabId);

        if (!targetDrawerTab) {
          targetDrawerTab = currentDrawer.drawerTabs[0];
          targetDrawerTabId = targetDrawerTab ? targetDrawerTab.id : 'drawer_tab_1';
        }

        let updatedDrawerTabs = currentDrawer.drawerTabs;

        const newRow: WorkspaceRow = {
          rowId: `row_${item.id}_${Date.now()}`,
          columns: [
            {
              id: `col_${item.id}_${Date.now()}`,
              item,
              widthFlex: 1,
              customHeight: item.type === 'video' ? 240 : undefined
            }
          ]
        };

        if (!targetDrawerTab) {
          const newTab: WorkspaceDrawerTab = {
            id: 'drawer_tab_1',
            title: item.type === 'video' ? 'Live Stream' : 'Intel Brief',
            items: [item],
            rows: [newRow]
          };
          updatedDrawerTabs = [newTab];
          targetDrawerTabId = 'drawer_tab_1';
        } else {
          const alreadyExists = targetDrawerTab.items.some((i) => i.id === item.id);
          if (!alreadyExists) {
            updatedDrawerTabs = currentDrawer.drawerTabs.map((t) =>
              t.id === targetDrawerTabId
                ? {
                    ...t,
                    title:
                      t.title === 'Tactical Watch' && t.items.length === 0
                        ? item.type === 'video'
                          ? 'Live Stream'
                          : 'Intel Brief'
                        : t.title,
                    items: [...t.items, item],
                    rows: [...(t.rows || []), newRow]
                  }
                : t
            );
          }
        }

        const nextTabs = prevTabs.map((t) =>
          t.id === activeTabId
            ? {
                ...t,
                rightDrawer: {
                  ...currentDrawer,
                  isOpen: true,
                  isMinimized: false,
                  activeDrawerTabId: targetDrawerTabId,
                  drawerTabs: updatedDrawerTabs
                }
              }
            : t
        );
        return nextTabs;
      });
    },
    [activeTabId]
  );

  const handleNewDrawerTab = useCallback(() => {
    setTabs((prevTabs) => {
      const currentTab = prevTabs.find((t) => t.id === activeTabId);
      if (!currentTab) return prevTabs;
      const currentDrawer = currentTab.rightDrawer || createDefaultRightDrawerState();
      const nextNum = currentDrawer.drawerTabs.length + 1;
      const newTabId = `drawer_tab_${Date.now()}`;
      const newDrawerTab: WorkspaceDrawerTab = {
        id: newTabId,
        title: `Workspace ${nextNum}`,
        items: []
      };
      const updatedDrawer: WorkspaceTabRightDrawerState = {
        ...currentDrawer,
        activeDrawerTabId: newTabId,
        drawerTabs: [...currentDrawer.drawerTabs, newDrawerTab]
      };
      return prevTabs.map((t) => (t.id === activeTabId ? { ...t, rightDrawer: updatedDrawer } : t));
    });
  }, [activeTabId]);

  const handleCloseDrawerTab = useCallback(
    (tabId: string) => {
      setTabs((prevTabs) => {
        const currentTab = prevTabs.find((t) => t.id === activeTabId);
        if (!currentTab) return prevTabs;
        const currentDrawer = currentTab.rightDrawer || createDefaultRightDrawerState();
        if (currentDrawer.drawerTabs.length <= 1) {
          const resetDrawer: WorkspaceTabRightDrawerState = {
            ...currentDrawer,
            drawerTabs: [{ id: currentDrawer.drawerTabs[0].id, title: 'Tactical Watch', items: [] }]
          };
          return prevTabs.map((t) => (t.id === activeTabId ? { ...t, rightDrawer: resetDrawer } : t));
        }

        const remaining = currentDrawer.drawerTabs.filter((t) => t.id !== tabId);
        let nextActiveId = currentDrawer.activeDrawerTabId;
        if (tabId === nextActiveId) {
          nextActiveId = remaining[0].id;
        }

        const updatedDrawer: WorkspaceTabRightDrawerState = {
          ...currentDrawer,
          activeDrawerTabId: nextActiveId,
          drawerTabs: remaining
        };
        return prevTabs.map((t) => (t.id === activeTabId ? { ...t, rightDrawer: updatedDrawer } : t));
      });
    },
    [activeTabId]
  );

  const handleRenameDrawerTab = useCallback(
    (tabId: string, newTitle: string) => {
      setTabs((prevTabs) => {
        const currentTab = prevTabs.find((t) => t.id === activeTabId);
        if (!currentTab) return prevTabs;
        const currentDrawer = currentTab.rightDrawer || createDefaultRightDrawerState();
        const updatedDrawer: WorkspaceTabRightDrawerState = {
          ...currentDrawer,
          drawerTabs: currentDrawer.drawerTabs.map((t) => (t.id === tabId ? { ...t, title: newTitle } : t))
        };
        return prevTabs.map((t) => (t.id === activeTabId ? { ...t, rightDrawer: updatedDrawer } : t));
      });
    },
    [activeTabId]
  );

  const handleRemoveDrawerItem = useCallback(
    (tabId: string, itemId: string) => {
      setTabs((prevTabs) => {
        const currentTab = prevTabs.find((t) => t.id === activeTabId);
        if (!currentTab) return prevTabs;
        const currentDrawer = currentTab.rightDrawer || createDefaultRightDrawerState();
        const updatedDrawer: WorkspaceTabRightDrawerState = {
          ...currentDrawer,
          drawerTabs: currentDrawer.drawerTabs.map((t) => {
            if (t.id !== tabId) return t;
            const nextItems = t.items.filter((i) => i.id !== itemId);
            const nextRows = (t.rows || [])
              .map((row) => ({
                ...row,
                columns: row.columns.filter((c) => c.item.id !== itemId)
              }))
              .filter((row) => row.columns.length > 0);
            return {
              ...t,
              items: nextItems,
              rows: nextRows
            };
          })
        };
        return prevTabs.map((t) => (t.id === activeTabId ? { ...t, rightDrawer: updatedDrawer } : t));
      });
    },
    [activeTabId]
  );

  const handleUpdateDrawerRows = useCallback(
    (tabId: string, rows: WorkspaceRow[]) => {
      setTabs((prevTabs) => {
        const currentTab = prevTabs.find((t) => t.id === activeTabId);
        if (!currentTab) return prevTabs;
        const currentDrawer = currentTab.rightDrawer || createDefaultRightDrawerState();
        const flattenedItems = rows.flatMap((r) => r.columns.map((c) => c.item));
        const updatedDrawer: WorkspaceTabRightDrawerState = {
          ...currentDrawer,
          drawerTabs: currentDrawer.drawerTabs.map((t) =>
            t.id === tabId ? { ...t, rows, items: flattenedItems } : t
          )
        };
        return prevTabs.map((t) => (t.id === activeTabId ? { ...t, rightDrawer: updatedDrawer } : t));
      });
    },
    [activeTabId]
  );

  const handleClearDrawerTab = useCallback(
    (tabId: string) => {
      setTabs((prevTabs) => {
        const currentTab = prevTabs.find((t) => t.id === activeTabId);
        if (!currentTab) return prevTabs;
        const currentDrawer = currentTab.rightDrawer || createDefaultRightDrawerState();
        const updatedDrawer: WorkspaceTabRightDrawerState = {
          ...currentDrawer,
          drawerTabs: currentDrawer.drawerTabs.map((t) => {
            if (t.id !== tabId) return t;
            return {
              ...t,
              items: [],
              rows: []
            };
          })
        };
        return prevTabs.map((t) => (t.id === activeTabId ? { ...t, rightDrawer: updatedDrawer } : t));
      });
    },
    [activeTabId]
  );

  const handleCloseAllWorkspace = useCallback(() => {
    setTabs((prevTabs) => {
      const currentTab = prevTabs.find((t) => t.id === activeTabId);
      if (!currentTab) return prevTabs;
      const currentDrawer = currentTab.rightDrawer || createDefaultRightDrawerState();
      const defaultDrawer = createDefaultRightDrawerState();
      const resetDrawer: WorkspaceTabRightDrawerState = {
        ...defaultDrawer,
        isOpen: false,
        isWholePage: false,
        width: currentDrawer.width || 460
      };
      return prevTabs.map((t) => (t.id === activeTabId ? { ...t, rightDrawer: resetDrawer } : t));
    });
  }, [activeTabId]);

  // Interactive Panel Drag-Resizing States
  const [deskWidth, setDeskWidth] = useState<number>(() => {
    if (sharedConfig?.deskWidth) return sharedConfig.deskWidth;
    return 380;
  });
  const [isDraggingAnyResizer, setIsDraggingAnyResizer] = useState<boolean>(false);

  const getMapAreaBounds = useCallback(() => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 1440;
    const h = typeof window !== 'undefined' ? window.innerHeight : 900;
    const top = zoneDrawMode ? 128 : 84;
    const rightReserve = isRightPanelOpen && w >= 768 ? deskWidth : 0;
    return {
      left: 0,
      top,
      width: Math.max(160, w - rightReserve),
      height: Math.max(80, h - top),
    };
  }, [zoneDrawMode, isRightPanelOpen, deskWidth]);

  const getChokepointDefaultPos = useCallback(
    (bounds: { left: number; top: number; width: number; height: number }, elSize: { width: number; height: number }) => ({
      // Sit right beside the bottom-left MapLibre scale bar without overlapping it
      x: bounds.left + 98,
      y: bounds.top + bounds.height - elSize.height - 8,
    }),
    []
  );

  const chokepointDrag = useDraggable({
    storageKey: 'mv.chokepointsBtn.v1',
    getBounds: getMapAreaBounds,
    getDefaultPosition: getChokepointDefaultPos,
    margin: 8,
    reclampDeps: [theme, isRightPanelOpen, deskWidth, zoneDrawMode],
  });

  const handleStartDeskResize = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingAnyResizer(true);

    const startX = e.clientX;
    const initialWidth = deskWidth;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      // Dragging left increases width
      const deltaX = startX - moveEvent.clientX;
      const newWidth = Math.max(280, Math.min(680, initialWidth + deltaX));
      setDeskWidth(Math.round(newWidth));
    };

    const handleMouseUp = () => {
      setIsDraggingAnyResizer(false);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  const handleDropDrawerItem = useCallback(
    (tabId: string, item: WorkspaceDrawerItem) => {
      updateActiveTabRightDrawer({ isOpen: true, isMinimized: false });
    },
    [updateActiveTabRightDrawer]
  );

  // -------------------------------------------------------------
  // Comprehensive Undo / Redo Engine (Ctrl+Z & Ctrl+Y / Ctrl+Shift+Z)
  // Reverts: Desk width, Workstation width, Tab shifts, Clear All,
  // Element drop/move/delete, and Landmarks / Map locations
  // -------------------------------------------------------------
  interface AppHistorySnapshot {
    tabs: WorkspaceTab[];
    activeTabId: string;
    mapCenter: [number, number];
    mapZoom: number;
    currentView: TheaterView;
    deskWidth: number;
    isRightPanelOpen: boolean;
    selectedFeature: StrategicFeature | null;
    selectedCountry: CountryIntelDetails | null;
  }

  const undoStackRef = useRef<AppHistorySnapshot[]>([]);
  const redoStackRef = useRef<AppHistorySnapshot[]>([]);
  const lastCommittedKeyRef = useRef<string>('');
  const lastCommittedSnapshotRef = useRef<AppHistorySnapshot | null>(null);
  const isApplyingHistoryRef = useRef<boolean>(false);
  const debounceHistoryTimerRef = useRef<NodeJS.Timeout | null>(null);

  const [historyToast, setHistoryToast] = useState<string | null>(null);
  const toastTimerRef = useRef<NodeJS.Timeout | null>(null);
  const mapOverlayRef = useRef<HTMLDivElement | null>(null);

  const showHistoryToast = useCallback((msg: string) => {
    setHistoryToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setHistoryToast(null);
    }, 2200);
  }, []);

  const getCurrentSnapshot = useCallback((): AppHistorySnapshot => ({
    tabs: JSON.parse(JSON.stringify(tabs)),
    activeTabId,
    mapCenter: [mapCenter[0], mapCenter[1]],
    mapZoom,
    currentView,
    deskWidth,
    isRightPanelOpen,
    selectedFeature: selectedFeature ? { ...selectedFeature } : null,
    selectedCountry: selectedCountry ? { ...selectedCountry } : null
  }), [tabs, activeTabId, mapCenter, mapZoom, currentView, deskWidth, isRightPanelOpen, selectedFeature, selectedCountry]);

  const getSnapshotKey = useCallback((snap: AppHistorySnapshot): string => {
    return JSON.stringify({
      tabs: snap.tabs,
      activeTabId: snap.activeTabId,
      center: [snap.mapCenter[0].toFixed(3), snap.mapCenter[1].toFixed(3)],
      zoom: snap.mapZoom.toFixed(1),
      view: snap.currentView,
      deskW: snap.deskWidth,
      panelOpen: snap.isRightPanelOpen,
      feat: snap.selectedFeature?.id,
      country: snap.selectedCountry?.code
    });
  }, []);

  const describeChange = useCallback((prev: AppHistorySnapshot, curr: AppHistorySnapshot): string => {
    if (prev.activeTabId !== curr.activeTabId) return 'Workspace Tab Shift';
    if (prev.deskWidth !== curr.deskWidth) return `Intel Desk Width (${curr.deskWidth}px)`;

    const prevActiveTab = prev.tabs.find((t) => t.id === prev.activeTabId);
    const currActiveTab = curr.tabs.find((t) => t.id === curr.activeTabId);
    const prevDrawer = prevActiveTab?.rightDrawer;
    const currDrawer = currActiveTab?.rightDrawer;

    if (prevDrawer && currDrawer) {
      if (prevDrawer.width !== currDrawer.width) return `Workstation Width (${currDrawer.width}px)`;
      if (prevDrawer.isOpen !== currDrawer.isOpen) {
        return currDrawer.isOpen ? 'Open Workstation' : 'Close Workstation';
      }
      if (prevDrawer.activeDrawerTabId !== currDrawer.activeDrawerTabId) {
        return 'Workstation Tab Shift';
      }
      const prevItems = prevDrawer.drawerTabs.flatMap((t) => t.items).length;
      const currItems = currDrawer.drawerTabs.flatMap((t) => t.items).length;
      if (prevItems > 0 && currItems === 0) return 'Clear Workspace Elements';
      if (prevItems !== currItems) return 'Workspace Elements';
    }

    if (prev.tabs.length !== curr.tabs.length) return 'Workspace Tabs';
    if (prev.currentView !== curr.currentView) return `Theater: ${curr.currentView.toUpperCase()}`;
    if (prev.selectedCountry?.code !== curr.selectedCountry?.code) {
      return curr.selectedCountry ? `Landmark: ${curr.selectedCountry.name}` : 'Country Brief Closed';
    }
    if (prev.selectedFeature?.id !== curr.selectedFeature?.id) {
      const featName = curr.selectedFeature
        ? ('name' in curr.selectedFeature
            ? (curr.selectedFeature as { name: string }).name
            : 'title' in curr.selectedFeature
            ? (curr.selectedFeature as { title: string }).title
            : 'Landmark')
        : null;
      return featName ? `Landmark: ${featName}` : 'Landmark Closed';
    }
    if (
      Math.abs(prev.mapCenter[0] - curr.mapCenter[0]) > 0.05 ||
      Math.abs(prev.mapCenter[1] - curr.mapCenter[1]) > 0.05 ||
      Math.abs(prev.mapZoom - curr.mapZoom) > 0.1
    ) {
      return `Landmark: ${curr.mapCenter[1].toFixed(2)}°, ${curr.mapCenter[0].toFixed(2)}°`;
    }
    return 'Workspace State';
  }, []);

  const handleUndo = useCallback(() => {
    if (undoStackRef.current.length === 0) {
      showHistoryToast('Nothing to Undo');
      return;
    }

    const current = getCurrentSnapshot();
    const previous = undoStackRef.current.pop()!;
    redoStackRef.current.push(current);

    const desc = describeChange(previous, current);
    showHistoryToast(`↩ UNDO: ${desc}`);

    isApplyingHistoryRef.current = true;
    lastCommittedKeyRef.current = getSnapshotKey(previous);
    lastCommittedSnapshotRef.current = previous;

    setTabs(previous.tabs);
    setActiveTabId(previous.activeTabId);
    setMapCenter(previous.mapCenter);
    setMapZoom(previous.mapZoom);
    setCurrentView(previous.currentView);
    setDeskWidth(previous.deskWidth);
    setIsRightPanelOpen(previous.isRightPanelOpen);
    setSelectedFeature(previous.selectedFeature);
    setSelectedCountry(previous.selectedCountry);

    setTimeout(() => {
      isApplyingHistoryRef.current = false;
    }, 120);
  }, [getCurrentSnapshot, getSnapshotKey, describeChange, showHistoryToast]);

  const handleRedo = useCallback(() => {
    if (redoStackRef.current.length === 0) {
      showHistoryToast('Nothing to Redo');
      return;
    }

    const current = getCurrentSnapshot();
    const next = redoStackRef.current.pop()!;
    undoStackRef.current.push(current);

    const desc = describeChange(current, next);
    showHistoryToast(`↪ REDO: ${desc}`);

    isApplyingHistoryRef.current = true;
    lastCommittedKeyRef.current = getSnapshotKey(next);
    lastCommittedSnapshotRef.current = next;

    setTabs(next.tabs);
    setActiveTabId(next.activeTabId);
    setMapCenter(next.mapCenter);
    setMapZoom(next.mapZoom);
    setCurrentView(next.currentView);
    setDeskWidth(next.deskWidth);
    setIsRightPanelOpen(next.isRightPanelOpen);
    setSelectedFeature(next.selectedFeature);
    setSelectedCountry(next.selectedCountry);

    setTimeout(() => {
      isApplyingHistoryRef.current = false;
    }, 120);
  }, [getCurrentSnapshot, getSnapshotKey, describeChange, showHistoryToast]);

  // Track state changes and commit snapshots
  useEffect(() => {
    if (isApplyingHistoryRef.current) return;

    const current = getCurrentSnapshot();
    const currentKey = getSnapshotKey(current);

    if (!lastCommittedKeyRef.current) {
      lastCommittedKeyRef.current = currentKey;
      lastCommittedSnapshotRef.current = current;
      return;
    }

    if (currentKey === lastCommittedKeyRef.current) return;

    const prev = lastCommittedSnapshotRef.current;
    const isDiscrete =
      !prev ||
      prev.activeTabId !== current.activeTabId ||
      prev.currentView !== current.currentView ||
      prev.isRightPanelOpen !== current.isRightPanelOpen ||
      prev.selectedFeature?.id !== current.selectedFeature?.id ||
      prev.selectedCountry?.code !== current.selectedCountry?.code ||
      JSON.stringify(prev.tabs) !== JSON.stringify(current.tabs);

    const commitSnapshot = () => {
      if (isApplyingHistoryRef.current) return;
      if (lastCommittedSnapshotRef.current) {
        undoStackRef.current.push(lastCommittedSnapshotRef.current);
        if (undoStackRef.current.length > 50) {
          undoStackRef.current.shift();
        }
        redoStackRef.current = [];
      }
      lastCommittedKeyRef.current = currentKey;
      lastCommittedSnapshotRef.current = current;
    };

    if (isDiscrete) {
      if (debounceHistoryTimerRef.current) clearTimeout(debounceHistoryTimerRef.current);
      commitSnapshot();
    } else {
      // Continuous changes: map pan/zoom or desk resize
      if (debounceHistoryTimerRef.current) clearTimeout(debounceHistoryTimerRef.current);
      debounceHistoryTimerRef.current = setTimeout(() => {
        commitSnapshot();
      }, 380);
    }
  }, [
    tabs,
    activeTabId,
    mapCenter,
    mapZoom,
    currentView,
    deskWidth,
    isRightPanelOpen,
    selectedFeature,
    selectedCountry,
    getCurrentSnapshot,
    getSnapshotKey
  ]);

  // Global Keyboard Listener for Ctrl+Z and Ctrl+Y / Ctrl+Shift+Z
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      const isInput =
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          (activeEl as HTMLElement).isContentEditable);

      if (isInput) return;

      const isCtrlOrMeta = e.ctrlKey || e.metaKey;
      if (!isCtrlOrMeta) return;

      // Redo: Ctrl+Y or Ctrl+Shift+Z
      if ((e.key.toLowerCase() === 'y' && !e.shiftKey) || (e.key.toLowerCase() === 'z' && e.shiftKey)) {
        e.preventDefault();
        handleRedo();
        return;
      }

      // Undo: Ctrl+Z
      if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleUndo, handleRedo]);

  useEffect(() => {
    return () => {
      if (debounceHistoryTimerRef.current) clearTimeout(debounceHistoryTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // -------------------------------------------------------------
  // YouTube-Style Workspace Bookmark & Save Engine
  // -------------------------------------------------------------
  // 1. Check if user has saved layout and auto-restore on login or user change
  useEffect(() => {
    const saved = getSavedWorkspaceConfig(user?.id);
    if (saved) {
      setIsWorkspaceSaved(true);
      if (Array.isArray(saved.tabs) && saved.tabs.length > 0) {
        setTabs(saved.tabs);
        if (saved.activeTabId) setActiveTabId(saved.activeTabId);
        if (saved.currentView) setCurrentView(saved.currentView);
        if (saved.timeRange) setTimeRange(saved.timeRange);
        if (saved.mapCenter) setMapCenter(saved.mapCenter);
        if (saved.mapZoom) setMapZoom(saved.mapZoom);
        if (saved.activeLayers) setActiveLayers(saved.activeLayers);
        if (saved.isRightPanelOpen !== undefined) setIsRightPanelOpen(saved.isRightPanelOpen);
        if (saved.deskWidth) setDeskWidth(saved.deskWidth);
      }
    } else {
      setIsWorkspaceSaved(false);
    }
  }, [user?.id]);

  // 2. Keep saved configuration in sync with ongoing edits when bookmarked/saved
  useEffect(() => {
    if (!isWorkspaceSaved) return;

    const payload = {
      savedAt: Date.now(),
      tabs,
      activeTabId,
      currentView,
      timeRange,
      mapCenter,
      mapZoom,
      activeLayers,
      isRightPanelOpen,
      deskWidth
    };
    try {
      localStorage.setItem(savedWorkspaceKey, JSON.stringify(payload));
    } catch (e) {
      console.warn('Failed to update saved workspace:', e);
    }
  }, [isWorkspaceSaved, savedWorkspaceKey, tabs, activeTabId, currentView, timeRange, mapCenter, mapZoom, activeLayers, isRightPanelOpen, deskWidth]);

  // 3. Toggle Save / Bookmark Workspace Layout
  const handleToggleSaveWorkspace = useCallback(() => {
    if (isWorkspaceSaved) {
      // Unsave layout: erase stored configuration from storage
      // Let current session stay how it is (no immediate reset)
      localStorage.removeItem(savedWorkspaceKey);
      localStorage.removeItem('manvis_saved_workspace_guest');
      if (user?.id) {
        localStorage.removeItem(`manvis_saved_workspace_${user.id}`);
      }
      try {
        sessionStorage.removeItem('manvis_workspace_tabs');
        sessionStorage.removeItem('manvis_active_tab_id');
      } catch (e) {}

      setIsWorkspaceSaved(false);
    } else {
      // Save current layout
      const payload = {
        savedAt: Date.now(),
        tabs,
        activeTabId,
        currentView,
        timeRange,
        mapCenter,
        mapZoom,
        activeLayers,
        isRightPanelOpen,
        deskWidth
      };
      try {
        localStorage.setItem(savedWorkspaceKey, JSON.stringify(payload));
        setIsWorkspaceSaved(true);
      } catch (e) {
        console.warn('Failed to save workspace:', e);
      }

      if (!user?.id) {
        handleOpenAuth('signin');
      }
    }
  }, [user?.id, isWorkspaceSaved, savedWorkspaceKey, tabs, activeTabId, currentView, timeRange, mapCenter, mapZoom, activeLayers, isRightPanelOpen, deskWidth]);

  // Live dynamic feeds
  const [liveEarthquakes, setLiveEarthquakes] = useState<MapFeatureItem[]>([]);
  const [liveEonet, setLiveEonet] = useState<MapFeatureItem[]>([]);
  const [liveWeather, setLiveWeather] = useState<MapFeatureItem[]>([]);
  const [liveFetchFailed, setLiveFetchFailed] = useState<{ natural?: boolean; weather?: boolean; hotspots?: boolean }>({});
  const [newsFeed, setNewsFeed] = useState<IntelNewsItem[]>([]);
  const [feedStatusMeta, setFeedStatusMeta] = useState<(SnapshotStatusMeta & { isFallback: boolean }) | null>(null);
  const [isLoadingFeed, setIsLoadingFeed] = useState<boolean>(true);
  const [liveHotspots, setLiveHotspots] = useState<IntelHotspot[]>(INTEL_HOTSPOTS);

  const [feedMeta, setFeedMeta] = useState<{ hasMore: boolean; nextCursor: string | null; totalInRange: number | null }>({
    hasMore: false,
    nextCursor: null,
    totalInRange: null
  });
  const [isLoadingMoreFeed, setIsLoadingMoreFeed] = useState(false);

  // Active time-range filtered news feed
  const filteredNewsFeed = useMemo(() => {
    return filterByTimeRange(newsFeed, timeRange);
  }, [newsFeed, timeRange]);

  // Load Real-Time Public APIs & OSINT Feed
  useEffect(() => {
    let mounted = true;

    Promise.all([fetchLiveEarthquakes(), fetchNasaEonetEvents()])
      .then(([eq, ev]) => {
        if (!mounted) return;
        setLiveEarthquakes(eq);
        setLiveEonet(ev);
        setLiveFetchFailed((prev) => ({ ...prev, natural: eq.length === 0 && ev.length === 0 }));
      })
      .catch(() => {
        if (mounted) setLiveFetchFailed((prev) => ({ ...prev, natural: true }));
      });

    fetchWeatherAlerts()
      .then((w) => {
        if (!mounted) return;
        setLiveWeather(w);
        setLiveFetchFailed((prev) => ({ ...prev, weather: w.length === 0 }));
      })
      .catch(() => {
        if (mounted) setLiveFetchFailed((prev) => ({ ...prev, weather: true }));
      });

    // Initial Live OSINT Feed & Hotspots fetch (re-runs when timeRange changes)
    setIsLoadingFeed(true);
    getAggregatedOsintFeed(timeRange)
      .then((feed) => {
        if (mounted && feed) {
          setNewsFeed(feed);
          setFeedMeta(getLiveFeedPaginationMeta(timeRange));
          setFeedStatusMeta(getFeedStatusMeta(timeRange));
        }
      })
      .finally(() => {
        if (mounted) setIsLoadingFeed(false);
      });

    getLiveHotspotsWithMeta(timeRange)
      .then(({ hotspots: hs, fetchFailed }) => {
        if (!mounted) return;
        if (hs && hs.length > 0) setLiveHotspots(hs);
        setLiveFetchFailed((prev) => ({ ...prev, hotspots: fetchFailed }));
      })
      .catch(() => {
        if (mounted) setLiveFetchFailed((prev) => ({ ...prev, hotspots: true }));
      });

    let lastLiveRefreshAt = Date.now();
    const refreshLiveFeeds = () => {
      lastLiveRefreshAt = Date.now();
      invalidateFeedCache();
      getAggregatedOsintFeed(timeRange).then((feed) => {
        if (mounted && feed) {
          setNewsFeed(feed);
          setFeedMeta(getLiveFeedPaginationMeta(timeRange));
          setFeedStatusMeta(getFeedStatusMeta(timeRange));
        }
      });
      getLiveHotspotsWithMeta(timeRange)
        .then(({ hotspots: hs, fetchFailed }) => {
          if (!mounted) return;
          if (hs && hs.length > 0) setLiveHotspots(hs);
          setLiveFetchFailed((prev) => ({ ...prev, hotspots: fetchFailed }));
        })
        .catch(() => {
          if (mounted) setLiveFetchFailed((prev) => ({ ...prev, hotspots: true }));
        });
    };

    // 3-minute recurring refresh for live USGS quakes and OSINT dispatches
    const osintInterval = setInterval(refreshLiveFeeds, 3 * 60 * 1000);

    // Refresh when returning to tab if > 90s has elapsed
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastLiveRefreshAt > 90 * 1000) {
        refreshLiveFeeds();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      mounted = false;
      clearInterval(osintInterval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [timeRange]);

  // Auto-recovery poll (30s) when operating on snapshot/browser-cache/fallback so banner clears without reload
  useEffect(() => {
    const degraded = Boolean(
      feedStatusMeta && (feedStatusMeta.source !== 'live' || feedStatusMeta.stale || feedStatusMeta.isFallback)
    );
    if (!degraded) return;
    let active = true;
    const retryTimer = setInterval(async () => {
      invalidateFeedCache();
      try {
        const feed = await getAggregatedOsintFeed(timeRange);
        if (active && feed) {
          setNewsFeed(feed);
          setFeedMeta(getLiveFeedPaginationMeta(timeRange));
          setFeedStatusMeta(getFeedStatusMeta(timeRange));
        }
      } catch {
        // stay in degraded state until next retry
      }
    }, 30 * 1000);
    return () => {
      active = false;
      clearInterval(retryTimer);
    };
  }, [feedStatusMeta, timeRange]);

  const handleRefreshFeed = useCallback(async () => {
    try {
      invalidateFeedCache();
      const [feed, hsRes] = await Promise.all([
        getAggregatedOsintFeed(timeRange),
        getLiveHotspotsWithMeta(timeRange)
      ]);
      if (feed) {
        setNewsFeed(feed);
        setFeedMeta(getLiveFeedPaginationMeta(timeRange));
        setFeedStatusMeta(getFeedStatusMeta(timeRange));
      }
      if (hsRes.hotspots && hsRes.hotspots.length > 0) setLiveHotspots(hsRes.hotspots);
      setLiveFetchFailed((prev) => ({ ...prev, hotspots: hsRes.fetchFailed }));
    } catch (e) {
      console.warn('[App] Feed refresh error:', e);
    }
  }, [timeRange]);

  const handleLoadMoreFeed = useCallback(async () => {
    if (!feedMeta.hasMore || !feedMeta.nextCursor || isLoadingMoreFeed) return;
    setIsLoadingMoreFeed(true);
    try {
      const page = await fetchNextFeedPage(timeRange, feedMeta.nextCursor);
      setNewsFeed((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        const added = page.dispatches.filter((x) => !seen.has(x.id));
        return [...prev, ...added];
      });
      setFeedMeta((prev) => ({
        ...prev,
        hasMore: page.hasMore,
        nextCursor: page.nextCursor
      }));
    } catch (e) {
      console.warn('[App] Load more feed error:', e);
    } finally {
      setIsLoadingMoreFeed(false);
    }
  }, [feedMeta, isLoadingMoreFeed, timeRange]);

  // Maintain clean address bar: strictly '/dashboard' without query strings
  useEffect(() => {
    if (!isDashboard) return;

    if (window.location.pathname !== '/dashboard' || window.location.search) {
      window.history.replaceState({}, '', '/dashboard');
    }
  }, [isDashboard]);

  // Generate Sharable Deep Link with Full Configuration (Landmark + All Tabs + Intel Desk + Intel Workspace + Video Feeds)
  const getSharableUrl = useCallback(() => {
    const params = new URLSearchParams();

    // 1. Compact coordinates: c=lat,lon,zoom (e.g. c=25.58,89.88,4.2)
    const latStr = mapCenter[1].toFixed(2);
    const lonStr = mapCenter[0].toFixed(2);
    const zoomStr = mapZoom.toFixed(1);
    params.set('c', `${latStr},${lonStr},${zoomStr}`);

    // 2. Only include theater view if not default 'global'
    if (currentView && currentView !== 'global') {
      params.set('v', currentView);
    }

    // 3. Only include time range if not default '7d'
    if (timeRange && timeRange !== '7d') {
      params.set('t', timeRange);
    }

    // 4. Compact 4-character hex layer bitmask (e.g. l=fffe)
    const layerHex = encodeLayersToHex(activeLayers);
    if (layerHex !== DEFAULT_LAYER_MASK.toString(16)) {
      params.set('l', layerHex);
    }

    // 5. Selected landmark feature or country
    if (selectedFeature) {
      params.set('sf', selectedFeature.id);
    }
    if (selectedCountry) {
      params.set('sc', selectedCountry.code);
    }

    // 6. Full Workspace Configuration (All tabs, Intel Desk, Intel Workspace, video feeds, block rows)
    try {
      const fullConfigPayload = {
        tabs,
        activeTabId,
        deskWidth,
        isRightPanelOpen
      };
      const jsonStr = JSON.stringify(fullConfigPayload);
      const compressed = LZString.compressToEncodedURIComponent(jsonStr);
      params.set('cfg', compressed);
    } catch (err) {
      console.warn('Failed to compress workspace config for share link:', err);
    }

    const origin = window.location.origin;
    return `${origin}/dashboard?${params.toString()}`;
  }, [
    mapCenter,
    mapZoom,
    currentView,
    timeRange,
    activeLayers,
    selectedFeature,
    selectedCountry,
    tabs,
    activeTabId,
    deskWidth,
    isRightPanelOpen
  ]);

  // Combined feature items
  const allFeatures = useMemo(() => {
    return [
      ...IRAN_ATTACKS,
      ...MILITARY_BASES,
      ...NUCLEAR_SITES,
      ...STRATEGIC_WATERWAYS,
      ...SANCTIONS_REGIMES,
      ...ECONOMIC_CENTERS,
      ...liveEarthquakes,
      ...liveEonet,
      ...liveWeather
    ];
  }, [liveEarthquakes, liveEonet, liveWeather]);

  const handleApplyAskAction = useCallback(
    (directive: ManVisActionDirective) => {
      const resolved = resolveManVisDirective(directive, {
        features: allFeatures,
        hotspots: liveHotspots,
        fortifiedBorders: FORTIFIED_BORDERS,
      });
      if (!resolved) return;

      if (resolved.enableLayers.length > 0) {
        setActiveLayers((prev) => {
          const next = { ...prev };
          for (const lk of resolved.enableLayers) {
            next[lk] = true;
          }
          return next;
        });
      }
      if (resolved.flyTo) {
        setMapCenter(resolved.flyTo.center);
        setMapZoom(resolved.flyTo.zoom);
      }
      setHighlightedPinIds(resolved.highlightedPinIds);
      setHighlightRadius(resolved.highlightRadius);
      if (resolved.briefing) {
        setAskBriefing(resolved.briefing);
        setIsRightPanelOpen(true);
      }
    },
    [allFeatures, liveHotspots]
  );

  // Restore selected landmark feature or country from shared link (?sf=... or ?sc=...)
  useEffect(() => {
    const sfId = urlParams.get('sf');
    if (sfId) {
      const match = allFeatures.find((f) => f.id === sfId);
      if (match) setSelectedFeature(match);
    }
    const scCode = urlParams.get('sc');
    if (scCode) {
      const details = getCountryIntel(scCode);
      if (details) setSelectedCountry(details);
    }
  }, [allFeatures, urlParams]);

  // Counts per layer
  const layerCounts = useMemo((): Record<LayerKey, number> => {
    return {
      iranAttacks: IRAN_ATTACKS.length,
      hotspots: liveHotspots.length,
      bases: MILITARY_BASES.length,
      nuclear: NUCLEAR_SITES.length,
      weather: liveWeather.length,
      natural: liveEarthquakes.length + liveEonet.length,
      waterways: STRATEGIC_WATERWAYS.length,
      economic: ECONOMIC_CENTERS.length,
      sanctions: SANCTIONS_REGIMES.length,
      adizZones: ADIZ_ZONES.length,
      fortifiedBorders: FORTIFIED_BORDERS.length
    };
  }, [liveHotspots.length, liveWeather.length, liveEarthquakes.length, liveEonet.length]);

  const layerRuntimeStates = useMemo((): Record<LayerKey, LayerRuntimeState> => {
    const pickLatest = (timestamps: Array<string | undefined>): string | null => {
      let maxTs = 0;
      for (const raw of timestamps) {
        if (!raw) continue;
        const t = Date.parse(raw);
        if (!Number.isNaN(t) && t > maxTs) maxTs = t;
      }
      return maxTs > 0 ? new Date(maxTs).toISOString() : null;
    };

    const naturalLatest = pickLatest([
      ...liveEarthquakes.map((e) => e.timestamp),
      ...liveEonet.map((e) => e.timestamp)
    ]);
    const weatherLatest = pickLatest(liveWeather.map((w) => w.timestamp));
    const hotspotsLatest = pickLatest(liveHotspots.map((h) => (h as any).updatedAt));

    const map = {} as Record<LayerKey, LayerRuntimeState>;
    for (const entry of LAYER_REGISTRY) {
      const id = entry.id as LayerKey;
      if (id === 'natural') {
        map[id] = computeLayerFreshness(entry, {
          lastUpdated: naturalLatest,
          fetchFailed: liveFetchFailed.natural
        });
      } else if (id === 'weather') {
        map[id] = computeLayerFreshness(entry, {
          lastUpdated: weatherLatest,
          fetchFailed: liveFetchFailed.weather
        });
      } else if (id === 'hotspots') {
        map[id] = computeLayerFreshness(entry, {
          lastUpdated: hotspotsLatest,
          fetchFailed: Boolean(liveFetchFailed.hotspots)
        });
      } else {
        map[id] = computeLayerFreshness(entry, {});
      }
    }
    return map;
  }, [liveEarthquakes, liveEonet, liveWeather, liveHotspots, liveFetchFailed]);

  // Theater Views Presets (Continental Matrix with Asia on top + Antarctica)
  const handleSelectView = (view: TheaterView) => {
    setCurrentView(view);
    if (view === 'global') {
      setMapCenter([30.0, 25.0]);
      setMapZoom(2.8);
    } else if (view === 'asia' || view === 'indo-pacific') {
      setMapCenter([95.0, 35.0]);
      setMapZoom(3.0);
    } else if (view === 'africa') {
      setMapCenter([20.0, 3.0]);
      setMapZoom(3.2);
    } else if (view === 'europe') {
      setMapCenter([15.0, 50.0]);
      setMapZoom(3.8);
    } else if (view === 'north-america' || view === 'americas') {
      setMapCenter([-100.0, 45.0]);
      setMapZoom(3.2);
    } else if (view === 'south-america' || view === 'latin-america') {
      setMapCenter([-60.0, -20.0]);
      setMapZoom(3.3);
    } else if (view === 'oceania') {
      setMapCenter([138.0, -25.0]);
      setMapZoom(3.5);
    } else if (view === 'antarctica') {
      setMapCenter([0.0, -82.0]);
      setMapZoom(2.6);
    } else if (view === 'india') {
      setMapCenter([86.35, 25.06]);
      setMapZoom(3.5);
    } else if (view === 'middle-east') {
      setMapCenter([48.0, 28.0]);
      setMapZoom(4.6);
    }

    const theaterRegionNameMap: Record<string, string> = {
      'asia': 'East Asia / Indo-Pacific',
      'indo-pacific': 'East Asia / Indo-Pacific',
      'africa': 'all',
      'europe': 'Europe / UK',
      'north-america': 'Americas / US',
      'americas': 'Americas / US',
      'south-america': 'Americas / US',
      'latin-america': 'Americas / US',
      'oceania': 'all',
      'antarctica': 'all',
      'india': 'India / S. Asia',
      'middle-east': 'Middle East',
      'global': 'all'
    };
    updateActiveTabIntelDesk({
      videoRegionFilter: theaterRegionNameMap[view] || 'all'
    });
  };

  const handleFocusDefault = useCallback(() => {
    setMapCenter(DEFAULT_MAP_CENTER);
    setMapZoom(DEFAULT_MAP_ZOOM);
    setCurrentView('global');
    setSelectedFeature(null);
    setSelectedCountry(null);
    if (window.location.search) {
      window.history.replaceState({}, '', '/dashboard');
    }
  }, []);

  const handleToggleLayer = useCallback((layer: LayerKey) => {
    setActiveLayers((prev) => ({
      ...prev,
      [layer]: !prev[layer]
    }));
  }, []);

  const handleSetAllLayers = useCallback((enabled: boolean) => {
    const next: Record<LayerKey, boolean> = {} as any;
    ALL_LAYER_KEYS.forEach((k) => {
      next[k] = enabled;
    });
    setActiveLayers(next);
  }, []);

  const handleSelectFeature = useCallback(
    (feature: StrategicFeature) => {
      setSelectedFeature(feature);

      // Center map smoothly
      let c: [number, number] = [0, 0];
      if ('coordinates' in feature && feature.coordinates) {
        c = feature.coordinates;
      } else if ('center' in feature && feature.center) {
        c = feature.center;
      } else if ('coords' in feature && Array.isArray(feature.coords) && feature.coords.length > 0) {
        // LineString or polygon fallback
        const midIdx = Math.floor(feature.coords.length / 2);
        c = feature.coords[midIdx];
      }

      if (c[0] !== 0 || c[1] !== 0) {
        setMapCenter(c);
        setMapZoom((prev) => Math.max(prev, 5.5));
      }
    },
    []
  );

  const handleSelectAlert = (alert: IntelNewsItem) => {
    if (alert.coordinates && (alert.coordinates[0] !== 0 || alert.coordinates[1] !== 0)) {
      setMapCenter(alert.coordinates);
      setMapZoom(6.0);
    }
    // Also create a feature dossier
    setSelectedFeature({
      id: alert.id,
      layer: 'hotspots',
      isDispatch: true,
      name: alert.title,
      coordinates: alert.coordinates || [0, 0], // [0,0] = unknown: handled as "don't recenter"
      category: alert.category,
      severity: alert.severity,
      description: alert.summary,
      source: alert.source,
      link: alert.link
    });
    setIsRightPanelOpen(true);
    updateActiveTabIntelDesk({
      activeSubTab: 'dossier'
    });
  };

  // Open a dispatch clicked from the landing page ticker directly in the Dossier tab
  useEffect(() => {
    if (!isDashboard) return;
    try {
      const raw = sessionStorage.getItem('mv_pending_dispatch_alert');
      if (!raw) return;
      sessionStorage.removeItem('mv_pending_dispatch_alert');
      const alert = JSON.parse(raw) as IntelNewsItem;
      if (alert && alert.id && alert.title) {
        handleSelectAlert(alert);
      }
    } catch {
      // ignore malformed sessionStorage payload
    }
  }, [isDashboard]);

  const handleSelectCountry = useCallback(
    ({ code, name }: { code: string; name: string }) => {
      const intel = getCountryIntel(code, name);
      setSelectedCountry(intel);
    },
    []
  );

  const countryNews = useMemo(() => {
    if (!selectedCountry) return [];
    return newsFeed.filter(
      (n) =>
        n.title.toLowerCase().includes(selectedCountry.name.toLowerCase()) ||
        n.summary.toLowerCase().includes(selectedCountry.name.toLowerCase())
    );
  }, [selectedCountry, newsFeed]);

  const countryAssets = useMemo(() => {
    if (!selectedCountry || !selectedCountry.bounds) return [];
    const [minX, minY, maxX, maxY] = selectedCountry.bounds;
    return allFeatures.filter((f) => {
      const [lon, lat] = f.coordinates;
      return lon >= minX && lon <= maxX && lat >= minY && lat <= maxY;
    });
  }, [selectedCountry, allFeatures]);




return (
    <div className="relative w-screen h-screen overflow-hidden bg-[var(--bg-app)] text-[var(--text-primary)] font-sans select-none transition-colors">
      {/* 1. Full-Bleed Map Canvas (100vw x 100vh) */}
      <div className="absolute inset-0 w-full h-full">
        {shouldMountMap ? (
        <React.Suspense
          fallback={
            <div className="w-full h-full bg-[var(--bg-app)] flex items-center justify-center font-mono text-xs text-[var(--text-muted)]">
              <div className="flex flex-col items-center gap-2">
                <div className="w-8 h-8 rounded-full border-2 border-[var(--border-subtle)] border-t-[var(--accent)] animate-spin" />
                <span>INITIALIZING TACTICAL VECTOR TILES...</span>
              </div>
            </div>
          }
        >
          <MapComponent
            center={mapCenter}
            zoom={mapZoom}
            activeLayers={activeLayers}
            hotspots={liveHotspots}
            conflicts={[]}
            features={allFeatures}
            theme={theme}
            highlightedPinIds={highlightedPinIds}
            highlightRadius={highlightRadius}
            analysisCenter={analysisCenter}
            analysisRadiusKm={analysisRadiusKm}
            onAnalyzePoint={handleAnalyzePoint}
            chokepoints={chokepointsData}
            onSelectChokepoint={handleSelectChokepointById}
            onSelectFeature={handleSelectFeature}
            onSelectCountry={handleSelectCountry}
            onViewChange={handleMapViewChange}
            onFocusDefault={handleFocusDefault}
            zones={zoneAlerts.zones}
            zoneDrawMode={zoneDrawMode}
            onZoneDrawn={handleZoneDrawn}
            onZoneDrawCancel={handleCancelZoneDraw}
            zonesPanelOpen={zonesOpen}
            onToggleZonesPanel={handleToggleZones}
          />
        </React.Suspense>
        ) : (
          <div className="w-full h-full bg-[var(--bg-app)] flex items-center justify-center font-mono text-xs text-[var(--text-muted)]">
            <div className="flex flex-col items-center gap-2">
              <div className="w-8 h-8 rounded-full border-2 border-[var(--border-subtle)] border-t-[var(--accent)] animate-spin" />
              <span>INITIALIZING TACTICAL VECTOR TILES...</span>
            </div>
          </div>
        )}
      </div>

      {/* 1.5 Map-Area Overlay for Ask ManVis (bounded below header and left of Intelligence Desk) */}
      {(() => {
        const drawerPx = activeRightDrawer.isOpen
          ? activeRightDrawer.isMinimized
            ? 36
            : activeRightDrawer.isWholePage
            ? typeof window !== 'undefined'
              ? window.innerWidth
              : 1200
            : activeRightDrawer.width
          : 0;
        const deskPx = isRightPanelOpen && !activeRightDrawer.isWholePage ? deskWidth : 0;
        const rightOccupiedPx = Math.min(
          typeof window !== 'undefined' ? window.innerWidth : 1200,
          drawerPx + deskPx
        );
        const activeLayerKeys = Object.entries(activeLayers)
          .filter(([, on]) => Boolean(on))
          .map(([k]) => k);
        const selectedForAsk = selectedFeature
          ? {
              name: selectedFeature.name,
              category: 'category' in selectedFeature ? selectedFeature.category : undefined,
              layer: 'layer' in selectedFeature ? selectedFeature.layer : undefined,
              severity: 'severity' in selectedFeature ? selectedFeature.severity : undefined,
              description: selectedFeature.description,
            }
          : null;
        return (
          <div
            ref={mapOverlayRef}
            className="absolute pointer-events-none z-[25]"
            style={{
              top: '76px',
              left: 0,
              right: `${rightOccupiedPx}px`,
              bottom: 0,
              transition: isDraggingAnyResizer
                ? 'none'
                : 'right 0.28s cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          >
            <React.Suspense fallback={null}>
              <AskManVis
                theme={theme}
                containerRef={mapOverlayRef}
                screenContext={{
                  selectedFeature: selectedForAsk,
                  activeLayers: activeLayerKeys,
                  timeRange,
                  visibleFeedCount: filteredNewsFeed.length,
                  topHeadlines: filteredNewsFeed.slice(0, 5).map((n) => n.title),
                }}
                onOpenAuthModal={() => handleNavigateLogin('signin')}
                onApplyAction={handleApplyAskAction}
              />
            </React.Suspense>
          </div>
        );
      })()}

      {/* 2. Top Telemetry HUD Bar (Single-line 44px bar, floating z-30) */}
      <Header
        currentView={currentView}
        onSelectView={handleSelectView}
        timeRange={timeRange}
        onSelectTimeRange={setTimeRange}
        isRightPanelOpen={isRightPanelOpen}
        onToggleRightPanel={() => setIsRightPanelOpen(!isRightPanelOpen)}
        isWorkspaceDrawerOpen={activeRightDrawer.isOpen}
        onToggleWorkspaceDrawer={() =>
          updateActiveTabRightDrawer({
            isOpen: !activeRightDrawer.isOpen,
            isMinimized: false
          })
        }
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
        onNavigateHome={handleNavigateHome}
        getShareUrl={getSharableUrl}
        coordinates={mapCenter}
        zoom={mapZoom}
        onChangeCoordinates={(coords, newZoom) => {
          setMapCenter(coords);
          if (newZoom !== undefined) {
            setMapZoom(newZoom);
          }
        }}
        alerts={filteredNewsFeed}
        isAlertsLoading={isLoadingFeed}
        onSelectAlert={handleSelectAlert}
        onOpenAuthModal={() => handleOpenAuth('signin')}
        onNavigateLogin={() => handleNavigateLogin('signin')}
        isWorkspaceSaved={isWorkspaceSaved}
        onToggleSaveWorkspace={handleToggleSaveWorkspace}
      />

      {/* 2.5 Multi-Tab Tactical Workspace Bar (Below Header, height: 32px, z-30) */}
      <WorkspaceTabBar
        tabs={tabs}
        activeTabId={activeTabId}
        onSelectTab={handleSelectTab}
        onNewTab={handleNewTab}
        onCloseTab={handleCloseTab}
        onRenameTab={handleRenameTab}
        theme={theme}
      />

      {/* 3. Floating Modular HUD Panels */}
      {/* Left: Categorized Layer Matrix */}
      {isLayerDockOpen && !zonesOpen && (
        <LayerDock
          activeLayers={activeLayers}
          onToggleLayer={handleToggleLayer}
          onSetAllLayers={handleSetAllLayers}
          counts={layerCounts}
          runtimeStates={layerRuntimeStates}
          onOpenDataStatus={() => {
            window.history.pushState({}, '', '/status');
            setCurrentPath('/status');
          }}
          theme={theme}
        />
      )}

      {/* Right: Palantir Edge-Docked Intelligence Desk (Per-Tab Isolated State) */}
      {isRightPanelOpen && (
        <div
          className="absolute z-30 flex flex-col animate-fade-in cq-panel"
          style={{
            top: '76px',
            right: activeRightDrawer.isOpen
              ? activeRightDrawer.isMinimized
                ? '36px'
                : activeRightDrawer.isWholePage
                ? '0px'
                : `${activeRightDrawer.width}px`
              : '0px',
            bottom: 0,
            width: `${deskWidth}px`,
            maxWidth: '100vw',
            background: 'var(--bg-surface)',
            borderLeft: '1px solid var(--border-medium)',
            boxShadow: theme === 'light' ? '-6px 0 20px rgba(15, 23, 42, 0.08)' : '-12px 0 24px rgba(0, 0, 0, 0.6)',
            borderRadius: 0,
            transition: isDraggingAnyResizer ? 'none' : 'right 0.28s cubic-bezier(0.16, 1, 0.3, 1), width 0.15s ease'
          }}
        >
          {/* Left-Edge Drag-Resize Handle (↔) for Intelligence Desk */}
          <div
            onMouseDown={handleStartDeskResize}
            className="absolute left-0 top-0 bottom-0 w-[6px] -translate-x-[3px] z-50 cursor-ew-resize group select-none flex items-center justify-center"
          >
            <div
              className={`w-[2px] h-full transition-colors ${
                isDraggingAnyResizer
                  ? 'bg-[#38BDF8] shadow-[0_0_12px_#38BDF8]'
                  : 'bg-transparent group-hover:bg-[#38BDF8]/60 group-hover:shadow-[0_0_8px_#38BDF8]'
              }`}
            />
            <div
              className={`absolute top-1/2 -translate-y-1/2 -left-3.5 w-3.5 h-8 rounded-l-md rounded-r-none border-r-0 flex items-center justify-center transition-colors ${
                isDraggingAnyResizer
                  ? 'bg-sky-500 text-slate-950 shadow-[0_0_12px_#38BDF8]'
                  : theme === 'light'
                  ? 'bg-white text-slate-600 border border-slate-300 shadow-sm group-hover:border-sky-500 group-hover:text-sky-600'
                  : 'bg-slate-900/95 text-slate-400 border border-slate-700/80 group-hover:border-sky-400 group-hover:text-sky-300'
              }`}
            >
              <GripVertical size={11} />
            </div>
          </div>

          <RightIntelligencePanel
            isOpen={isRightPanelOpen}
            onClose={() => setIsRightPanelOpen(false)}
            theme={theme}
            hotspots={liveHotspots}
            conflicts={[]}
            features={allFeatures}
            news={filteredNewsFeed}
            selectedFeature={selectedFeature}
            onSelectFeature={handleSelectFeature}
            onCenterMap={(c) => {
              setMapCenter(c);
              setMapZoom(6.5);
            }}
            onOpenInWorkspace={handleOpenInWorkspace}
            onDragStartItem={() => setIsDraggingIntel(true)}
            onRefreshFeed={handleRefreshFeed}
            onLoadMoreFeed={handleLoadMoreFeed}
            hasMoreFeed={feedMeta.hasMore}
            isLoadingFeed={isLoadingFeed}
            isLoadingMoreFeed={isLoadingMoreFeed}
            totalInRange={feedMeta.totalInRange}
            activeSubTab={activeIntelDesk.activeSubTab}
            onChangeSubTab={(subTab) => updateActiveTabIntelDesk({ activeSubTab: subTab })}
            searchQuery={activeIntelDesk.searchQuery}
            onChangeSearchQuery={(q) => updateActiveTabIntelDesk({ searchQuery: q })}
            severityFilter={activeIntelDesk.severityFilter}
            onChangeSeverityFilter={(sev) => updateActiveTabIntelDesk({ severityFilter: sev })}
            videoCategoryFilter={activeIntelDesk.videoCategoryFilter}
            onChangeVideoCategoryFilter={(cat) => updateActiveTabIntelDesk({ videoCategoryFilter: cat })}
            videoRegionFilter={activeIntelDesk.videoRegionFilter}
            onChangeVideoRegionFilter={(reg) => updateActiveTabIntelDesk({ videoRegionFilter: reg })}
            activeVideoChannelId={activeIntelDesk.activeVideoChannelId}
            onChangeActiveVideoChannelId={(id) => updateActiveTabIntelDesk({ activeVideoChannelId: id })}
            isPlayerMinimized={activeIntelDesk.isPlayerMinimized}
            onChangePlayerMinimized={(minimized) => updateActiveTabIntelDesk({ isPlayerMinimized: minimized })}
            onTogglePlayerMinimized={() =>
              updateActiveTabIntelDesk({ isPlayerMinimized: !activeIntelDesk.isPlayerMinimized })
            }
            currentTheater={currentView}
            timeRange={timeRange}
            feedStatusMeta={feedStatusMeta}
            askBriefing={askBriefing}
            onClearAskBriefing={() => {
              setAskBriefing(null);
              setHighlightedPinIds([]);
              setHighlightRadius(null);
            }}
          />
        </div>
      )}

      {/* Keyboard-accessible, draggable Chokepoints Trigger */}
      {chokepointsData.length > 0 && (
        <>
          <button
            ref={chokepointDrag.ref}
            type="button"
            onClick={() => {
              if (chokepointDrag.wasDraggedRef.current) {
                chokepointDrag.wasDraggedRef.current = false;
                return;
              }
              setAnalysisCenter(null);
              setSelectedChokepoint((prev) => prev || chokepointsData[0]);
            }}
            {...chokepointDrag.handlers}
            className={`fixed z-20 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-[11px] font-mono font-semibold transition-shadow select-none ${
              chokepointDrag.isDragging ? 'cursor-grabbing shadow-2xl scale-[1.03]' : 'cursor-grab shadow-lg'
            }`}
            style={{
              left: `${chokepointDrag.position.x}px`,
              top: `${chokepointDrag.position.y}px`,
              touchAction: 'none',
              background: 'var(--bg-surface)',
              borderColor: 'var(--border-medium)',
              color: 'var(--text-primary)',
            }}
            aria-label="Chokepoints"
          >
            <Anchor size={12} className="text-emerald-400" />
            <span>Chokepoints ({chokepointsData.length})</span>
          </button>
          <span className="sr-only" aria-live="polite">
            {chokepointDrag.announcement}
          </span>
        </>
      )}

      {/* Feature 1: Click-to-Analyze Side Panel / Mobile Bottom Sheet */}
      {analysisCenter && (
        <GlobeAnalysisPanel
          center={analysisCenter}
          radiusKm={analysisRadiusKm}
          onChangeRadiusKm={setAnalysisRadiusKm}
          analysis={analysisResult}
          loading={analysisLoading}
          onClose={() => setAnalysisCenter(null)}
          theme={theme}
        />
      )}

      {/* Feature 2: Chokepoint Impact Card */}
      {selectedChokepoint && (
        <ChokepointImpactCard
          chokepoint={selectedChokepoint}
          allChokepoints={chokepointsData}
          onSelectChokepoint={(cp) => {
            setSelectedChokepoint(cp);
            setMapCenter(cp.coordinates);
            setMapZoom(4.5);
          }}
          advisories={advisoriesData}
          news={filteredNewsFeed}
          isStale={isChokepointStale}
          onClose={() => setSelectedChokepoint(null)}
          theme={theme}
        />
      )}

      {/* Rightmost: Intel Workspace Drawer (Per-Tab Isolated State) */}
      <React.Suspense fallback={null}>
        <IntelWorkspaceDrawer
          isOpen={activeRightDrawer.isOpen}
          isMinimized={activeRightDrawer.isMinimized}
          isWholePage={activeRightDrawer.isWholePage}
          onToggleWholePage={() =>
            updateActiveTabRightDrawer({ isWholePage: !activeRightDrawer.isWholePage })
          }
          width={activeRightDrawer.width}
          tabs={activeRightDrawer.drawerTabs}
          activeTabId={activeRightDrawer.activeDrawerTabId}
          theme={theme}
          onClose={() => updateActiveTabRightDrawer({ isOpen: false })}
          onToggleMinimize={() => updateActiveTabRightDrawer({ isMinimized: !activeRightDrawer.isMinimized })}
          onToggleWidth={() =>
            updateActiveTabRightDrawer({ width: activeRightDrawer.width >= 600 ? 440 : 680 })
          }
          onSelectTab={(tabId) => updateActiveTabRightDrawer({ activeDrawerTabId: tabId })}
          onNewTab={handleNewDrawerTab}
          onCloseTab={handleCloseDrawerTab}
          onRenameTab={handleRenameDrawerTab}
          onRemoveItem={handleRemoveDrawerItem}
          onDropItem={handleDropDrawerItem}
          onCenterMap={(c) => {
            setMapCenter(c);
            setMapZoom(6.5);
          }}
          onResizeWidth={(newWidth) => updateActiveTabRightDrawer({ width: newWidth })}
          onUpdateRows={handleUpdateDrawerRows}
          onClearTab={handleClearDrawerTab}
          onCloseAllWorkspace={handleCloseAllWorkspace}
          isDraggingResizer={isDraggingAnyResizer}
          onSetDraggingResizer={setIsDraggingAnyResizer}
        />
      </React.Suspense>

      {/* Auto-Open Drop Target on Right Edge (When dragging and drawer is closed) */}
      {isDraggingIntel && !activeRightDrawer.isOpen && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
          }}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingIntel(false);
            try {
              const rawData = e.dataTransfer.getData('application/json');
              if (rawData) {
                const parsed = JSON.parse(rawData);
                if (parsed && parsed.item) {
                  handleOpenInWorkspace(parsed.item);
                }
              }
            } catch (err) {
              console.warn('Failed to drop into target:', err);
            }
          }}
          className="absolute top-[76px] bottom-0 right-0 z-40 flex items-center justify-center p-3 animate-fade-in select-none"
          style={{
            width: '260px',
            background: 'rgba(8, 12, 20, 0.94)',
            borderLeft: '2px dashed #38BDF8',
            boxShadow: '-10px 0 30px rgba(14, 165, 233, 0.25)'
          }}
        >
          <div className="flex flex-col items-center gap-2 text-center text-sky-400 font-mono text-xs">
            <Radio size={24} className="animate-pulse" />
            <span className="font-bold tracking-wider text-[11px]">
              + DROP INTEL TO OPEN IN WORKSPACE
            </span>
            <span className="text-[10px] text-slate-400">
              Mounts directly into multi-tab canvas
            </span>
          </div>
        </div>
      )}

      {/* 4. Country Intelligence Dossier Modal */}
      <React.Suspense fallback={null}>
        {selectedCountry && (
          <CountryBriefModal
            country={selectedCountry}
            onClose={() => setSelectedCountry(null)}
            onCenterMap={(c, z) => {
              setMapCenter(c);
              if (z) setMapZoom(z);
            }}
            relatedNews={countryNews}
            relatedAssets={countryAssets}
            isLight={theme === 'light'}
          />
        )}
      </React.Suspense>

      {/* 5. Tactical Command Palette (Cmd+K / Search) */}
      <React.Suspense fallback={null}>
        {isCommandPaletteOpen && (
          <CommandPalette
            isOpen={isCommandPaletteOpen}
            onClose={() => setIsCommandPaletteOpen(false)}
            onSelectCountry={(code, name) => handleSelectCountry({ code, name })}
            onSelectView={handleSelectView}
            onCenterMap={(c, z) => {
              setMapCenter(c);
              if (z) setMapZoom(z);
            }}
            theme={theme}
            onToggleTheme={handleToggleTheme}
            onToggleLayer={handleToggleLayer}
          />
        )}
      </React.Suspense>

      {/* 6. Operator Authentication Modal */}
      <React.Suspense fallback={null}>
        {zonesOpen && (
          <React.Suspense fallback={null}>
            <ZonesPanel
              open={zonesOpen}
              onClose={() => { setZonesOpen(false); setZoneDrawMode(null); }}
              signedIn={Boolean(user)}
              onSignIn={() => {
                try { sessionStorage.setItem('manvis_restore_zones', '1'); } catch { /* ignore */ }
                handleNavigateLogin('signin');
              }}
              api={zoneAlerts}
              drawMode={zoneDrawMode}
              onStartDraw={handleStartZoneDraw}
              onCancelDraw={handleCancelZoneDraw}
              draftShape={draftZone}
              onDiscardDraft={() => setDraftZone(null)}
              onFlyTo={handleFlyToZone}
            />
          </React.Suspense>
        )}
        {isAuthModalOpen && (
          <AuthModal
            isOpen={isAuthModalOpen}
            onClose={() => setIsAuthModalOpen(false)}
            defaultMode={authModalMode}
          />
        )}
      </React.Suspense>

      {/* 7. History HUD Notification (Ctrl+Z / Ctrl+Y Feedback) */}
      {historyToast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[9999] pointer-events-none select-none transition-colors duration-300">
          <div
            className={`px-4 py-1.5 rounded-full font-mono text-[11px] font-bold tracking-wide flex items-center gap-2 shadow-2xl backdrop-blur-md border ${
              theme === 'light'
                ? 'bg-slate-900/90 text-white border-slate-700 shadow-slate-900/25'
                : 'bg-[#0A101D]/90 text-sky-400 border-sky-500/40 shadow-[0_0_20px_rgba(56,189,248,0.3)]'
            }`}
          >
            <span>{historyToast}</span>
          </div>
        </div>
      )}
    </div>
  );
};

export const TacticalDashboard: React.FC<TacticalDashboardProps> = (props) => (
  <PlayerProvider>
    <TacticalDashboardInner {...props} />
  </PlayerProvider>
);

export default TacticalDashboard;
