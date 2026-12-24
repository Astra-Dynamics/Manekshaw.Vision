/** Supabase (PostgREST) implementation of ZoneStore. Uses the service role key; never runs in the browser. */
import { validateShape } from '../../src/lib/geofence';
import type { ChannelRow, NotificationRow, PendingItem, StoredEvent, ZoneRow, ZoneStore } from './zonePipeline';
import type { ZoneEvent } from './zoneSources';

const chunk = <T>(a: T[], n: number): T[][] => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const inList = (ids: string[]) => `in.(${ids.map((i) => `"${i.replace(/"/g, '')}"`).join(',')})`;

export function createSupabaseZoneStore(supabaseUrl: string, serviceKey: string, f: typeof fetch = fetch, log: (m: string) => void = () => {}): ZoneStore {
  const base = `${supabaseUrl.replace(/\/$/, '')}/rest/v1`;
  const headers: Record<string, string> = { apikey: serviceKey, 'Content-Type': 'application/json' };
  if (serviceKey.split('.').length === 3) headers.Authorization = `Bearer ${serviceKey}`;

  async function call(method: string, path: string, body?: unknown, prefer?: string, extra: Record<string, string> = {}): Promise<Response> {
    const res = await f(`${base}/${path}`, {
      method,
      headers: { ...headers, ...(prefer ? { Prefer: prefer } : {}), ...extra },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) throw new Error(`${method} ${path.split('?')[0]} failed: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    return res;
  }
  const getJson = async <T>(path: string): Promise<T[]> => (await (await call('GET', path)).json()) as T[];

  return {
    async getState(key) {
      const rows = await getJson<{ value: string }>(`zone_source_state?key=eq.${encodeURIComponent(key)}&select=value`);
      return rows[0]?.value ?? null;
    },
    async setState(key, value) {
      await call('POST', 'zone_source_state?on_conflict=key', { key, value, updated_at: new Date().toISOString() }, 'resolution=merge-duplicates,return=minimal');
    },
    async insertNewEvents(events) {
      const inserted = new Set<string>();
      for (const part of chunk(events, 500)) {
        const rows = part.map((e) => ({
          id: e.id, source: e.source, kind: e.kind, lon: e.lon, lat: e.lat, occurred_at: e.occurredAt,
          magnitude: e.magnitude, title: e.title, url: e.url, detail: e.detail,
        }));
        // ignore-duplicates + return=representation returns ONLY the rows that were actually inserted
        const res = await call('POST', 'zone_events?on_conflict=id&select=id', rows, 'resolution=ignore-duplicates,return=representation');
        for (const r of (await res.json()) as Array<{ id: string }>) inserted.add(r.id);
      }
      return events.filter((e) => inserted.has(e.id));
    },
    async loadZones() {
      const rows = await getJson<ZoneRow>('alert_zones?enabled=eq.true&select=id,user_id,name,shape,event_types,min_magnitude,enabled&limit=5000');
      return rows
        .map((z) => ({ ...z, min_magnitude: Number(z.min_magnitude) }))
        .filter((z) => {
          const ok = validateShape(z.shape).ok;
          if (!ok) log(`skipping zone ${z.id}: invalid shape`);
          return ok;
        });
    },
    async loadChannels(userIds) {
      const out: ChannelRow[] = [];
      for (const part of chunk(userIds, 80)) {
        out.push(...(await getJson<ChannelRow>(`alert_channels?user_id=${inList(part)}&verified=eq.true&enabled=eq.true&select=id,user_id,kind,secret,verified,enabled,consecutive_failures`)));
      }
      return out;
    },
    async insertNotifications(rows) {
      for (const part of chunk(rows, 500)) await call('POST', 'zone_notifications?on_conflict=zone_id,event_id,channel_id', part, 'resolution=ignore-duplicates,return=minimal');
    },
    async loadPending(limit) {
      const notes = await getJson<NotificationRow>(`zone_notifications?status=eq.pending&order=created_at.asc&limit=${limit}&select=id,zone_id,event_id,channel_id,user_id,attempts`);
      if (!notes.length) return [];
      const fetchByIds = async <T extends { id: string }>(table: string, cols: string, ids: string[]) => {
        const map = new Map<string, T>();
        for (const part of chunk([...new Set(ids)], 80)) for (const r of await getJson<T>(`${table}?id=${inList(part)}&select=${cols}`)) map.set(r.id, r);
        return map;
      };
      const zones = await fetchByIds<any>('alert_zones', 'id,user_id,name,shape,event_types,min_magnitude,enabled', notes.map((n) => n.zone_id));
      const events = await fetchByIds<any>('zone_events', 'id,kind,title,occurred_at,url,lat,lon', notes.map((n) => n.event_id));
      const channels = await fetchByIds<ChannelRow>('alert_channels', 'id,user_id,kind,secret,verified,enabled,consecutive_failures', notes.map((n) => n.channel_id));
      return notes.map((n): PendingItem => {
        const e = events.get(n.event_id);
        const z = zones.get(n.zone_id);
        return {
          notification: n,
          zone: z ? { ...z, min_magnitude: Number(z.min_magnitude) } : undefined,
          event: e ? ({ id: e.id, kind: e.kind, title: e.title, occurredAt: e.occurred_at, url: e.url, lat: e.lat, lon: e.lon } as StoredEvent) : undefined,
          channel: channels.get(n.channel_id),
        };
      });
    },
    async markNotifications(ids, status, error) {
      const sent_at = status === 'sent' ? new Date().toISOString() : undefined; // one timestamp per digest: counts as one message
      for (const part of chunk(ids, 80)) await call('PATCH', `zone_notifications?id=${inList(part)}`, { status, error: error ?? null, ...(sent_at ? { sent_at } : {}) }, 'return=minimal');
    },
    async recordFailure(ids, error, maxAttempts) {
      const rows: Array<{ id: string; attempts: number }> = [];
      for (const part of chunk(ids, 80)) rows.push(...(await getJson<{ id: string; attempts: number }>(`zone_notifications?id=${inList(part)}&select=id,attempts`)));
      const byNext = new Map<number, string[]>();
      for (const r of rows) byNext.set(r.attempts + 1, [...(byNext.get(r.attempts + 1) ?? []), r.id]);
      for (const [attempts, group] of byNext) {
        for (const part of chunk(group, 80)) {
          await call('PATCH', `zone_notifications?id=${inList(part)}`, { attempts, error, ...(attempts >= maxAttempts ? { status: 'failed' } : {}) }, 'return=minimal');
        }
      }
    },
    async updateChannel(id, patch) {
      await call('PATCH', `alert_channels?id=eq.${encodeURIComponent(id)}`, patch, 'return=minimal');
    },
    async sentCountSince(channelId, sinceIso) {
      const rows = await getJson<{ sent_at: string }>(`zone_notifications?channel_id=eq.${encodeURIComponent(channelId)}&status=eq.sent&sent_at=gte.${encodeURIComponent(sinceIso)}&select=sent_at&limit=1000`);
      return new Set(rows.map((r) => r.sent_at)).size; // one timestamp per delivered digest
    },
    async housekeeping(nowIso) {
      const now = Date.parse(nowIso);
      const expire = new Date(now - 24 * 3600000).toISOString();
      const old = new Date(now - 30 * 86400000).toISOString();
      await call('PATCH', `zone_notifications?status=eq.pending&created_at=lt.${encodeURIComponent(expire)}`, { status: 'expired' }, 'return=minimal');
      await call('DELETE', `zone_events?first_seen_at=lt.${encodeURIComponent(old)}`, undefined, 'return=minimal'); // cascades to notifications
    },
  };
}
