import { describe, expect, it } from 'vitest';
import { handleChannels, DISCORD_WEBHOOK_RE, maskEmail as apiMask, type ChannelRecord, type ChannelsDeps } from '../../../api/alert-channels';
import { handleTelegramUpdate, secretMatches, type TelegramDeps } from '../../../api/telegram-webhook';
import { DISCORD_WEBHOOK_RE as PIPE_RE, maskEmail as pipeMask } from '../../../scripts/lib/notify';

const HOOK = 'https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEF_-0123456789';
const NOW = new Date('2026-12-23T12:00:00Z');

function mkDeps(over: Partial<ChannelsDeps> = {}) {
  const saved: any[] = [];
  const touched: any[] = [];
  const calls: Array<{ url: string; body: any }> = [];
  const channels = new Map<string, ChannelRecord>();
  const deps: ChannelsDeps = {
    getUser: async (t) => (t === 'good' ? { id: 'u1', email: 'alice@example.com', emailConfirmed: true } : t === 'unconfirmed' ? { id: 'u2', email: 'bob@example.com', emailConfirmed: false } : null),
    upsertChannel: async (row) => { saved.push(row); return { id: 'ch1', kind: row.kind, label: row.label, verified: row.verified, enabled: true }; },
    getChannel: async (uid, id) => { const c = channels.get(id); return c && c.user_id === uid ? c : null; },
    touchChannel: async (id, patch) => { touched.push({ id, patch }); },
    fetchImpl: (async (url: string, init?: RequestInit) => { calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null }); return new Response('{}', { status: 200 }); }) as unknown as typeof fetch,
    env: { telegramBotToken: 'TBOT', telegramBotUsername: '@ManVisBot', brevoKey: 'bk', fromEmail: 'alerts@manvis.tech' },
    now: () => NOW,
    token: () => 'TOKEN_ABCDEFGHIJKLMNOP',
    ...over,
  };
  return { deps, saved, touched, calls, channels };
}

describe('parity with the pipeline', () => {
  it('uses the same Discord URL rule and email masking', () => {
    expect(DISCORD_WEBHOOK_RE.source).toBe(PIPE_RE.source);
    for (const e of ['alice@example.com', 'x@y.io', 'nope']) expect(apiMask(e)).toBe(pipeMask(e));
  });
});

