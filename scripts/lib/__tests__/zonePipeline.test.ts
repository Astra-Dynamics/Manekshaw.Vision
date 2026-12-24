import { describe, expect, it } from 'vitest';
import { buildDigest, matchEvents, runZoneAlerts, type ChannelRow, type NotificationRow, type PendingItem, type SourceAdapter, type StoredEvent, type ZoneRow, type ZoneStore } from '../zonePipeline';
import type { SendResult } from '../notify';
import type { ZoneEvent } from '../zoneSources';

/* ---------- in-memory store ---------- */
class MemStore implements ZoneStore {
  state = new Map<string, string>();
  events = new Map<string, StoredEvent>();
  zones: ZoneRow[] = [];
  channels: ChannelRow[] = [];
  notes: Array<NotificationRow & { status: string; error?: string; created: string; sentAt?: string }> = [];
  messages: Array<{ channelId: string; at: string }> = []; // one entry per delivered digest, whatever its row count
  clock = new Date('2026-12-23T12:00:00Z');
  n = 0;
  async getState(k: string) { return this.state.get(k) ?? null; }
  async setState(k: string, v: string) { this.state.set(k, v); }
  async insertNewEvents(evs: ZoneEvent[]) {
    const fresh = evs.filter((e) => !this.events.has(e.id));
    fresh.forEach((e) => this.events.set(e.id, e));
    return fresh;
  }
  async loadZones() { return this.zones; }
  async loadChannels(userIds: string[]) { return this.channels.filter((c) => userIds.includes(c.user_id)); }
  async insertNotifications(rows: Array<Omit<NotificationRow, 'id' | 'attempts'>>) {
    for (const r of rows) {
      if (this.notes.some((x) => x.zone_id === r.zone_id && x.event_id === r.event_id && x.channel_id === r.channel_id)) continue;
      this.notes.push({ ...r, id: `n${++this.n}`, attempts: 0, status: 'pending', created: this.clock.toISOString() });
    }
  }
  async loadPending(limit: number): Promise<PendingItem[]> {
    return this.notes.filter((n) => n.status === 'pending').slice(0, limit).map((n) => ({
      notification: n, zone: this.zones.find((z) => z.id === n.zone_id), event: this.events.get(n.event_id), channel: this.channels.find((c) => c.id === n.channel_id),
    }));
  }
  async markNotifications(ids: string[], status: any, error?: string) {
    for (const n of this.notes) if (ids.includes(n.id)) { n.status = status; n.error = error; if (status === 'sent') n.sentAt = this.clock.toISOString(); }
    if (status === 'sent') this.messages.push({ channelId: this.notes.find((n) => n.id === ids[0])!.channel_id, at: this.clock.toISOString() });
  }
  async recordFailure(ids: string[], error: string, max: number) {
    for (const n of this.notes) if (ids.includes(n.id)) { n.attempts++; n.error = error; if (n.attempts >= max) n.status = 'failed'; }
  }
  async updateChannel(id: string, patch: any) { Object.assign(this.channels.find((c) => c.id === id)!, patch); }
  async sentCountSince(channelId: string, since: string) { return this.messages.filter((m) => m.channelId === channelId && m.at >= since).length; }
  async housekeeping(nowIso: string) {
    const cutoff = new Date(Date.parse(nowIso) - 24 * 3600000).toISOString();
    for (const n of this.notes) if (n.status === 'pending' && n.created < cutoff) n.status = 'expired';
  }
}

const HORMUZ: ZoneRow = { id: 'z1', user_id: 'u1', name: 'Hormuz', enabled: true, event_types: ['earthquake', 'acled', 'gps_jamming'], min_magnitude: 4.5,
  shape: { type: 'polygon', ring: [[55.5, 25.5], [57.5, 25.5], [57.5, 27.2], [55.5, 27.2]] } };
const tg = (over: Partial<ChannelRow> = {}): ChannelRow => ({ id: 'c-tg', user_id: 'u1', kind: 'telegram', secret: '123', verified: true, enabled: true, consecutive_failures: 0, ...over });
const quake = (id: string, lon: number, lat: number, mag: number): ZoneEvent => ({
  id: `usgs:${id}`, source: 'usgs', kind: 'earthquake', lon, lat, occurredAt: '2026-12-23T11:50:00.000Z', magnitude: mag, title: `M${mag} earthquake · test`, url: 'https://x/' + id, detail: {},
});

