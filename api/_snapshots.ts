import { createHash } from 'crypto';
import { z } from 'zod';

export const SNAPSHOT_SCHEMA_VERSION = 1;
export const MAX_SNAPSHOT_BYTES = 800 * 1024; // 800 KB
export const WRITE_THROTTLE_MS = 5 * 60 * 1000; // 5 minutes
export const STALE_LIVE_MINUTES = 90;
export const INGEST_HEARTBEAT_KEY = 'ingest:heartbeat';
export const INGEST_STALE_MINUTES = 75;
export const HARD_SUPABASE_TIMEOUT_MS = 6000;

export interface IngestHeartbeatPayload {
  lastSuccessfulRun: string;
  itemsFetched?: number;
  liveFeeds?: number;
  errorFeeds?: number;
  totalSources?: number;
  runtimeMs?: number;
}

export interface IngestHeartbeatStatus {
  lastSuccessfulRun: string | null;
  ageMinutes: number | null;
  stale: boolean;
}

export function shouldPersistHeartbeat(opts: {
  dryRun: boolean;
  okSourceCount: number;
  failedCount: number;
}): boolean {
  if (opts.dryRun) return false;
  if (opts.okSourceCount <= 0) return false;
  if (opts.failedCount >= opts.okSourceCount) return false;
  return opts.failedCount / opts.okSourceCount <= 0.6;
}

export function evaluateHeartbeatStatus(
  lastSuccessfulRun: string | null | undefined,
  nowMs = Date.now(),
  thresholdMinutes = INGEST_STALE_MINUTES
): IngestHeartbeatStatus {
  if (!lastSuccessfulRun) {
    return { lastSuccessfulRun: null, ageMinutes: null, stale: false };
  }
  const ts = Date.parse(lastSuccessfulRun);
  if (!Number.isFinite(ts)) {
    return { lastSuccessfulRun: null, ageMinutes: null, stale: false };
  }
  const ageMinutes = Math.max(0, Math.round((nowMs - ts) / 60000));
  return {
    lastSuccessfulRun: new Date(ts).toISOString(),
    ageMinutes,
    stale: nowMs - ts > thresholdMinutes * 60 * 1000,
  };
}

export type SnapshotSource = 'live' | 'snapshot' | 'previous-snapshot' | 'static-sample';

export interface SnapshotMeta {
  generatedAt: string;
  ageMinutes: number;
  newestItemAt: string | null;
}

export interface SnapshotRow {
  key: string;
  slot: 'current' | 'previous';
  payload: any;
  schema_version: number;
  item_count: number;
  newest_item_at: string | null;
  generated_at: string;
  checksum: string;
  size_bytes: number;
  last_write_result?: string | null;
}

// ============================================================================
// Zod Schemas per Dataset
// ============================================================================

const FeedItemSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    source: z.string().min(1),
  })
  .passthrough();

export const FeedSnapshotPayloadSchema = z
  .object({
    articles: z.array(FeedItemSchema),
    dispatches: z.array(FeedItemSchema),
    clusters: z.array(z.record(z.string(), z.unknown())).optional().default([]),
    hotspots: z.array(z.record(z.string(), z.unknown())).optional().default([]),
    hotspotScores: z.record(z.string(), z.unknown()).optional().default({}),
    conflictZones: z.array(z.record(z.string(), z.unknown())).optional().default([]),
    conflicts: z.array(z.record(z.string(), z.unknown())).optional().default([]),
    totalInRange: z.number().nullable().optional(),
    hasMore: z.boolean().optional(),
    nextCursor: z.string().nullable().optional(),
    timeRange: z.string().optional(),
  })
  .passthrough();

const StreamItemSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    channel: z.string().min(1),
    channelId: z.string().min(1),
    youtubeId: z.string().min(1),
    isLive: z.boolean(),
  })
  .passthrough();

export const StreamsSnapshotPayloadSchema = z
  .object({
    streams: z.array(StreamItemSchema).min(1),
  })
  .passthrough();

const SensorItemSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    layer: z.string().min(1),
    coordinates: z.tuple([z.number(), z.number()]),
  })
  .passthrough();

export const SensorsSnapshotPayloadSchema = z
  .object({
    items: z.array(SensorItemSchema),
  })
  .passthrough();

