import { describe, expect, it } from 'vitest';
import {
  capDigest, emailConfigFromEnv, maskEmail, renderDiscord, renderEmail, renderTelegram, sendDiscord, sendEmail,
  sendTelegram, validateDiscordWebhookUrl, MAX_EVENTS_PER_MESSAGE, type AlertEvent, type Digest,
} from '../notify';

const ev = (i: number, over: Partial<AlertEvent> = {}): AlertEvent => ({
  id: `e${i}`, kind: 'earthquake', title: `M5.${i} earthquake · 42 km SE of Bandar Abbas, Iran`,
  occurredAt: '2026-12-23T10:04:00.000Z', url: `https://earthquake.usgs.gov/e${i}`, lat: 26.9, lon: 56.6, ...over,
});
const digest = (n: number, zones = 1): Digest => ({
  groups: Array.from({ length: zones }, (_, z) => ({ zoneName: `Zone ${z + 1}`, events: Array.from({ length: n }, (_, i) => ev(i + z * 100)) })),
});

describe('rendering', () => {
  it('Telegram: HTML-escaped, linked, attributed, within the limit', () => {
    const t = renderTelegram({ groups: [{ zoneName: 'Hormuz <b>&</b>', events: [ev(1, { title: 'A <script> & "quote"' })] }] });
    expect(t).toContain('Hormuz &lt;b&gt;&amp;&lt;/b&gt;');
    expect(t).toContain('A &lt;script&gt; &amp; "quote"');
    expect(t).toContain('<a href="https://earthquake.usgs.gov/e1">details</a>');
    expect(t).toMatch(/USGS/);
    expect(renderTelegram(digest(200, 3)).length).toBeLessThanOrEqual(4096);
  });
  it('caps the digest and says how many were left out', () => {
    const cap = capDigest(digest(30, 2));
    expect(cap.shown).toBe(MAX_EVENTS_PER_MESSAGE);
    expect(cap.more).toBe(60 - MAX_EVENTS_PER_MESSAGE);
    expect(cap.groups.map((g) => g.events.length)).toEqual([6, 6]); // fair across zones
    expect(renderTelegram(digest(30, 2))).toContain('…and 48 more.');
  });
  it('Discord: one embed, no mentions possible, escaped markdown', () => {
    const p = renderDiscord({ groups: [{ zoneName: '@everyone *Zone*', events: [ev(1, { title: '@everyone **boom**' })] }] }) as any;
    expect(p.allowed_mentions).toEqual({ parse: [] });
    expect(p.embeds).toHaveLength(1);
    expect(p.embeds[0].description).toContain('\\*\\*boom\\*\\*');
    expect(p.embeds[0].description.length).toBeLessThanOrEqual(4096);
    expect(p.embeds[0].footer.text).toMatch(/ACLED/);
  });
  it('email: subject, text and html, with attribution and a way to manage zones', () => {
    const m = renderEmail(digest(2));
    expect(m.subject).toBe('ManVis: 2 new events in "Zone 1"');
    expect(renderEmail(digest(1, 3)).subject).toBe('ManVis: 3 new events across 3 zones');
    expect(m.text).toMatch(/Manage or delete your zones/);
    expect(m.html).toContain('<a href="https://earthquake.usgs.gov/e0">details</a>');
  });
  it('day-level events (ACLED, GPSJam) show only the date', () => {
    const t = renderTelegram({ groups: [{ zoneName: 'Z', events: [ev(1, { kind: 'acled', occurredAt: '2026-12-20T12:00:00.000Z', title: 'Battles' })] }] });
    expect(t).toContain('20 Dec');
    expect(t).not.toContain('12:00 UTC');
  });
  it('masks emails', () => {
    expect(maskEmail('alice@example.com')).toBe('a***@example.com');
  });
  it('collapses gps_jamming events per zone before capping, linking to the strongest cell', () => {
    const gpsCells: AlertEvent[] = Array.from({ length: 30 }, (_, i) =>
      ev(100 + i, {
        kind: 'gps_jamming',
        title: `GPS interference · ${i === 7 ? 41 : 12 + (i % 10)}% of ${i === 7 ? 17 : 20} aircraft reported poor accuracy`,
        url: `https://gpsjam.org/?cell=${i}`,
        occurredAt: '2026-12-23T12:00:00.000Z',
      }),
    );
    const d: Digest = { groups: [{ zoneName: 'Baltic', events: [...gpsCells, ev(1), ev(2)] }] };
    const tg = renderTelegram(d);
    expect(tg).toContain('3 new events');
    expect(tg).toContain('GPS interference · 30 newly flagged areas, worst: 41% of 17 aircraft');
    expect(tg).toContain('https://gpsjam.org/?cell=7');
    expect(tg).not.toContain('more.');
    expect((tg.match(/📡/g) ?? []).length).toBe(1);
    expect((tg.match(/🌍/g) ?? []).length).toBe(2);

    const dc = renderDiscord(d) as any;
    expect(dc.embeds[0].title).toContain('3 new events');
    expect(dc.embeds[0].description).toContain('30 newly flagged areas, worst: 41% of 17 aircraft');
    expect(dc.embeds[0].description).toContain('https://gpsjam.org/?cell=7');

    const em = renderEmail(d);
    expect(em.subject).toContain('3 new events');
    expect(em.text).toContain('30 newly flagged areas, worst: 41% of 17 aircraft');
    expect(em.html).toContain('https://gpsjam.org/?cell=7');
  });
});

