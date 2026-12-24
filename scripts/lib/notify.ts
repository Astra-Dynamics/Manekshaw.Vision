/**
 * Alert rendering and delivery for Telegram, Discord (channel webhook) and email (Brevo or Resend).
 * Rendering and result mapping are pure/injectable so they are unit tested without network access.
 *
 * Free-tier facts (checked Dec 2026): Telegram bot API is free; Discord webhooks are free; Brevo free is 300 emails
 * a day; Resend free is 100 a day / 3,000 a month. WhatsApp and LINE have no usable free path for alerts.
 */
import type { EventKind } from './zoneSources';

type F = typeof fetch;

export interface AlertEvent {
  id: string;
  kind: EventKind;
  title: string;
  occurredAt: string;
  url: string | null;
  lat: number;
  lon: number;
}
export interface ZoneHit { zoneName: string; events: AlertEvent[] }
export interface Digest { groups: ZoneHit[] }

export const SITE_URL = 'https://manvis.tech';
export const ATTRIBUTION = 'Earthquakes: USGS · Conflict events: ACLED (acleddata.com) · GPS interference: GPSJam.org (aircraft ADS-B)';
export const DAILY_MESSAGE_CAP: Record<string, number> = { email: 12, telegram: 60, discord: 60 };
export const MAX_EVENTS_PER_MESSAGE = 12;

const ICON: Record<EventKind, string> = { earthquake: '🌍', acled: '⚔️', gps_jamming: '📡' };

export function maskEmail(email: string): string {
  const [user, domain] = email.split('@');
  if (!domain) return '***';
  return `${user.slice(0, 1)}***@${domain}`;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s: string) => esc(s).replace(/"/g, '&quot;');

function when(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()];
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  // ACLED and GPSJam are day-level: show only the date for them.
  const dayLevel = d.getUTCHours() === 12 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0;
  return dayLevel ? `${d.getUTCDate()} ${m}` : `${d.getUTCDate()} ${m} ${hh}:${mm} UTC`;
}

/** Collapses multiple gps_jamming events per zone into a single summary event pointing at the strongest cell. */
export function collapseGpsEvents(d: Digest): Digest {
  return {
    groups: d.groups.map((g) => {
      const gps = g.events.filter((e) => e.kind === 'gps_jamming');
      if (gps.length <= 1) return g;
      let worst = gps[0];
      let worstPct = -1;
      let worstTotal = 0;
      for (const e of gps) {
        const m = /(\d+)%\s+of\s+(\d+)\s+aircraft/i.exec(e.title);
        const pct = m ? Number(m[1]) : 0;
        const total = m ? Number(m[2]) : 0;
        if (pct > worstPct || (pct === worstPct && total > worstTotal)) {
          worst = e;
          worstPct = pct;
          worstTotal = total;
        }
      }
      const summary: AlertEvent = {
        ...worst,
        title:
          worstPct >= 0
            ? `GPS interference · ${gps.length} newly flagged areas, worst: ${worstPct}% of ${worstTotal} aircraft`
            : `GPS interference · ${gps.length} newly flagged areas`,
      };
      const others = g.events.filter((e) => e.kind !== 'gps_jamming');
      return { zoneName: g.zoneName, events: [...others, summary] };
    }),
  };
}

/** Caps the digest at MAX_EVENTS_PER_MESSAGE events (round-robin over zones) and reports what was left out. */
export function capDigest(d: Digest, max = MAX_EVENTS_PER_MESSAGE): { groups: ZoneHit[]; shown: number; total: number; more: number } {
  const total = d.groups.reduce((n, g) => n + g.events.length, 0);
  const groups: ZoneHit[] = d.groups.map((g) => ({ zoneName: g.zoneName, events: [] }));
  let shown = 0;
  for (let round = 0; shown < max; round++) {
    let added = false;
    for (let i = 0; i < d.groups.length && shown < max; i++) {
      const ev = d.groups[i].events[round];
      if (ev) { groups[i].events.push(ev); shown++; added = true; }
    }
    if (!added) break;
  }
  return { groups: groups.filter((g) => g.events.length), shown, total, more: total - shown };
}

/* ------------------------------ Telegram (HTML parse mode, 4096 chars) ------------------------------ */

