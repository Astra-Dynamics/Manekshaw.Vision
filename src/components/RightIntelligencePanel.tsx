import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Flame,
  Radio,
  ChevronRight,
  X,
  MapPin,
  ExternalLink,
  Copy,
  CheckCircle,
  Crosshair,
  ChevronLeft,
  Tv,
  Play,
  PlaySquare,
  Minimize2,
  Maximize2,
  Minus,
  Plus,
  GripVertical,
  PlusSquare,
  ArrowUpRight,
  Shield,
  Target,
  Activity,
  Anchor,
  Plane,
  Layers,
  Compass
} from 'lucide-react';
import { LAYER_REGISTRY_MAP } from '../lib/layerRegistry';
import {
  IntelHotspot,
  LayerKey,
  ConflictZoneFeature,
  MapFeatureItem,
  IntelNewsItem,
  IntelNiche,
  StrategicFeature,
  GpsJammingZone,
  AdizZoneFeature,
  FortifiedBorderFeature,
  WorkspaceDrawerItem,
  ThemeMode
} from '../types';
import {
  INTEL_NICHES,
  DEFAULT_ACTIVE_NICHES,
  SignalConfidenceFilter,
  SignalOriginFilter,
  resolveItemNiches
} from '../config/niches';
import { VIDEO_CATALOGUE, VideoCatalogueItem } from '../data/videoCatalogue';
import { classifySourceTier } from '../services/osintFeedService';
import { usePlayer } from '../context/PlayerContext';
import { NowPlayingMiniBar } from './NowPlayingMiniBar';
import { PersistentPlayerHost } from './PersistentPlayerHost';
import { AdminRefreshButton } from './AdminRefreshButton';
import { OutletLogo, resolveOutletBrand } from './OutletLogo';
import { formatHumanLabel } from '../utils/labelFormatter';
import type { AskManVisBriefing } from '../lib/askManVisActions';

export const VIDEO_REGION_GROUPS = [
  { id: 'ALL', label: `ALL (${VIDEO_CATALOGUE.length})`, title: 'ALL GLOBAL BROADCASTERS & OSINT', color: '#38BDF8' },
  { id: 'ANALYSTS', label: '★ ANALYSTS', title: '★ SPECIAL ANALYSTS & DEFENSE THINK TANKS', color: '#F59E0B' },
  { id: 'INDIA', label: '🇮🇳 INDIA', title: '🇮🇳 INDIA & SOUTH ASIA', color: '#F97316' },
  { id: 'US', label: '🇺🇸 US', title: '🌐 GLOBAL WIRES & US NETWORKS', color: '#38BDF8' },
  { id: 'EUROPE', label: '🇬🇧/🇪🇺 EUROPE', title: '🇪🇺 UK & EUROPE', color: '#60A5FA' },
  { id: 'MIDDLE_EAST', label: '🇲🇪 MIDDLE EAST', title: '🇲🇪 MIDDLE EAST & EURASIA', color: '#34D399' },
  { id: 'EAST_ASIA', label: '🌏 EAST ASIA / PAC', title: '🌏 EAST ASIA, ASEAN & OCEANIA', color: '#A78BFA' },
  { id: 'AMERICAS', label: '🌎 AMERICAS / LATAM', title: '🌎 AMERICAS / LATAM', color: '#F472B6' },
  { id: 'AFRICA', label: '🌍 AFRICA', title: '🌍 AFRICA', color: '#FBBF24' }
];

// Canva-style compact tactical drag ghost token
export const createCanvaDragGhost = (e: React.DragEvent, tokenType: string, label: string) => {
  const isLight = typeof document !== 'undefined' && document.body.classList.contains('light-theme');
  const ghost = document.createElement('div');
  ghost.style.position = 'absolute';
  ghost.style.top = '-1000px';
  ghost.style.left = '-1000px';
  ghost.style.width = '140px';
  ghost.style.height = '36px';
  ghost.style.background = isLight ? '#C6613F' : '#0EA5E9';
  ghost.style.color = isLight ? '#FFFFFF' : '#080C14';
  ghost.style.border = isLight ? '1px solid #FAF9F5' : '1px solid #F8FAFC';
  ghost.style.borderRadius = '4px';
  ghost.style.boxShadow = isLight ? '0 8px 20px rgba(31, 30, 29, 0.25)' : '0 12px 24px rgba(0, 0, 0, 0.7)';
  ghost.style.fontFamily = 'monospace';
  ghost.style.fontSize = '11px';
  ghost.style.fontWeight = '700';
  ghost.style.display = 'flex';
  ghost.style.alignItems = 'center';
  ghost.style.gap = '6px';
  ghost.style.padding = '0 10px';
  ghost.style.zIndex = '99999';
  ghost.style.pointerEvents = 'none';
  ghost.innerHTML = `<span style="background:${isLight ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.25)'};padding:2px 4px;border-radius:2px;font-size:10px;">${tokenType}</span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:80px;">${label}</span>`;
  document.body.appendChild(ghost);
  e.dataTransfer.setDragImage(ghost, 70, 18);
  setTimeout(() => {
    if (document.body.contains(ghost)) {
      document.body.removeChild(ghost);
    }
  }, 0);
};

interface RightIntelligencePanelProps {
  isOpen: boolean;
  onClose: () => void;
  hotspots: IntelHotspot[];
  conflicts: ConflictZoneFeature[];
  features: MapFeatureItem[];
  news: IntelNewsItem[];
  selectedFeature: StrategicFeature | null;
  onSelectFeature: (feature: StrategicFeature) => void;
  onCenterMap: (coords: [number, number]) => void;
  onOpenInWorkspace?: (item: WorkspaceDrawerItem) => void;
  onDragStartItem?: (e: React.DragEvent, item: WorkspaceDrawerItem) => void;
  onRefreshFeed?: () => void;
  onLoadMoreFeed?: () => void;
  hasMoreFeed?: boolean;
  isLoadingMoreFeed?: boolean;
  totalInRange?: number | null;

  // Isolated Per-Tab Desk State Props:
  activeSubTab?: 'feed' | 'videos' | 'hotspots' | 'conflicts' | 'infra' | 'dossier';
  onChangeSubTab?: (subTab: 'feed' | 'videos' | 'hotspots' | 'conflicts' | 'infra' | 'dossier') => void;
  searchQuery?: string;
  onChangeSearchQuery?: (q: string) => void;
  severityFilter?: 'ALL' | 'CRITICAL' | 'HIGH' | 'MEDIUM';
  onChangeSeverityFilter?: (sev: 'ALL' | 'CRITICAL' | 'HIGH' | 'MEDIUM') => void;
  videoCategoryFilter?: string;
  onChangeVideoCategoryFilter?: (cat: string) => void;
  videoRegionFilter?: string;
  onChangeVideoRegionFilter?: (reg: string) => void;
  activeVideoChannelId?: string;
  onChangeActiveVideoChannelId?: (id: string) => void;
  isPlayerMinimized?: boolean;
  onChangePlayerMinimized?: (minimized: boolean) => void;
  onTogglePlayerMinimized?: () => void;
  currentTheater?: string;
  timeRange?: string;
  theme?: ThemeMode;
  askBriefing?: AskManVisBriefing | null;
  onClearAskBriefing?: () => void;
}

