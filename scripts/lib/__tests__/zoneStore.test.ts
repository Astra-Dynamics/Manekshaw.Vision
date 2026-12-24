import { describe, expect, it } from 'vitest';
import { createSupabaseZoneStore } from '../zoneStore';
import type { ZoneEvent } from '../zoneSources';

interface Call { method: string; url: string; headers: Record<string, string>; body: any }

function fakeDb(responder: (c: Call) => { status?: number; body?: unknown; headers?: Record<string, string> }) {
  const calls: Call[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    const call: Call = { method: String(init?.method || 'GET'), url: String(url), headers: (init?.headers || {}) as Record<string, string>, body: init?.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    const r = responder(call);
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status ?? 200, headers: r.headers });
  }) as unknown as typeof fetch;
  return { calls, store: createSupabaseZoneStore('https://x.supabase.co', 'a.b.c', f) };
}
const ev = (id: string): ZoneEvent => ({ id, source: 'usgs', kind: 'earthquake', lon: 1, lat: 2, occurredAt: '2026-12-23T00:00:00.000Z', magnitude: 5, title: 't', url: null, detail: {} });

describe('Supabase zone store', () => {
  it('authenticates with the service key', async () => {
    const { calls, store } = fakeDb(() => ({ body: [] }));
    await store.getState('k');
    expect(calls[0].headers.apikey).toBe('a.b.c');
    expect(calls[0].headers.Authorization).toBe('Bearer a.b.c');
  });

  it('returns only the events the database says were newly inserted', async () => {
    const { calls, store } = fakeDb(() => ({ body: [{ id: 'usgs:new' }] })); // PostgREST returns just the inserted rows
    const fresh = await store.insertNewEvents([ev('usgs:old'), ev('usgs:new')]);
    expect(fresh.map((e) => e.id)).toEqual(['usgs:new']);
    expect(calls[0].headers.Prefer).toBe('resolution=ignore-duplicates,return=representation');
    expect(calls[0].url).toContain('zone_events?on_conflict=id');
    expect(calls[0].body[0]).toMatchObject({ id: 'usgs:old', occurred_at: '2026-12-23T00:00:00.000Z', magnitude: 5 });
  });

  it('inserts large event batches in chunks of 500', async () => {
    const { calls, store } = fakeDb(() => ({ body: [] }));
    await store.insertNewEvents(Array.from({ length: 1200 }, (_, i) => ev(`usgs:${i}`)));
    expect(calls.map((c) => c.body.length)).toEqual([500, 500, 200]);
  });

  it('skips zones whose stored shape is invalid instead of failing the run', async () => {
    const good = { id: 'g', user_id: 'u', name: 'ok', enabled: true, event_types: ['earthquake'], min_magnitude: '4.5', shape: { type: 'circle', center: [56, 26], radiusKm: 100 } };
    const bad = { ...good, id: 'b', shape: { type: 'polygon', ring: [[0, 0], [2, 2], [2, 0], [0, 2]] } }; // bow-tie
    const logs: string[] = [];
    const calls: string[] = [];
    const f = (async (url: string) => { calls.push(String(url)); return new Response(JSON.stringify([good, bad])); }) as unknown as typeof fetch;
    const store = createSupabaseZoneStore('https://x.supabase.co', 'k', f, (m) => logs.push(m));
    const zones = await store.loadZones();
    expect(zones.map((z) => z.id)).toEqual(['g']);
    expect(zones[0].min_magnitude).toBe(4.5); // numeric column arrives as a string
    expect(logs[0]).toMatch(/skipping zone b/);
  });

  it('loads only verified, enabled channels and quotes ids safely in the query', async () => {
    const { calls, store } = fakeDb(() => ({ body: [] }));
    await store.loadChannels(['u1', 'u"2']);
    expect(calls[0].url).toContain('verified=eq.true&enabled=eq.true');
    expect(decodeURIComponent(calls[0].url)).toContain('user_id=in.("u1","u2")');
  });

  it('inserts notifications ignoring duplicates (the ledger guarantee)', async () => {
    const { calls, store } = fakeDb(() => ({}));
    await store.insertNotifications([{ zone_id: 'z', event_id: 'e', channel_id: 'c', user_id: 'u' }]);
    expect(calls[0].url).toContain('on_conflict=zone_id,event_id,channel_id');
    expect(calls[0].headers.Prefer).toBe('resolution=ignore-duplicates,return=minimal');
  });

  it('assembles pending items by joining zones, events and channels', async () => {
    const { store } = fakeDb((c) => {
      if (c.url.includes('zone_notifications?status=eq.pending')) return { body: [{ id: 'n1', zone_id: 'z1', event_id: 'usgs:a', channel_id: 'c1', user_id: 'u1', attempts: 1 }] };
      if (c.url.includes('alert_zones?')) return { body: [{ id: 'z1', user_id: 'u1', name: 'Hormuz', shape: { type: 'circle', center: [56, 26], radiusKm: 100 }, event_types: ['earthquake'], min_magnitude: '4.5', enabled: true }] };
      if (c.url.includes('zone_events?')) return { body: [{ id: 'usgs:a', kind: 'earthquake', title: 'M5', occurred_at: '2026-12-23T00:00:00Z', url: null, lat: 26, lon: 56 }] };
      if (c.url.includes('alert_channels?')) return { body: [{ id: 'c1', user_id: 'u1', kind: 'telegram', secret: '777', verified: true, enabled: true, consecutive_failures: 0 }] };
      return { body: [] };
    });
    const [p] = await store.loadPending(100);
    expect(p.zone?.name).toBe('Hormuz');
    expect(p.zone?.min_magnitude).toBe(4.5);
    expect(p.event).toMatchObject({ id: 'usgs:a', occurredAt: '2026-12-23T00:00:00Z' });
    expect(p.channel?.secret).toBe('777');
    expect(p.notification.attempts).toBe(1);
  });

  it('marks a delivered digest with one shared timestamp, so the daily cap counts messages not rows', async () => {
    const { calls, store } = fakeDb(() => ({}));
    await store.markNotifications(['a', 'b', 'c'], 'sent');
    expect(calls).toHaveLength(1);
    expect(calls[0].body.status).toBe('sent');
    expect(typeof calls[0].body.sent_at).toBe('string');
    const sentAt = ['t1', 't1', 't1', 't2'];
    const counter = fakeDb(() => ({ body: sentAt.map((s) => ({ sent_at: s })) }));
    expect(await counter.store.sentCountSince('c1', '2026-12-22T00:00:00Z')).toBe(2);
  });

  it('records failures by incrementing each row, failing the ones that hit the limit', async () => {
    const { calls, store } = fakeDb((c) => (c.method === 'GET' ? { body: [{ id: 'a', attempts: 0 }, { id: 'b', attempts: 2 }, { id: 'c', attempts: 2 }] } : {}));
    await store.recordFailure(['a', 'b', 'c'], 'boom', 3);
    const patches = calls.filter((c) => c.method === 'PATCH').map((c) => c.body);
    expect(patches).toContainEqual({ attempts: 1, error: 'boom' });
    expect(patches).toContainEqual({ attempts: 3, error: 'boom', status: 'failed' });
  });

  it('housekeeping expires stale pending rows and deletes events older than 30 days', async () => {
    const { calls, store } = fakeDb(() => ({}));
    await store.housekeeping('2026-12-23T12:00:00.000Z');
    expect(calls[0].method).toBe('PATCH');
    expect(decodeURIComponent(calls[0].url)).toContain('status=eq.pending&created_at=lt.2026-12-22T12:00:00.000Z');
    expect(calls[0].body).toEqual({ status: 'expired' });
    expect(calls[1].method).toBe('DELETE');
    expect(decodeURIComponent(calls[1].url)).toContain('first_seen_at=lt.2026-11-23T12:00:00.000Z');
  });

  it('surfaces database errors with the table and status', async () => {
    const { store } = fakeDb(() => ({ status: 401, body: { message: 'bad key' } }));
    await expect(store.loadZones()).rejects.toThrow(/alert_zones.*401/);
  });
});
