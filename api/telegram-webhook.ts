import { timingSafeEqual } from 'crypto';
import { createClient } from '@supabase/supabase-js';
import type { VercelRequest, VercelResponse } from './chat';

/**
 * Telegram bot webhook. A user presses "Connect Telegram" on the site, which creates a one-time token and opens
 * t.me/<bot>?start=<token>. When they press Start, Telegram calls this endpoint and we bind that chat to their account.
 *
 * One-time setup (see docs/zone-alerts.md):
 *   curl "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/setWebhook" \
 *        -d "url=https://www.manvis.tech/api/telegram-webhook" -d "secret_token=$TELEGRAM_WEBHOOK_SECRET" \
 *        -d 'allowed_updates=["message","my_chat_member"]'
 */

type F = typeof fetch;
const TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;

export interface TelegramDeps {
  secret: string;
  botToken: string;
  claim(token: string, nowIso: string, chat: { id: string; label: string }): Promise<boolean>;
  disableByChat(chatId: string): Promise<void>;
  fetchImpl: F;
  now: () => Date;
}

export function secretMatches(provided: string | undefined, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function reply(deps: TelegramDeps, chatId: string, text: string) {
  try {
    await deps.fetchImpl(`https://api.telegram.org/bot${deps.botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    /* Telegram will not retry usefully; nothing to do */
  }
}

/** Handles one Telegram update. Always resolves (the HTTP layer answers 200 so Telegram does not retry). */
export async function handleTelegramUpdate(deps: TelegramDeps, update: any): Promise<void> {
  // The user blocked or removed the bot: stop sending to that chat.
  const member = update?.my_chat_member;
  if (member?.chat?.type === 'private' && ['kicked', 'left'].includes(member?.new_chat_member?.status)) {
    await deps.disableByChat(String(member.chat.id));
    return;
  }

  const msg = update?.message;
  if (!msg || msg.chat?.type !== 'private' || typeof msg.text !== 'string') return; // private chats only
  const chatId = String(msg.chat.id);
  const text = msg.text.trim();

  if (/^\/stop\b/i.test(text)) {
    await deps.disableByChat(chatId);
    await reply(deps, chatId, 'Alerts to this chat are switched off. You can turn them back on from the Zones panel on manvis.tech.');
    return;
  }

  const start = /^\/start(?:@\w+)?(?:\s+(\S+))?$/i.exec(text);
  if (!start) return;
  const token = start[1];
  if (!token || !TOKEN_RE.test(token)) {
    await reply(deps, chatId, 'To connect this chat, open <b>Zones</b> on manvis.tech and press <b>Connect Telegram</b>.');
    return;
  }
  const from = msg.from || {};
  const label = `Telegram · ${from.username ? '@' + from.username : String(from.first_name || 'chat').slice(0, 30)}`;
  const ok = await deps.claim(token, deps.now().toISOString(), { id: chatId, label });
  await reply(
    deps,
    chatId,
    ok
      ? '✅ <b>Connected.</b> You will get alerts here when something happens inside your zones. Send /stop to switch them off.'
      : 'That link has expired or was already used. Open <b>Zones</b> on manvis.tech and press <b>Connect Telegram</b> again.'
  );
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET || '';
  const header = req.headers['x-telegram-bot-api-secret-token'];
  if (!secretMatches(Array.isArray(header) ? header[0] : header, secret)) return res.status(401).json({ error: 'Unauthorized' });

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const botToken = process.env.TELEGRAM_BOT_TOKEN || '';
  if (!supabaseUrl || !serviceKey || !botToken) return res.status(200).json({ ok: true });
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const deps: TelegramDeps = {
    secret,
    botToken,
    async claim(token, nowIso, chat) {
      // Single atomic UPDATE: only an unexpired, unclaimed token can be used, and only once.
      const { data, error } = await admin
        .from('alert_channels')
        .update({ secret: chat.id, label: chat.label, verified: true, enabled: true, verify_token: null, verify_expires: null, consecutive_failures: 0, last_error: null, last_status: null })
        .eq('verify_token', token)
        .gt('verify_expires', nowIso)
        .select('id');
      return !error && Array.isArray(data) && data.length === 1;
    },
    async disableByChat(chatId) {
      await admin.from('alert_channels').update({ enabled: false, last_status: 'disabled', last_error: 'You stopped or blocked the bot' }).eq('kind', 'telegram').eq('secret', chatId);
    },
    fetchImpl: fetch,
    now: () => new Date(),
  };

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body;
    await handleTelegramUpdate(deps, body);
  } catch (e) {
    console.error('[telegram-webhook]', (e as Error).message);
  }
  return res.status(200).json({ ok: true });
}