export const RightIntelligencePanel: React.FC<RightIntelligencePanelProps> = ({
  isOpen,
  onClose,
  theme = 'dark',
  hotspots,
  conflicts,
  features,
  news,
  selectedFeature,
  onSelectFeature,
  onCenterMap,
  onOpenInWorkspace,
  onDragStartItem,
  onRefreshFeed,
  onLoadMoreFeed,
  hasMoreFeed,
  isLoadingMoreFeed,
  totalInRange,
  activeSubTab: propsActiveSubTab,
  onChangeSubTab,
  searchQuery: propsSearchQuery,
  onChangeSearchQuery,
  severityFilter: propsSeverityFilter,
  onChangeSeverityFilter,
  videoCategoryFilter: propsVideoCategoryFilter,
  onChangeVideoCategoryFilter,
  videoRegionFilter: propsVideoRegionFilter,
  onChangeVideoRegionFilter,
  activeVideoChannelId: propsActiveVideoChannelId,
  onChangeActiveVideoChannelId,
  isPlayerMinimized: propsIsPlayerMinimized,
  onChangePlayerMinimized,
  onTogglePlayerMinimized,
  currentTheater,
  timeRange,
  askBriefing,
  onClearAskBriefing
}) => {
  const isLight = theme === 'light';
  const [internalActiveTab, setInternalActiveTab] = useState<'feed' | 'videos' | 'hotspots' | 'conflicts' | 'infra' | 'dossier'>('feed');
  const activeTab = propsActiveSubTab !== undefined ? propsActiveSubTab : internalActiveTab;
  const setActiveTab = (tab: 'feed' | 'videos' | 'hotspots' | 'conflicts' | 'infra' | 'dossier') => {
    setInternalActiveTab(tab);
    if (onChangeSubTab) onChangeSubTab(tab);
  };

  const [internalSearchQuery, setInternalSearchQuery] = useState('');
  const searchQuery = propsSearchQuery !== undefined ? propsSearchQuery : internalSearchQuery;
  const setSearchQuery = (q: string) => {
    setInternalSearchQuery(q);
    if (onChangeSearchQuery) onChangeSearchQuery(q);
  };

  const [internalSelectedSeverity, setInternalSelectedSeverity] = useState<string>('ALL');
  const selectedSeverity = propsSeverityFilter !== undefined ? propsSeverityFilter : internalSelectedSeverity;
  const setSelectedSeverity = (sev: string) => {
    setInternalSelectedSeverity(sev);
    if (onChangeSeverityFilter) onChangeSeverityFilter(sev.toUpperCase() as any);
  };

  const [copiedCoords, setCopiedCoords] = useState(false);

  // Multi-Select Niche & Signal Faceted Filter State (Persisted locally, defaults to Geopolitics/India/Critical/Emergencies)
  const [selectedNiches, setSelectedNiches] = useState<IntelNiche[]>(() => {
    try {
      const saved = localStorage.getItem('manvis_intel_niche_prefs_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return DEFAULT_ACTIVE_NICHES;
  });
  const [confidenceFilter, setConfidenceFilter] = useState<SignalConfidenceFilter>('all');
  const [originFilter, setOriginFilter] = useState<SignalOriginFilter>('all');
  const [isNicheBarMinimized, setIsNicheBarMinimized] = useState<boolean>(() => {
    try {
      return localStorage.getItem('manvis_intel_niche_minimized_v2') !== 'false';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('manvis_intel_niche_prefs_v1', JSON.stringify(selectedNiches));
    } catch {}
  }, [selectedNiches]);

  useEffect(() => {
    try {
      localStorage.setItem('manvis_intel_niche_minimized_v2', String(isNicheBarMinimized));
    } catch {}
  }, [isNicheBarMinimized]);

  const toggleNiche = (nicheId: IntelNiche) => {
    setSelectedNiches((prev) =>
      prev.includes(nicheId)
        ? prev.length > 1
          ? prev.filter((n) => n !== nicheId)
          : prev
        : [...prev, nicheId]
    );
  };

  const resetNicheFilters = () => {
    setSelectedNiches(DEFAULT_ACTIVE_NICHES);
    setConfidenceFilter('all');
    setOriginFilter('all');
  };

  const {
    activeStream,
    isPlaying,
    playStream,
    stopStream,
  } = usePlayer();

  // Videos Tab Specific State
  const [internalSelectedVideoId, setInternalSelectedVideoId] = useState<string>('dw_news_live');
  const selectedVideoId = propsActiveVideoChannelId !== undefined ? propsActiveVideoChannelId : internalSelectedVideoId;
  const setSelectedVideoId = (id: string) => {
    setInternalSelectedVideoId(id);
    if (onChangeActiveVideoChannelId) onChangeActiveVideoChannelId(id);
  };

  const [internalIsPlayerMinimized, setInternalIsPlayerMinimized] = useState<boolean>(true);
  const isPlayerMinimized = propsIsPlayerMinimized !== undefined ? propsIsPlayerMinimized : internalIsPlayerMinimized;
  const setIsPlayerMinimized = (val: boolean | ((prev: boolean) => boolean)) => {
    const nextVal = typeof val === 'function' ? val(isPlayerMinimized) : val;
    setInternalIsPlayerMinimized(nextVal);
    if (onChangePlayerMinimized) {
      onChangePlayerMinimized(nextVal);
    } else if (onTogglePlayerMinimized && nextVal !== isPlayerMinimized) {
      onTogglePlayerMinimized();
    }
  };

  const [internalSelectedVideoRegion, setInternalSelectedVideoRegion] = useState<string>('ALL');
  const selectedVideoRegion = propsVideoRegionFilter !== undefined ? propsVideoRegionFilter : internalSelectedVideoRegion;
  const setSelectedVideoRegion = (reg: string) => {
    setInternalSelectedVideoRegion(reg);
    if (onChangeVideoRegionFilter) onChangeVideoRegionFilter(reg);
  };

  // Reset Videos region to ALL each time the Videos tab becomes active
  useEffect(() => {
    if (activeTab === 'videos') {
      setInternalSelectedVideoRegion('ALL');
      if (onChangeVideoRegionFilter) onChangeVideoRegionFilter('ALL');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  const [collapsedVideoSections, setCollapsedVideoSections] = useState<Record<string, boolean>>({});
  const toggleVideoSection = (sectionKey: string) => {
    setCollapsedVideoSections((prev) => ({ ...prev, [sectionKey]: !prev[sectionKey] }));
  };

  const [internalSelectedVideoCategory, setInternalSelectedVideoCategory] = useState<string>('ALL');
  const selectedVideoCategory = propsVideoCategoryFilter !== undefined ? propsVideoCategoryFilter : internalSelectedVideoCategory;
  const setSelectedVideoCategory = (cat: string) => {
    setInternalSelectedVideoCategory(cat);
    if (onChangeVideoCategoryFilter) onChangeVideoCategoryFilter(cat);
  };

  const handleDragStartItem = (e: React.DragEvent, drawerItem: WorkspaceDrawerItem) => {
    const tokenType = drawerItem.type === 'video' ? '▶ VID' : drawerItem.type === 'hotspot' ? '🔥 HOT' : '📄 INTEL';
    createCanvaDragGhost(e, tokenType, drawerItem.title);
    e.dataTransfer.setData('application/json', JSON.stringify({ item: drawerItem }));
    if (onDragStartItem) {
      onDragStartItem(e, drawerItem);
    }
  };

  const tabRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});

  // Switch to dossier tab automatically when an item is selected
  useEffect(() => {
    if (selectedFeature) {
      setActiveTab('dossier');
    }
  }, [selectedFeature]);

  // Center active tab in scrollable tab bar when activeTab changes
  useEffect(() => {
    tabRefs.current[activeTab]?.scrollIntoView({
      inline: 'center',
      block: 'nearest',
      behavior: 'smooth'
    });
  }, [activeTab]);

  const baseFilteredNews = useMemo(() => {
    return news.filter((item) => {
      const matchQuery =
        item.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.summary.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.source.toLowerCase().includes(searchQuery.toLowerCase());
      
      const matchSev =
        selectedSeverity === 'ALL' ||
        selectedSeverity === 'all' ||
        item.severity.toLowerCase() === selectedSeverity.toLowerCase();

      // Viewport-Aware Theater Filtering
      const matchTheater =
        !currentTheater ||
        currentTheater === 'global' ||
        !item.region ||
        item.region === 'global' ||
        item.region.toLowerCase().includes(currentTheater.toLowerCase()) ||
        currentTheater.toLowerCase().includes(item.region.toLowerCase());

      return matchQuery && matchSev && matchTheater;
    });
  }, [news, searchQuery, selectedSeverity, currentTheater]);

  const nicheCounts = useMemo(() => {
    const counts: Record<IntelNiche, number> = {
      geopolitics: 0,
      india_news: 0,
      india_critical: 0,
      emergencies: 0,
      social_issues: 0,
      tech: 0
    };
    for (const item of baseFilteredNews) {
      const itemNiches = resolveItemNiches(item);
      for (const n of itemNiches) {
        if (counts[n] !== undefined) counts[n] += 1;
      }
    }
    return counts;
  }, [baseFilteredNews]);

  const filteredNews = useMemo(() => {
    const filtered = baseFilteredNews.filter((item) => {
      const itemNiches = resolveItemNiches(item);
      const matchNiche =
        selectedNiches.length === 0 || itemNiches.some((n) => selectedNiches.includes(n));

      const itemConf = item.confidence || 'CONFIRMED';
      const matchConf =
        confidenceFilter === 'all' ||
        (confidenceFilter === 'confirmed' && itemConf !== 'POSSIBILITY') ||
        (confidenceFilter === 'possibility' && itemConf === 'POSSIBILITY');

      const itemOrigin = item.originType || 'press';
      const matchOrigin =
        originFilter === 'all' ||
        itemOrigin === originFilter ||
        (originFilter === 'community' && typeof item.trendVelocity === 'number' && item.trendVelocity >= 1.5);

      return matchNiche && matchConf && matchOrigin;
    });

    // UI safety net: never render the same canonical URL twice in a page of results
    const seenUrls = new Set<string>();
    return filtered.filter((item) => {
      const rawUrl = (item.sourceUrl || item.link || '').trim().toLowerCase().replace(/#.*$/, '');
      if (!rawUrl) return true;
      if (seenUrls.has(rawUrl)) return false;
      seenUrls.add(rawUrl);
      return true;
    });
  }, [baseFilteredNews, selectedNiches, confidenceFilter, originFilter]);

  const filteredVideos = useMemo(() => {
    const filtered = VIDEO_CATALOGUE.filter((item) => {
      // Search filter across title, channel, description, region, country, and tags
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchTitle = item.title.toLowerCase().includes(q);
        const matchChannel = item.channel.toLowerCase().includes(q);
        const matchDesc = item.description.toLowerCase().includes(q);
        const matchRegion = item.region?.toLowerCase().includes(q);
        const matchCountry = item.countryCode?.toLowerCase().includes(q);
        const matchGroup = item.regionGroup?.toLowerCase().includes(q);
        const matchTags = item.tags.some((t) => t.toLowerCase().includes(q));
        if (!matchTitle && !matchChannel && !matchDesc && !matchRegion && !matchCountry && !matchGroup && !matchTags) {
          return false;
        }
      }

      // Region filter
      if (selectedVideoRegion !== 'ALL' && selectedVideoRegion !== 'all') {
        const matchesGroup = item.regionGroup === selectedVideoRegion;
        const matchesRegion = item.region === selectedVideoRegion;
        if (!matchesGroup && !matchesRegion) {
          return false;
        }
      }

      // Category filter
      if (selectedVideoCategory !== 'ALL' && item.category !== selectedVideoCategory) {
        return false;
      }

      return true;
    });

    // Stable live-first sort: live channels (isLive === true) before non-live,
    // preserving the original relative order within each group (stable sort).
    return filtered.sort((a, b) => {
      const aLive = a.isLive === true ? 0 : 1;
      const bLive = b.isLive === true ? 0 : 1;
      return aLive - bLive;
    });
  }, [searchQuery, selectedVideoRegion, selectedVideoCategory]);

  const activeVideo = useMemo(() => {
    return (
      filteredVideos.find((v) => v.id === selectedVideoId) ||
      VIDEO_CATALOGUE.find((v) => v.id === selectedVideoId) ||
      filteredVideos[0] ||
      VIDEO_CATALOGUE[0]
    );
  }, [filteredVideos, selectedVideoId]);

  const startChannelPlayback = (item: VideoCatalogueItem) => {
    playStream({
      id: item.id,
      title: item.title,
      channel: item.channel,
      channelId: item.channelId,
      uploadsPlaylistId: item.uploadsPlaylistId,
      videoId: item.youtubeId,
      externalUrl: item.externalUrl,
      isLive: item.isLive,
      mode: 'auto'
    });
  };

  const handleSelectVideo = (item: VideoCatalogueItem) => {
    setSelectedVideoId(item.id);
    setIsPlayerMinimized(false);
    startChannelPlayback(item);
  };

  const handleExpandPlayer = () => {
    setIsPlayerMinimized(false);
    if (!isPlaying || !activeStream || activeStream.id !== activeVideo.id) {
      startChannelPlayback(activeVideo);
    }
  };

  const handleMinimizePlayer = () => {
    setIsPlayerMinimized(true);
    stopStream();
  };

  // Ensure a 24/7 broadcast automatically starts whenever player deck is expanded
  useEffect(() => {
    if (activeTab === 'videos' && !isPlayerMinimized && (!isPlaying || !activeStream)) {
      startChannelPlayback(activeVideo);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, isPlayerMinimized]);

  const [selectedAssetCategory, setSelectedAssetCategory] = useState<string>('ALL');

  const filteredHotspots = useMemo(() => {
    return hotspots
      .filter((hs) => {
        const q = searchQuery.toLowerCase();
        return (
          hs.name.toLowerCase().includes(q) ||
          hs.description.toLowerCase().includes(q) ||
          hs.whyItMatters.toLowerCase().includes(q) ||
          (hs.countryCode && hs.countryCode.toLowerCase().includes(q)) ||
          (hs.region && hs.region.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        const scoreA = a.escalationScore > 5 ? a.escalationScore : a.escalationScore * 20;
        const scoreB = b.escalationScore > 5 ? b.escalationScore : b.escalationScore * 20;
        return scoreB - scoreA;
      });
  }, [hotspots, searchQuery]);

  const filteredConflicts = useMemo(() => {
    return conflicts.filter((c) => {
      const q = searchQuery.toLowerCase();
      return (
        c.name.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        c.parties.some((p) => p.toLowerCase().includes(q))
      );
    });
  }, [conflicts, searchQuery]);

  const filteredInfra = useMemo(() => {
    return features.filter((f) => {
      if (selectedAssetCategory !== 'ALL') {
        const cat = (f.assetCategory || f.category || '').toLowerCase();
        if (!cat.includes(selectedAssetCategory.toLowerCase())) {
          return false;
        }
      }
      const q = searchQuery.toLowerCase();
      const matchQuery =
        f.name.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q) ||
        (f.category && f.category.toLowerCase().includes(q)) ||
        (f.operatorCode && f.operatorCode.toLowerCase().includes(q)) ||
        (f.status && f.status.toLowerCase().includes(q));
      const matchSev =
        selectedSeverity === 'ALL' ||
        selectedSeverity === 'all' ||
        f.severity?.toLowerCase() === selectedSeverity.toLowerCase();
      return matchQuery && matchSev;
    });
  }, [features, searchQuery, selectedSeverity, selectedAssetCategory]);

  if (!isOpen) return null;

  // Selected feature coordinates
  let featureCoords: [number, number] = [0, 0];
  if (selectedFeature) {
    if ('coordinates' in selectedFeature && selectedFeature.coordinates) {
      featureCoords = selectedFeature.coordinates;
    } else if ('center' in selectedFeature && selectedFeature.center) {
      featureCoords = selectedFeature.center;
    }
  }

  const handleCopyCoords = () => {
    if (featureCoords[0] !== 0 || featureCoords[1] !== 0) {
      navigator.clipboard.writeText(`${featureCoords[1].toFixed(4)}, ${featureCoords[0].toFixed(4)}`);
      setCopiedCoords(true);
      setTimeout(() => setCopiedCoords(false), 2000);
    }
  };

  const isHotspot = selectedFeature && 'escalationScore' in selectedFeature;
  const isConflict = selectedFeature && 'parties' in selectedFeature && 'casualties' in selectedFeature;
  const isAdiz = selectedFeature && 'authority' in selectedFeature;
  const isGpsJamming = selectedFeature && 'attenuationPercent' in selectedFeature;
  const isFortified = selectedFeature && 'theater' in selectedFeature && 'forces' in selectedFeature;
  const isStandardFeature = selectedFeature && 'layer' in selectedFeature;

  const renderVideoRow = (item: VideoCatalogueItem) => {
    const isSelected = activeVideo.id === item.id;
    return (
      <div
        key={item.id}
        draggable="true"
        onDragStart={(e) =>
          handleDragStartItem(e, {
            id: item.id,
            type: 'video',
            title: item.title,
            youtubeId: item.youtubeId,
            channelId: item.channelId,
            uploadsPlaylistId: item.uploadsPlaylistId,
            isLive: item.isLive,
            channel: item.channel,
            externalUrl: item.externalUrl,
            tags: item.tags,
            countryCode: item.countryCode,
            description: item.description
          })
        }
        onDoubleClick={() => {
          if (onOpenInWorkspace) {
            onOpenInWorkspace({
              id: item.id,
              type: 'video',
              title: item.title,
              youtubeId: item.youtubeId,
              channelId: item.channelId,
              uploadsPlaylistId: item.uploadsPlaylistId,
              isLive: item.isLive,
              channel: item.channel,
              externalUrl: item.externalUrl,
              tags: item.tags,
              countryCode: item.countryCode,
              description: item.description
            });
          }
        }}
        onClick={() => handleSelectVideo(item)}
        className={`group cursor-pointer transition-colors relative ${
          isLight ? 'hover:bg-slate-100/70' : 'hover:bg-white/[0.04]'
        }`}
        style={{
          padding: '9px 14px',
          borderBottom: isLight ? '1px solid #E2E8F0' : '1px solid rgba(255, 255, 255, 0.05)',
          borderLeft: isSelected
            ? (isLight ? '3px solid var(--accent)' : '3px solid #38BDF8')
            : '3px solid transparent',
          background: isSelected
            ? (isLight ? 'var(--accent-soft)' : 'rgba(56, 189, 248, 0.08)')
            : 'transparent'
        }}
      >
        <div className="flex items-center gap-2.5">
          <span className="opacity-0 group-hover:opacity-100 transition-opacity text-slate-500 cursor-grab shrink-0 -ml-1" title="Drag to Workspace Drawer">
            <GripVertical size={12} />
          </span>

          {/* Compact 36x24px Monogram / Beacon Badge */}
          <div
            className="relative shrink-0 flex items-center justify-center font-mono font-bold text-[10px] rounded-[3px] border transition-all"
            style={{
              width: '36px',
              height: '24px',
              background: item.isSpecialAnalyst
                ? 'rgba(245, 158, 11, 0.12)'
                : item.isLive
                ? 'rgba(244, 63, 94, 0.12)'
                : 'rgba(56, 189, 248, 0.1)',
              borderColor: item.isSpecialAnalyst
                ? 'rgba(245, 158, 11, 0.35)'
                : item.isLive
                ? 'rgba(244, 63, 94, 0.35)'
                : 'rgba(56, 189, 248, 0.25)',
              color: item.isSpecialAnalyst
                ? '#F59E0B'
                : item.isLive
                ? '#F43F5E'
                : '#38BDF8'
            }}
          >
            {item.isSpecialAnalyst ? (
              <span className="text-[11px] leading-none">★</span>
            ) : item.isLive ? (
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shadow-[0_0_6px_#f43f5e]" />
            ) : (
              <span className="text-[9px] tracking-tight">{item.monogram}</span>
            )}
          </div>

          {/* Center Title, Focus Tags, and Region */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5">
              <h4 className={`text-[12px] font-semibold truncate leading-tight text-[var(--text-primary)] ${isLight ? 'group-hover:text-[var(--accent-text)]' : 'group-hover:text-sky-400'} transition-colors`}>
                {item.title}
              </h4>
              <span className={`text-[9.5px] font-mono font-bold shrink-0 ${isLight ? 'text-[var(--accent-text)]' : 'text-sky-400/80'}`}>
                [{item.countryCode}]
              </span>
            </div>
            <p className={`text-[10.5px] truncate leading-tight mt-0.5 ${isLight ? 'text-[var(--text-tertiary)]' : 'text-[#94A3B8]'}`}>
              {item.tags.join(' • ')}
            </p>
          </div>

          {/* Right Action / State Indicator */}
          <div className="shrink-0 flex items-center gap-1.5">
            {onOpenInWorkspace && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenInWorkspace({
                    id: item.id,
                    type: 'video',
                    title: item.title,
                    youtubeId: item.youtubeId,
                    channelId: item.channelId,
                    uploadsPlaylistId: item.uploadsPlaylistId,
                    isLive: item.isLive,
                    channel: item.channel,
                    externalUrl: item.externalUrl,
                    tags: item.tags,
                    countryCode: item.countryCode,
                    description: item.description
                  });
                }}
                className={`p-1 rounded transition-colors cursor-pointer ${isLight ? 'text-stone-500 hover:text-[var(--accent-text)] hover:bg-[var(--accent-soft)]' : 'text-slate-500 hover:text-sky-400 hover:bg-sky-500/10'}`}
                title="Mount in Workspace Drawer Canvas"
              >
                <PlusSquare size={13} />
              </button>
            )}

            {isSelected ? (
              <span className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded-[2px] animate-pulse ${isLight ? 'text-[var(--accent-text)] bg-[var(--accent-soft)] border border-[var(--accent)]/30' : 'text-sky-400 bg-sky-500/15 border border-sky-500/30'}`}>
                PLAYING
              </span>
            ) : (
              <button
                type="button"
                className={`text-[9.5px] font-mono font-semibold text-[var(--text-muted)] ${isLight ? 'group-hover:text-[var(--accent-text)]' : 'group-hover:text-sky-400'} flex items-center gap-1 transition-colors`}
              >
                <span>PLAY</span>
                <Play size={8} className="fill-current" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  const tabs: { id: 'feed' | 'videos' | 'hotspots' | 'conflicts' | 'infra' | 'dossier'; label: string; count?: number }[] = [
    { id: 'feed', label: 'Feed', count: filteredNews.length },
    { id: 'videos', label: 'Videos', count: filteredVideos.length },
    { id: 'hotspots', label: 'Hotspots', count: filteredHotspots.length },
    { id: 'conflicts', label: 'Wars', count: filteredConflicts.length },
    { id: 'infra', label: 'Assets', count: filteredInfra.length },
    { id: 'dossier', label: 'Dossier' }
  ];

  return (
    <aside
      className="w-full h-full flex flex-col select-none transition-colors cq-panel overflow-x-hidden min-w-0"
      style={{
        background: 'var(--bg-surface)',
        color: 'var(--text-primary)'
      }}
    >
      {/* 1. Header Desk Bar */}
      <div
        className="flex items-center justify-between"
        style={{
          padding: '12px 18px',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'var(--bg-surface-subtle)'
        }}
      >
        <div className="flex items-center gap-2">
          <Radio size={14} className={isLight ? "text-[var(--accent-text)]" : "text-sky-500"} />
          <h2 className={isLight ? "text-[13px] font-serif font-semibold text-[var(--text-primary)]" : "hud-micro-header"} style={{ color: 'var(--text-primary)' }}>
            INTELLIGENCE DESK
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <AdminRefreshButton onRefreshSuccess={onRefreshFeed} />
          <button
            onClick={onClose}
            title="Collapse Panel"
            className="p-1 rounded hover:bg-[var(--bg-surface-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {/* NOW PLAYING mini bar – always mounted outside tab panels so audio survives tab switches */}
      <NowPlayingMiniBar
        onOpenVideosTab={() => setActiveTab('videos')}
        isLight={isLight}
      />

      {/* Ask ManVis Cited Tactical Briefing Card */}
      {askBriefing && (
        <div
          className={`mx-2.5 mt-2 mb-1 p-2.5 rounded-md border text-xs space-y-2 shrink-0 ${
            isLight
              ? 'bg-[var(--accent-soft)]/50 border-[var(--accent)]/35 text-[var(--text-primary)]'
              : 'bg-sky-500/10 border-sky-500/35 text-slate-200'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 mb-1">
                <span
                  className={`text-[9.5px] font-mono font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                    isLight
                      ? 'bg-[var(--accent)] text-white'
                      : 'bg-sky-500/20 text-sky-300 border border-sky-500/35'
                  }`}
                >
                  ASK MANVIS BRIEF
                </span>
                {askBriefing.radiusKm && (
                  <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded border border-current/20 opacity-85">
                    {askBriefing.radiusKm} KM
                  </span>
                )}
                <span className="text-[9.5px] font-mono opacity-80">
                  {askBriefing.matchedPins.length} pins
                </span>
              </div>
              <div className="font-semibold text-[12.5px] leading-snug break-words">
                {askBriefing.title}
              </div>
            </div>
            {onClearAskBriefing && (
              <button
                type="button"
                onClick={onClearAskBriefing}
                aria-label="Clear Ask ManVis briefing"
                title="Clear briefing & map highlights"
                className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
              >
                <X size={13} />
              </button>
            )}
          </div>

          {askBriefing.summary && (
            <p className="text-[11.5px] leading-relaxed opacity-90 break-words">
              {askBriefing.summary}
            </p>
          )}

          {askBriefing.matchedPins.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-0.5">
              {askBriefing.matchedPins.slice(0, 6).map((pin) => (
                <button
                  key={pin.id}
                  type="button"
                  onClick={() => {
                    onCenterMap(pin.coordinates);
                    const feat =
                      features.find((f) => f.id === pin.id) ||
                      hotspots.find((h) => h.id === pin.id);
                    if (feat) onSelectFeature(feat);
                  }}
                  className={`inline-flex items-center gap-1 max-w-full px-1.5 py-0.5 rounded text-[10px] font-mono border transition-colors cursor-pointer ${
                    isLight
                      ? 'bg-[var(--surface)] border-[var(--border-strong)] text-[var(--text-primary)] hover:border-[var(--accent)]'
                      : 'bg-slate-900/80 border-slate-700 text-slate-200 hover:border-sky-400 hover:text-sky-300'
                  }`}
                >
                  <MapPin size={9} className="shrink-0 text-sky-400" />
                  <span className="truncate max-w-[150px]">{pin.name}</span>
                  {pin.distanceKm !== undefined && (
                    <span className="opacity-65 shrink-0">{pin.distanceKm}km</span>
                  )}
                </button>
              ))}
            </div>
          )}

          {askBriefing.citations.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 pt-0.5 text-[9.5px] font-mono opacity-80">
              <span>Sources:</span>
              {askBriefing.citations.map((cit) => (
                <span
                  key={cit}
                  className={`px-1.5 py-0.5 rounded border ${
                    isLight
                      ? 'bg-[var(--surface)] border-[var(--border-subtle)]'
                      : 'bg-slate-950/60 border-slate-800'
                  }`}
                >
                  {cit}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 2. Modern Segmented Tab Bar */}
      <div
        style={{
          padding: '6px 8px',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'var(--bg-surface-subtle)'
        }}
      >
        <div
          className="flex flex-nowrap overflow-x-auto no-scrollbar gap-1 snap-x bg-[var(--bg-surface-elevated)] rounded p-0.5 border border-[var(--border-subtle)] font-sans text-[11.5px]"
          style={{
            WebkitMaskImage: 'linear-gradient(to right, black calc(100% - 18px), transparent 100%)',
            maskImage: 'linear-gradient(to right, black calc(100% - 18px), transparent 100%)'
          }}
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                onClick={() => setActiveTab(tab.id)}
                className={`shrink-0 snap-start px-3 py-1.5 whitespace-nowrap rounded-[2px] text-center transition-all relative font-medium ${
                  isActive
                    ? 'font-semibold shadow-xs'
                    : 'hover:bg-[var(--bg-surface-hover)]'
                }`}
                style={{
                  background: isActive
                    ? isLight
                      ? 'var(--accent-soft)'
                      : 'rgba(14, 165, 233, 0.15)'
                    : 'transparent',
                  color: isActive
                    ? isLight
                      ? 'var(--accent-text)'
                      : '#0284c7'
                    : 'var(--text-secondary)',
                  border: isActive
                    ? isLight
                      ? '1px solid rgba(198, 97, 63, 0.3)'
                      : '1px solid rgba(14, 165, 233, 0.4)'
                    : '1px solid transparent',
                  fontSize: '11.5px'
                }}
              >
                <span>{tab.label}</span>
                {tab.id === 'dossier' && selectedFeature && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 absolute -top-0.5 -right-0.5 shadow-[0_0_6px_#10b981]" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Sleek Search and Filter Bar */}
      <div
        className="flex flex-wrap items-center gap-2"
        style={{
          padding: '10px 18px',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'var(--bg-surface-subtle)'
        }}
      >
        <div className={`flex-1 min-w-[230px] flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-elevated)] border transition-colors shadow-2xs ${
          isLight
            ? 'border-[var(--border-strong)] focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--focus-ring)]'
            : 'border-[var(--border-subtle)] focus-within:border-sky-500'
        }`}>
          <Search size={13} className="text-[var(--text-muted)] shrink-0" />
          <input
            type="text"
            placeholder={activeTab === 'videos' ? "Search 75+ channels, countries, analysts..." : "Search intel reports, assets..."}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full min-w-0 bg-transparent text-xs placeholder:text-[var(--text-muted)] focus:outline-none font-sans"
            style={{ color: 'var(--text-primary)' }}
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="text-slate-500 hover:text-slate-300 p-0.5 cursor-pointer shrink-0"
              title="Clear search"
            >
              <X size={12} />
            </button>
          )}
        </div>

        {activeTab !== 'videos' ? (
          <select
            value={selectedSeverity}
            onChange={(e) => setSelectedSeverity(e.target.value)}
            className={`w-[110px] shrink-0 bg-[var(--bg-surface-elevated)] border rounded-lg px-2 py-1.5 text-[11px] focus:outline-none cursor-pointer ${
              isLight
                ? 'border-[var(--border-strong)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--focus-ring)] font-sans'
                : 'border-[var(--border-subtle)] focus:border-sky-500 font-mono'
            }`}
            style={{ color: 'var(--text-secondary)' }}
          >
            <option value="all">All Levels</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
          </select>
        ) : (
          <select
            value={selectedVideoRegion}
            onChange={(e) => setSelectedVideoRegion(e.target.value)}
            className={`w-[110px] shrink-0 bg-[var(--bg-surface-elevated)] border rounded-lg px-2 py-1.5 text-[11px] focus:outline-none cursor-pointer ${
              isLight
                ? 'border-[var(--border-strong)] focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--focus-ring)] font-sans'
                : 'border-[var(--border-subtle)] focus:border-sky-500 font-mono'
            }`}
            style={{ color: 'var(--text-secondary)' }}
          >
            {VIDEO_REGION_GROUPS.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Row 2: Unified Topics + Facets Filter Layer (Minimizable, Default Minimized) */}
      {activeTab === 'feed' && (
        <div
          className={`shrink-0 border-b border-[var(--border-subtle)] transition-colors ${
            isNicheBarMinimized ? 'bg-[var(--bg-surface)]' : 'bg-[var(--bg-surface-subtle)]'
          }`}
        >
          {isNicheBarMinimized ? (
            <button
              type="button"
              onClick={() => setIsNicheBarMinimized(false)}
              aria-expanded={false}
              aria-label="Expand topics and facets filters"
              title="Maximize topics and facets"
              className={`w-full px-3 py-1 flex items-center justify-between text-left transition-colors cursor-pointer group ${
                isLight ? 'hover:bg-[var(--bg-surface-subtle)]' : 'hover:bg-[var(--bg-surface-elevated)]'
              }`}
            >
              <span
                className={`text-[9.5px] uppercase tracking-wider text-[var(--text-muted)] ${
                  isLight ? 'font-sans font-semibold' : 'font-mono'
                }`}
              >
                Topics • {selectedNiches.length}/{INTEL_NICHES.length} Active
              </span>
              <span
                className={`inline-flex items-center justify-center w-6 h-5 rounded border transition-colors ${
                  isLight
                    ? 'border-transparent group-hover:border-[var(--border-strong)] group-hover:bg-[var(--bg-surface)] text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]'
                    : 'border-transparent group-hover:border-[var(--border-medium)] group-hover:bg-[var(--bg-surface-elevated)] text-[var(--text-muted)] group-hover:text-slate-200'
                }`}
              >
                <Maximize2 size={11} strokeWidth={2.25} />
              </span>
            </button>
          ) : (
            <div>
              <div className="flex items-center justify-between px-3 pt-1.5 pb-0.5">
                <span
                  className={`text-[9.5px] uppercase tracking-wider text-[var(--text-muted)] ${
                    isLight ? 'font-sans font-semibold' : 'font-mono'
                  }`}
                >
                  Topics • {selectedNiches.length}/{INTEL_NICHES.length} Active
                </span>
                <button
                  type="button"
                  onClick={() => setIsNicheBarMinimized(true)}
                  aria-expanded={true}
                  aria-label="Minimize topics and facets filters"
                  title="Minimize topics and facets"
                  className={`inline-flex items-center justify-center w-6 h-5 rounded border transition-colors cursor-pointer ${
                    isLight
                      ? 'border-transparent hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      : 'border-transparent hover:border-[var(--border-medium)] hover:bg-[var(--bg-surface-elevated)] text-[var(--text-muted)] hover:text-slate-200'
                  }`}
                >
                  <Minus size={12} strokeWidth={2.25} />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 px-3 pt-1 pb-2">
                {INTEL_NICHES.map((niche) => {
                  const active = selectedNiches.includes(niche.id);
                  const count = nicheCounts[niche.id] || 0;
                  return (
                    <button
                      key={niche.id}
                      type="button"
                      onClick={() => toggleNiche(niche.id)}
                      aria-pressed={active}
                      title={niche.description}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10.5px] transition-all cursor-pointer border ${
                        active
                          ? isLight
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border-[var(--accent)]/40 font-sans font-semibold shadow-2xs'
                            : 'bg-sky-500/15 text-sky-300 border-sky-400/45 font-mono font-semibold'
                          : isLight
                            ? 'bg-[var(--bg-surface)] text-[var(--text-muted)] border-[var(--border-subtle)] hover:border-[var(--border-strong)] font-sans'
                            : 'bg-[var(--bg-surface)] text-[var(--text-muted)] border-[var(--border-subtle)] hover:text-slate-300 font-mono'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          active
                            ? isLight
                              ? 'bg-[var(--accent)]'
                              : 'bg-sky-400'
                            : 'bg-slate-500/40'
                        }`}
                      />
                      <span>{niche.shortLabel}</span>
                      <span className="opacity-70 text-[9.5px]">({count})</span>
                    </button>
                  );
                })}
              </div>

              <div className="px-3 pt-1.5 pb-2 border-t border-[var(--border-subtle)] space-y-1.5">
                <div className="flex items-center justify-between">
                  <span
                    className={`text-[9.5px] uppercase tracking-wider text-[var(--text-muted)] ${
                      isLight ? 'font-sans font-semibold' : 'font-mono'
                    }`}
                  >
                    Facets
                  </span>
                  <button
                    type="button"
                    onClick={resetNicheFilters}
                    className="text-[10px] font-mono underline text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    Reset
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[9.5px] uppercase tracking-wider text-[var(--text-muted)] font-mono">Signal:</span>
                  {([
                    { id: 'all', label: 'All Signals' },
                    { id: 'confirmed', label: 'Confirmed' },
                    { id: 'possibility', label: 'Emerging' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setConfidenceFilter(opt.id)}
                      className={`px-2 py-0.5 rounded text-[10px] cursor-pointer border transition-colors ${
                        confidenceFilter === opt.id
                          ? isLight
                            ? 'bg-[var(--accent)] text-white border-[var(--accent)] font-sans font-semibold'
                            : 'bg-sky-500/20 text-sky-300 border-sky-400/50 font-mono font-semibold'
                          : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)] font-mono'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[9.5px] uppercase tracking-wider text-[var(--text-muted)] font-mono">Origin:</span>
                  {([
                    { id: 'all', label: 'All' },
                    { id: 'press', label: 'Press' },
                    { id: 'indie', label: 'Blogs' },
                    { id: 'community', label: 'Trends' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setOriginFilter(opt.id)}
                      className={`px-2 py-0.5 rounded text-[10px] cursor-pointer border transition-colors ${
                        originFilter === opt.id
                          ? isLight
                            ? 'bg-[var(--accent)] text-white border-[var(--accent)] font-sans font-semibold'
                            : 'bg-sky-500/20 text-sky-300 border-sky-400/50 font-mono font-semibold'
                          : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)] font-mono'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Row 2: Country/Region Pills for Videos Tab */}
      {activeTab === 'videos' && (
        <div
          className="flex items-center gap-1 px-3 py-1.5 overflow-x-auto select-none shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] scrollbar-none"
          style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
        >
          {VIDEO_REGION_GROUPS.map((reg) => {
            const isActive = selectedVideoRegion === reg.id || (reg.id === 'ALL' && (selectedVideoRegion === 'all' || selectedVideoRegion === 'ALL'));
            const isSpecial = reg.id === 'ANALYSTS';
            return (
              <button
                key={reg.id}
                type="button"
                onClick={() => setSelectedVideoRegion(reg.id)}
                className={`px-2 py-0.5 rounded-[4px] text-[10px] whitespace-nowrap transition-all cursor-pointer font-semibold ${
                  isActive
                    ? isSpecial
                      ? 'bg-amber-500/20 text-amber-500 border border-amber-500/40 shadow-[0_0_8px_rgba(245,158,11,0.25)]'
                      : isLight
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent)]/30 shadow-none'
                      : 'bg-sky-500/20 text-sky-400 border border-sky-500/40 shadow-[0_0_8px_rgba(56,189,248,0.25)]'
                    : isLight
                    ? 'bg-transparent text-[var(--text-tertiary)] border border-transparent hover:text-[var(--text-primary)] hover:bg-[var(--bg-sunken)]'
                    : 'bg-white/[0.03] text-[var(--text-muted)] border border-transparent hover:text-[var(--text-secondary)] hover:bg-white/[0.06]'
                } ${isLight ? 'font-sans' : 'font-mono'}`}
                style={{ height: '22px' }}
              >
                {reg.label}
              </button>
            );
          })}
        </div>
      )}

      {/* VIDEOS BROADCAST HEADER & UNIFIED PLACEHOLDER – sits outside tab panels so stream survives tab switches when expanded */}
      {activeTab === 'videos' && (
        <div
          className="shrink-0 border-b border-[var(--border-subtle)]"
          style={{
            background: 'var(--bg-surface-elevated)',
            padding: '8px 14px'
          }}
        >
          {/* Compact Stream Navigation Strip */}
          <div
            className={`text-xs font-mono rounded-[4px] ${
              isLight
                ? 'bg-[#F1F5F9] border border-[#CBD5E1] text-[#0F172A]'
                : 'bg-black/40 border border-white/[0.08]'
            }`}
            style={{
              padding: '6px 10px',
              minHeight: '32px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              boxSizing: 'border-box'
            }}
          >
            <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
              <span
                className={`px-1.5 py-0.5 rounded-[2px] text-[9.5px] font-bold shrink-0 ${
                  activeVideo.isSpecialAnalyst
                    ? (isLight ? 'bg-amber-100 text-amber-800 border border-amber-300' : 'bg-amber-500/20 text-amber-400 border border-amber-500/35')
                    : activeVideo.isLive
                    ? (isLight ? 'bg-rose-100 text-rose-700 border border-rose-300 animate-pulse' : 'bg-rose-500/20 text-rose-400 border border-rose-500/35 animate-pulse')
                    : (isLight ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent)]/30' : 'bg-sky-500/20 text-sky-400 border border-sky-500/35')
                }`}
              >
                {activeVideo.category}
              </span>
              <span className="font-semibold text-[11px] truncate text-[var(--text-primary)]">
                {activeVideo.channel}
              </span>
              <span className={`text-[10px] font-bold shrink-0 ${isLight ? 'text-[var(--accent-text)]' : 'text-sky-400/80'}`}>
                [{activeVideo.countryCode}]
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => (isPlayerMinimized ? handleExpandPlayer() : handleMinimizePlayer())}
                aria-label={isPlayerMinimized ? 'Expand live player' : 'Minimize live player'}
                title={isPlayerMinimized ? 'Expand Player & Start Broadcast' : 'Minimize Player & Stop Audio/Video'}
                className={`inline-flex items-center justify-center w-6 h-5 rounded border transition-colors cursor-pointer select-none ${
                  isLight
                    ? 'border-transparent hover:border-[var(--border-strong)] hover:bg-white text-[var(--accent-text)] hover:text-[var(--accent-hover)]'
                    : 'border-transparent hover:border-white/15 hover:bg-white/10 text-[var(--text-muted)] hover:text-sky-400'
                }`}
              >
                {isPlayerMinimized ? (
                  <Plus size={12} strokeWidth={2.25} />
                ) : (
                  <Minus size={12} strokeWidth={2.25} />
                )}
              </button>

              <a
                href={activeVideo.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Open ${activeVideo.channel} on YouTube`}
                className={`inline-flex items-center justify-center w-6 h-5 rounded transition-colors group ${
                  isLight
                    ? 'text-[var(--accent-text)] hover:text-[var(--accent-hover)] hover:bg-white'
                    : 'text-sky-400 hover:text-sky-300 hover:bg-white/10'
                }`}
                title="Open on YouTube"
              >
                <ExternalLink size={12} className="group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
              </a>
            </div>
          </div>
        </div>
      )}

      {/* PERSISTENT PLAYER HOST – single unified placeholder directly above channels (CSS-only hide when switching tabs while expanded) */}
      <div
        className={
          activeTab === 'videos' && !isPlayerMinimized
            ? 'px-3.5 py-2 shrink-0 bg-[var(--bg-surface-elevated)] border-b border-[var(--border-subtle)]'
            : 'fixed -top-[9999px] -left-[9999px] w-[1px] h-[1px] opacity-0 pointer-events-none'
        }
      >
        <PersistentPlayerHost
          isVisible={activeTab === 'videos' && !isPlayerMinimized}
          isLight={isLight}
        />
      </div>

      {/* 4. Tab Panels */}
      <div className="flex-1 overflow-y-auto feed-scrollbar">
        {/* 1. Feed Tab */}
        {activeTab === 'feed' && (
          <div className={isLight ? "cq-bento-grid p-3 bg-[var(--bg-panel)]" : "cq-bento-grid"}>
            {filteredNews.length === 0 ? (
              <div className="text-center py-16 px-4 text-xs text-[var(--text-muted)] font-mono">
                {!searchQuery && selectedSeverity === 'all' && timeRange
                  ? `No dispatches recorded in the last ${timeRange.toUpperCase()} window. Try switching to 6H, 24H, or 7D.`
                  : 'No intelligence reports match query.'}
              </div>
            ) : (
              filteredNews.map((item) => (
                <div
                  key={item.id}
                  draggable="true"
                  onDragStart={(e) =>
                    handleDragStartItem(e, {
                      id: item.id,
                      type: 'news',
                      title: item.title,
                      summary: item.summary,
                      source: item.source,
                      timestamp: item.timeAgo,
                      severity: item.severity,
                      coordinates: item.coordinates
                    })
                  }
                  onDoubleClick={() => {
                    if (onOpenInWorkspace) {
                      onOpenInWorkspace({
                        id: item.id,
                        type: 'news',
                        title: item.title,
                        summary: item.summary,
                        source: item.source,
                        timestamp: item.timeAgo,
                        severity: item.severity,
                        coordinates: item.coordinates
                      });
                    }
                  }}
                  onClick={() => {
                    if (item.coordinates) {
                      const mappedLayer: LayerKey =
                        item.category === 'natural' ? 'natural' :
                        item.category === 'economic' ? 'economic' : 'hotspots';
                      onSelectFeature({
                        id: item.id,
                        layer: mappedLayer,
                        name: item.title,
                        coordinates: item.coordinates,
                        category: item.category,
                        severity: item.severity,
                        description: item.summary,
                        source: item.source,
                        link: (item as any).link || (item as any).sourceUrl
                      });
                    }
                  }}
                  className="palantir-feed-card cursor-pointer group relative"
                  style={{
                    padding: isLight ? '16px' : '16px 22px',
                    boxSizing: 'border-box',
                    borderBottom: isLight ? undefined : '1px solid var(--border-subtle)',
                    background: isLight ? 'var(--surface)' : 'var(--bg-surface-elevated)'
                  }}
                >
                  <div className="flex items-center justify-between gap-2 mb-[6px]">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="opacity-0 group-hover:opacity-100 transition-opacity text-slate-500 cursor-grab shrink-0" title="Drag into Intel Workspace Drawer">
                        <GripVertical size={13} />
                      </span>
                      <span
                        className={`px-2 py-0.5 font-bold uppercase tracking-[0.05em] ${
                          isLight
                            ? 'text-[11px] font-sans rounded-[6px] font-semibold'
                            : 'text-[10px] font-mono rounded-[2px]'
                        }`}
                        style={{
                          background:
                            item.severity === 'critical'
                              ? 'var(--badge-bg-critical)'
                              : item.severity === 'high'
                              ? 'var(--badge-bg-high)'
                              : 'var(--badge-bg-info)',
                          color:
                            item.severity === 'critical'
                              ? 'var(--badge-text-critical)'
                              : item.severity === 'high'
                              ? 'var(--badge-text-high)'
                              : 'var(--badge-text-info)',
                          border:
                            item.severity === 'critical'
                              ? '1px solid var(--badge-border-critical)'
                              : item.severity === 'high'
                              ? '1px solid var(--badge-border-high)'
                              : '1px solid var(--badge-border-info)',
                          textShadow:
                            isLight
                              ? 'none'
                              : item.severity === 'critical'
                              ? '0 0 6px rgba(244, 63, 94, 0.35)'
                              : item.severity === 'high'
                              ? '0 0 6px rgba(245, 158, 11, 0.35)'
                              : 'none'
                        }}
                      >
                        {formatHumanLabel(item.category)} • {item.severity}
                      </span>

                      {(() => {
                        const tier = classifySourceTier(item.source);
                        const tierBg =
                          tier === 'OFFICIAL MOD'
                            ? 'rgba(245, 158, 11, 0.15)'
                            : tier === 'OSINT SENSOR'
                            ? 'rgba(16, 185, 129, 0.15)'
                            : tier === 'STATE MEDIA - FLAGGED'
                            ? 'rgba(239, 68, 68, 0.15)'
                            : 'rgba(56, 189, 248, 0.12)';
                        const tierColor =
                          tier === 'OFFICIAL MOD'
                            ? '#f59e0b'
                            : tier === 'OSINT SENSOR'
                            ? '#10b981'
                            : tier === 'STATE MEDIA - FLAGGED'
                            ? '#ef4444'
                            : '#38bdf8';
                        const tierBorder =
                          tier === 'OFFICIAL MOD'
                            ? 'rgba(245, 158, 11, 0.35)'
                            : tier === 'OSINT SENSOR'
                            ? 'rgba(16, 185, 129, 0.35)'
                            : tier === 'STATE MEDIA - FLAGGED'
                            ? 'rgba(239, 68, 68, 0.35)'
                            : 'rgba(56, 189, 248, 0.3)';

                        return (
                          <span
                            className={`px-1.5 py-0.5 uppercase tracking-wider ${
                              isLight
                                ? 'text-[10px] font-sans rounded-[6px] font-semibold'
                                : 'text-[9.5px] font-mono rounded-[2px] font-bold'
                            }`}
                            style={{
                              background: tierBg,
                              color: tierColor,
                              border: `1px solid ${tierBorder}`
                            }}
                          >
                            [{tier}]
                          </span>
                        );
                      })()}

                      {item.confidence === 'POSSIBILITY' && (
                        <span
                          className={`px-1.5 py-0.5 uppercase tracking-wider ${
                            isLight
                              ? 'text-[10px] font-sans rounded-[6px] font-semibold'
                              : 'text-[9.5px] font-mono rounded-[2px] font-bold'
                          }`}
                          style={{
                            background: isLight ? 'var(--sev-high-bg)' : 'rgba(245, 158, 11, 0.14)',
                            color: isLight ? 'var(--sev-high)' : '#fbbf24',
                            border: `1px solid ${isLight ? 'var(--badge-border-high)' : 'rgba(245, 158, 11, 0.38)'}`
                          }}
                          title="Cross-source emerging trend signal not yet verified by Tier-1 wire press"
                        >
                          [EMERGING POSSIBILITY]
                        </span>
                      )}

                      {typeof item.trendVelocity === 'number' && item.trendVelocity >= 1.5 && (
                        <span
                          className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 ${
                            isLight
                              ? 'rounded-[6px] bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent)]/30 font-sans text-[10px] font-semibold'
                              : 'rounded-[2px] bg-indigo-500/15 text-indigo-300 border border-indigo-400/35 font-mono text-[9px] font-bold'
                          }`}
                          title="Multi-platform signal velocity multiplier"
                        >
                          <Flame size={9} />
                          <span>{item.trendVelocity.toFixed(1)}×</span>
                        </span>
                      )}

                      {item.countryCode && (
                        <span className={`px-1.5 py-0.5 ${isLight ? 'rounded-[6px] bg-[var(--bg-sunken)] text-[var(--text-secondary)] border border-[var(--border-subtle)] font-sans text-[10px]' : 'rounded-[2px] bg-slate-800 text-slate-300 border border-slate-700/60 font-mono text-[9px]'} font-semibold`}>
                          {item.countryCode}
                        </span>
                      )}
                    </div>
                    <span className="text-[10.5px] font-mono text-[var(--text-muted)] shrink-0">{item.timeAgo}</span>
                  </div>

                  <h3
                    className={
                      isLight
                        ? "text-[14px] font-serif font-semibold group-hover:text-[var(--accent-text)] leading-[1.25] mb-[6px] tracking-tight"
                        : "text-[13.5px] font-semibold group-hover:text-sky-500 leading-[1.35] mb-[6px] font-sans"
                    }
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {item.title}
                  </h3>

                  <p
                    className="text-[12px] line-clamp-2 leading-[1.5] font-sans mb-[8px]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {item.summary}
                  </p>

                  <div
                    className="mt-2.5 pt-2 text-[11px] font-mono"
                    style={{
                      borderTop: '1px solid var(--border-subtle)',
                      color: 'var(--text-muted)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      whiteSpace: 'nowrap',
                      gap: '8px'
                    }}
                  >
                    <div className="flex items-center gap-1.5 min-w-0 max-w-[50%] overflow-hidden">
                      {/* Outlet Logo + Brand Short Name + External Icon (Standard Box <= 50% Row Width) */}
                      {(() => {
                        const rawUrl = (item as any).link || (item as any).sourceUrl;
                        const isBadUrl = !rawUrl
                          || rawUrl.includes('news.google.com')
                          || rawUrl.includes('/search?q=')
                          || rawUrl.includes('/search?hl=')
                          || new URL(rawUrl, 'https://x').pathname === '/'
                          || new URL(rawUrl, 'https://x').pathname === '';
                        const publisherName = (item as any).sourceName || (item as any).source_name
                          || (() => { try { return rawUrl ? new URL(rawUrl).hostname.replace(/^www\./, '') : item.source; } catch { return item.source; } })();
                        const brand = resolveOutletBrand(publisherName, rawUrl);

                        if (isBadUrl) {
                          return (
                            <span
                              className={`inline-flex items-center gap-1.5 px-2 py-1 max-w-full overflow-hidden text-[10.5px] font-medium ${
                                isLight
                                  ? 'rounded-lg bg-transparent text-[var(--text-secondary)] border border-[var(--border-subtle)] font-sans'
                                  : 'rounded-[2px] bg-transparent text-sky-400 border border-[var(--border-subtle)] font-mono'
                              }`}
                              title={`Source: ${publisherName}`}
                            >
                              <OutletLogo source={publisherName} size={14} />
                              <span className="truncate min-w-0">{brand.label}</span>
                            </span>
                          );
                        }

                        return (
                          <a
                            href={rawUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            aria-label={`Open article on ${publisherName}`}
                            className={`inline-flex items-center gap-1.5 px-2 py-1 transition-colors max-w-full overflow-hidden text-[10.5px] font-medium ${
                              isLight
                                ? 'rounded-lg bg-transparent hover:bg-[var(--bg-sunken)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] font-sans'
                                : 'rounded-[2px] bg-transparent hover:bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-[var(--border-subtle)] hover:border-sky-500/40 font-mono'
                            }`}
                            title={`Source: ${publisherName}`}
                          >
                            <OutletLogo source={publisherName} url={rawUrl} size={14} />
                            <span className="truncate min-w-0">{brand.label}</span>
                            <ExternalLink size={10} className="shrink-0" />
                          </a>
                        );
                      })()}
                    </div>

                    <span className={`flex items-center gap-0.5 group-hover:translate-x-0.5 transition-transform font-bold text-[10.5px] shrink-0 ${
                      isLight ? 'text-[var(--accent-text)]' : 'text-sky-600 dark:text-sky-400'
                    }`}>
                      Dossier <ChevronRight size={11} />
                    </span>
                  </div>
                </div>
              ))
            )}

            {hasMoreFeed && onLoadMoreFeed && (
              <div className="pt-2 pb-4 flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  onClick={onLoadMoreFeed}
                  disabled={isLoadingMoreFeed}
                  className={`px-4 py-2 rounded text-xs font-mono font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                    isLight
                      ? 'bg-[var(--surface)] border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--bg-sunken)]'
                      : 'bg-slate-900 border-slate-700 text-sky-400 hover:border-sky-500/60 hover:bg-slate-800'
                  }`}
                >
                  {isLoadingMoreFeed ? 'LOADING OLDER DISPATCHES...' : 'LOAD OLDER DISPATCHES'}
                </button>
                {typeof totalInRange === 'number' && (
                  <span className="text-[10px] font-mono text-[var(--text-muted)]">
                    Showing {filteredNews.length} of {totalInRange} in {timeRange}
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* 2. Tactical Video & Analyst Broadcast Terminal (Channels directory directly below placeholder/bar) */}
        {activeTab === 'videos' && (
          <div className="flex flex-col min-h-full">
            {/* Compact Scrollable Channel & Briefing Directory */}
            <div className={`${isLight ? 'divide-y divide-slate-200' : 'divide-y divide-white/[0.06]'} flex-1`}>
              {filteredVideos.length === 0 ? (
                <div className="text-center py-12 px-4 text-xs font-mono text-[var(--text-muted)]">
                  No video dispatches or channels found matching criteria.
                </div>
              ) : selectedVideoRegion !== 'ALL' && selectedVideoRegion !== 'all' ? (
                // Direct list when filtered by specific region
                filteredVideos.map((item) => renderVideoRow(item))
              ) : (
                // Grouped by Clean Collapsible Region Headers when viewing ALL
                VIDEO_REGION_GROUPS.filter((g) => g.id !== 'ALL').map((group) => {
                  const groupItems = filteredVideos.filter((v) => v.regionGroup === group.id);
                  if (groupItems.length === 0) return null;
                  const isCollapsed = !!collapsedVideoSections[group.id];

                  return (
                    <div key={group.id} className={isLight ? 'border-b border-slate-200' : 'border-b border-white/[0.06]'}>
                      <div
                        onClick={() => toggleVideoSection(group.id)}
                        className={`sticky top-0 z-10 px-3 py-1.5 flex items-center justify-between cursor-pointer select-none text-[10.5px] font-mono font-bold tracking-wider transition-colors ${
                          isLight ? 'hover:bg-slate-200/50' : 'hover:bg-slate-900/60'
                        }`}
                        style={{
                          background: isLight
                            ? (group.id === 'ANALYSTS' ? '#FEF3C7' : '#F1F5F9')
                            : 'rgba(8, 12, 20, 0.95)',
                          borderTop: isLight
                            ? (group.id === 'ANALYSTS' ? '1px solid #FDE68A' : '1px solid #E2E8F0')
                            : undefined,
                          borderBottom: isLight
                            ? (group.id === 'ANALYSTS' ? '1px solid #FDE68A' : '1px solid #CBD5E1')
                            : '1px solid rgba(255, 255, 255, 0.08)',
                          color: isLight
                            ? (group.id === 'ANALYSTS' ? '#92400E' : '#1E293B')
                            : group.color
                        }}
                      >
                        <div className="flex items-center gap-1.5">
                          <ChevronRight
                            size={12}
                            className={`transition-transform duration-200 ${
                              isLight ? 'text-slate-600' : 'text-slate-400'
                            } ${!isCollapsed ? 'rotate-90' : ''}`}
                          />
                          <span>{group.title}</span>
                          <span className={`text-[10px] font-normal ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                            ({groupItems.length})
                          </span>
                        </div>
                        <span
                          className={`inline-flex items-center justify-center w-5 h-5 rounded ${
                            isLight ? 'text-slate-500' : 'text-slate-400'
                          }`}
                          aria-label={isCollapsed ? 'Expand section' : 'Collapse section'}
                        >
                          {isCollapsed ? <Plus size={12} strokeWidth={2.25} /> : <Minus size={12} strokeWidth={2.25} />}
                        </span>
                      </div>

                      {!isCollapsed && (
                        <div className={isLight ? 'divide-y divide-slate-200/70' : 'divide-y divide-white/[0.04]'}>
                          {groupItems.map((item) => renderVideoRow(item))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* 3. Hotspots Tab (Actionable Flashpoint Matrix) */}
        {activeTab === 'hotspots' && (
          <div className="cq-bento-grid space-y-0">
            {filteredHotspots.length === 0 ? (
              <div className="text-center py-16 text-xs text-[var(--text-muted)] font-mono">
                No active hotspots match query.
              </div>
            ) : (
              filteredHotspots.map((hs) => {
                const score = hs.escalationScore > 5 ? hs.escalationScore : hs.escalationScore * 20;
                const scoreColor =
                  score >= 85 ? '#ef4444' : score >= 70 ? '#f97316' : score >= 50 ? '#eab308' : '#10b981';
                const scoreBg =
                  score >= 85
                    ? 'rgba(239, 68, 68, 0.15)'
                    : score >= 70
                    ? 'rgba(249, 115, 22, 0.15)'
                    : score >= 50
                    ? 'rgba(234, 179, 8, 0.15)'
                    : 'rgba(16, 185, 129, 0.15)';
                const deltaColor = hs.escalationDelta?.startsWith('▲')
                  ? '#f43f5e'
                  : hs.escalationDelta?.startsWith('▼')
                  ? '#10b981'
                  : 'var(--text-muted)';

                return (
                  <div
                    key={hs.id}
                    draggable="true"
                    onDragStart={(e) =>
                      handleDragStartItem(e, {
                        id: hs.id,
                        type: 'hotspot',
                        title: hs.name,
                        description: hs.description,
                        summary: hs.whyItMatters,
                        coordinates: hs.coordinates,
                        severity: score >= 75 ? 'critical' : 'high'
                      })
                    }
                    onDoubleClick={() => {
                      if (onOpenInWorkspace) {
                        onOpenInWorkspace({
                          id: hs.id,
                          type: 'hotspot',
                          title: hs.name,
                          description: hs.description,
                          summary: hs.whyItMatters,
                          coordinates: hs.coordinates,
                          severity: score >= 75 ? 'critical' : 'high'
                        });
                      }
                    }}
                    onClick={() => onSelectFeature(hs)}
                    className={`palantir-feed-card cursor-pointer group ${isLight ? 'rounded-[12px] p-4 mb-3 border border-[var(--border-subtle)] bg-[var(--surface)] shadow-sm hover:shadow-md transition-all' : ''}`}
                    style={isLight ? undefined : {
                      padding: '16px 20px',
                      boxSizing: 'border-box',
                      borderBottom: '1px solid var(--border-subtle)',
                      background: 'var(--bg-surface-elevated)'
                    }}
                  >
                    {/* Header Row 1: Icon + Full Name */}
                    <div className="flex items-start gap-1.5 mb-1.5 min-w-0">
                      <span
                        className="opacity-0 group-hover:opacity-100 transition-opacity text-slate-500 cursor-grab shrink-0 -ml-1 mt-0.5"
                        title="Drag to Workspace Drawer"
                      >
                        <GripVertical size={13} />
                      </span>
                      <Flame size={14} className="text-orange-500 shrink-0 animate-pulse mt-0.5" />
                      <span
                        className={`flex-1 min-w-0 text-base font-semibold leading-tight break-words group-hover:text-orange-400 ${isLight ? 'font-serif' : 'font-sans'}`}
                        style={{ color: 'var(--text-primary)' }}
                        title={hs.name}
                      >
                        {hs.name}
                      </span>
                    </div>

                    {/* Header Row 2: Badges on own row */}
                    <div className="pl-5 flex flex-wrap items-center gap-1.5 mb-2">
                      {hs.countryCode && (
                        <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded-[2px] font-bold shrink-0 ${isLight ? 'bg-stone-200 text-stone-700 border border-stone-300' : 'bg-slate-800 text-slate-300 border border-slate-700/60'}`}>
                          {hs.countryCode}
                        </span>
                      )}
                      {hs.escalationDelta && (
                        <span
                          className="text-[10px] font-mono font-bold"
                          style={{ color: deltaColor }}
                          title="24h Escalation Delta"
                        >
                          {hs.escalationDelta}
                        </span>
                      )}
                      <span
                        className="inline-flex max-w-full items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-[2px] font-bold uppercase tracking-wide whitespace-normal break-words"
                        style={{
                          background: scoreBg,
                          color: scoreColor,
                          border: `1px solid ${scoreColor}40`,
                          textShadow: score >= 75 ? `0 0 6px ${scoreColor}40` : 'none'
                        }}
                      >
                        {score >= 85 ? 'CRITICAL' : score >= 70 ? 'ACUTE' : 'WATCH'} {score}/100
                      </span>
                    </div>

                    {/* Segmented Escalation Index Bar */}
                    <div className="mb-2.5">
                      <div className={`w-full h-1.5 rounded-full overflow-hidden relative ${isLight ? 'bg-stone-200 border border-stone-300' : 'bg-slate-800/80 border border-slate-700/40'}`}>
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${Math.min(100, Math.max(5, score))}%`,
                            background: `linear-gradient(90deg, #10b981 0%, #eab308 45%, ${scoreColor} 100%)`,
                            boxShadow: `0 0 8px ${scoreColor}60`
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between mt-1 text-[9px] font-mono text-[var(--text-muted)]">
                        <span>ESCALATION INDEX: {score}/100</span>
                        <span className="uppercase tracking-wider font-semibold" style={{ color: scoreColor }}>
                          TREND: {hs.escalationTrend}
                        </span>
                      </div>
                    </div>

                    {/* Structured Telemetry Grid */}
                    {hs.telemetry && (
                      <div className="grid grid-cols-2 gap-1.5 mb-2.5">
                        {hs.telemetry.airActivity && (
                          <div className="text-[9.5px] font-mono px-2 py-1 rounded-[2px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] break-words min-w-0 line-clamp-2 text-[var(--text-secondary)]">
                            <span className={`${isLight ? 'text-[var(--accent-text)]' : 'text-sky-500'} font-bold`}>AIR:</span> {hs.telemetry.airActivity}
                          </div>
                        )}
                        {hs.telemetry.navalDensity && (
                          <div className="text-[9.5px] font-mono px-2 py-1 rounded-[2px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] break-words min-w-0 line-clamp-2 text-[var(--text-secondary)]">
                            <span className={`${isLight ? 'text-indigo-600' : 'text-indigo-400'} font-bold`}>NAVAL:</span> {hs.telemetry.navalDensity}
                          </div>
                        )}
                        {hs.telemetry.gnssJamming && (
                          <div className="text-[9.5px] font-mono px-2 py-1 rounded-[2px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] break-words min-w-0 line-clamp-2 text-[var(--text-secondary)]">
                            <span className={`${isLight ? 'text-amber-600' : 'text-amber-500'} font-bold`}>EW/GNSS:</span> {hs.telemetry.gnssJamming}
                          </div>
                        )}
                        {hs.telemetry.adizIncursions && (
                          <div className="text-[9.5px] font-mono px-2 py-1 rounded-[2px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] break-words min-w-0 line-clamp-2 text-[var(--text-secondary)]">
                            <span className={`${isLight ? 'text-rose-600' : 'text-rose-500'} font-bold`}>ADIZ:</span> {hs.telemetry.adizIncursions}
                          </div>
                        )}
                      </div>
                    )}

                    <p
                      className="text-[12px] leading-[1.5] font-sans mb-2"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {hs.description}
                    </p>

                    <div
                      className={`p-2.5 border text-[11px] mb-2.5 ${isLight ? 'rounded-[8px]' : 'rounded-[2px]'}`}
                      style={{
                        background: isLight ? 'var(--bg-sunken)' : 'var(--bg-surface)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-muted)'
                      }}
                    >
                      <span className="text-orange-500 font-mono font-semibold">Strategic Impact:</span>{' '}
                      <span style={{ color: 'var(--text-secondary)' }}>{hs.whyItMatters}</span>
                    </div>

                    {/* Bottom Quick Action Strip */}
                    <div
                      className="pt-2 text-[11px] font-mono flex flex-wrap items-center justify-between gap-2"
                      style={{
                        borderTop: '1px solid var(--border-subtle)',
                        color: 'var(--text-muted)'
                      }}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onCenterMap(hs.coordinates);
                            onSelectFeature(hs);
                          }}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono font-semibold transition-colors ${
                            isLight
                              ? 'rounded-[6px] bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-300'
                              : 'rounded-[2px] bg-orange-500/10 hover:bg-orange-500/20 text-orange-400 border border-orange-500/30'
                          }`}
                          title="Fly to Sector on Map"
                        >
                          <Target size={10} />
                          <span>Fly to Sector</span>
                        </button>

                        {onOpenInWorkspace && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenInWorkspace({
                                id: hs.id,
                                type: 'hotspot',
                                title: hs.name,
                                description: hs.description,
                                summary: hs.whyItMatters,
                                coordinates: hs.coordinates,
                                severity: score >= 75 ? 'critical' : 'high'
                              });
                            }}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono font-semibold transition-colors ${
                              isLight
                                ? 'rounded-[6px] bg-[var(--accent-soft)] hover:bg-[var(--accent-soft-hover)] text-[var(--accent-text)] border border-[var(--accent)]/30'
                                : 'rounded-[2px] bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 border border-sky-500/30'
                            }`}
                            title="Open Brief in Rightmost Workspace Drawer"
                          >
                            <PlusSquare size={10} />
                            <span>+ Workspace</span>
                          </button>
                        )}
                      </div>

                      <span className="text-[10px] font-mono text-[var(--text-muted)]">
                        {hs.coordinates[1].toFixed(2)}°N, {hs.coordinates[0].toFixed(2)}°E
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* 4. Conflicts / Wars Tab */}
        {activeTab === 'conflicts' && (
          <div className="cq-bento-grid space-y-0">
            {filteredConflicts.length === 0 ? (
              <div className="text-center py-16 text-xs text-[var(--text-muted)] font-mono">
                No active theaters match query.
              </div>
            ) : (
              filteredConflicts.map((c) => (
                <div
                  key={c.id}
                  draggable="true"
                  onDragStart={(e) =>
                    handleDragStartItem(e, {
                      id: c.id,
                      type: 'conflict',
                      title: c.name,
                      description: c.description,
                      parties: c.parties,
                      coordinates: c.center,
                      severity: c.intensity
                    })
                  }
                  onDoubleClick={() => {
                    if (onOpenInWorkspace) {
                      onOpenInWorkspace({
                        id: c.id,
                        type: 'conflict',
                        title: c.name,
                        description: c.description,
                        parties: c.parties,
                        coordinates: c.center,
                        severity: c.intensity
                      });
                    }
                  }}
                  onClick={() => onSelectFeature(c)}
                  className={`palantir-feed-card cursor-pointer group ${isLight ? 'rounded-[12px] p-4 mb-3 border border-[var(--border-subtle)] bg-[var(--surface)] shadow-sm hover:shadow-md transition-all' : ''}`}
                  style={isLight ? undefined : {
                    padding: '16px 20px',
                    boxSizing: 'border-box',
                    borderBottom: '1px solid var(--border-subtle)',
                    background: 'var(--bg-surface-elevated)'
                  }}
                >
                  <div className="flex items-start gap-1.5 mb-1.5 min-w-0">
                    <span
                      className="opacity-0 group-hover:opacity-100 transition-opacity text-slate-500 cursor-grab shrink-0 -ml-1 mt-0.5"
                      title="Drag to Workspace Drawer"
                    >
                      <GripVertical size={13} />
                    </span>
                    <span
                      className={`flex-1 min-w-0 text-base font-semibold leading-tight break-words group-hover:text-rose-400 ${isLight ? 'font-serif' : 'font-sans'}`}
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {c.name}
                    </span>
                  </div>
                  <div className="pl-5 flex flex-wrap items-center gap-1.5 mb-2">
                    <span
                      className="inline-flex max-w-full items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-[2px] uppercase font-bold tracking-wide whitespace-normal break-words"
                      style={{
                        background: 'var(--badge-bg-critical)',
                        color: 'var(--badge-text-critical)',
                        border: '1px solid var(--badge-border-critical)',
                        textShadow: '0 0 6px rgba(244, 63, 94, 0.35)'
                      }}
                    >
                      {c.intensity}
                    </span>
                  </div>

                  <div className="text-[10.5px] font-mono mb-2" style={{ color: 'var(--text-muted)' }}>
                    Belligerents: <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{c.parties.join(' vs ')}</span>
                  </div>

                  <p
                    className="text-[12px] leading-[1.5] mb-2.5 font-sans"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {c.description}
                  </p>

                  {c.casualties && (
                    <div
                      className={`text-[10px] font-mono px-2.5 py-1.5 border mb-2.5 ${isLight ? 'rounded-[6px]' : 'rounded-[2px]'}`}
                      style={{
                        background: 'rgba(245, 158, 11, 0.08)',
                        borderColor: 'rgba(245, 158, 11, 0.3)',
                        color: '#d97706'
                      }}
                    >
                      <span className="font-bold">{formatHumanLabel('Casualty Est')}:</span> {c.casualties}
                    </div>
                  )}

                  {/* Quick Action Strip */}
                  <div
                    className="pt-2 text-[11px] font-mono flex flex-wrap items-center justify-between gap-2"
                    style={{
                      borderTop: '1px solid var(--border-subtle)',
                      color: 'var(--text-muted)'
                    }}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onCenterMap(c.center);
                          onSelectFeature(c);
                        }}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono font-semibold transition-colors ${
                          isLight
                            ? 'rounded-[6px] bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-300'
                            : 'rounded-[2px] bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30'
                        }`}
                        title="Fly to Theater Center"
                      >
                        <Target size={10} />
                        <span>Fly to Front</span>
                      </button>

                      {onOpenInWorkspace && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenInWorkspace({
                              id: c.id,
                              type: 'conflict',
                              title: c.name,
                              description: c.description,
                              parties: c.parties,
                              coordinates: c.center,
                              severity: c.intensity
                            });
                          }}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono font-semibold transition-colors ${
                            isLight
                              ? 'rounded-[6px] bg-[var(--accent-soft)] hover:bg-[var(--accent-soft-hover)] text-[var(--accent-text)] border border-[var(--accent)]/30'
                              : 'rounded-[2px] bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 border border-sky-500/30'
                          }`}
                          title="Mount into Workspace Drawer Canvas"
                        >
                          <PlusSquare size={10} />
                          <span>+ Workspace</span>
                        </button>
                      )}
                    </div>

                    <span className="text-[10px] font-mono text-[var(--text-muted)]">
                      {c.center[1].toFixed(2)}°N, {c.center[0].toFixed(2)}°E
                    </span>
                  </div>
                </div>
              ))
            )}

            {hasMoreFeed && onLoadMoreFeed && (
              <div className="pt-2 pb-4 flex flex-col items-center gap-1.5">
                <button
                  type="button"
                  onClick={onLoadMoreFeed}
                  disabled={isLoadingMoreFeed}
                  className={`px-4 py-2 rounded text-xs font-mono font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                    isLight
                      ? 'bg-[var(--surface)] border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--bg-sunken)]'
                      : 'bg-slate-900 border-slate-700 text-sky-400 hover:border-sky-500/60 hover:bg-slate-800'
                  }`}
                >
                  {isLoadingMoreFeed ? 'LOADING OLDER DISPATCHES...' : 'LOAD OLDER DISPATCHES'}
                </button>
                {typeof totalInRange === 'number' && (
                  <span className="text-[10px] font-mono text-[var(--text-muted)]">
                    Showing {filteredNews.length} of {totalInRange} in {timeRange}
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* 5. Assets Tab (Global Order of Battle & Strategic Asset Tracker) */}
        {activeTab === 'infra' && (
          <div className="flex flex-col min-h-full">
            {/* Category Filter Pills Strip */}
            <div
              className="sticky top-0 z-10 p-2 border-b flex flex-nowrap items-center gap-1 overflow-x-auto no-scrollbar snap-x"
              style={{
                background: 'var(--bg-surface-subtle)',
                borderColor: 'var(--border-subtle)',
                WebkitMaskImage: 'linear-gradient(to right, black calc(100% - 18px), transparent 100%)',
                maskImage: 'linear-gradient(to right, black calc(100% - 18px), transparent 100%)'
              }}
            >
              {[
                { id: 'ALL', label: 'ALL' },
                { id: 'NAVAL CSGs', label: '⚓ NAVAL CSGs' },
                { id: 'AIRBASES & BOMBER WINGS', label: '✈ AIRBASES' },
                { id: 'NUCLEAR & MISSILE SITES', label: '☢ NUCLEAR' },
                { id: 'SPACE & RADAR ARRAYS', label: '🛰 SPACE RADAR' }
              ].map((cat) => {
                const isActive = selectedAssetCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    onClick={() => setSelectedAssetCategory(cat.id)}
                    className="px-2 py-1 rounded-[3px] text-[10px] font-mono font-semibold transition-all shrink-0 snap-start whitespace-nowrap cursor-pointer"
                    style={{
                      background: isActive ? (isLight ? 'var(--accent-soft)' : 'rgba(14, 165, 233, 0.2)') : (isLight ? 'var(--surface)' : 'var(--bg-surface)'),
                      color: isActive ? (isLight ? 'var(--accent-text)' : '#38bdf8') : 'var(--text-secondary)',
                      border: isActive ? (isLight ? '1px solid rgba(198, 97, 63, 0.3)' : '1px solid rgba(56, 189, 248, 0.5)') : '1px solid var(--border-subtle)'
                    }}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>

            <div className="cq-bento-grid space-y-0 flex-1">
              {filteredInfra.length === 0 ? (
                <div className="text-center py-16 text-xs text-[var(--text-muted)] font-mono">
                  No strategic military assets match query.
                </div>
              ) : (
                filteredInfra.map((f) => {
                  const isNaval = (f.assetCategory || f.category || '').toLowerCase().includes('naval') || (f.assetCategory || f.category || '').toLowerCase().includes('carrier');
                  const isAir = (f.assetCategory || f.category || '').toLowerCase().includes('airbase') || (f.assetCategory || f.category || '').toLowerCase().includes('bomber');
                  const isNuclear = (f.assetCategory || f.category || '').toLowerCase().includes('nuclear') || (f.assetCategory || f.category || '').toLowerCase().includes('missile');
                  const isSpace = (f.assetCategory || f.category || '').toLowerCase().includes('space') || (f.assetCategory || f.category || '').toLowerCase().includes('radar');

                  return (
                    <div
                      key={f.id}
                      draggable="true"
                      onDragStart={(e) =>
                        handleDragStartItem(e, {
                          id: f.id,
                          type: 'feature',
                          title: f.name,
                          description: f.description,
                          coordinates: f.coordinates,
                          severity: f.severity
                        })
                      }
                      onDoubleClick={() => {
                        if (onOpenInWorkspace) {
                          onOpenInWorkspace({
                            id: f.id,
                            type: 'feature',
                            title: f.name,
                            description: f.description,
                            coordinates: f.coordinates,
                            severity: f.severity
                          });
                        }
                      }}
                      onClick={() => onSelectFeature(f)}
                      className={`palantir-feed-card cursor-pointer group ${isLight ? 'rounded-[12px] p-4 mb-3 border border-[var(--border-subtle)] bg-[var(--surface)] shadow-sm hover:shadow-md transition-all' : ''}`}
                      style={isLight ? undefined : {
                        padding: '16px 20px',
                        boxSizing: 'border-box',
                        borderBottom: '1px solid var(--border-subtle)',
                        background: 'var(--bg-surface-elevated)'
                      }}
                    >
                      {/* Top Header Row 1: Icon + Full Name */}
                      <div className="flex items-start gap-1.5 mb-1.5 min-w-0">
                        <span
                          className="opacity-0 group-hover:opacity-100 transition-opacity text-slate-500 cursor-grab shrink-0 -ml-1 mt-0.5"
                          title="Drag to Workspace Drawer"
                        >
                          <GripVertical size={13} />
                        </span>
                        {isNaval ? (
                          <Anchor size={13} className={`${isLight ? 'text-[var(--accent-text)]' : 'text-sky-400'} shrink-0 mt-1`} />
                        ) : isAir ? (
                          <Plane size={13} className={`${isLight ? 'text-[var(--accent-text)]' : 'text-cyan-400'} shrink-0 mt-1`} />
                        ) : isNuclear ? (
                          <Activity size={13} className="text-rose-400 shrink-0 mt-1" />
                        ) : isSpace ? (
                          <Target size={13} className="text-amber-400 shrink-0 mt-1" />
                        ) : (
                          <Shield size={13} className={`${isLight ? 'text-[var(--accent-text)]' : 'text-sky-400'} shrink-0 mt-1`} />
                        )}
                        <span
                          className={`flex-1 min-w-0 text-base font-semibold leading-tight break-words ${isLight ? 'font-serif group-hover:text-[var(--accent-text)]' : 'font-sans group-hover:text-sky-400'}`}
                          style={{ color: 'var(--text-primary)' }}
                          title={f.name}
                        >
                          {f.name}
                        </span>
                      </div>

                      {/* Row 2: Status & Operator Badges aligned with name */}
                      <div className="pl-5 flex flex-wrap items-center gap-1.5 mb-1.5">
                        {f.operatorCode && (
                          <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded-[2px] font-bold ${isLight ? 'bg-stone-200 text-stone-700 border border-stone-300' : 'bg-slate-800 text-sky-400 border border-slate-700'}`}>
                            {f.operatorCode}
                          </span>
                        )}
                        {(() => {
                          const rawStatus = f.status || 'Active';
                          const statusLower = rawStatus.toLowerCase();
                          const isDestroyed = /destroy|damag|struck|hit|critical/.test(statusLower);
                          const isDegraded = /degrad|disrupt|jam|alert|limited/.test(statusLower);
                          const badgeStyle = isLight
                            ? {
                                background: 'rgba(16, 185, 129, 0.12)',
                                color: '#10b981',
                                border: '1px solid rgba(16, 185, 129, 0.3)'
                              }
                            : isDestroyed
                            ? {
                                background: 'var(--badge-bg-critical)',
                                color: 'var(--badge-text-critical)',
                                border: '1px solid var(--badge-border-critical)'
                              }
                            : isDegraded
                            ? {
                                background: 'var(--badge-bg-high)',
                                color: 'var(--badge-text-high)',
                                border: '1px solid var(--badge-border-high)'
                              }
                            : {
                                background: 'rgba(148, 163, 184, 0.12)',
                                color: 'var(--text-secondary)',
                                border: '1px solid var(--border-subtle)'
                              };
                          return (
                            <span
                              className="inline-flex max-w-full items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-[2px] font-semibold uppercase tracking-wide whitespace-normal break-words"
                              style={badgeStyle}
                            >
                              ● {rawStatus}
                            </span>
                          );
                        })()}
                      </div>

                      {/* Row 3: Classification Subtitle */}
                      <div className={`text-[10px] font-mono mb-1.5 font-semibold break-words ${isLight ? 'text-[var(--accent-text)]' : 'text-sky-500'}`}>
                        {formatHumanLabel(f.assetCategory || f.category)}
                      </div>

                      {/* Description */}
                      <p
                        className="text-[12px] leading-[1.5] font-sans mb-2 break-words"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {f.description}
                      </p>

                      {/* Hardware Specifications Lines (if details present) */}
                      {f.details && (
                        <div className="space-y-0.5 mb-2">
                          {Object.entries(f.details).slice(0, 4).map(([key, val]) => (
                            <div
                              key={key}
                              className="text-[11px] font-sans text-[var(--text-secondary)] max-w-full break-words whitespace-normal leading-[1.4]"
                            >
                              <span className="text-[var(--text-muted)] font-medium">{formatHumanLabel(key)}:</span>{' '}
                              <span className="text-[var(--text-primary)]">{String(val)}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Bottom Quick Action Strip */}
                      <div
                        className="pt-2 text-[11px] font-mono flex flex-wrap items-center justify-between gap-2"
                        style={{
                          borderTop: '1px solid var(--border-subtle)',
                          color: 'var(--text-muted)'
                        }}
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onCenterMap(f.coordinates);
                              onSelectFeature(f);
                            }}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono font-semibold transition-colors ${
                              isLight
                                ? 'rounded-[6px] bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-300'
                                : 'rounded-[2px] bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 border border-sky-500/30'
                            }`}
                            title="Locate Asset on Map"
                          >
                            <Target size={10} />
                            <span>Locate on Map</span>
                          </button>

                          {onOpenInWorkspace && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenInWorkspace({
                                  id: f.id,
                                  type: 'feature',
                                  title: f.name,
                                  description: f.description,
                                  coordinates: f.coordinates,
                                  severity: f.severity
                                });
                              }}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono font-semibold transition-colors ${
                                isLight
                                  ? 'rounded-[6px] bg-[var(--accent-soft)] hover:bg-[var(--accent-soft-hover)] text-[var(--accent-text)] border border-[var(--accent)]/30'
                                  : 'rounded-[2px] bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 border border-sky-500/30'
                              }`}
                              title="Mount into Workspace Drawer Canvas"
                            >
                              <PlusSquare size={10} />
                              <span>+ Workspace</span>
                            </button>
                          )}
                        </div>

                        <span className="text-[10px] font-mono text-[var(--text-muted)]">
                          {f.coordinates[1].toFixed(2)}°N, {f.coordinates[0].toFixed(2)}°E
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* 6. Dossier Tab */}
        {activeTab === 'dossier' && (
          <div style={{ padding: '16px 22px', boxSizing: 'border-box' }}>
            {!selectedFeature ? (
              <div className="text-center py-20 px-4 space-y-3">
                <Crosshair size={32} className="mx-auto text-[var(--text-muted)] animate-pulse" />
                <h4 className="text-xs font-mono font-bold text-[var(--text-muted)] uppercase tracking-wider">
                  NO ENTITY SELECTED
                </h4>
                <p className="text-xs text-[var(--text-secondary)] max-w-xs mx-auto leading-relaxed">
                  Click any hotspot, military deployment, conflict zone, or infrastructure node on the map to inspect its full dossier.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Back button */}
                <button
                  onClick={() => setActiveTab('feed')}
                  className={`flex items-center gap-1 text-[11px] font-mono ${isLight ? 'text-[var(--accent-text)]' : 'text-sky-500'} hover:underline mb-1`}
                >
                  <ChevronLeft size={13} /> Back to Live Feed
                </button>

                {/* Title & Badges */}
                <div
                  className="p-3.5 rounded-[2px] border space-y-2"
                  style={{
                    background: 'var(--bg-surface-elevated)',
                    borderColor: 'var(--border-subtle)'
                  }}
                >
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {isHotspot && (
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-[2px] bg-orange-500/15 text-orange-500 border border-orange-500/30 uppercase font-bold">
                        Level {(selectedFeature as IntelHotspot).escalationScore}/5 Hotspot
                      </span>
                    )}
                    {isConflict && (
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-[2px] bg-rose-500/15 text-rose-500 border border-rose-500/30 uppercase font-bold">
                        Frontline Conflict
                      </span>
                    )}
                    {isAdiz && (
                      <span className={`text-[10px] font-mono px-2 py-0.5 rounded-[2px] uppercase font-bold ${isLight ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent)]/30' : 'bg-sky-500/15 text-sky-500 border border-sky-500/30'}`}>
                        Air Defense Zone (ADIZ)
                      </span>
                    )}
                    {isGpsJamming && (
                      <span className={`text-[10px] font-mono px-2 py-0.5 rounded-[2px] uppercase font-bold ${isLight ? 'bg-amber-500/15 text-amber-700 border border-amber-500/30' : 'bg-cyan-500/15 text-cyan-500 border border-cyan-500/30'}`}>
                        Electronic Warfare / Jamming
                      </span>
                    )}
                    {isFortified && (
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-[2px] bg-amber-500/15 text-amber-500 border border-amber-500/30 uppercase font-bold">
                        Fortified Demarcation
                      </span>
                    )}
                    {isStandardFeature && (
                      <span className={`text-[10px] font-mono px-2 py-0.5 rounded-[2px] uppercase font-bold ${isLight ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent)]/30' : 'bg-sky-500/15 text-sky-500 border border-sky-500/30'}`}>
                        {/^(art_|news_|base_|quake_)/.test(selectedFeature.id)
                          ? `${formatHumanLabel((selectedFeature as MapFeatureItem).category || 'OSINT')} Dispatch`
                          : `${formatHumanLabel((selectedFeature as MapFeatureItem).layer)} Layer`}
                      </span>
                    )}
                    {'severity' in selectedFeature && selectedFeature.severity && (
                      <span
                        className="text-[10px] font-mono px-2 py-0.5 rounded-[2px] uppercase font-bold"
                        style={{
                          background: selectedFeature.severity === 'critical' ? 'var(--badge-bg-critical)' : selectedFeature.severity === 'high' ? 'var(--badge-bg-high)' : 'var(--badge-bg-info)',
                          color: selectedFeature.severity === 'critical' ? 'var(--badge-text-critical)' : selectedFeature.severity === 'high' ? 'var(--badge-text-high)' : 'var(--badge-text-info)',
                          border: selectedFeature.severity === 'critical' ? '1px solid var(--badge-border-critical)' : selectedFeature.severity === 'high' ? '1px solid var(--badge-border-high)' : '1px solid var(--badge-border-info)'
                        }}
                      >
                        {selectedFeature.severity}
                      </span>
                    )}
                  </div>

                  <h1
                    className={`text-lg font-bold tracking-tight leading-snug break-words min-w-0 ${isLight ? 'font-serif' : 'font-sans'}`}
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {selectedFeature.name}
                  </h1>

                  {'category' in selectedFeature && selectedFeature.category && (
                    <p className={`text-xs font-mono break-words min-w-0 ${isLight ? 'text-[var(--accent-text)]' : 'text-sky-500'}`}>
                      {formatHumanLabel(selectedFeature.category)}
                    </p>
                  )}

                  {(() => {
                    const layerKey =
                      'layer' in selectedFeature
                        ? selectedFeature.layer
                        : isAdiz
                        ? 'adizZones'
                        : isFortified
                        ? 'fortifiedBorders'
                        : isHotspot
                        ? 'hotspots'
                        : undefined;
                    const reg = layerKey ? LAYER_REGISTRY_MAP[layerKey] : undefined;
                    if (!reg) return null;
                    const eventDate =
                      ('details' in selectedFeature && selectedFeature.details?.date) ||
                      ('timestamp' in selectedFeature && selectedFeature.timestamp) ||
                      reg.asOfDate;
                    return (
                      <div className="pt-1.5 mt-1 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-[var(--text-muted)]">
                        <span>
                          {reg.kind === 'archive' ? 'ARCHIVE' : reg.kind === 'static-sourced' ? 'STATIC REFERENCE' : reg.kind.toUpperCase()}
                          {eventDate ? ` • ${String(eventDate)}` : ''}
                        </span>
                        {reg.sourceUrl && (
                          <a
                            href={reg.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 underline hover:text-sky-400"
                          >
                            <span>{reg.provider}</span>
                            <ExternalLink size={9} />
                          </a>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Location & Coordinates Action Bar */}
                <div
                  className="p-3 rounded-[2px] border flex items-center justify-between gap-2 text-xs font-mono"
                  style={{
                    background: 'var(--bg-surface-elevated)',
                    borderColor: 'var(--border-subtle)'
                  }}
                >
                  <div className="flex items-center gap-1.5 min-w-0 flex-1" style={{ color: 'var(--text-primary)' }}>
                    <MapPin size={13} className={`shrink-0 ${isLight ? 'text-[var(--accent-text)]' : 'text-sky-500'}`} />
                    <span className="min-w-0 break-all">
                      {featureCoords[1].toFixed(4)}°N, {featureCoords[0].toFixed(4)}°E
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={handleCopyCoords}
                      className="p-1.5 rounded-[2px] hover:bg-[var(--bg-surface-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                      title="Copy Coordinates"
                    >
                      {copiedCoords ? <CheckCircle size={14} className="text-emerald-500" /> : <Copy size={14} />}
                    </button>
                    <button
                      onClick={() => onCenterMap(featureCoords)}
                      className={`px-2.5 py-1 text-[11px] font-bold transition-colors ${isLight ? 'rounded-[6px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white' : 'rounded-[2px] bg-sky-500 hover:bg-sky-400 text-slate-950'}`}
                    >
                      Center
                    </button>
                  </div>
                </div>

                {/* Primary Description */}
                <div className="space-y-1">
                  <h3 className="text-xs font-mono font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    SITUATION BRIEFING
                  </h3>
                  <p
                    className="text-xs leading-relaxed p-3 rounded-md border font-sans break-words"
                    style={{
                      background: 'var(--bg-surface-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)'
                    }}
                  >
                    {selectedFeature.description}
                  </p>
                </div>

                {/* Specific Details Table */}
                {'details' in selectedFeature && selectedFeature.details && (
                  <div className="space-y-1">
                    <h3 className="text-xs font-mono font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                      OPERATIONAL PARAMETERS
                    </h3>
                    <div
                      className="rounded-[2px] border overflow-hidden text-xs font-mono"
                      style={{
                        background: 'var(--bg-surface-elevated)',
                        borderColor: 'var(--border-subtle)'
                      }}
                    >
                      {Object.entries(selectedFeature.details).map(([key, val], idx) => {
                        if (typeof val === 'object') return null;
                        return (
                          <div
                            key={key}
                            className={`grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 items-start p-2.5 ${
                              idx !== 0 ? 'border-t border-[var(--border-subtle)]' : ''
                            }`}
                          >
                            <span style={{ color: 'var(--text-muted)' }} className="font-sans">
                              {formatHumanLabel(key)}
                            </span>
                            <span style={{ color: 'var(--text-primary)' }} className="font-sans font-semibold text-right break-words min-w-0">
                              {String(val)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Why it matters / Strategic impact */}
                {'whyItMatters' in selectedFeature && (selectedFeature as IntelHotspot).whyItMatters && (
                  <div className="space-y-1">
                    <h3 className="text-xs font-mono font-bold text-amber-500 uppercase tracking-wider">
                      STRATEGIC SIGNIFICANCE
                    </h3>
                    <div
                      className="p-3 rounded-[2px] border text-xs leading-relaxed font-sans"
                      style={{
                        background: 'rgba(245, 158, 11, 0.08)',
                        borderColor: 'rgba(245, 158, 11, 0.25)',
                        color: 'var(--text-secondary)'
                      }}
                    >
                      {(selectedFeature as IntelHotspot).whyItMatters}
                    </div>
                  </div>
                )}

                {/* Conflict parties and casualties */}
                {isConflict && (
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-mono font-bold text-rose-500 uppercase tracking-wider">
                      COMBAT ACTORS
                    </h3>
                    <div className="space-y-1 text-xs font-mono">
                      {(selectedFeature as ConflictZoneFeature).parties.map((party, idx) => (
                        <div
                          key={idx}
                          className="p-2 rounded-[2px] border"
                          style={{
                            background: 'var(--bg-surface-elevated)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-primary)'
                          }}
                        >
                          ⚔️ {party}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* ADIZ Details */}
                {isAdiz && (
                  <div className="space-y-3">
                    <div className="space-y-1">
                      <h3 className={`text-xs font-mono font-bold uppercase tracking-wider ${isLight ? 'text-[var(--accent-text)]' : 'text-sky-500'}`}>
                        COMMANDING AIR AUTHORITY
                      </h3>
                      <div
                        className="p-3 rounded-[2px] border text-xs font-mono font-bold"
                        style={{
                          background: isLight ? 'var(--accent-soft)' : 'rgba(14, 165, 233, 0.08)',
                          borderColor: isLight ? 'rgba(198, 97, 63, 0.25)' : 'rgba(14, 165, 233, 0.25)',
                          color: 'var(--text-primary)'
                        }}
                      >
                        {(selectedFeature as AdizZoneFeature).authority}
                      </div>
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-xs font-mono font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                        RULES OF ENGAGEMENT & PROTOCOLS
                      </h3>
                      <p
                        className="p-3 rounded-[2px] border text-xs font-sans leading-relaxed"
                        style={{
                          background: 'var(--bg-surface-elevated)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)'
                        }}
                      >
                        {(selectedFeature as AdizZoneFeature).rules}
                      </p>
                    </div>
                  </div>
                )}

                {/* GPS Jamming Details */}
                {isGpsJamming && (
                  <div className="space-y-3">
                    <div
                      className="p-3 rounded-[2px] border flex items-center justify-between"
                      style={{
                        background: 'rgba(6, 182, 212, 0.08)',
                        borderColor: 'rgba(6, 182, 212, 0.25)'
                      }}
                    >
                      <span className="text-xs font-mono font-bold text-cyan-600 dark:text-cyan-400">GNSS SIGNAL ATTENUATION</span>
                      <span className="text-sm font-mono font-extrabold text-cyan-600 dark:text-cyan-300">
                        {(selectedFeature as GpsJammingZone).attenuationPercent}% LOSS
                      </span>
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-xs font-mono font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                        DETECTED EW SYSTEMS
                      </h3>
                      <div className="flex flex-wrap gap-1.5">
                        {(selectedFeature as GpsJammingZone).systemsDetected?.map((sys: string, idx: number) => (
                          <span
                            key={idx}
                            className="px-2 py-1 rounded-[2px] text-[11px] font-mono border"
                            style={{
                              background: 'var(--bg-surface-elevated)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-primary)'
                            }}
                          >
                            📡 {sys}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-xs font-mono font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                        AFFECTED FREQUENCIES
                      </h3>
                      <div
                        className="p-2.5 rounded-[2px] border text-xs font-mono"
                        style={{
                          background: 'var(--bg-surface-elevated)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)'
                        }}
                      >
                        {(selectedFeature as GpsJammingZone).frequencies?.join(' • ')}
                      </div>
                    </div>
                  </div>
                )}

                {/* Fortified Border Details */}
                {isFortified && (
                  <div className="space-y-3">
                    <div
                      className="p-3 rounded-[2px] border flex items-center justify-between"
                      style={{
                        background: 'rgba(245, 158, 11, 0.08)',
                        borderColor: 'rgba(245, 158, 11, 0.25)'
                      }}
                    >
                      <span className="text-xs font-mono font-bold text-amber-600 dark:text-amber-500">LINE LENGTH</span>
                      <span className="text-sm font-mono font-extrabold text-amber-600 dark:text-amber-400">
                        {(selectedFeature as FortifiedBorderFeature).lengthKm} KM
                      </span>
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-xs font-mono font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                        MILITARY STATUS
                      </h3>
                      <p
                        className="p-3 rounded-[2px] border text-xs font-mono font-semibold"
                        style={{
                          background: 'var(--bg-surface-elevated)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)'
                        }}
                      >
                        {(selectedFeature as FortifiedBorderFeature).status}
                      </p>
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-xs font-mono font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                        DEPLOYED FORCES & CORPS
                      </h3>
                      <div className="space-y-1 text-xs font-mono">
                        {(selectedFeature as FortifiedBorderFeature).forces?.map((f: string, idx: number) => (
                          <div
                            key={idx}
                            className="p-2 rounded-[2px] border"
                            style={{
                              background: 'var(--bg-surface-elevated)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-primary)'
                            }}
                          >
                            🛡️ {f}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Attribution / External Source */}
                {'source' in selectedFeature && selectedFeature.source && (
                  <div
                    className="pt-2 flex items-center justify-between gap-3 text-[11px] font-mono"
                    style={{
                      borderTop: '1px solid var(--border-subtle)',
                      color: 'var(--text-muted)'
                    }}
                  >
                    <span className="truncate min-w-0 flex-1" title={selectedFeature.source}>
                      SOURCE: {selectedFeature.source}
                    </span>
                    {'link' in selectedFeature && selectedFeature.link && (
                      <a
                        href={selectedFeature.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`inline-flex items-center gap-1.5 shrink-0 ${isLight ? 'text-[var(--accent-text)]' : 'text-sky-500'} hover:underline`}
                        title={`To Source: ${selectedFeature.source}`}
                      >
                        <OutletLogo source={selectedFeature.source} url={selectedFeature.link} size={14} />
                        <span>To Source</span>
                        <ExternalLink size={12} />
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
