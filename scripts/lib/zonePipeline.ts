/**
 * Zone alert pipeline: poll sources, store genuinely new events, match them to users' zones, and send one digest
 * per channel. All I/O goes through ZoneStore / senders so the whole flow is testable in memory.
 */
import { pointInZone, zoneBBox, type ZoneShape } from '../../src/lib/geofence';
import { DAILY_MESSAGE_CAP, type Digest, type SendResult, type ZoneHit } from './notify';
import type { EventKind, EventSource, ZoneEvent } from './zoneSources';

export type ChannelKind = 'email' | 'telegram' | 'discord';

export interface ZoneRow {
  id: string;
  user_id: string;
  name: string;
  shape: ZoneShape;
  event_types: EventKind[];
  min_magnitude: number;
  enabled: boolean;
}
export interface ChannelRow {
  id: string;
  user_id: string;
  kind: ChannelKind;
  secret: string; // email address / telegram chat id / discord webhook URL. Server-side only.
  verified: boolean;
  enabled: boolean;
  consecutive_failures: number;
}
export interface NotificationRow {
  id: string;
  zone_id: string;
  event_id: string;
  channel_id: string;
  user_id: string;
  attempts: number;
}
export interface PendingItem { notification: NotificationRow; zone: ZoneRow | undefined; event: StoredEvent | undefined; channel: ChannelRow | undefined }
export type StoredEvent = Pick<ZoneEvent, 'id' | 'kind' | 'title' | 'occurredAt' | 'url' | 'lat' | 'lon'>;

export interface ZoneStore {
  getState(key: string): Promise<string | null>;
  setState(key: string, value: string): Promise<void>;
  /** Inserts events, ignoring ones already stored, and returns only the ones that were actually new. */
  insertNewEvents(events: ZoneEvent[]): Promise<ZoneEvent[]>;
  loadZones(): Promise<ZoneRow[]>;
  loadChannels(userIds: string[]): Promise<ChannelRow[]>;
  insertNotifications(rows: Array<Omit<NotificationRow, 'id' | 'attempts'>>): Promise<void>;
  loadPending(limit: number): Promise<PendingItem[]>;
  markNotifications(ids: string[], status: 'sent' | 'failed' | 'skipped' | 'expired', error?: string): Promise<void>;
  /** Adds one attempt to each row; rows reaching maxAttempts become failed. */
  recordFailure(ids: string[], error: string, maxAttempts: number): Promise<void>;
  updateChannel(id: string, patch: { enabled?: boolean; last_status?: string; last_error?: string | null; last_sent_at?: string; consecutive_failures?: number }): Promise<void>;
  sentCountSince(channelId: string, sinceIso: string): Promise<number>;
  housekeeping(nowIso: string): Promise<void>;
}

export interface SourceAdapter {
  name: EventSource;
  run(state: { get(key: string): Promise<string | null> }): Promise<{ events: ZoneEvent[]; cursor?: string } | null>;
}

export interface PipelineDeps {
  store: ZoneStore;
  sources: SourceAdapter[];
  send: Record<ChannelKind, (channel: ChannelRow, digest: Digest) => Promise<SendResult>>;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  log?: (msg: string) => void;
}

export interface RunStats {
  sources: Record<string, { fetched: number; inserted: number; seeded: boolean; error?: string }>;
  matched: number;
  planned: number;
  messages: number;
  sent: number;
  failed: number;
  skippedCap: number;
  channelsDisabled: number;
}

const MAX_ATTEMPTS = 3;
const PENDING_BATCH = 800;
const CHANNEL_FAILURES_BEFORE_DISABLE = 5;
const MAX_INLINE_RETRY_SEC = 20;

/** Which zones does each event fall in? Cheap bbox check first, then exact geometry. */
export function matchEvents(events: ZoneEvent[], zones: ZoneRow[]): Array<{ zone: ZoneRow; event: ZoneEvent }> {
  const prepared = zones.filter((z) => z.enabled).map((z) => ({ z, bbox: zoneBBox(z.shape) }));
  const out: Array<{ zone: ZoneRow; event: ZoneEvent }> = [];
  for (const ev of events) {
    for (const { z, bbox } of prepared) {
      if (!z.event_types.includes(ev.kind)) continue;
      if (ev.kind === 'earthquake' && (ev.magnitude ?? 0) < z.min_magnitude) continue;
      // bbox longitudes may be unwrapped beyond +-180: test the event at its three 360-degree copies
      const inBox = [0, -360, 360].some((sh) => ev.lon + sh >= bbox[0] && ev.lon + sh <= bbox[2]) && ev.lat >= bbox[1] && ev.lat <= bbox[3];
      if (!inBox) continue;
      if (pointInZone([ev.lon, ev.lat], z.shape)) out.push({ zone: z, event: ev });
    }
  }
  return out;
}

export function buildDigest(items: PendingItem[]): Digest {
  const byZone = new Map<string, ZoneHit>();
  for (const it of items) {
    if (!it.zone || !it.event) continue;
    const hit = byZone.get(it.zone.id) ?? { zoneName: it.zone.name, events: [] };
    hit.events.push({ id: it.event.id, kind: it.event.kind, title: it.event.title, occurredAt: it.event.occurredAt, url: it.event.url, lat: it.event.lat, lon: it.event.lon });
    byZone.set(it.zone.id, hit);
  }
  const groups = [...byZone.values()].sort((a, b) => a.zoneName.localeCompare(b.zoneName));
  for (const g of groups) g.events.sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));
  return { groups };
}

