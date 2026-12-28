import { randomBytes } from 'crypto';
import { createClient } from '@supabase/supabase-js';
import type { VercelRequest, VercelResponse } from './chat';

/**
 * Connects notification channels for zone alerts. Browsers can list/toggle/delete their channels directly (RLS), but
 * can never read or write the destination secret: connecting happens here, after validation, with the service role.
 *
 *   POST { action: 'connect_email' }                         uses the account's confirmed email
 *   POST { action: 'connect_discord', webhookUrl }           validates the URL, posts a test message, then saves
 *   POST { action: 'start_telegram' }                        returns a t.me deep link; /api/telegram-webhook completes it
 *   POST { action: 'test', channelId }                       sends a test message
 *
 * Self-contained on purpose (API functions cannot import runtime code from other folders). The URL rule and masking
 * helpers are duplicated from scripts/lib/notify.ts and kept in sync by src/lib/__tests__/alertApi.test.ts.
 */

export const DISCORD_WEBHOOK_RE = /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d{17,21}\/[A-Za-z0-9_-]{30,120}$/;
export const maskEmail = (email: string): string => {
  const [user, domain] = email.split('@');
  return domain ? `${user.slice(0, 1)}***@${domain}` : '***';
};

type F = typeof fetch;
const PUBLIC_COLUMNS = 'id,kind,label,verified,enabled,last_status,last_error,last_sent_at,created_at';

export interface AuthedUser { id: string; email: string | null; emailConfirmed: boolean }
export interface ChannelRecord { id: string; user_id: string; kind: 'email' | 'telegram' | 'discord'; secret: string | null; label: string; verified: boolean; enabled: boolean; last_sent_at: string | null }

export interface ChannelsDeps {
  getUser(token: string): Promise<AuthedUser | null>;
  upsertChannel(row: { user_id: string; kind: ChannelRecord['kind']; label: string; secret: string | null; verified: boolean; verify_token: string | null; verify_expires: string | null }): Promise<Record<string, unknown>>;
  getChannel(userId: string, id: string): Promise<ChannelRecord | null>;
  touchChannel(id: string, patch: Record<string, unknown>): Promise<void>;
  fetchImpl: F;
  env: { telegramBotToken?: string; telegramBotUsername?: string; brevoKey?: string; resendKey?: string; fromEmail?: string; fromName?: string };
  now: () => Date;
  token: () => string;
}

export interface ApiResult { status: number; json: Record<string, unknown> }
const bad = (status: number, error: string): ApiResult => ({ status, json: { error } });

async function sendDiscordTest(url: string, f: F): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await f(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'Manekshaw.Vision',
        allowed_mentions: { parse: [] },
        embeds: [{ title: '✅ Connected', description: 'This channel will receive your zone alerts from Manekshaw.Vision.', color: 0xf59e0b }],
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) return { ok: true };
    return { ok: false, error: res.status === 404 || res.status === 401 ? 'Discord says this webhook does not exist (or was deleted).' : `Discord returned HTTP ${res.status}.` };
  } catch {
    return { ok: false, error: 'Could not reach Discord.' };
  }
}