export function renderTelegram(d: Digest): string {
  const { groups, more, total } = capDigest(collapseGpsEvents(d));
  const parts: string[] = [`🔔 <b>Zone alert</b> · ${total} new event${total === 1 ? '' : 's'}`];
  for (const g of groups) {
    parts.push('', `<b>${esc(g.zoneName)}</b>`);
    for (const e of g.events) {
      const link = e.url ? ` · <a href="${escAttr(e.url)}">details</a>` : '';
      parts.push(`${ICON[e.kind]} ${esc(e.title)}\n    ${esc(when(e.occurredAt))}${link}`);
    }
  }
  if (more > 0) parts.push('', `…and ${more} more.`);
  parts.push('', `<i>${esc(ATTRIBUTION)}</i>`, `Manage zones: ${SITE_URL}`);
  let text = parts.join('\n');
  if (text.length > 4000) text = text.slice(0, 3990).replace(/\n[^\n]*$/, '') + '\n…';
  return text;
}

/* ------------------------------ Discord (one embed, 4096 description) ------------------------------ */

export function renderDiscord(d: Digest): Record<string, unknown> {
  const { groups, more, total } = capDigest(collapseGpsEvents(d));
  const lines: string[] = [];
  for (const g of groups) {
    lines.push(`**${g.zoneName.replace(/([*_`~|>])/g, '\\$1')}**`);
    for (const e of g.events) {
      const link = e.url ? ` · [details](${e.url})` : '';
      lines.push(`${ICON[e.kind]} ${e.title.replace(/([*_`~|>])/g, '\\$1')}\n> ${when(e.occurredAt)}${link}`);
    }
    lines.push('');
  }
  if (more > 0) lines.push(`…and ${more} more.`);
  let description = lines.join('\n').trim();
  if (description.length > 3900) description = description.slice(0, 3890).replace(/\n[^\n]*$/, '') + '\n…';
  return {
    username: 'Manekshaw.Vision',
    allowed_mentions: { parse: [] }, // never ping anyone, whatever the event text says
    embeds: [{
      title: `🔔 Zone alert · ${total} new event${total === 1 ? '' : 's'}`,
      description,
      url: SITE_URL,
      color: 0xf59e0b,
      timestamp: new Date().toISOString(),
      footer: { text: ATTRIBUTION },
    }],
  };
}

/* ------------------------------ Email ------------------------------ */

export function renderEmail(d: Digest): { subject: string; text: string; html: string } {
  const { groups, more, total } = capDigest(collapseGpsEvents(d), 25);
  const zones = groups.map((g) => g.zoneName);
  const subject =
    zones.length === 1
      ? `ManVis: ${total} new event${total === 1 ? '' : 's'} in "${zones[0].slice(0, 50)}"`
      : `ManVis: ${total} new events across ${zones.length} zones`;
  const text: string[] = [`${total} new event${total === 1 ? '' : 's'} inside your zones.`, ''];
  const html: string[] = [`<p style="font:15px/1.5 system-ui,sans-serif"><b>${total} new event${total === 1 ? '' : 's'}</b> inside your zones.</p>`];
  for (const g of groups) {
    text.push(g.zoneName.toUpperCase());
    html.push(`<h3 style="font:600 15px system-ui,sans-serif;margin:16px 0 6px">${esc(g.zoneName)}</h3><ul style="font:14px/1.5 system-ui,sans-serif;padding-left:18px;margin:0">`);
    for (const e of g.events) {
      text.push(`- ${e.title} (${when(e.occurredAt)})${e.url ? `\n  ${e.url}` : ''}`);
      html.push(`<li>${ICON[e.kind]} ${esc(e.title)} <span style="color:#666">· ${esc(when(e.occurredAt))}</span>${e.url ? ` · <a href="${escAttr(e.url)}">details</a>` : ''}</li>`);
    }
    text.push('');
    html.push('</ul>');
  }
  if (more > 0) { text.push(`...and ${more} more.`, ''); html.push(`<p>…and ${more} more.</p>`); }
  text.push(ATTRIBUTION, `Manage or delete your zones: ${SITE_URL}`);
  html.push(`<p style="font:12px/1.5 system-ui,sans-serif;color:#666;margin-top:20px">${esc(ATTRIBUTION)}<br><a href="${SITE_URL}">Manage or delete your zones</a></p>`);
  return { subject, text: text.join('\n'), html: html.join('') };
}

export const TEST_DIGEST: Digest = {
  groups: [{
    zoneName: 'Test zone',
    events: [{ id: 'test', kind: 'earthquake', title: 'This is a test alert. Your channel is connected.', occurredAt: new Date().toISOString(), url: null, lat: 0, lon: 0 }],
  }],
};

/* ------------------------------ Senders ------------------------------ */

export interface SendResult {
  ok: boolean;
  retryable?: boolean;
  /** The destination is gone (bot blocked, webhook deleted): switch the channel off. */
  disableChannel?: boolean;
  /** Our own setup is wrong (missing or rejected API key): keep alerts pending and do not blame the user's channel. */
  operatorError?: boolean;
  retryAfterSec?: number;
  error?: string;
}

