import { createHash } from 'crypto';
import { VIDEO_CATALOGUE } from '../src/data/videoCatalogue.js';
import {
  HARD_SUPABASE_TIMEOUT_MS,
  fetchWithTimeout,
  findNewestItemAt,
  isLiveDataStale,
  readSnapshotWithFallback,
  writeSnapshotThrough,
  type SnapshotMeta,
  type SnapshotSource,
} from './_snapshots.js';

import type { VercelRequest, VercelResponse } from './_types';
export type { VercelRequest, VercelResponse };

export interface VideoStreamItem {
  id: string;
  title: string;
  channel: string;
  channelId: string;
  uploadsPlaylistId: string;
  category: string;
  region: string;
  regionGroup: string;
  countryCode: string;
  isLive: boolean;
  isSpecialAnalyst?: boolean;
  tags: string[];
  youtubeId: string;
  externalUrl: string;
  description: string;
  monogram: string;
  streamUrl?: string;
  checkedAt?: string;
}

export type StreamResolutionMode = 'youtube-api' | 'rss-fallback' | 'cached';

// Full directory derived from single source of truth (src/data/videoCatalogue.ts)
const DIRECTORY_STREAMS: VideoStreamItem[] = VIDEO_CATALOGUE.map((item) => ({
  ...item,
  // Unchecked directory entries are not claimed live until verified upstream.
  isLive: false,
}));

function isConfirmedLiveItem(s: VideoStreamItem): boolean {
  return Boolean(
    s.isLive &&
      s.youtubeId &&
      s.youtubeId !== 'videoseries' &&
      !s.youtubeId.startsWith('UU')
  );
}

function summarizeStreams(streams: VideoStreamItem[]) {
  let monitored = 0;
  let liveCount = 0;
  let latestMs = 0;
  for (const s of streams) {
    if (s.checkedAt) {
      monitored++;
      const t = Date.parse(s.checkedAt);
      if (Number.isFinite(t) && t > latestMs) latestMs = t;
    }
    if (isConfirmedLiveItem(s)) liveCount++;
  }
  return {
    totalConfigured: streams.length,
    monitored,
    liveCount,
    standbyCount: Math.max(0, monitored - liveCount),
    lastCheckedAt: latestMs > 0 ? new Date(latestMs).toISOString() : null,
  };
}

/**
 * Batched YouTube Data API live check (50 video IDs per 1 quota unit, never search.list).
 * Only called when server-side YOUTUBE_API_KEY is configured and DB check rows are unavailable.
 */
async function batchCheckLiveViaYouTubeApi(
  streams: VideoStreamItem[],
  apiKey: string
): Promise<VideoStreamItem[] | null> {
  const candidates = streams
    .map((s, idx) => ({ idx, vid: s.youtubeId }))
    .filter(({ vid }) => Boolean(vid && vid.length === 11 && !vid.startsWith('UU')));
  if (candidates.length === 0) return null;

  const liveMap = new Map<string, boolean>();
  const checkedAt = new Date().toISOString();
  let anyOk = false;

  for (let i = 0; i < candidates.length; i += 50) {
    const batch = candidates.slice(i, i + 50);
    const ids = batch.map((b) => b.vid).join(',');
    const url =
      `https://www.googleapis.com/youtube/v3/videos?part=liveStreamingDetails,snippet` +
      `&id=${encodeURIComponent(ids)}&key=${encodeURIComponent(apiKey)}`;
    try {
      const resp = await fetchWithTimeout(url, {}, 3500);
      if (!resp.ok) continue;
      const json = await resp.json();
      if (!Array.isArray(json?.items)) continue;
      anyOk = true;
      for (const item of json.items) {
        const vid = String(item?.id || '');
        if (!vid) continue;
        const broadcastContent = item?.snippet?.liveBroadcastContent;
        const details = item?.liveStreamingDetails;
        const isLive =
          broadcastContent === 'live' ||
          Boolean(details?.actualStartTime && !details?.actualEndTime);
        liveMap.set(vid, isLive);
      }
    } catch {
      // Bound request latency; partial results are still useful.
    }
  }

  if (!anyOk) return null;
  return streams.map((s) =>
    liveMap.has(s.youtubeId)
      ? { ...s, isLive: Boolean(liveMap.get(s.youtubeId)), checkedAt }
      : s
  );
}