export async function runZoneAlerts(deps: PipelineDeps): Promise<RunStats> {
  const { store, sources, send } = deps;
  const now = deps.now ?? (() => new Date());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const log = deps.log ?? (() => {});
  const stats: RunStats = { sources: {}, matched: 0, planned: 0, messages: 0, sent: 0, failed: 0, skippedCap: 0, channelsDisabled: 0 };

  await store.housekeeping(now().toISOString());

  /* 1) Poll sources. One failing source never blocks the others. */
  const fresh: ZoneEvent[] = [];
  for (const src of sources) {
    const st = (stats.sources[src.name] = { fetched: 0, inserted: 0, seeded: false } as RunStats['sources'][string]);
    try {
      const r = await src.run({ get: (k) => store.getState(`${src.name}:${k}`) });
      if (!r) continue;
      st.fetched = r.events.length;
      const inserted = await store.insertNewEvents(r.events);
      st.inserted = inserted.length;
      // First ever successful poll of a source only fills the table: everything in it is "old news", not an alert.
      if ((await store.getState(`seeded:${src.name}`)) !== '1') {
        await store.setState(`seeded:${src.name}`, '1');
        st.seeded = true;
        log(`${src.name}: first run, seeded ${inserted.length} events without alerting`);
      } else {
        fresh.push(...inserted);
      }
      if (r.cursor) await store.setState(`${src.name}:cursor`, r.cursor);
    } catch (e) {
      st.error = (e as Error).message;
      log(`${src.name}: FAILED ${st.error}`);
    }
  }

  /* 2) Match new events against zones and queue one notification per (zone, event, channel). */
  if (fresh.length) {
    const zones = await store.loadZones();
    const matches = matchEvents(fresh, zones);
    stats.matched = matches.length;
    if (matches.length) {
      const channels = (await store.loadChannels([...new Set(matches.map((m) => m.zone.user_id))])).filter((c) => c.enabled && c.verified);
      const rows: Array<{ zone_id: string; event_id: string; channel_id: string; user_id: string }> = [];
      for (const m of matches) {
        for (const c of channels) {
          if (c.user_id === m.zone.user_id) rows.push({ zone_id: m.zone.id, event_id: m.event.id, channel_id: c.id, user_id: c.user_id });
        }
      }
      stats.planned = rows.length;
      if (rows.length) await store.insertNotifications(rows);
    }
  }

  /* 3) Deliver everything pending (new rows and retries), one message per channel. */
  const pending = await store.loadPending(PENDING_BATCH);
  const byChannel = new Map<string, PendingItem[]>();
  for (const p of pending) {
    const list = byChannel.get(p.notification.channel_id) ?? [];
    list.push(p);
    byChannel.set(p.notification.channel_id, list);
  }

  for (const [channelId, items] of byChannel) {
    const ids = items.map((i) => i.notification.id);
    const channel = items[0].channel;
    if (!channel || !channel.enabled || !channel.verified) {
      await store.markNotifications(ids, 'skipped', 'channel missing, disabled or unverified');
      continue;
    }
    const since = new Date(now().getTime() - 24 * 3600000).toISOString();
    if ((await store.sentCountSince(channelId, since)) >= (DAILY_MESSAGE_CAP[channel.kind] ?? 12)) {
      stats.skippedCap++; // stays pending; becomes a digest in a later run, or expires after 24h
      continue;
    }
    const digest = buildDigest(items);
    if (!digest.groups.length) {
      await store.markNotifications(ids, 'skipped', 'zone or event no longer exists');
      continue;
    }

    stats.messages++;
    let result = await send[channel.kind](channel, digest);
    if (!result.ok && result.retryable && (result.retryAfterSec ?? 0) > 0 && (result.retryAfterSec ?? 0) <= MAX_INLINE_RETRY_SEC) {
      await sleep((result.retryAfterSec as number) * 1000);
      result = await send[channel.kind](channel, digest);
    }

    if (result.ok) {
      stats.sent++;
      await store.markNotifications(ids, 'sent');
      await store.updateChannel(channelId, { last_status: 'ok', last_error: null, last_sent_at: now().toISOString(), consecutive_failures: 0 });
    } else if (result.disableChannel) {
      stats.channelsDisabled++;
      await store.markNotifications(ids, 'skipped', `channel disabled: ${result.error}`);
      await store.updateChannel(channelId, { enabled: false, last_status: 'disabled', last_error: result.error ?? 'destination no longer valid' });
      log(`channel ${channelId} (${channel.kind}) disabled: ${result.error}`);
    } else if (result.operatorError) {
      // Our configuration is wrong. Keep the alerts pending (they expire after 24h) and do not touch the user's channel.
      log(`channel ${channelId} (${channel.kind}) not sent, operator problem: ${result.error}`);
    } else {
      stats.failed++;
      const failures = channel.consecutive_failures + 1;
      await store.recordFailure(ids, result.error ?? 'send failed', result.retryable ? MAX_ATTEMPTS : 1);
      await store.updateChannel(channelId, {
        last_status: 'error',
        last_error: result.error ?? 'send failed',
        consecutive_failures: failures,
        ...(failures >= CHANNEL_FAILURES_BEFORE_DISABLE ? { enabled: false } : {}),
      });
      if (failures >= CHANNEL_FAILURES_BEFORE_DISABLE) stats.channelsDisabled++;
    }
  }
  return stats;
}