export function getSchemaForKey(key: string): z.ZodTypeAny {
  if (key.startsWith('feed:')) return FeedSnapshotPayloadSchema;
  if (key === 'streams') return StreamsSnapshotPayloadSchema;
  if (key === 'earthquakes' || key === 'eonet' || key === 'weather') {
    return SensorsSnapshotPayloadSchema;
  }
  return z.record(z.string(), z.unknown());
}

export function getMinItemsForKey(key: string): number {
  if (key === 'feed:1h') return 1;
  if (key === 'feed:6h') return 1;
  if (key === 'feed:24h') return 3;
  if (key === 'feed:7d') return 5;
  if (key === 'feed:30d') return 5;
  if (key === 'streams') return 5;
  if (key === 'earthquakes' || key === 'eonet' || key === 'weather') return 1;
  return 1;
}

// ============================================================================
// Pure Helpers: Age, Stale, Checksum, Demo Detection, Trimming, Overwrite
// ============================================================================

export function computeAgeMinutes(iso: string | null | undefined, nowMs = Date.now()): number {
  if (!iso) return 0;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 0;
  return Math.max(0, Math.round((nowMs - ts) / 60000));
}

export function isLiveDataStale(
  newestItemAt: string | null | undefined,
  nowMs = Date.now(),
  thresholdMinutes = STALE_LIVE_MINUTES
): boolean {
  if (!newestItemAt) return false;
  const ts = Date.parse(newestItemAt);
  if (!Number.isFinite(ts)) return false;
  return nowMs - ts > thresholdMinutes * 60 * 1000;
}

export function findNewestItemAt(
  items: Array<{
    publishedAt?: string | null;
    timestamp?: string | null;
    updatedAt?: string | null;
    updated_at?: string | null;
    checkedAt?: string | null;
  }>
): string | null {
  let maxMs = 0;
  for (const item of items) {
    const raw = item.publishedAt || item.timestamp || item.updatedAt || item.updated_at || item.checkedAt;
    if (!raw) continue;
    const ts = Date.parse(raw);
    if (Number.isFinite(ts) && ts > maxMs) {
      maxMs = ts;
    }
  }
  return maxMs > 0 ? new Date(maxMs).toISOString() : null;
}

const DEMO_ID_PREFIXES = ['base_', 'news_me_', 'news_ip_', 'news_ee_', 'cls_base_'];

export function containsDemoOrBaselineItems(key: string, payload: any): boolean {
  if (!payload || typeof payload !== 'object') return true;
  if (payload.isFallback === true || payload.dataSource === 'fallback') return true;
  if (payload.source && payload.source !== 'live') return true;

  if (key.startsWith('feed:')) {
    const list = Array.isArray(payload.dispatches) ? payload.dispatches : Array.isArray(payload.articles) ? payload.articles : [];
    for (const item of list) {
      const id = String(item?.id || '');
      if (DEMO_ID_PREFIXES.some((p) => id.startsWith(p))) return true;
      if (item?.timeAgo === 'Offline Archive') return true;
    }
  }
  return false;
}

export function extractItemsForKey(key: string, payload: any): any[] {
  if (!payload || typeof payload !== 'object') return [];
  if (key.startsWith('feed:')) {
    return Array.isArray(payload.dispatches)
      ? payload.dispatches
      : Array.isArray(payload.articles)
      ? payload.articles
      : [];
  }
  if (key === 'streams') {
    return Array.isArray(payload.streams) ? payload.streams : [];
  }
  if (key === 'earthquakes' || key === 'eonet' || key === 'weather') {
    return Array.isArray(payload.items) ? payload.items : [];
  }
  return [];
}

export function computeChecksum(jsonStr: string): string {
  return createHash('sha256').update(jsonStr, 'utf8').digest('hex').slice(0, 32);
}