function computeETag(payload: unknown): string {
  const content = JSON.stringify(payload);
  const hash = createHash('sha1').update(content).digest('hex').slice(0, 16);
  return `W/"${hash}"`;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // CORS & Edge Caching Headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, If-None-Match');
  res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://fahbbsdgurtwmfjhtxkh.supabase.co';
    const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
    const youtubeApiKey = (process.env.YOUTUBE_API_KEY || '').trim();

    let streams: VideoStreamItem[] = DIRECTORY_STREAMS.map((s) => ({ ...s }));
    let fetchedLive = false;
    let resolutionMode: StreamResolutionMode = 'cached';
    const forceOutage = process.env.SNAPSHOT_TEST_FORCE_OUTAGE === '1';

    if (supabaseKey && !forceOutage) {
      try {
        const headers: Record<string, string> = {
          apikey: supabaseKey,
          Accept: 'application/json'
        };
        if (supabaseKey.split('.').length === 3) {
          headers.Authorization = `Bearer ${supabaseKey}`;
        }
        const resp = await fetchWithTimeout(
          `${supabaseUrl}/rest/v1/youtube_streams?order=checked_at.desc&limit=200`,
          { headers },
          HARD_SUPABASE_TIMEOUT_MS
        );
        if (resp.ok) {
          const raw = await resp.json();
          if (Array.isArray(raw) && raw.length > 0) {
            const dbMap = new Map<string, any>();
            raw.forEach((r: any) => {
              if (r.channel_id) dbMap.set(r.channel_id, r);
              if (r.id) dbMap.set(r.id, r);
            });

            streams = DIRECTORY_STREAMS.map((item) => {
              const live = dbMap.get(item.channelId) || dbMap.get(item.id);
              if (!live) return item;
              return {
                ...item,
                isLive: Boolean(live.is_live),
                youtubeId: live.youtube_id || live.video_id || item.youtubeId,
                streamUrl: live.external_url || item.streamUrl,
                checkedAt: live.checked_at
              };
            });
            fetchedLive = true;
            resolutionMode = youtubeApiKey ? 'youtube-api' : 'rss-fallback';
          }
        }
      } catch (dbErr) {
        console.warn('[API/streams] Supabase query notice:', dbErr);
      }
    }

    let responseSource: SnapshotSource = fetchedLive ? 'live' : 'static-sample';
    let snapshotMeta: SnapshotMeta | undefined;

    if (!fetchedLive && supabaseKey) {
      const snap = await readSnapshotWithFallback(supabaseUrl, supabaseKey, 'streams');
      if (snap && Array.isArray(snap.payload.streams) && snap.payload.streams.length > 0) {
        responseSource = snap.source;
        snapshotMeta = snap.snapshot;
        streams = snap.payload.streams;
        resolutionMode = 'cached';
      }
    }

    if (!fetchedLive && youtubeApiKey && !forceOutage) {
      const ytChecked = await batchCheckLiveViaYouTubeApi(streams, youtubeApiKey);
      if (ytChecked) {
        streams = ytChecked;
        fetchedLive = true;
        responseSource = 'live';
        resolutionMode = 'youtube-api';
      }
    }

    if (!fetchedLive && responseSource === 'static-sample') {
      resolutionMode = 'rss-fallback';
    }

    const summary = {
      ...summarizeStreams(streams),
      totalConfigured: Math.max(DIRECTORY_STREAMS.length, streams.length),
    };
    const newestItemAt = fetchedLive ? findNewestItemAt(streams) : (snapshotMeta?.newestItemAt ?? null);
    const stale = fetchedLive ? isLiveDataStale(newestItemAt) : false;

    const etag = computeETag({
      total: summary.totalConfigured,
      monitored: summary.monitored,
      live: summary.liveCount,
      src: responseSource,
      ids: streams.filter((s) => s.isLive).map((s) => `${s.id}:${s.youtubeId}`),
    });

    res.setHeader('ETag', etag);

    const ifNoneMatch = req.headers?.['if-none-match'];
    if (ifNoneMatch && (ifNoneMatch === etag || String(ifNoneMatch).includes(etag))) {
      return res.status(304).end();
    }

    const responsePayload = {
      status: 'ok',
      success: true,
      source: responseSource,
      dataSource: fetchedLive ? 'supabase' : responseSource === 'static-sample' ? 'fallback' : responseSource,
      isFallback: responseSource === 'static-sample',
      stale,
      resolutionMode,
      ...(snapshotMeta ? { snapshot: snapshotMeta } : {}),
      count: streams.length,
      totalConfigured: summary.totalConfigured,
      monitored: summary.monitored,
      liveCount: summary.liveCount,
      standbyCount: summary.standbyCount,
      lastCheckedAt: summary.lastCheckedAt,
      timestamp: new Date().toISOString(),
      streams
    };

    if (fetchedLive && supabaseKey) {
      const writePromise = writeSnapshotThrough(supabaseUrl, supabaseKey, 'streams', {
        source: 'live',
        dataSource: 'supabase',
        isFallback: false,
        payload: { streams },
      }).catch(() => {});
      const waitUntil = (req as any)?.waitUntil || (globalThis as any)?.__vercel_waitUntil;
      if (typeof waitUntil === 'function') {
        waitUntil(writePromise);
      }
    }

    return res.status(200).json(responsePayload);
  } catch (err: any) {
    // 100% Crash-Proof Guarantee
    console.error('[API/streams] Handler caught error:', err);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-ManVis-Degraded', '1');
    const summary = summarizeStreams(DIRECTORY_STREAMS);
    return res.status(503).json({
      status: 'degraded',
      success: false,
      source: 'static-sample' as SnapshotSource,
      dataSource: 'fallback',
      isFallback: true,
      stale: false,
      resolutionMode: 'cached' as StreamResolutionMode,
      error: err?.message || 'Serverless function fallback',
      count: DIRECTORY_STREAMS.length,
      totalConfigured: summary.totalConfigured,
      monitored: summary.monitored,
      liveCount: summary.liveCount,
      standbyCount: summary.standbyCount,
      lastCheckedAt: summary.lastCheckedAt,
      timestamp: new Date().toISOString(),
      streams: DIRECTORY_STREAMS
    });
  }
}