function setup(feed: () => ZoneEvent[]) {
  const store = new MemStore();
  store.zones = [HORMUZ];
  store.channels = [tg()];
  const sent: Array<{ kind: string; channelId: string; digest: any }> = [];
  let result: SendResult = { ok: true };
  const src: SourceAdapter = { name: 'usgs', run: async () => ({ events: feed() }) };
  const deps = () => ({
    store, sources: [src], now: () => store.clock, sleep: async () => {},
    send: {
      telegram: async (c: ChannelRow, d: any) => { sent.push({ kind: 'telegram', channelId: c.id, digest: d }); return result; },
      discord: async (c: ChannelRow, d: any) => { sent.push({ kind: 'discord', channelId: c.id, digest: d }); return result; },
      email: async (c: ChannelRow, d: any) => { sent.push({ kind: 'email', channelId: c.id, digest: d }); return result; },
    },
  });
  return { store, sent, deps, setResult: (r: SendResult) => { result = r; } };
}

describe('matchEvents', () => {
  const z = (over: Partial<ZoneRow>): ZoneRow => ({ ...HORMUZ, ...over });
  it('respects geometry, event type, magnitude and enabled flag', () => {
    const inside = quake('a', 56.5, 26.4, 5.2);
    const outside = quake('b', 58.4, 23.6, 6.0);
    const small = quake('c', 56.5, 26.4, 3.1);
    expect(matchEvents([inside, outside, small], [z({})]).map((m) => m.event.id)).toEqual(['usgs:a']);
    expect(matchEvents([small], [z({ min_magnitude: 3 })])).toHaveLength(1);
    expect(matchEvents([inside], [z({ event_types: ['acled'] })])).toHaveLength(0);
    expect(matchEvents([inside], [z({ enabled: false })])).toHaveLength(0);
  });
  it('minimum magnitude does not apply to non-earthquake events', () => {
    const jam: ZoneEvent = { ...quake('j', 56.5, 26.4, 0), kind: 'gps_jamming', magnitude: null, id: 'gpsjam:d:h' };
    expect(matchEvents([jam], [z({ min_magnitude: 9 })])).toHaveLength(1);
  });
  it('handles circles and zones crossing the antimeridian', () => {
    const circle = z({ shape: { type: 'circle', center: [56.3, 26.5], radiusKm: 100 } });
    expect(matchEvents([quake('a', 56.27, 27.18, 5)], [circle])).toHaveLength(1);
    const fiji = z({ id: 'fj', shape: { type: 'polygon', ring: [[176, -20], [-176, -20], [-176, -15], [176, -15]] } });
    expect(matchEvents([quake('f1', -178, -17, 6), quake('f2', 179, -17, 6), quake('f3', 150, -17, 6)], [fiji]).map((m) => m.event.id)).toEqual(['usgs:f1', 'usgs:f2']);
  });
});