export function trimSnapshotPayloadToCap(
  key: string,
  payload: Record<string, any>,
  maxBytes = MAX_SNAPSHOT_BYTES
): { payload: Record<string, any>; sizeBytes: number; trimmedCount: number } {
  const clone = JSON.parse(JSON.stringify(payload)) as Record<string, any>;
  let json = JSON.stringify(clone);
  let sizeBytes = Buffer.byteLength(json, 'utf8');
  let trimmedCount = 0;

  if (sizeBytes <= maxBytes) {
    return { payload: clone, sizeBytes, trimmedCount };
  }

  if (key.startsWith('feed:')) {
    const articles: any[] = Array.isArray(clone.articles) ? clone.articles : [];
    const dispatches: any[] = Array.isArray(clone.dispatches) ? clone.dispatches : [];
    // Trim lowest-ranked / oldest items from the tail in batches
    while (sizeBytes > maxBytes && (articles.length > 1 || dispatches.length > 1)) {
      const drop = Math.max(1, Math.floor(Math.max(articles.length, dispatches.length) * 0.1));
      if (articles.length > 1) {
        const nextLen = Math.max(1, articles.length - drop);
        trimmedCount += articles.length - nextLen;
        articles.length = nextLen;
      }
      if (dispatches.length > 1) {
        dispatches.length = Math.max(1, dispatches.length - drop);
      }
      clone.count = dispatches.length;
      json = JSON.stringify(clone);
      sizeBytes = Buffer.byteLength(json, 'utf8');
    }
    if (sizeBytes > maxBytes && Array.isArray(clone.clusters) && clone.clusters.length > 0) {
      clone.clusters = clone.clusters.slice(0, Math.max(1, Math.floor(clone.clusters.length / 2)));
      json = JSON.stringify(clone);
      sizeBytes = Buffer.byteLength(json, 'utf8');
    }
  } else if (key === 'streams' && Array.isArray(clone.streams)) {
    while (sizeBytes > maxBytes && clone.streams.length > 1) {
      clone.streams.pop();
      trimmedCount++;
      json = JSON.stringify(clone);
      sizeBytes = Buffer.byteLength(json, 'utf8');
    }
  } else if (Array.isArray(clone.items)) {
    while (sizeBytes > maxBytes && clone.items.length > 1) {
      const drop = Math.max(1, Math.floor(clone.items.length * 0.1));
      const nextLen = Math.max(1, clone.items.length - drop);
      trimmedCount += clone.items.length - nextLen;
      clone.items.length = nextLen;
      json = JSON.stringify(clone);
      sizeBytes = Buffer.byteLength(json, 'utf8');
    }
  }

  return { payload: clone, sizeBytes, trimmedCount };
}

export interface OverwriteCandidate {
  source?: SnapshotSource;
  dataSource?: string;
  isFallback?: boolean;
  payload: Record<string, any>;
}

export interface OverwriteDecision {
  allow: boolean;
  reason: string;
  itemCount: number;
  newestItemAt: string | null;
  trimmedPayload?: Record<string, any>;
  sizeBytes?: number;
  checksum?: string;
}

export function evaluateSnapshotOverwrite(
  key: string,
  candidate: OverwriteCandidate,
  currentRow: Pick<SnapshotRow, 'item_count' | 'generated_at'> | null,
  nowMs = Date.now()
): OverwriteDecision {
  if (candidate.source && candidate.source !== 'live') {
    return { allow: false, reason: `refused-non-live-source:${candidate.source}`, itemCount: 0, newestItemAt: null };
  }
  if (candidate.isFallback) {
    return { allow: false, reason: 'refused-fallback-response', itemCount: 0, newestItemAt: null };
  }
  if (candidate.dataSource && candidate.dataSource === 'fallback') {
    return { allow: false, reason: 'refused-fallback-datasource', itemCount: 0, newestItemAt: null };
  }
  if (containsDemoOrBaselineItems(key, candidate.payload)) {
    return { allow: false, reason: 'refused-demo-or-baseline-items', itemCount: 0, newestItemAt: null };
  }

  const schema = getSchemaForKey(key);
  const parsed = schema.safeParse(candidate.payload);
  if (!parsed.success) {
    return {
      allow: false,
      reason: `invalid-schema:${parsed.error.issues[0]?.message || 'zod'}`,
      itemCount: 0,
      newestItemAt: null,
    };
  }

  const items = extractItemsForKey(key, candidate.payload);
  const itemCount = items.length;
  const minItems = getMinItemsForKey(key);
  if (itemCount < minItems) {
    return {
      allow: false,
      reason: `below-min-items:${itemCount}<${minItems}`,
      itemCount,
      newestItemAt: null,
    };
  }

  if (currentRow && currentRow.item_count > 0 && currentRow.generated_at) {
    const curAgeMs = nowMs - Date.parse(currentRow.generated_at);
    const twentyFourHoursMs = 24 * 60 * 60 * 1000;
    if (Number.isFinite(curAgeMs) && curAgeMs <= twentyFourHoursMs) {
      const minRequired = Math.floor(currentRow.item_count * 0.5);
      if (itemCount < minRequired) {
        return {
          allow: false,
          reason: `count-drop:${itemCount}<50%-of-${currentRow.item_count}`,
          itemCount,
          newestItemAt: null,
        };
      }
    }
  }

  const { payload: trimmedPayload, sizeBytes } = trimSnapshotPayloadToCap(key, candidate.payload, MAX_SNAPSHOT_BYTES);
  const finalItems = extractItemsForKey(key, trimmedPayload);
  const finalCount = finalItems.length;
  const newestItemAt = findNewestItemAt(finalItems);
  const checksum = computeChecksum(JSON.stringify(trimmedPayload));

  return {
    allow: true,
    reason: 'ok',
    itemCount: finalCount,
    newestItemAt,
    trimmedPayload,
    sizeBytes,
    checksum,
  };
}