export async function sendTelegram(botToken: string, chatId: string, html: string, f: F = fetch): Promise<SendResult> {
  let res: Response;
  try {
    res = await f(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: html, parse_mode: 'HTML', disable_web_page_preview: true }),
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    return { ok: false, retryable: true, error: `network: ${(e as Error).message}` };
  }
  if (res.ok) return { ok: true };
  const body: any = await res.json().catch(() => ({}));
  const desc = String(body?.description || res.status);
  if (res.status === 429) return { ok: false, retryable: true, retryAfterSec: Number(body?.parameters?.retry_after) || 30, error: 'rate limited' };
  if (res.status === 403 || (res.status === 400 && /chat not found|user is deactivated|bot was blocked/i.test(desc))) {
    return { ok: false, disableChannel: true, error: desc };
  }
  return { ok: false, retryable: res.status >= 500, error: `Telegram ${res.status}: ${desc}` };
}

export const DISCORD_WEBHOOK_RE = /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d{17,21}\/[A-Za-z0-9_-]{30,120}$/;
export const validateDiscordWebhookUrl = (u: string) => DISCORD_WEBHOOK_RE.test(u);

export async function sendDiscord(webhookUrl: string, payload: Record<string, unknown>, f: F = fetch): Promise<SendResult> {
  if (!validateDiscordWebhookUrl(webhookUrl)) return { ok: false, disableChannel: true, error: 'not a Discord webhook URL' };
  let res: Response;
  try {
    res = await f(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      redirect: 'error', // never follow a redirect off discord.com
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    return { ok: false, retryable: true, error: `network: ${(e as Error).message}` };
  }
  if (res.ok) return { ok: true };
  if (res.status === 429) {
    const body: any = await res.json().catch(() => ({}));
    return { ok: false, retryable: true, retryAfterSec: Number(body?.retry_after) || 5, error: 'rate limited' };
  }
  if (res.status === 401 || res.status === 403 || res.status === 404) return { ok: false, disableChannel: true, error: `webhook no longer valid (HTTP ${res.status})` };
  return { ok: false, retryable: res.status >= 500, error: `Discord ${res.status}` };
}

export interface EmailConfig { provider: 'brevo' | 'resend'; apiKey: string; fromEmail: string; fromName: string }

export function emailConfigFromEnv(env: Record<string, string | undefined>): EmailConfig | null {
  const fromEmail = (env.ALERT_FROM_EMAIL || '').trim();
  const fromName = (env.ALERT_FROM_NAME || 'Manekshaw.Vision').trim();
  if (!fromEmail) return null;
  if (env.BREVO_API_KEY?.trim()) return { provider: 'brevo', apiKey: env.BREVO_API_KEY.trim(), fromEmail, fromName };
  if (env.RESEND_API_KEY?.trim()) return { provider: 'resend', apiKey: env.RESEND_API_KEY.trim(), fromEmail, fromName };
  return null;
}

export async function sendEmail(cfg: EmailConfig, to: string, msg: { subject: string; text: string; html: string }, f: F = fetch): Promise<SendResult> {
  const req: { url: string; headers: Record<string, string>; body: unknown } =
    cfg.provider === 'brevo'
      ? {
          url: 'https://api.brevo.com/v3/smtp/email',
          headers: { 'api-key': cfg.apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: { sender: { name: cfg.fromName, email: cfg.fromEmail }, to: [{ email: to }], subject: msg.subject, htmlContent: msg.html, textContent: msg.text },
        }
      : {
          url: 'https://api.resend.com/emails',
          headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
          body: { from: `${cfg.fromName} <${cfg.fromEmail}>`, to: [to], subject: msg.subject, html: msg.html, text: msg.text },
        };
  let res: Response;
  try {
    res = await f(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body), signal: AbortSignal.timeout(20000) });
  } catch (e) {
    return { ok: false, retryable: true, error: `network: ${(e as Error).message}` };
  }
  if (res.ok) return { ok: true };
  const text = (await res.text().catch(() => '')).slice(0, 200);
  if (res.status === 429) return { ok: false, retryable: true, retryAfterSec: 60, error: 'rate limited' };
  // 401/403 = our API key or sender is wrong (operator problem, not the recipient's): do not disable the user's channel.
  if (res.status === 401 || res.status === 403) return { ok: false, retryable: false, operatorError: true, error: `email provider rejected our credentials or sender (${res.status})` };
  return { ok: false, retryable: res.status >= 500, error: `${cfg.provider} ${res.status}: ${text}` };
}