describe('runZoneAlerts', () => {
  it('first run only seeds: no alert for what already exists', async () => {
    let feed = [quake('old', 56.5, 26.4, 6)];
    const t = setup(() => feed);
    const s1 = await runZoneAlerts(t.deps());
    expect(s1.sources.usgs.seeded).toBe(true);
    expect(t.sent).toHaveLength(0);
    feed = [...feed, quake('new', 56.6, 26.5, 5.4)];
    const s2 = await runZoneAlerts(t.deps());
    expect(s2.matched).toBe(1);
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0].digest.groups[0].zoneName).toBe('Hormuz');
    expect(t.sent[0].digest.groups[0].events.map((e: any) => e.id)).toEqual(['usgs:new']);
  });

  it('never alerts twice for the same event, and ignores events outside every zone', async () => {
    let feed: ZoneEvent[] = [];
    const t = setup(() => feed);
    await runZoneAlerts(t.deps());
    feed = [quake('in', 56.5, 26.4, 5), quake('out', 58.4, 23.6, 6)];
    await runZoneAlerts(t.deps());
    await runZoneAlerts(t.deps());
    await runZoneAlerts(t.deps());
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0].digest.groups[0].events).toHaveLength(1);
  });

  it('sends one digest per channel, grouped by zone, and one per channel kind', async () => {
    let feed: ZoneEvent[] = [];
    const t = setup(() => feed);
    t.store.zones.push({ ...HORMUZ, id: 'z2', name: 'Gulf (wide)', shape: { type: 'circle', center: [56.3, 26.5], radiusKm: 300 } });
    t.store.channels.push(tg({ id: 'c-dc', kind: 'discord', secret: 'https://discord.com/api/webhooks/1/x' }));
    await runZoneAlerts(t.deps());
    feed = [quake('a', 56.5, 26.4, 5), quake('b', 56.7, 26.2, 5.5)];
    await runZoneAlerts(t.deps());
    expect(t.sent.map((s) => s.kind).sort()).toEqual(['discord', 'telegram']);
    const d = t.sent[0].digest;
    expect(d.groups.map((g: any) => g.zoneName)).toEqual(['Gulf (wide)', 'Hormuz']);
    expect(d.groups[0].events).toHaveLength(2);
  });

  it('does not use unverified or disabled channels, or other users\' channels', async () => {
    let feed: ZoneEvent[] = [];
    const t = setup(() => feed);
    t.store.channels = [tg({ verified: false }), tg({ id: 'c2', enabled: false }), tg({ id: 'c3', user_id: 'someone-else' })];
    await runZoneAlerts(t.deps());
    feed = [quake('a', 56.5, 26.4, 5)];
    const s = await runZoneAlerts(t.deps());
    expect(s.planned).toBe(0);
    expect(t.sent).toHaveLength(0);
  });

  it('retries a transient failure and gives up after 3 attempts', async () => {
    let feed: ZoneEvent[] = [];
    const t = setup(() => feed);
    await runZoneAlerts(t.deps());
    feed = [quake('a', 56.5, 26.4, 5)];
    t.setResult({ ok: false, retryable: true, error: 'Telegram 502' });
    await runZoneAlerts(t.deps());
    expect(t.store.notes[0]).toMatchObject({ status: 'pending', attempts: 1 });
    await runZoneAlerts(t.deps());
    await runZoneAlerts(t.deps());
    expect(t.store.notes[0].status).toBe('failed');
    t.setResult({ ok: true });
    const before = t.sent.length;
    await runZoneAlerts(t.deps());
    expect(t.sent.length).toBe(before); // failed rows are not resent
  });

  it('a recovered channel gets the missed alert in the next digest', async () => {
    let feed: ZoneEvent[] = [];
    const t = setup(() => feed);
    await runZoneAlerts(t.deps());
    feed = [quake('a', 56.5, 26.4, 5)];
    t.setResult({ ok: false, retryable: true, error: 'x' });
    await runZoneAlerts(t.deps());
    t.setResult({ ok: true });
    feed = [quake('a', 56.5, 26.4, 5), quake('b', 56.6, 26.3, 5)];
    await runZoneAlerts(t.deps());
    expect(t.sent.at(-1)!.digest.groups[0].events.map((e: any) => e.id).sort()).toEqual(['usgs:a', 'usgs:b']);
    expect(t.store.notes.every((n) => n.status === 'sent')).toBe(true);
  });

  it('switches a channel off when the destination is gone (blocked bot, deleted webhook)', async () => {
    let feed: ZoneEvent[] = [];
    const t = setup(() => feed);
    await runZoneAlerts(t.deps());
    feed = [quake('a', 56.5, 26.4, 5)];
    t.setResult({ ok: false, disableChannel: true, error: 'bot was blocked' });
    const s = await runZoneAlerts(t.deps());
    expect(s.channelsDisabled).toBe(1);
    expect(t.store.channels[0]).toMatchObject({ enabled: false, last_status: 'disabled' });
    expect(t.store.notes[0].status).toBe('skipped');
  });

  it('does not blame the user when our own email credentials are wrong; alerts stay pending', async () => {
    let feed: ZoneEvent[] = [];
    const t = setup(() => feed);
    t.store.channels = [tg({ id: 'c-em', kind: 'email', secret: 'u@x.com' })];
    await runZoneAlerts(t.deps());
    feed = [quake('a', 56.5, 26.4, 5)];
    t.setResult({ ok: false, retryable: false, operatorError: true, error: 'credentials' });
    await runZoneAlerts(t.deps());
    expect(t.store.channels[0].enabled).toBe(true);
    expect(t.store.notes[0]).toMatchObject({ status: 'pending', attempts: 0 });
    t.setResult({ ok: true });
    await runZoneAlerts(t.deps());
    expect(t.store.notes[0].status).toBe('sent');
  });

  it('disables a channel after repeated hard failures', async () => {
    let feed: ZoneEvent[] = [];
    const t = setup(() => feed);
    await runZoneAlerts(t.deps());
    t.setResult({ ok: false, retryable: false, error: 'Brevo 400 invalid recipient' });
    for (let i = 0; i < 5; i++) {
      feed = [...feed, quake(`q${i}`, 56.5, 26.4, 5)];
      await runZoneAlerts(t.deps());
    }
    expect(t.store.channels[0].enabled).toBe(false);
  });

  it('enforces the daily message cap, then delivers the backlog later', async () => {
    let feed: ZoneEvent[] = [];
    const t = setup(() => feed);
    t.store.channels = [tg({ id: 'c-em', kind: 'email', secret: 'u@x.com' })];
    await runZoneAlerts(t.deps());
    for (let i = 0; i < 14; i++) {
      feed = [...feed, quake(`q${i}`, 56.5, 26.4, 5)];
      await runZoneAlerts(t.deps());
    }
    expect(t.sent.length).toBe(12); // email cap per 24h
    expect(t.store.notes.filter((n) => n.status === 'pending')).toHaveLength(2);
    t.store.clock = new Date(t.store.clock.getTime() + 25 * 3600000);
    await runZoneAlerts(t.deps());
    expect(t.store.notes.filter((n) => n.status === 'pending')).toHaveLength(0); // expired (older than 24h), not spammed
  });

  it('a failing source does not stop the others, and a new zone never receives old events', async () => {
    const store = new MemStore();
    store.zones = [HORMUZ]; store.channels = [tg()];
    const sent: any[] = [];
    const good: SourceAdapter = { name: 'usgs', run: async () => ({ events: [quake('a', 56.5, 26.4, 5)] }) };
    const bad: SourceAdapter = { name: 'acled', run: async () => { throw new Error('ACLED token HTTP 401'); } };
    const deps = { store, sources: [bad, good], now: () => store.clock, sleep: async () => {}, send: { telegram: async (_c: any, d: any) => { sent.push(d); return { ok: true } as SendResult; }, discord: async () => ({ ok: true }), email: async () => ({ ok: true }) } };
    const s1 = await runZoneAlerts(deps);
    expect(s1.sources.acled.error).toMatch(/401/);
    expect(s1.sources.usgs.seeded).toBe(true);
    store.zones.push({ ...HORMUZ, id: 'late', name: 'Created later' });
    await runZoneAlerts(deps);
    expect(sent).toHaveLength(0); // the late zone does not get the quake that was already stored
  });

  it('stores the source cursor only after a successful insert', async () => {
    const store = new MemStore();
    const src: SourceAdapter = { name: 'gpsjam', run: async () => ({ events: [], cursor: '2026-12-22' }) };
    await runZoneAlerts({ store, sources: [src], send: { telegram: async () => ({ ok: true }), discord: async () => ({ ok: true }), email: async () => ({ ok: true }) } });
    expect(await store.getState('gpsjam:cursor')).toBe('2026-12-22');
  });
});

describe('buildDigest', () => {
  it('skips rows whose zone or event was deleted', () => {
    const d = buildDigest([{ notification: { id: 'n', zone_id: 'z', event_id: 'e', channel_id: 'c', user_id: 'u', attempts: 0 }, zone: undefined, event: undefined, channel: undefined }]);
    expect(d.groups).toEqual([]);
  });
});