export function shouldThrottleWrite(
  currentGeneratedAt: string | null | undefined,
  nowMs = Date.now(),
  throttleMs = WRITE_THROTTLE_MS
): boolean {
  if (!currentGeneratedAt) return false;
  const ts = Date.parse(currentGeneratedAt);
  if (!Number.isFinite(ts)) return false;
  return nowMs - ts < throttleMs;
}

// ============================================================================
// Supabase PostgREST Snapshot Reader & Writer (Hard 6s Timeout)
// ============================================================================

export function buildServiceHeaders(serviceKey: string): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: serviceKey,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (serviceKey.split('.').length === 3) {
    headers.Authorization = `Bearer ${serviceKey}`;
  }
  return headers;
}

export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = HARD_SUPABASE_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export interface SnapshotReadResult {
  source: 'snapshot' | 'previous-snapshot';
  payload: Record<string, any>;
  snapshot: SnapshotMeta;
}

export async function readSnapshotWithFallback(
  supabaseUrl: string,
  serviceKey: string,
  key: string,
  nowMs = Date.now(),
  timeoutMs = HARD_SUPABASE_TIMEOUT_MS
): Promise<SnapshotReadResult | null> {
  if (!supabaseUrl || !serviceKey) return null;
  try {
    const url = `${supabaseUrl}/rest/v1/feed_snapshots?key=eq.${encodeURIComponent(key)}&select=key,slot,payload,schema_version,item_count,newest_item_at,generated_at,checksum,size_bytes`;
    const res = await fetchWithTimeout(url, { headers: buildServiceHeaders(serviceKey) }, timeoutMs);
    if (!res.ok) return null;
    const rows = (await res.json()) as SnapshotRow[];
    if (!Array.isArray(rows) || rows.length === 0) return null;

    const schema = getSchemaForKey(key);
    const current = rows.find((r) => r.slot === 'current');
    const previous = rows.find((r) => r.slot === 'previous');

    for (const [slotRow, source] of [
      [current, 'snapshot'] as const,
      [previous, 'previous-snapshot'] as const,
    ]) {
      if (!slotRow || !slotRow.payload) continue;
      const parsed = schema.safeParse(slotRow.payload);
      if (!parsed.success) continue;
      return {
        source,
        payload: slotRow.payload,
        snapshot: {
          generatedAt: slotRow.generated_at,
          ageMinutes: computeAgeMinutes(slotRow.generated_at, nowMs),
          newestItemAt: slotRow.newest_item_at,
        },
      };
    }
    return null;
  } catch (err) {
    console.warn(`[Snapshots] Read failed for ${key}:`, err);
    return null;
  }
}

export interface WriteSnapshotResult {
  written: boolean;
  reason: string;
  itemCount?: number;
  sizeBytes?: number;
  newestItemAt?: string | null;
}

