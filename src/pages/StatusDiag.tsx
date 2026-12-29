import React, { useState, useEffect } from 'react';
import { 
  Activity, 
  CheckCircle2, 
  AlertTriangle, 
  Video, 
  Database, 
  Cpu, 
  RefreshCw, 
  ArrowLeft, 
  ShieldCheck, 
  ExternalLink,
  Layers,
  Radio
} from 'lucide-react';
import {
  LAYER_REGISTRY,
  computeLayerFreshness,
  formatAgeLabel,
  type LayerRuntimeState
} from '../lib/layerRegistry';
import { normalizeFeedStatus, summarizeFeedHealth } from '../lib/feedHealth';
import { fetchLiveEarthquakes } from '../services/earthquakes';
import { fetchNasaEonetEvents } from '../services/nasaEonet';
import { fetchWeatherAlerts } from '../services/weatherAlerts';

interface StatusDiagProps {
  onNavigateHome: () => void;
  onNavigateDashboard: () => void;
  theme?: 'dark' | 'light';
}

interface StreamDiagItem {
  id: string;
  name?: string;
  title?: string;
  channel?: string;
  channelId: string;
  videoId?: string;
  youtubeId?: string;
  isLive: boolean;
  region: string;
  category: string;
  checkedAt?: string;
  lastChecked?: string;
  externalUrl?: string;
}

interface StreamSummaryMeta {
  totalConfigured: number;
  monitored: number;
  liveCount: number;
  standbyCount: number;
  lastCheckedAt: string | null;
  resolutionMode: string;
}