describe('/api/alert-channels', () => {
  it('requires a valid session', async () => {
    const { deps } = mkDeps();
    expect((await handleChannels(deps, undefined, { action: 'connect_email' })).status).toBe(401);
    expect((await handleChannels(deps, 'Bearer nope', { action: 'connect_email' })).status).toBe(401);
  });

  it('connects the confirmed account email, storing the address server-side and returning only a masked label', async () => {
    const { deps, saved } = mkDeps();
    const r = await handleChannels(deps, 'Bearer good', { action: 'connect_email' });
    expect(r.status).toBe(200);
    expect(saved[0]).toMatchObject({ user_id: 'u1', kind: 'email', secret: 'alice@example.com', verified: true, label: 'a***@example.com' });
    expect(JSON.stringify(r.json)).not.toContain('alice@example.com');
    expect((await handleChannels(deps, 'Bearer unconfirmed', { action: 'connect_email' })).status).toBe(400);
  });

  it('Discord: rejects anything that is not a Discord webhook URL, without making any request', async () => {
    const { deps, calls, saved } = mkDeps();
    for (const url of ['https://evil.example/hook', 'http://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEF', 'https://169.254.169.254/latest/meta-data', '', undefined]) {
      expect((await handleChannels(deps, 'Bearer good', { action: 'connect_discord', webhookUrl: url })).status).toBe(400);
    }
    expect(calls).toHaveLength(0);
    expect(saved).toHaveLength(0);
  });

  it('Discord: posts a test message and only then saves; the URL is never echoed back', async () => {
    const { deps, calls, saved } = mkDeps();
    const r = await handleChannels(deps, 'Bearer good', { action: 'connect_discord', webhookUrl: HOOK });
    expect(r.status).toBe(200);
    expect(calls[0].url).toBe(HOOK);
    expect(calls[0].body.allowed_mentions).toEqual({ parse: [] });
    expect(saved[0]).toMatchObject({ kind: 'discord', secret: HOOK, verified: true });
    expect(JSON.stringify(r.json)).not.toContain('abcdefghijklmnop');
  });

  it('Discord: a webhook that does not work is not saved', async () => {
    const { deps, saved } = mkDeps({ fetchImpl: (async () => new Response('x', { status: 404 })) as unknown as typeof fetch });
    const r = await handleChannels(deps, 'Bearer good', { action: 'connect_discord', webhookUrl: HOOK });
    expect(r.status).toBe(400);
    expect(String(r.json.error)).toMatch(/does not exist/);
    expect(saved).toHaveLength(0);
  });

  it('Telegram: returns a deep link with a one-time token that expires in 15 minutes', async () => {
    const { deps, saved } = mkDeps();
    const r = await handleChannels(deps, 'Bearer good', { action: 'start_telegram' });
    expect(r.json.deepLink).toBe('https://t.me/ManVisBot?start=TOKEN_ABCDEFGHIJKLMNOP');
    expect(saved[0]).toMatchObject({ kind: 'telegram', verified: false, secret: null, verify_token: 'TOKEN_ABCDEFGHIJKLMNOP' });
    expect(Date.parse(String(saved[0].verify_expires)) - NOW.getTime()).toBe(15 * 60000);
  });
  it('Telegram: says so plainly when the bot is not configured', async () => {
    const { deps } = mkDeps({ env: {} });
    expect((await handleChannels(deps, 'Bearer good', { action: 'start_telegram' })).status).toBe(501);
  });

  it('test: only for your own connected channel, and throttled', async () => {
    const { deps, channels, calls, touched } = mkDeps();
    channels.set('ch1', { id: 'ch1', user_id: 'u1', kind: 'discord', secret: HOOK, label: 'x', verified: true, enabled: true, last_sent_at: null });
    channels.set('ch9', { id: 'ch9', user_id: 'someone-else', kind: 'discord', secret: HOOK, label: 'x', verified: true, enabled: true, last_sent_at: null });
    expect((await handleChannels(deps, 'Bearer good', { action: 'test', channelId: 'ch9' })).status).toBe(404);
    expect((await handleChannels(deps, 'Bearer good', { action: 'test', channelId: 'ch1' })).status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(touched[0].patch.last_status).toBe('ok');
    channels.get('ch1')!.last_sent_at = new Date(NOW.getTime() - 5000).toISOString();
    expect((await handleChannels(deps, 'Bearer good', { action: 'test', channelId: 'ch1' })).status).toBe(429);
  });

  it('test email goes through the configured provider; unconfigured says so', async () => {
    const { deps, channels, calls } = mkDeps();
    channels.set('em', { id: 'em', user_id: 'u1', kind: 'email', secret: 'alice@example.com', label: 'a***', verified: true, enabled: true, last_sent_at: null });
    expect((await handleChannels(deps, 'Bearer good', { action: 'test', channelId: 'em' })).status).toBe(200);
    expect(calls[0].url).toBe('https://api.brevo.com/v3/smtp/email');
    const none = mkDeps({ env: {} });
    none.channels.set('em', { id: 'em', user_id: 'u1', kind: 'email', secret: 'alice@example.com', label: 'a***', verified: true, enabled: true, last_sent_at: null });
    const r = await handleChannels(none.deps, 'Bearer good', { action: 'test', channelId: 'em' });
    expect(r.status).toBe(502);
    expect(String(r.json.error)).toMatch(/not set up/);
  });

  it('rejects unknown actions', async () => {
    expect((await handleChannels(mkDeps().deps, 'Bearer good', { action: 'drop_tables' })).status).toBe(400);
  });
});

describe('/api/telegram-webhook', () => {
  function tgDeps(valid = true) {
    const sent: any[] = [];
    const claimed: any[] = [];
    const disabled: string[] = [];
    const deps: TelegramDeps = {
      secret: 's', botToken: 'TBOT',
      claim: async (token, nowIso, chat) => { claimed.push({ token, nowIso, chat }); return valid; },
      disableByChat: async (id) => { disabled.push(id); },
      fetchImpl: (async (_u: string, init?: RequestInit) => { sent.push(JSON.parse(String(init?.body))); return new Response('{}'); }) as unknown as typeof fetch,
      now: () => NOW,
    };
    return { deps, sent, claimed, disabled };
  }
  const start = (text: string, extra: any = {}) => ({ message: { text, chat: { id: 777, type: 'private' }, from: { username: 'alice', first_name: 'Alice' }, ...extra } });

  it('verifies the secret header in constant time', () => {
    expect(secretMatches('abc', 'abc')).toBe(true);
    expect(secretMatches('abd', 'abc')).toBe(false);
    expect(secretMatches('ab', 'abc')).toBe(false);
    expect(secretMatches(undefined, 'abc')).toBe(false);
    expect(secretMatches('x', '')).toBe(false);
  });
  it('/start <token> binds the chat and confirms', async () => {
    const t = tgDeps(true);
    await handleTelegramUpdate(t.deps, start('/start TOKEN_ABCDEFGHIJKLMNOP'));
    expect(t.claimed[0]).toMatchObject({ token: 'TOKEN_ABCDEFGHIJKLMNOP', chat: { id: '777', label: 'Telegram · @alice' } });
    expect(t.sent[0].text).toMatch(/Connected/);
  });
  it('an expired or reused token is refused politely', async () => {
    const t = tgDeps(false);
    await handleTelegramUpdate(t.deps, start('/start TOKEN_ABCDEFGHIJKLMNOP'));
    expect(t.sent[0].text).toMatch(/expired or was already used/);
  });
  it('rejects malformed tokens without touching the database', async () => {
    const t = tgDeps(true);
    await handleTelegramUpdate(t.deps, start('/start ../../etc/passwd'));
    await handleTelegramUpdate(t.deps, start('/start'));
    expect(t.claimed).toHaveLength(0);
    expect(t.sent).toHaveLength(2);
  });
  it('ignores group chats and non-text updates', async () => {
    const t = tgDeps(true);
    await handleTelegramUpdate(t.deps, { message: { text: '/start TOKEN_ABCDEFGHIJKLMNOP', chat: { id: -100, type: 'group' } } });
    await handleTelegramUpdate(t.deps, { message: { chat: { id: 1, type: 'private' }, photo: [] } });
    await handleTelegramUpdate(t.deps, {});
    expect(t.claimed).toHaveLength(0);
    expect(t.sent).toHaveLength(0);
  });
  it('/stop and blocking the bot disable alerts for that chat', async () => {
    const t = tgDeps(true);
    await handleTelegramUpdate(t.deps, start('/stop'));
    await handleTelegramUpdate(t.deps, { my_chat_member: { chat: { id: 555, type: 'private' }, new_chat_member: { status: 'kicked' } } });
    expect(t.disabled).toEqual(['777', '555']);
  });
});