export async function writeSnapshotThrough(
  supabaseUrl: string,
  serviceKey: string,
  key: string,
  candidate: OverwriteCandidate,
  opts: { force?: boolean; nowMs?: number; timeoutMs?: number } = {}
): Promise<WriteSnapshotResult> {
  if (!supabaseUrl || !serviceKey) {
    return { written: false, reason: 'missing-supabase-credentials' };
  }
  const nowMs = opts.nowMs ?? Date.now();
  const timeoutMs = opts.timeoutMs ?? HARD_SUPABASE_TIMEOUT_MS;
  const headers = buildServiceHeaders(serviceKey);

  try {
    // 1. Read existing current row (including payload only if we need to copy it to previous)
    const getUrl = `${supabaseUrl}/rest/v1/feed_snapshots?key=eq.${encodeURIComponent(key)}&slot=eq.current&select=key,slot,payload,schema_version,item_count,newest_item_at,generated_at,checksum,size_bytes`;
    const getRes = await fetchWithTimeout(getUrl, { headers }, timeoutMs);
    const existingRows = getRes.ok ? ((await getRes.json()) as SnapshotRow[]) : [];
    const currentRow = Array.isArray(existingRows) && existingRows.length > 0 ? existingRows[0] : null;

    // 2. Throttle check
    if (!opts.force && currentRow && shouldThrottleWrite(currentRow.generated_at, nowMs)) {
      return { written: false, reason: 'throttled' };
    }

    // 3. Overwrite guards
    const decision = evaluateSnapshotOverwrite(key, candidate, currentRow, nowMs);
    if (!decision.allow) {
      console.warn(`[Snapshots] Skipping overwrite for ${key}: ${decision.reason}`);
      if (currentRow) {
        await fetchWithTimeout(
          `${supabaseUrl}/rest/v1/feed_snapshots?key=eq.${encodeURIComponent(key)}&slot=eq.current`,
          {
            method: 'PATCH',
            headers: { ...headers, Prefer: 'return=minimal' },
            body: JSON.stringify({ last_write_result: `skipped:${decision.reason}` }),
          },
          timeoutMs
        ).catch(() => {});
      }
      return { written: false, reason: decision.reason };
    }

    // 4. Copy old current -> previous (if current exists)
    if (currentRow) {
      await fetchWithTimeout(
        `${supabaseUrl}/rest/v1/feed_snapshots?on_conflict=key,slot`,
        {
          method: 'POST',
          headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify([
            {
              key,
              slot: 'previous',
              payload: currentRow.payload,
              schema_version: currentRow.schema_version ?? SNAPSHOT_SCHEMA_VERSION,
              item_count: currentRow.item_count,
              newest_item_at: currentRow.newest_item_at,
              generated_at: currentRow.generated_at,
              checksum: currentRow.checksum,
              size_bytes: currentRow.size_bytes,
              last_write_result: currentRow.last_write_result || 'ok',
            },
          ]),
        },
        timeoutMs
      );
    }

    // 5. Overwrite current in place
    const nowIso = new Date(nowMs).toISOString();
    const putRes = await fetchWithTimeout(
      `${supabaseUrl}/rest/v1/feed_snapshots?on_conflict=key,slot`,
      {
        method: 'POST',
        headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify([
          {
            key,
            slot: 'current',
            payload: decision.trimmedPayload,
            schema_version: SNAPSHOT_SCHEMA_VERSION,
            item_count: decision.itemCount,
            newest_item_at: decision.newestItemAt,
            generated_at: nowIso,
            checksum: decision.checksum,
            size_bytes: decision.sizeBytes,
            last_write_result: 'ok',
          },
        ]),
      },
      timeoutMs
    );

    if (!putRes.ok) {
      const errText = await putRes.text().catch(() => '');
      return { written: false, reason: `supabase-upsert-http-${putRes.status}:${errText.slice(0, 100)}` };
    }

    return {
      written: true,
      reason: 'ok',
      itemCount: decision.itemCount,
      sizeBytes: decision.sizeBytes,
      newestItemAt: decision.newestItemAt,
    };
  } catch (err: any) {
    return { written: false, reason: `write-error:${err?.message || 'unknown'}` };
  }
}