async function sendTelegramText(token: string, chatId: string, text: string, f: F): Promise<boolean> {
  try {
    const res = await f(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
      signal: AbortSignal.timeout(15000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function sendEmailTest(env: ChannelsDeps['env'], to: string, f: F): Promise<{ ok: boolean; error?: string }> {
  const subject = 'Manekshaw.Vision: your zone alerts are connected';
  const text = 'This is a test. Alerts for your zones will arrive at this address.\nManage your zones: https://www.manvis.tech';
  const html = `<p style="font:15px/1.5 system-ui,sans-serif">This is a test. Alerts for your zones will arrive at this address.</p><p><a href="https://www.manvis.tech">Manage your zones</a></p>`;
  const fromName = env.fromName || 'Manekshaw.Vision';
  let req: { url: string; headers: Record<string, string>; body: unknown };
  if (env.brevoKey && env.fromEmail) {
    req = { url: 'https://api.brevo.com/v3/smtp/email', headers: { 'api-key': env.brevoKey, 'Content-Type': 'application/json', Accept: 'application/json' }, body: { sender: { name: fromName, email: env.fromEmail }, to: [{ email: to }], subject, htmlContent: html, textContent: text } };
  } else if (env.resendKey && env.fromEmail) {
    req = { url: 'https://api.resend.com/emails', headers: { Authorization: `Bearer ${env.resendKey}`, 'Content-Type': 'application/json' }, body: { from: `${fromName} <${env.fromEmail}>`, to: [to], subject, html, text } };
  } else {
    return { ok: false, error: 'Email sending is not set up on this server yet.' };
  }
  try {
    const res = await f(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body), signal: AbortSignal.timeout(15000) });
    return res.ok ? { ok: true } : { ok: false, error: `The email provider returned HTTP ${res.status}.` };
  } catch {
    return { ok: false, error: 'Could not reach the email provider.' };
  }
}

export async function handleChannels(deps: ChannelsDeps, authHeader: string | undefined, body: any): Promise<ApiResult> {
  const token = (authHeader || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return bad(401, 'Sign in first.');
  const user = await deps.getUser(token);
  if (!user) return bad(401, 'Your session has expired. Sign in again.');
  const action = typeof body?.action === 'string' ? body.action : '';

  if (action === 'connect_email') {
    if (!user.email || !user.emailConfirmed) return bad(400, 'Confirm your account email address first, then try again.');
    const channel = await deps.upsertChannel({ user_id: user.id, kind: 'email', label: maskEmail(user.email), secret: user.email, verified: true, verify_token: null, verify_expires: null });
    return { status: 200, json: { channel } };
  }

  if (action === 'connect_discord') {
    const url = typeof body?.webhookUrl === 'string' ? body.webhookUrl.trim() : '';
    if (!DISCORD_WEBHOOK_RE.test(url)) {
      return bad(400, 'That does not look like a Discord webhook URL. In Discord: channel settings → Integrations → Webhooks → New Webhook → Copy Webhook URL.');
    }
    const test = await sendDiscordTest(url, deps.fetchImpl);
    if (!test.ok) return bad(400, test.error || 'Could not post to that webhook.');
    const tail = url.slice(-4);
    const channel = await deps.upsertChannel({ user_id: user.id, kind: 'discord', label: `Discord webhook …${tail}`, secret: url, verified: true, verify_token: null, verify_expires: null });
    return { status: 200, json: { channel } };
  }

  if (action === 'start_telegram') {
    if (!deps.env.telegramBotToken || !deps.env.telegramBotUsername) return bad(501, 'Telegram alerts are not set up on this server yet.');
    const linkToken = deps.token();
    const expires = new Date(deps.now().getTime() + 15 * 60000);
    await deps.upsertChannel({ user_id: user.id, kind: 'telegram', label: 'Telegram (waiting for you to press Start)', secret: null, verified: false, verify_token: linkToken, verify_expires: expires.toISOString() });
    return { status: 200, json: { deepLink: `https://t.me/${deps.env.telegramBotUsername.replace(/^@/, '')}?start=${linkToken}`, expiresAt: expires.toISOString() } };
  }

  if (action === 'test') {
    const id = typeof body?.channelId === 'string' ? body.channelId : '';
    const ch = id ? await deps.getChannel(user.id, id) : null;
    if (!ch || !ch.verified || !ch.secret) return bad(404, 'That channel is not connected.');
    if (ch.last_sent_at && deps.now().getTime() - Date.parse(ch.last_sent_at) < 20000) return bad(429, 'Wait a few seconds before sending another test.');
    let result: { ok: boolean; error?: string };
    if (ch.kind === 'discord') result = DISCORD_WEBHOOK_RE.test(ch.secret) ? await sendDiscordTest(ch.secret, deps.fetchImpl) : { ok: false, error: 'Stored webhook is invalid.' };
    else if (ch.kind === 'telegram') {
      result = deps.env.telegramBotToken
        ? (await sendTelegramText(deps.env.telegramBotToken, ch.secret, '✅ <b>Test alert</b>\nThis chat is connected to your Manekshaw.Vision zones.', deps.fetchImpl)) ? { ok: true } : { ok: false, error: 'Telegram could not deliver the message. Did you block the bot?' }
        : { ok: false, error: 'Telegram alerts are not set up on this server yet.' };
    } else result = await sendEmailTest(deps.env, ch.secret, deps.fetchImpl);
    if (!result.ok) return bad(502, result.error || 'The test message could not be sent.');
    await deps.touchChannel(ch.id, { last_status: 'ok', last_error: null, last_sent_at: deps.now().toISOString() });
    return { status: 200, json: { ok: true } };
  }

  return bad(400, 'Unknown action.');
}

/* ------------------------------------------------------------------ Vercel entry point */

const ALLOWED_ORIGINS = new Set([
  'https://www.manvis.tech',
  'https://manvis.tech',
  ...(process.env.NODE_ENV !== 'production' ? ['http://localhost:3000'] : []),
]);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const origin = Array.isArray(req.headers?.origin) ? req.headers.origin[0] : req.headers?.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!supabaseUrl || !serviceKey) return res.status(503).json({ error: 'Alerts are not configured on this server.' });
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const deps: ChannelsDeps = {
    async getUser(token) {
      const { data, error } = await admin.auth.getUser(token);
      if (error || !data?.user) return null;
      const u = data.user;
      return { id: u.id, email: u.email ?? null, emailConfirmed: Boolean(u.email_confirmed_at) };
    },
    async upsertChannel(row) {
      const { data, error } = await admin
        .from('alert_channels')
        .upsert({ ...row, enabled: true, consecutive_failures: 0, last_error: null, last_status: null }, { onConflict: 'user_id,kind' })
        .select(PUBLIC_COLUMNS)
        .single();
      if (error) throw new Error(error.message);
      return data as Record<string, unknown>;
    },
    async getChannel(userId, id) {
      const { data } = await admin.from('alert_channels').select('id,user_id,kind,secret,label,verified,enabled,last_sent_at').eq('id', id).eq('user_id', userId).maybeSingle();
      return (data as ChannelRecord | null) ?? null;
    },
    async touchChannel(id, patch) {
      await admin.from('alert_channels').update(patch).eq('id', id);
    },
    fetchImpl: fetch,
    env: {
      telegramBotToken: process.env.TELEGRAM_BOT_TOKEN,
      telegramBotUsername: process.env.TELEGRAM_BOT_USERNAME,
      brevoKey: process.env.BREVO_API_KEY,
      resendKey: process.env.RESEND_API_KEY,
      fromEmail: process.env.ALERT_FROM_EMAIL,
      fromName: process.env.ALERT_FROM_NAME,
    },
    now: () => new Date(),
    token: () => randomBytes(18).toString('base64url'),
  };

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body;
    const auth = Array.isArray(req.headers.authorization) ? req.headers.authorization[0] : req.headers.authorization;
    const out = await handleChannels(deps, auth, body);
    return res.status(out.status).json(out.json);
  } catch (e) {
    console.error('[alert-channels]', (e as Error).message);
    return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
}