const json = (status: number, body: unknown = {}, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });

describe('Telegram sender', () => {
  it('maps responses to actions', async () => {
    const mk = (r: Response) => (async () => r) as unknown as typeof fetch;
    expect(await sendTelegram('T', '1', 'x', mk(json(200, { ok: true })))).toEqual({ ok: true });
    expect(await sendTelegram('T', '1', 'x', mk(json(403, { description: 'Forbidden: bot was blocked by the user' })))).toMatchObject({ ok: false, disableChannel: true });
    expect(await sendTelegram('T', '1', 'x', mk(json(400, { description: 'Bad Request: chat not found' })))).toMatchObject({ disableChannel: true });
    expect(await sendTelegram('T', '1', 'x', mk(json(429, { parameters: { retry_after: 17 } })))).toMatchObject({ retryable: true, retryAfterSec: 17 });
    expect(await sendTelegram('T', '1', 'x', mk(json(502)))).toMatchObject({ retryable: true });
    expect(await sendTelegram('T', '1', 'x', (async () => { throw new Error('boom'); }) as unknown as typeof fetch)).toMatchObject({ retryable: true });
  });
});

describe('Discord sender', () => {
  const URL_OK = 'https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEF_-0123456789';
  it('only accepts real Discord webhook URLs (no SSRF)', () => {
    expect(validateDiscordWebhookUrl(URL_OK)).toBe(true);
    expect(validateDiscordWebhookUrl('https://discordapp.com/api/v10/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEF_-0123456789')).toBe(true);
    for (const bad of ['http://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEF', 'https://evil.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEF', 'https://discord.com.evil.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEF', 'https://discord.com/api/webhooks/1/short', 'https://169.254.169.254/latest', URL_OK + '/../x']) {
      expect(validateDiscordWebhookUrl(bad)).toBe(false);
    }
  });
  it('maps responses and refuses redirects', async () => {
    let init: RequestInit | undefined;
    const ok = (async (_u: string, i?: RequestInit) => { init = i; return new Response(null, { status: 204 }); }) as unknown as typeof fetch;
    expect(await sendDiscord(URL_OK, { a: 1 }, ok)).toEqual({ ok: true });
    expect(init?.redirect).toBe('error');
    const mk = (r: Response) => (async () => r) as unknown as typeof fetch;
    expect(await sendDiscord(URL_OK, {}, mk(json(404)))).toMatchObject({ disableChannel: true });
    expect(await sendDiscord(URL_OK, {}, mk(json(429, { retry_after: 2.5 })))).toMatchObject({ retryable: true, retryAfterSec: 2.5 });
    expect(await sendDiscord('https://evil.com/x', {}, ok)).toMatchObject({ ok: false, disableChannel: true });
  });
});

describe('email sender', () => {
  const msg = { subject: 's', text: 't', html: '<p>h</p>' };
  it('builds Brevo and Resend requests', async () => {
    const seen: Array<{ url: string; body: any; headers: any }> = [];
    const f = (async (url: string, init?: RequestInit) => { seen.push({ url, body: JSON.parse(String(init?.body)), headers: init?.headers }); return json(201, {}); }) as unknown as typeof fetch;
    const brevo = emailConfigFromEnv({ BREVO_API_KEY: 'bk', ALERT_FROM_EMAIL: 'alerts@manvis.tech' })!;
    const resend = emailConfigFromEnv({ RESEND_API_KEY: 'rk', ALERT_FROM_EMAIL: 'alerts@manvis.tech', ALERT_FROM_NAME: 'ManVis' })!;
    await sendEmail(brevo, 'u@x.com', msg, f);
    await sendEmail(resend, 'u@x.com', msg, f);
    expect(seen[0].url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(seen[0].headers['api-key']).toBe('bk');
    expect(seen[0].body.to).toEqual([{ email: 'u@x.com' }]);
    expect(seen[1].url).toBe('https://api.resend.com/emails');
    expect(seen[1].body.from).toBe('ManVis <alerts@manvis.tech>');
  });
  it('needs a sender address and a key', () => {
    expect(emailConfigFromEnv({ BREVO_API_KEY: 'k' })).toBeNull();
    expect(emailConfigFromEnv({ ALERT_FROM_EMAIL: 'a@b.c' })).toBeNull();
  });
  it('does not blame the user for our own credential problems', async () => {
    const cfg = emailConfigFromEnv({ BREVO_API_KEY: 'bk', ALERT_FROM_EMAIL: 'a@b.c' })!;
    const mk = (r: Response) => (async () => r) as unknown as typeof fetch;
    expect(await sendEmail(cfg, 'u@x.com', msg, mk(json(401)))).toMatchObject({ ok: false, retryable: false, operatorError: true });
    expect((await sendEmail(cfg, 'u@x.com', msg, mk(json(401)))).disableChannel).toBeUndefined();
    expect(await sendEmail(cfg, 'u@x.com', msg, mk(json(429)))).toMatchObject({ retryable: true });
    expect(await sendEmail(cfg, 'u@x.com', msg, mk(json(500)))).toMatchObject({ retryable: true });
  });
});