export async function readIngestHeartbeat(
  supabaseUrl: string,
  serviceKey: string,
  nowMs = Date.now(),
  timeoutMs = HARD_SUPABASE_TIMEOUT_MS
): Promise<IngestHeartbeatStatus> {
  if (!supabaseUrl || !serviceKey) {
    return { lastSuccessfulRun: null, ageMinutes: null, stale: false };
  }
  try {
    const url = `${supabaseUrl}/rest/v1/feed_snapshots?key=eq.${encodeURIComponent(INGEST_HEARTBEAT_KEY)}&slot=eq.current&select=generated_at,payload`;
    const res = await fetchWithTimeout(url, { headers: buildServiceHeaders(serviceKey) }, timeoutMs);
    if (!res.ok) return { lastSuccessfulRun: null, ageMinutes: null, stale: false };
    const rows = (await res.json()) as Array<{ generated_at?: string; payload?: { lastSuccessfulRun?: string } }>;
    const row = Array.isArray(rows) ? rows[0] : undefined;
    const rawIso = row?.payload?.lastSuccessfulRun || row?.generated_at || null;
    return evaluateHeartbeatStatus(rawIso, nowMs);
  } catch (err) {
    console.warn('[Snapshots] Heartbeat read failed:', err);
    return { lastSuccessfulRun: null, ageMinutes: null, stale: false };
  }
}

export async function writeIngestHeartbeat(
  supabaseUrl: string,
  serviceKey: string,
  payload: IngestHeartbeatPayload,
  opts: { timeoutMs?: number } = {}
): Promise<{ written: boolean; reason: string }> {
  if (!supabaseUrl || !serviceKey) {
    return { written: false, reason: 'missing-supabase-credentials' };
  }
  const timeoutMs = opts.timeoutMs ?? HARD_SUPABASE_TIMEOUT_MS;
  const headers = buildServiceHeaders(serviceKey);
  const json = JSON.stringify(payload);
  try {
    const res = await fetchWithTimeout(
      `${supabaseUrl}/rest/v1/feed_snapshots?on_conflict=key,slot`,
      {
        method: 'POST',
        headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify([
          {
            key: INGEST_HEARTBEAT_KEY,
            slot: 'current',
            payload,
            schema_version: SNAPSHOT_SCHEMA_VERSION,
            item_count: Number(payload.itemsFetched ?? 0),
            newest_item_at: null,
            generated_at: payload.lastSuccessfulRun,
            checksum: computeChecksum(json),
            size_bytes: Buffer.byteLength(json, 'utf8'),
            last_write_result: 'ok',
          },
        ]),
      },
      timeoutMs
    );
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { written: false, reason: `supabase-heartbeat-http-${res.status}:${errText.slice(0, 100)}` };
    }
    return { written: true, reason: 'ok' };
  } catch (err: any) {
    return { written: false, reason: `heartbeat-write-error:${err?.message || 'unknown'}` };
  }
}

export async function listSnapshotStatuses(
  supabaseUrl: string,
  serviceKey: string,
  nowMs = Date.now(),
  timeoutMs = HARD_SUPABASE_TIMEOUT_MS
): Promise<{
  rows: Array<{
    key: string;
    slot: 'current' | 'previous';
    ageMinutes: number;
    itemCount: number;
    newestItemAt: string | null;
    generatedAt: string;
    sizeBytes: number;
    lastWriteResult: string;
  }>;
  totalBytes: number;
}> {
  if (!supabaseUrl || !serviceKey) return { rows: [], totalBytes: 0 };
  const url = `${supabaseUrl}/rest/v1/feed_snapshots?select=key,slot,item_count,newest_item_at,generated_at,size_bytes,last_write_result&order=key.asc,slot.asc`;
  const res = await fetchWithTimeout(url, { headers: buildServiceHeaders(serviceKey) }, timeoutMs);
  if (!res.ok) return { rows: [], totalBytes: 0 };
  const raw = (await res.json()) as Array<Omit<SnapshotRow, 'payload' | 'checksum' | 'schema_version'>>;
  if (!Array.isArray(raw)) return { rows: [], totalBytes: 0 };

  let totalBytes = 0;
  const rows = raw.map((r) => {
    const sizeBytes = Number(r.size_bytes || 0);
    totalBytes += sizeBytes;
    return {
      key: r.key,
      slot: r.slot,
      ageMinutes: computeAgeMinutes(r.generated_at, nowMs),
      itemCount: Number(r.item_count || 0),
      newestItemAt: r.newest_item_at || null,
      generatedAt: r.generated_at,
      sizeBytes,
      lastWriteResult: r.last_write_result || 'ok',
    };
  });

  return { rows, totalBytes };
}