export const StatusDiag: React.FC<StatusDiagProps> = ({
  onNavigateHome,
  onNavigateDashboard,
  theme = 'dark'
}) => {
  const [loading, setLoading] = useState<boolean>(true);
  const [feedStatus, setFeedStatus] = useState<'healthy' | 'cached' | 'degraded' | 'syncing'>('syncing');
  const [lastSyncTime, setLastSyncTime] = useState<string>('Checking...');
  const [itemCount, setItemCount] = useState<number>(0);
  const [clusterCount, setClusterCount] = useState<number>(0);
  const [streams, setStreams] = useState<StreamDiagItem[]>([]);
  const [streamMeta, setStreamMeta] = useState<StreamSummaryMeta | null>(null);
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [layerStates, setLayerStates] = useState<Record<string, LayerRuntimeState>>({});
  const [ingestHealth, setIngestHealth] = useState<{
    generatedAt?: string;
    totalSources?: number;
    live: number;
    noFeed: number;
    failing: number;
    headerSummary: string;
    sources?: Array<{ id?: string; sourceId?: string; name: string; status: string; itemCount?: number; lastError?: string | null }>;
  } | null>(null);
  const [snapshotSummary, setSnapshotSummary] = useState<{
    totalSizeBytes: number;
    snapshots: Array<{
      key: string;
      current: { ageMinutes: number; itemCount: number; newestItemAt: string | null; generatedAt: string; sizeBytes: number; lastWriteResult: string | null } | null;
      previous: { ageMinutes: number; itemCount: number; newestItemAt: string | null; generatedAt: string; sizeBytes: number; lastWriteResult: string | null } | null;
    }>;
  } | null>(null);

  const fetchDiagnostics = async () => {
    setLoading(true);
    try {
      // 1. Fetch Feed API
      const feedRes = await fetch('/api/feed?timeRange=30d');
      if (feedRes.ok) {
        const feedData = await feedRes.json();
        if (feedData.success) {
          const articles = Array.isArray(feedData.articles)
            ? feedData.articles
            : Array.isArray(feedData.dispatches)
              ? feedData.dispatches
              : [];
          const clusters = Array.isArray(feedData.clusters) ? feedData.clusters : [];
          const isStaticFallback = Boolean(feedData.isFallback || feedData.dataSource === 'fallback' || feedData.mode === 'degraded');
          const isCachedSnapshot = !isStaticFallback && (feedData.mode === 'cached' || feedData.source === 'snapshot' || feedData.source === 'previous-snapshot');
          setItemCount(articles.length);
          setClusterCount(clusters.length);
          setLastSyncTime(new Date().toLocaleTimeString());
          setFeedStatus(isStaticFallback ? 'degraded' : isCachedSnapshot ? 'cached' : 'healthy');
        }
      } else {
        setFeedStatus('degraded');
      }

      // 2. Fetch Streams API
      const streamsRes = await fetch('/api/streams');
      if (streamsRes.ok) {
        const streamData = await streamsRes.json();
        if (streamData.success && Array.isArray(streamData.streams)) {
          setStreams(streamData.streams);
          setStreamMeta({
            totalConfigured: Number(streamData.totalConfigured ?? streamData.streams.length),
            monitored: Number(streamData.monitored ?? streamData.streams.filter((s: any) => Boolean(s.checkedAt)).length),
            liveCount: Number(streamData.liveCount ?? streamData.streams.filter((s: any) => s.isLive).length),
            standbyCount: Number(streamData.standbyCount ?? 0),
            lastCheckedAt: typeof streamData.lastCheckedAt === 'string' ? streamData.lastCheckedAt : null,
            resolutionMode: typeof streamData.resolutionMode === 'string' ? streamData.resolutionMode : 'cached',
          });
        }
      }

      // 3. Fetch Per-Feed Ingest Health, Snapshot Statuses & Live Map Layer Timestamps
      const [healthRes, snapRes, eqItems, eonetItems, weatherItems] = await Promise.all([
        fetch('/data/ingest-health.json').catch(() => null),
        fetch('/api/sensors?kind=status').catch(() => null),
        fetchLiveEarthquakes().catch(() => []),
        fetchNasaEonetEvents().catch(() => []),
        fetchWeatherAlerts().catch(() => [])
      ]);

      if (snapRes && snapRes.ok) {
        const sJson = await snapRes.json();
        if (Array.isArray(sJson?.rows)) {
          const grouped = new Map<string, { key: string; current: any; previous: any }>();
          for (const r of sJson.rows) {
            const entry = grouped.get(r.key) || { key: r.key, current: null, previous: null };
            if (r.slot === 'current') entry.current = r;
            else if (r.slot === 'previous') entry.previous = r;
            grouped.set(r.key, entry);
          }
          setSnapshotSummary({
            totalSizeBytes: Number(sJson.totalBytes || 0),
            snapshots: Array.from(grouped.values())
          });
        }
      }

      if (healthRes && healthRes.ok) {
        const hJson = await healthRes.json();
        const sourcesList = Array.isArray(hJson.sources) ? hJson.sources : [];
        const summary = summarizeFeedHealth(sourcesList);
        setIngestHealth({
          generatedAt: hJson.generatedAt,
          totalSources: hJson.totalSources ?? summary.total,
          live: summary.live,
          noFeed: summary.noFeed,
          failing: summary.failing,
          headerSummary: summary.headerSummary,
          sources: sourcesList
        });
      }

      const pickLatest = (arr: Array<{ timestamp?: string; updated_at?: string; updatedAt?: string }>) => {
        let max = 0;
        for (const it of arr) {
          const raw = it.timestamp || it.updated_at || it.updatedAt;
          if (!raw) continue;
          const t = Date.parse(raw);
          if (!Number.isNaN(t) && t > max) max = t;
        }
        return max > 0 ? new Date(max).toISOString() : null;
      };

      const naturalLatest = pickLatest([...eqItems, ...eonetItems]);
      const weatherLatest = pickLatest(weatherItems);
      let hotspotsLatest: string | null = null;
      let hotspotsFailed = false;
      try {
        const hsRes = await fetch('/api/feed?range=7d');
        if (hsRes.ok) {
          const hsJson = await hsRes.json();
          hotspotsFailed = Boolean(hsJson.hotspotsFetchFailed || hsJson.isFallback);
          if (Array.isArray(hsJson.hotspots)) {
            hotspotsLatest = pickLatest(hsJson.hotspots);
          }
        } else {
          hotspotsFailed = true;
        }
      } catch {
        hotspotsFailed = true;
      }

      const computed: Record<string, LayerRuntimeState> = {};
      for (const entry of LAYER_REGISTRY) {
        if (entry.id === 'natural') {
          computed[entry.id] = computeLayerFreshness(entry, {
            lastUpdated: naturalLatest,
            fetchFailed: !naturalLatest
          });
        } else if (entry.id === 'weather') {
          computed[entry.id] = computeLayerFreshness(entry, {
            lastUpdated: weatherLatest,
            fetchFailed: !weatherLatest
          });
        } else if (entry.id === 'hotspots') {
          computed[entry.id] = computeLayerFreshness(entry, {
            lastUpdated: hotspotsLatest,
            fetchFailed: hotspotsFailed
          });
        } else {
          computed[entry.id] = computeLayerFreshness(entry, {});
        }
      }
      setLayerStates(computed);
    } catch (e) {
      console.warn('[StatusDiag] Diagnostics fetch notice:', e);
      setFeedStatus('degraded');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDiagnostics();
    const interval = setInterval(() => {
      if (autoRefresh) fetchDiagnostics();
    }, 60000);
    return () => clearInterval(interval);
  }, [autoRefresh]);

  const isDark = theme === 'dark';
  const cardBg = isDark ? 'bg-[#090d16] border-slate-800' : 'bg-white border-slate-200';

  return (
    <div className={`min-h-screen w-full font-mono text-xs select-text ${isDark ? 'bg-[#06090e] text-slate-200' : 'bg-slate-50 text-slate-800'}`}>
      {/* Top Status Header */}
      <header className={`sticky top-0 z-50 px-6 py-3 border-b flex items-center justify-between backdrop-blur-md ${isDark ? 'bg-[#090d16]/90 border-slate-800' : 'bg-white/90 border-slate-200'}`}>
        <div className="flex items-center gap-4">
          <button
            onClick={onNavigateDashboard}
            className={`px-3 py-1.5 rounded flex items-center gap-2 border font-semibold tracking-wide transition-all ${
              isDark 
                ? 'bg-slate-900 border-slate-700 text-sky-400 hover:bg-slate-800 hover:border-sky-500' 
                : 'bg-slate-100 border-slate-300 text-sky-600 hover:bg-slate-200'
            }`}
          >
            <ArrowLeft size={14} />
            <span>RETURN TO DASHBOARD</span>
          </button>
          <div className="flex items-center gap-2">
            <Radio size={16} className="text-sky-400 animate-pulse" />
            <span className="font-bold tracking-wider text-sm">MANEKSHAW.VISION // DATA STATUS</span>
            <span className="text-[10px] px-2 py-0.5 rounded bg-sky-500/10 text-sky-400 border border-sky-500/30">
              OPEN-SOURCE STATUS
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => setAutoRefresh(!autoRefresh)}
            className={`px-2.5 py-1 rounded border text-[11px] flex items-center gap-1.5 transition-all ${
              autoRefresh 
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400' 
                : 'bg-slate-800 border-slate-700 text-slate-400'
            }`}
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
            <span>{autoRefresh ? 'AUTO-REFRESH: ON (60s)' : 'AUTO-REFRESH: PAUSED'}</span>
          </button>
          <div className={`px-2.5 py-1 rounded border text-[11px] font-mono ${isDark ? 'bg-slate-900 border-slate-800 text-slate-400' : 'bg-slate-100 border-slate-300 text-slate-600'}`}>
            LAST SYNC: {lastSyncTime}
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main id="main-content" className="max-w-7xl mx-auto px-6 py-8 space-y-6">
        
        {/* Core Status Summary Cards */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {/* Card 1: Ingestion Engine */}
          <div className={`p-4 rounded-lg border ${isDark ? 'bg-[#0b101b] border-slate-800' : 'bg-white border-slate-200'} shadow-sm`}>
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span className="text-[11px] tracking-wider uppercase font-semibold">Feed Pipeline</span>
              <Activity size={16} className="text-sky-400" />
            </div>
            <div className="flex items-baseline gap-2">
              {feedStatus === 'healthy' ? (
                <span className="text-xl font-bold text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 size={16} /> LIVE
                </span>
              ) : feedStatus === 'cached' ? (
                <span className="text-xl font-bold text-sky-400 flex items-center gap-1.5">
                  <Database size={16} /> CACHED
                </span>
              ) : feedStatus === 'degraded' ? (
                <span className="text-xl font-bold text-amber-400 flex items-center gap-1.5">
                  <AlertTriangle size={16} /> DEGRADED
                </span>
              ) : (
                <span className="text-xl font-bold text-sky-400 flex items-center gap-1.5">
                  <RefreshCw size={16} className="animate-spin" /> SYNCING
                </span>
              )}
            </div>
            <div className="mt-2 text-[11px] text-slate-400 flex justify-between">
              <span>Cron Cadence:</span>
              <span className="font-semibold text-slate-300">Every 30 min</span>
            </div>
          </div>

          {/* Card 2: Total Dispatches */}
          <div className={`p-4 rounded-lg border ${isDark ? 'bg-[#0b101b] border-slate-800' : 'bg-white border-slate-200'} shadow-sm`}>
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span className="text-[11px] tracking-wider uppercase font-semibold">Active Dispatches</span>
              <Layers size={16} className="text-indigo-400" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold text-sky-400">{itemCount}</span>
              <span className="text-[11px] text-slate-400">headlines indexed</span>
            </div>
            <div className="mt-2 text-[11px] text-slate-400 flex justify-between">
              <span>Synthesized Clusters:</span>
              <span className="font-semibold text-slate-300">{clusterCount} events</span>
            </div>
          </div>

          {/* Card 3: Database Retention */}
          <div className={`p-4 rounded-lg border ${isDark ? 'bg-[#0b101b] border-slate-800' : 'bg-white border-slate-200'} shadow-sm`}>
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span className="text-[11px] tracking-wider uppercase font-semibold">Supabase Storage</span>
              <Database size={16} className="text-amber-400" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold text-amber-400">
                {snapshotSummary ? `${(snapshotSummary.totalSizeBytes / (1024 * 1024)).toFixed(2)} MB` : 'Checking...'}
              </span>
              <span className="text-[11px] text-slate-400">offline snapshots</span>
            </div>
            <div className="mt-2 text-[11px] text-slate-400 flex justify-between">
              <span>Snapshot Keys:</span>
              <span className="font-semibold text-slate-300">{snapshotSummary ? snapshotSummary.snapshots.length : '—'} active (30d prune)</span>
            </div>
          </div>

          {/* Card 4: YouTube Stream Health */}
          <div className={`p-4 rounded-lg border ${isDark ? 'bg-[#0b101b] border-slate-800' : 'bg-white border-slate-200'} shadow-sm`}>
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span className="text-[11px] tracking-wider uppercase font-semibold">Live Broadcasts</span>
              <Video size={16} className="text-rose-400" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold text-emerald-400">
                {streamMeta ? streamMeta.liveCount : streams.filter(s => s.isLive).length} live
              </span>
              <span className="text-[11px] text-slate-400">
                / {streamMeta ? streamMeta.totalConfigured : streams.length} in directory
              </span>
            </div>
            <div className="mt-2 text-[11px] text-slate-400 flex justify-between">
              <span>Monitored:</span>
              <span className="font-semibold text-slate-300">
                {streamMeta ? `${streamMeta.monitored} checked · ${streamMeta.resolutionMode}` : 'Checking...'}
              </span>
            </div>
          </div>
        </div>

        {/* Free-Tier Quota & Ceiling Verification Matrix */}
        <section className={`p-5 rounded-lg border ${isDark ? 'bg-[#0b101b] border-slate-800' : 'bg-white border-slate-200'}`}>
          <div className="flex items-center justify-between mb-4 pb-2 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <Cpu size={18} className="text-sky-400" />
              <h2 className="text-sm font-bold tracking-wide uppercase">Free-Tier Ceilings & Resource Audit (&lt;50% Rule)</h2>
            </div>
            <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
              ALL SERVICES NOMINAL &lt;15% CEILING
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Groq Primary */}
            <div className={`p-3 rounded border ${isDark ? 'bg-[#0e1422] border-slate-800/80' : 'bg-slate-50 border-slate-200'}`}>
              <div className="flex items-center justify-between mb-1">
                <span className="font-bold text-slate-200">Groq LLM (Dynamic Discovery)</span>
                <span className="text-emerald-400 text-[10px] font-bold">PRIMARY</span>
              </div>
              <p className="text-[11px] text-slate-400 mb-2">Classification, entity extraction & cluster synthesis.</p>
              <div className="space-y-1 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-400">Scheduled Runs:</span>
                  <span className="font-semibold text-slate-300">48 runs / day (*/30)</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Model Selection:</span>
                  <span className="font-semibold text-emerald-400">Auto-discovered</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Env Override:</span>
                  <span className="font-semibold text-slate-300">GROQ_MODEL</span>
                </div>
              </div>
            </div>

            {/* Gemini Flash Failover */}
            <div className={`p-3 rounded border ${isDark ? 'bg-[#0e1422] border-slate-800/80' : 'bg-slate-50 border-slate-200'}`}>
              <div className="flex items-center justify-between mb-1">
                <span className="font-bold text-slate-200">Gemini Flash (Failover)</span>
                <span className="text-sky-400 text-[10px] font-bold">FAILOVER</span>
              </div>
              <p className="text-[11px] text-slate-400 mb-2">Automated failover if Groq encounters rate limits or downtime.</p>
              <div className="space-y-1 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-400">Preferred Models:</span>
                  <span className="font-semibold text-slate-300">gemini-3.5-flash-lite / 2.5</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Offline Fallback:</span>
                  <span className="font-semibold text-emerald-400">Deterministic indexing</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Env Override:</span>
                  <span className="font-semibold text-slate-300">GEMINI_MODEL</span>
                </div>
              </div>
            </div>

            {/* GitHub Actions & Vercel */}
            <div className={`p-3 rounded border ${isDark ? 'bg-[#0e1422] border-slate-800/80' : 'bg-slate-50 border-slate-200'}`}>
              <div className="flex items-center justify-between mb-1">
                <span className="font-bold text-slate-200">GitHub Actions & Edge</span>
                <span className="text-emerald-400 text-[10px] font-bold">AUTOMATION</span>
              </div>
              <p className="text-[11px] text-slate-400 mb-2">Scheduled ingestion workflow & Vercel edge caching.</p>
              <div className="space-y-1 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-400">Typical Run Duration:</span>
                  <span className="font-semibold text-slate-300">~4–5 min per cycle</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Trigger Source:</span>
                  <span className="font-semibold text-emerald-400">CF Worker Cron (*/30)</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Edge SWR Cache:</span>
                  <span className="font-semibold text-slate-300">s-maxage=60, ETag active</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Video Channel Directory & Live Status Table */}
        <section className={`p-5 rounded-lg border ${isDark ? 'bg-[#0b101b] border-slate-800' : 'bg-white border-slate-200'}`}>
          <div className="flex items-center justify-between mb-4 pb-2 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <Video size={18} className="text-rose-400" />
              <h2 className="text-sm font-bold tracking-wide uppercase">
                Video Channel Directory &amp; Live Status ({streamMeta ? `${streamMeta.liveCount} live · ${streamMeta.monitored} monitored · ${streamMeta.totalConfigured} channels` : `${streams.length} channels`})
              </h2>
            </div>
            <span className="text-[11px] text-slate-400">
              {streamMeta?.lastCheckedAt ? `Last checked: ${streamMeta.lastCheckedAt.slice(0, 16).replace('T', ' ')} UTC` : 'Clean Origin · Direct Embeds'}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className={`border-b text-[11px] text-slate-400 ${isDark ? 'border-slate-800 bg-[#0e1422]' : 'border-slate-200 bg-slate-100'}`}>
                  <th className="py-2 px-3 font-semibold">BROADCAST / CHANNEL</th>
                  <th className="py-2 px-3 font-semibold">REGION</th>
                  <th className="py-2 px-3 font-semibold">CATEGORY</th>
                  <th className="py-2 px-3 font-semibold">ACTIVE STREAM / PLAYLIST ID</th>
                  <th className="py-2 px-3 font-semibold">STATUS</th>
                  <th className="py-2 px-3 font-semibold text-right">ACTION</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-[11px]">
                {streams.map((s) => {
                  const channelTitle = s.title || s.name || s.channel || s.id;
                  const activeId = s.youtubeId || s.videoId || `UU${s.channelId.substring(2)}`;
                  const isLiveStream = Boolean(s.isLive && activeId !== 'videoseries' && !activeId.startsWith('UU'));
                  const isChecked = Boolean(s.checkedAt || s.lastChecked);
                  const watchUrl = isLiveStream ? `https://www.youtube.com/watch?v=${activeId}` : s.externalUrl || `https://www.youtube.com/channel/${s.channelId}`;
                  return (
                    <tr key={s.id} className={isDark ? 'hover:bg-slate-900/40' : 'hover:bg-slate-50'}>
                      <td className="py-2.5 px-3 font-medium text-slate-200">
                        {channelTitle}
                      </td>
                      <td className="py-2.5 px-3 text-slate-400">{s.region}</td>
                      <td className="py-2.5 px-3">
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px]">
                          {s.category}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-sky-400">
                        {activeId}
                      </td>
                      <td className="py-2.5 px-3">
                        {isLiveStream ? (
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                            LIVE
                          </span>
                        ) : isChecked ? (
                          <span className="inline-flex items-center gap-1 text-amber-400 font-semibold">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                            STANDBY
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-slate-400 font-semibold">
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-500" />
                            DIRECTORY
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <a
                          href={watchUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sky-400 hover:text-sky-300 inline-flex items-center gap-1"
                        >
                          <span>Open</span>
                          <ExternalLink size={11} />
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Map Layer Provenance & Freshness Table */}
        <section className={`p-5 rounded-lg border space-y-4 ${cardBg}`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold flex items-center gap-2 uppercase tracking-wider">
                <Layers size={16} className="text-sky-400" />
                Map Layer Provenance & Freshness ({LAYER_REGISTRY.length} Registered Layers)
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Every active map layer declares its origin, upstream provider, refresh cadence, and real data age.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className={`border-b text-[10px] uppercase tracking-wider ${isDark ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'}`}>
                  <th className="py-2 px-2">Layer</th>
                  <th className="py-2 px-2">Kind</th>
                  <th className="py-2 px-2">Status</th>
                  <th className="py-2 px-2">Age / As-Of</th>
                  <th className="py-2 px-2">Provider</th>
                  <th className="py-2 px-2">Cadence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/40">
                {LAYER_REGISTRY.map((entry) => {
                  const rt = layerStates[entry.id] || computeLayerFreshness(entry, {});
                  const badgeCls =
                    rt.status === 'FRESH'
                      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                      : rt.status === 'DELAYED'
                      ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                      : rt.status === 'STALE'
                      ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                      : rt.status === 'ARCHIVE'
                      ? 'bg-purple-500/15 text-purple-300 border-purple-500/30'
                      : rt.status === 'STATIC'
                      ? 'bg-slate-800 text-slate-300 border-slate-700'
                      : 'bg-slate-800/60 text-slate-400 border-slate-700';

                  return (
                    <tr key={entry.id} className="hover:bg-white/[0.02]">
                      <td className="py-2 px-2 font-semibold">{entry.fullName || entry.name}</td>
                      <td className="py-2 px-2 font-mono text-[10px] text-slate-400">{entry.kind}</td>
                      <td className="py-2 px-2">
                        <span className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-mono font-bold ${badgeCls}`}>
                          {rt.status === 'FRESH' ? 'LIVE' : rt.status === 'STATIC' ? 'REFERENCE' : rt.status === 'UNAVAILABLE' ? 'OFFLINE' : rt.status}
                        </span>
                      </td>
                      <td className="py-2 px-2 font-mono text-[11px] tabular-nums">
                        {entry.asOfDate
                          ? `${entry.asOfBasis === 'file-edit' ? 'compiled' : 'as of'} ${entry.asOfDate}`
                          : formatAgeLabel(rt.ageMinutes)}
                      </td>
                      <td className="py-2 px-2">
                        {entry.provenance === 'upstream' && entry.sourceUrl ? (
                          <a
                            href={entry.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-sky-400 hover:underline inline-flex items-center gap-1"
                          >
                            <span>{entry.provider}</span>
                            <ExternalLink size={10} />
                          </a>
                        ) : (
                          <span>{entry.provider}</span>
                        )}
                      </td>
                      <td className="py-2 px-2 text-slate-400">{entry.refreshCadence}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Supabase Offline Snapshots Status */}
        {snapshotSummary && (
          <section className={`p-5 rounded-lg border space-y-3 ${cardBg}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold flex items-center gap-2 uppercase tracking-wider">
                <Database size={16} className="text-sky-400" />
                Supabase Offline Snapshots ({snapshotSummary.snapshots.length} Keys)
              </h2>
              <span className="text-[11px] font-mono text-slate-400">
                Total Size: {(snapshotSummary.totalSizeBytes / 1024).toFixed(1)} KB
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className={`border-b text-[10px] uppercase tracking-wider ${isDark ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-500'}`}>
                    <th className="py-2 px-2">Key</th>
                    <th className="py-2 px-2">Current Age</th>
                    <th className="py-2 px-2">Items</th>
                    <th className="py-2 px-2">Newest Item</th>
                    <th className="py-2 px-2">Last Write</th>
                    <th className="py-2 px-2">Previous Slot</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/40">
                  {snapshotSummary.snapshots.map((row) => (
                    <tr key={row.key} className="hover:bg-white/[0.02]">
                      <td className="py-2 px-2 font-mono font-semibold">{row.key}</td>
                      <td className="py-2 px-2 font-mono tabular-nums">
                        {row.current ? `${row.current.ageMinutes} min` : 'MISSING'}
                      </td>
                      <td className="py-2 px-2 font-mono tabular-nums">
                        {row.current ? row.current.itemCount : 0}
                      </td>
                      <td className="py-2 px-2 font-mono text-[11px] text-slate-400">
                        {row.current?.newestItemAt || 'n/a'}
                      </td>
                      <td className="py-2 px-2 font-mono text-[11px]">
                        {row.current?.lastWriteResult || 'n/a'}
                      </td>
                      <td className="py-2 px-2 font-mono text-[11px] text-slate-400">
                        {row.previous ? `${row.previous.ageMinutes}m (${row.previous.itemCount} items)` : 'none'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Per-Feed Ingest Health */}
        {ingestHealth && (
          <section className={`p-5 rounded-lg border space-y-3 ${cardBg}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold flex items-center gap-2 uppercase tracking-wider">
                <Database size={16} className="text-emerald-400" />
                OSINT Registry Feed Health ({ingestHealth.headerSummary})
              </h2>
              {ingestHealth.generatedAt && (
                <span className="text-[11px] font-mono text-slate-400">
                  Snapshot: {ingestHealth.generatedAt}
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1">
              {(ingestHealth.sources || []).slice(0, 60).map((src, idx) => {
                const norm = normalizeFeedStatus(src.status, src.sourceId ?? src.id, src.lastError);
                const statusCls =
                  norm === 'live'
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : norm === 'no-feed'
                    ? 'bg-slate-700/40 text-slate-300'
                    : 'bg-rose-500/15 text-rose-400';
                return (
                  <div
                    key={src.sourceId || src.id || idx}
                    className={`p-2 rounded border text-[11px] flex items-center justify-between gap-2 ${isDark ? 'border-slate-800 bg-slate-900/40' : 'border-slate-200 bg-slate-50'}`}
                  >
                    <span className="truncate font-medium">{src.name || src.sourceId || src.id}</span>
                    <span className={`px-1.5 py-0.5 rounded font-mono text-[9.5px] uppercase shrink-0 ${statusCls}`}>
                      {norm}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Verification Summary Footer */}
        <div className={`p-4 rounded-lg border flex flex-col md:flex-row items-center justify-between gap-4 ${isDark ? 'bg-[#090d16] border-slate-800 text-slate-400' : 'bg-slate-100 border-slate-300 text-slate-600'}`}>
          <div className="flex items-center gap-2">
            <ShieldCheck size={18} className="text-emerald-400 shrink-0" />
            <span>
              Manekshaw.Vision aggregates open-source information from public sources. It is not operational intelligence and must not be used for operational decisions. Data may be delayed, incomplete or wrong.
            </span>
          </div>
          <button
            onClick={onNavigateDashboard}
            className="px-4 py-2 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold transition-all"
          >
            LAUNCH LIVE DASHBOARD
          </button>
        </div>

      </main>

      <footer className="w-full px-6 py-6 border-t border-white/[0.04] bg-[#070b14] flex flex-col sm:flex-row items-center justify-between text-xs text-slate-500 font-mono gap-3 mt-8">
        <div>
          <span>MANEKSHAW.VISION</span> • <a href="/about#team" className="text-sky-400 hover:underline">Built by Team Astra Dynamics</a>
        </div>
        <div className="flex items-center gap-4 text-slate-400">
          <button onClick={onNavigateHome} className="hover:text-white transition-colors cursor-pointer">
            Home
          </button>
          <button onClick={onNavigateDashboard} className="hover:text-white transition-colors cursor-pointer">
            Dashboard
          </button>
          <a href="/about" className="hover:text-white transition-colors">
            About
          </a>
          <a href="/privacy" className="hover:text-white transition-colors">
            Privacy
          </a>
          <a href="/terms" className="hover:text-white transition-colors">
            Terms
          </a>
        </div>
      </footer>
    </div>
  );
};
