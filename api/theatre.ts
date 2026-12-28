import { randomBytes } from 'crypto';
import fs from 'fs';
import path from 'path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { VercelRequest, VercelResponse } from './chat';

export const MAX_BODY_CHARS = 1000;
export const MAX_TITLE_CHARS = 140;
export const RATE_LIMIT_SECONDS = 3;
export const RATE_LIMIT_DAILY_MESSAGES = 100;
export const RATE_LIMIT_DAILY_ROOMS = 2;
export const MIN_ACCOUNT_AGE_HOURS = 24;

export interface ModerationDecision {
  allowed: boolean;
  reason?: string;
  category?: 'length' | 'link_new_account' | 'pii' | 'blocklist' | 'openai' | 'moderation_unavailable';
}

interface BlocklistConfig {
  english?: string[];
  hinglish?: string[];
  hindi?: string[];
}

function loadBlocklist(): BlocklistConfig {
  try {
    const filePath = path.resolve(process.cwd(), 'config/moderation-blocklist.json');
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as BlocklistConfig;
  } catch {
    return {
      english: ['fuck', 'motherfucker', 'shit', 'bitch', 'cunt', 'whore', 'slut', 'faggot', 'nigger', 'rape', 'pedophile'],
      hinglish: ['madarchod', 'behenchod', 'bhenchod', 'bhosdike', 'bsdk', 'chutiya', 'gaand', 'gandu', 'harami', 'randi', 'lauda', 'lund', 'bhadwa', 'chodu'],
      hindi: ['मादरचोद', 'बहनचोद', 'चूतिया', 'गांड', 'हरामी', 'रंडी', 'लंड'],
    };
  }
}

const blocklistData = loadBlocklist();
const URL_REGEX =
  /(?:https?:\/\/|www\.|[a-z0-9-]+\.(?:com|net|org|io|co|in|gov|mil|edu|ru|cn|pk|uk|me|info|biz|xyz|tv|ly|gg|app|tech)(?:\/|\b))/i;
const EMAIL_REGEX = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
const PHONE_REGEX = /(?:^|[\s(,;:])(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?){2,4}\d{2,4}(?=$|[\s),;.!?])/;
const ISO_DATE_ONLY_REGEX = /^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/;

const LEET_MAP: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  '$': 's',
  '!': 'i',
};

function normalizeLatin(input: string): string {
  return input
    .toLowerCase()
    .replace(/[013457@$!]/g, (ch) => LEET_MAP[ch] || ch)
    .replace(/([a-z])\1{2,}/g, '$1$1');
}

const LATIN_TERMS = [...(blocklistData.english || []), ...(blocklistData.hinglish || [])]
  .map((t) => t.toLowerCase().trim())
  .filter(Boolean);
const HINDI_TERMS = (blocklistData.hindi || []).map((t) => t.trim()).filter(Boolean);
const LATIN_REGEXES = LATIN_TERMS.map(
  (term) => new RegExp(`(?:^|[^a-z0-9])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[^a-z0-9])`, 'i')
);

export function isAccountOver24Hours(createdAtIso?: string | null, nowMs = Date.now()): boolean {
  if (!createdAtIso) return false;
  const createdMs = Date.parse(createdAtIso);
  if (!Number.isFinite(createdMs)) return false;
  return nowMs - createdMs >= MIN_ACCOUNT_AGE_HOURS * 60 * 60 * 1000;
}

export function checkPreModeration(
  text: string,
  options: { accountCreatedAt?: string | null; maxLength?: number; nowMs?: number } = {}
): ModerationDecision {
  const maxLen = options.maxLength ?? MAX_BODY_CHARS;
  const trimmed = text.trim();
  if (!trimmed) {
    return { allowed: false, reason: 'Message cannot be empty.', category: 'length' };
  }
  if (trimmed.length > maxLen) {
    return { allowed: false, reason: `Text exceeds the ${maxLen}-character limit.`, category: 'length' };
  }
  if (!isAccountOver24Hours(options.accountCreatedAt, options.nowMs) && URL_REGEX.test(trimmed)) {
    return { allowed: false, reason: 'Accounts under 24 hours old cannot post links.', category: 'link_new_account' };
  }
  if (EMAIL_REGEX.test(trimmed)) {
    return { allowed: false, reason: 'Email addresses are not permitted in Theatre.', category: 'pii' };
  }
  const phoneMatch = trimmed.match(PHONE_REGEX);
  if (phoneMatch) {
    const candidate = phoneMatch[0].trim();
    const digitsOnly = candidate.replace(/\D/g, '');
    if (!ISO_DATE_ONLY_REGEX.test(candidate) && digitsOnly.length >= 8 && digitsOnly.length <= 15) {
      return { allowed: false, reason: 'Phone numbers are not permitted in Theatre.', category: 'pii' };
    }
  }
  const normalized = normalizeLatin(trimmed);
  for (let i = 0; i < LATIN_REGEXES.length; i++) {
    if (LATIN_REGEXES[i].test(normalized)) {
      return { allowed: false, reason: 'Message rejected by community language filter.', category: 'blocklist' };
    }
  }
  for (const term of HINDI_TERMS) {
    if (trimmed.includes(term)) {
      return { allowed: false, reason: 'Message rejected by community language filter.', category: 'blocklist' };
    }
  }
  return { allowed: true };
}

export function evaluateOpenAIModerationResult(result: {
  categories?: Record<string, boolean>;
  flagged?: boolean;
}): ModerationDecision {
  const cats = result?.categories || {};
  if (cats['sexual'] || cats['sexual/minors']) {
    return { allowed: false, reason: 'Content rejected: sexual content is not permitted.', category: 'openai' };
  }
  if (result?.flagged) {
    const blocked = [
      'harassment',
      'harassment/threatening',
      'hate',
      'hate/threatening',
      'violence/graphic',
      'self-harm',
      'self-harm/intent',
      'self-harm/instructions',
    ];
    for (const key of blocked) {
      if (cats[key]) {
        return { allowed: false, reason: 'Content rejected by safety moderation.', category: 'openai' };
      }
    }
  }
  return { allowed: true };
}

export async function moderateTheatreText(
  text: string,
  options: { accountCreatedAt?: string | null; maxLength?: number; openAiApiKey: string; fetchImpl?: typeof fetch }
): Promise<ModerationDecision> {
  const pre = checkPreModeration(text, {
    accountCreatedAt: options.accountCreatedAt,
    maxLength: options.maxLength,
  });
  if (!pre.allowed) return pre;

  if (!options.openAiApiKey) {
    return { allowed: false, reason: 'Moderation service unavailable. Please try again.', category: 'moderation_unavailable' };
  }
  const fetchFn = options.fetchImpl || fetch;
  try {
    const res = await fetchFn('https://api.openai.com/v1/moderations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${options.openAiApiKey}`,
      },
      body: JSON.stringify({ model: 'omni-moderation-latest', input: text }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return { allowed: false, reason: 'Moderation check timed out or failed. Please try again.', category: 'moderation_unavailable' };
    }
    const data = await res.json();
    const first = data?.results?.[0];
    if (!first) {
      return { allowed: false, reason: 'Moderation check returned an empty result. Please try again.', category: 'moderation_unavailable' };
    }
    return evaluateOpenAIModerationResult(first);
  } catch {
    return { allowed: false, reason: 'Moderation check failed or timed out. Please try again.', category: 'moderation_unavailable' };
  }
}

const REPORT_AUTO_HIDE_THRESHOLD = 3;

export interface TheatreDeps {
  supabaseAdmin: SupabaseClient;
  openAiApiKey: string;
  workerUrl: string;
  workerSecret: string;
  resendApiKey?: string;
  fromEmail?: string;
  fetchImpl?: typeof fetch;
}

interface VerifiedActor {
  userId: string;
  accountCreatedAt: string | null;
  isAdmin: boolean;
  profile: {
    user_id: string;
    handle: string;
    rules_accepted_at: string;
    age_confirmed_at: string;
  } | null;
  activeBan: { kind: 'ban' | 'mute'; reason: string; expires_at: string | null } | null;
  activeMute: { kind: 'ban' | 'mute'; reason: string; expires_at: string | null } | null;
}

function getSupabaseAdmin(): SupabaseClient | null {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    'https://fahbbsdgurtwmfjhtxkh.supabase.co'
  ).replace(/\/$/, '');
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function verifyActor(
  supabaseAdmin: SupabaseClient,
  token: string
): Promise<{ actor?: VerifiedActor; status?: number; error?: string }> {
  if (!token) {
    return { status: 401, error: 'Sign in required to access Theatre.' };
  }

  const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
  if (userErr || !userData?.user) {
    return { status: 401, error: 'Invalid or expired session. Please sign in again.' };
  }

  const user = userData.user;
  const [{ data: profileRow }, { data: authProfile }, { data: banRows }] = await Promise.all([
    supabaseAdmin
      .from('chat_profiles')
      .select('user_id, handle, rules_accepted_at, age_confirmed_at')
      .eq('user_id', user.id)
      .maybeSingle(),
    supabaseAdmin.from('profiles').select('role').eq('id', user.id).maybeSingle(),
    supabaseAdmin
      .from('bans')
      .select('kind, reason, expires_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false }),
  ]);

  const now = Date.now();
  const activeRows = (banRows || []).filter(
    (b: any) => !b.expires_at || Date.parse(b.expires_at) > now
  );
  const activeBan = activeRows.find((b: any) => b.kind === 'ban') || null;
  const activeMute = activeRows.find((b: any) => b.kind === 'mute') || null;

  const isAdmin =
    user.app_metadata?.role === 'admin' || authProfile?.role === 'admin';

  return {
    actor: {
      userId: user.id,
      accountCreatedAt: user.created_at || null,
      isAdmin,
      profile: (profileRow as VerifiedActor['profile']) || null,
      activeBan: activeBan as VerifiedActor['activeBan'],
      activeMute: activeMute as VerifiedActor['activeMute'],
    },
  };
}

export async function checkDatabaseMessageRateLimit(
  supabaseAdmin: SupabaseClient,
  userId: string
): Promise<{ allowed: boolean; error?: string }> {
  const threeSecAgo = new Date(Date.now() - RATE_LIMIT_SECONDS * 1000).toISOString();
  const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  const [
    { data: recentMsg },
    { data: recentThread },
    { count: dayMsgs, error: msgCountErr },
    { count: dayThreads, error: threadCountErr },
  ] = await Promise.all([
    supabaseAdmin
      .from('messages')
      .select('id, created_at')
      .eq('author_id', userId)
      .gte('created_at', threeSecAgo)
      .limit(1),
    supabaseAdmin
      .from('threads')
      .select('id, created_at')
      .eq('author_id', userId)
      .gte('created_at', threeSecAgo)
      .limit(1),
    supabaseAdmin
      .from('messages')
      .select('id', { count: 'exact', head: true })
      .eq('author_id', userId)
      .gte('created_at', oneDayAgo),
    supabaseAdmin
      .from('threads')
      .select('id', { count: 'exact', head: true })
      .eq('author_id', userId)
      .gte('created_at', oneDayAgo),
  ]);

  if ((recentMsg && recentMsg.length > 0) || (recentThread && recentThread.length > 0)) {
    return {
      allowed: false,
      error: `Slow down: please wait ${RATE_LIMIT_SECONDS} seconds between posts.`,
    };
  }

  if (msgCountErr || threadCountErr) {
    return { allowed: false, error: 'Unable to verify rate limit. Please try again.' };
  }

  const totalToday = (dayMsgs || 0) + (dayThreads || 0);
  if (totalToday >= RATE_LIMIT_DAILY_MESSAGES) {
    return {
      allowed: false,
      error: `Daily limit of ${RATE_LIMIT_DAILY_MESSAGES} posts reached.`,
    };
  }

  return { allowed: true };
}

async function publishToWorker(
  deps: TheatreDeps,
  roomId: string,
  event: Record<string, unknown>
): Promise<void> {
  if (!deps.workerUrl || !deps.workerSecret) return;
  const fetchFn = deps.fetchImpl || fetch;
  try {
    await fetchFn(`${deps.workerUrl.replace(/\/$/, '')}/internal/publish`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${deps.workerSecret}`,
      },
      body: JSON.stringify({ roomId, event }),
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    // Non-fatal: clients still recover via Supabase history fetch on reconnect
  }
}

export async function handleTheatreAction(
  body: any,
  token: string,
  deps: TheatreDeps
): Promise<{ status: number; json: Record<string, unknown> }> {
  const action = typeof body?.action === 'string' ? body.action : '';
  const { actor, status, error } = await verifyActor(deps.supabaseAdmin, token);
  if (!actor) {
    return { status: status || 401, json: { error: error || 'Unauthorized' } };
  }

  if (actor.activeBan) {
    return {
      status: 403,
      json: {
        error: actor.activeBan.reason
          ? `Your account is banned from Theatre: ${actor.activeBan.reason}`
          : 'Your account is banned from Theatre.',
        banned: true,
        banReason: actor.activeBan.reason || 'Rule violation',
        banExpiresAt: actor.activeBan.expires_at || null,
      },
    };
  }

  // Action: create_profile (first-visit onboarding: unique handle + rules + 18+)
  if (action === 'create_profile') {
    if (actor.profile) {
      return { status: 200, json: { profile: actor.profile } };
    }
    const rawHandle = typeof body?.handle === 'string' ? body.handle.trim().toLowerCase() : '';
    const acceptRules = body?.acceptRules === true;
    const confirm18 = body?.confirm18 === true;

    if (!acceptRules || !confirm18) {
      return {
        status: 400,
        json: { error: 'You must accept the rules and confirm you are 18 or older.' },
      };
    }
    if (!/^[a-z0-9][a-z0-9_-]{2,23}$/.test(rawHandle)) {
      return {
        status: 400,
        json: {
          error:
            'Handle must be 3–24 characters using lowercase letters, numbers, underscores, or hyphens.',
        },
      };
    }

    const mod = await moderateTheatreText(rawHandle, {
      accountCreatedAt: actor.accountCreatedAt,
      maxLength: 24,
      openAiApiKey: deps.openAiApiKey,
      fetchImpl: deps.fetchImpl,
    });
    if (!mod.allowed) {
      return { status: 400, json: { error: mod.reason || 'Handle rejected by moderation.' } };
    }

    const nowIso = new Date().toISOString();
    const { data: created, error: insertErr } = await deps.supabaseAdmin
      .from('chat_profiles')
      .insert({
        user_id: actor.userId,
        handle: rawHandle,
        rules_accepted_at: nowIso,
        age_confirmed_at: nowIso,
      })
      .select('user_id, handle, rules_accepted_at, age_confirmed_at')
      .single();

    if (insertErr) {
      if (insertErr.code === '23505') {
        return { status: 409, json: { error: 'That handle is already taken.' } };
      }
      return { status: 500, json: { error: 'Failed to create handle.' } };
    }

    return { status: 201, json: { profile: created } };
  }

  // All remaining actions require a Theatre profile
  if (!actor.profile) {
    return { status: 403, json: { error: 'Complete Theatre onboarding first.', needsProfile: true } };
  }

  // Action: me / bootstrap metadata
  if (action === 'me') {
    return {
      status: 200,
      json: {
        profile: actor.profile,
        isAdmin: actor.isAdmin,
        muted: actor.activeMute,
      },
    };
  }

  // Action: post_message (chat message or forum reply)
  if (action === 'post_message') {
    if (actor.activeMute) {
      return {
        status: 403,
        json: { error: 'Your account is currently muted and cannot post.' },
      };
    }

    const roomId = typeof body?.roomId === 'string' ? body.roomId : '';
    const threadId = typeof body?.threadId === 'string' && body.threadId ? body.threadId : null;
    const rawBody = typeof body?.body === 'string' ? body.body.trim() : '';

    if (!roomId) {
      return { status: 400, json: { error: 'Room ID is required.' } };
    }

    // 1–2. Verify room + DB-backed rate limit in parallel
    const [{ data: room }, rate] = await Promise.all([
      deps.supabaseAdmin
        .from('rooms')
        .select('id, kind, is_archived')
        .eq('id', roomId)
        .maybeSingle(),
      checkDatabaseMessageRateLimit(deps.supabaseAdmin, actor.userId),
    ]);

    if (!room) return { status: 404, json: { error: 'Room not found.' } };
    if (room.is_archived) {
      return { status: 403, json: { error: 'This room is archived and read-only.' } };
    }
    if (room.kind === 'forum' && !threadId) {
      return { status: 400, json: { error: 'Forum replies must belong to a thread.' } };
    }
    if (!rate.allowed) {
      return { status: 429, json: { error: rate.error || 'Rate limit exceeded.' } };
    }

    // 3–5. Link/PII + multilingual blocklist + OpenAI omni-moderation-latest (fail-closed)
    const mod = await moderateTheatreText(rawBody, {
      accountCreatedAt: actor.accountCreatedAt,
      maxLength: MAX_BODY_CHARS,
      openAiApiKey: deps.openAiApiKey,
      fetchImpl: deps.fetchImpl,
    });
    if (!mod.allowed) {
      const code = mod.category === 'moderation_unavailable' ? 503 : 400;
      return { status: code, json: { error: mod.reason || 'Message rejected.' } };
    }

    const { data: inserted, error: insErr } = await deps.supabaseAdmin
      .from('messages')
      .insert({
        room_id: roomId,
        thread_id: threadId,
        author_id: actor.userId,
        author_handle: actor.profile.handle,
        body: rawBody,
        status: 'visible',
      })
      .select('id, room_id, thread_id, author_id, author_handle, body, status, report_count, created_at')
      .single();

    if (insErr || !inserted) {
      return { status: 500, json: { error: 'Failed to save message.' } };
    }

    await publishToWorker(deps, roomId, {
      type: 'message:new',
      roomId,
      message: inserted,
    });

    return { status: 201, json: { message: inserted } };
  }

  // Action: create_thread (forum rooms only)
  if (action === 'create_thread') {
    if (actor.activeMute) {
      return {
        status: 403,
        json: { error: 'Your account is currently muted and cannot create threads.' },
      };
    }

    const roomId = typeof body?.roomId === 'string' ? body.roomId : '';
    const rawTitle = typeof body?.title === 'string' ? body.title.trim() : '';
    const rawBody = typeof body?.body === 'string' ? body.body.trim() : '';

    if (!roomId) return { status: 400, json: { error: 'Room ID is required.' } };

    const { data: room } = await deps.supabaseAdmin
      .from('rooms')
      .select('id, kind, is_archived')
      .eq('id', roomId)
      .maybeSingle();

    if (!room) return { status: 404, json: { error: 'Room not found.' } };
    if (room.kind !== 'forum') {
      return { status: 400, json: { error: 'Threads can only be created in forum rooms.' } };
    }
    if (room.is_archived) {
      return { status: 403, json: { error: 'This room is archived.' } };
    }

    const rate = await checkDatabaseMessageRateLimit(deps.supabaseAdmin, actor.userId);
    if (!rate.allowed) {
      return { status: 429, json: { error: rate.error || 'Rate limit exceeded.' } };
    }

    const titleMod = await moderateTheatreText(rawTitle, {
      accountCreatedAt: actor.accountCreatedAt,
      maxLength: MAX_TITLE_CHARS,
      openAiApiKey: deps.openAiApiKey,
      fetchImpl: deps.fetchImpl,
    });
    if (!titleMod.allowed) {
      const code = titleMod.category === 'moderation_unavailable' ? 503 : 400;
      return { status: code, json: { error: titleMod.reason || 'Thread title rejected.' } };
    }

    const bodyMod = await moderateTheatreText(rawBody, {
      accountCreatedAt: actor.accountCreatedAt,
      maxLength: MAX_BODY_CHARS,
      openAiApiKey: deps.openAiApiKey,
      fetchImpl: deps.fetchImpl,
    });
    if (!bodyMod.allowed) {
      const code = bodyMod.category === 'moderation_unavailable' ? 503 : 400;
      return { status: code, json: { error: bodyMod.reason || 'Thread body rejected.' } };
    }

    const { data: thread, error: insErr } = await deps.supabaseAdmin
      .from('threads')
      .insert({
        room_id: roomId,
        author_id: actor.userId,
        author_handle: actor.profile.handle,
        title: rawTitle,
        body: rawBody,
        status: 'visible',
      })
      .select('id, room_id, author_id, author_handle, title, body, status, report_count, created_at, updated_at')
      .single();

    if (insErr || !thread) {
      return { status: 500, json: { error: 'Failed to create thread.' } };
    }

    await publishToWorker(deps, roomId, {
      type: 'thread:new',
      roomId,
      thread,
    });

    return { status: 201, json: { thread } };
  }

  // Action: create_room (max 2/day, account > 24h old, moderated name & description)
  if (action === 'create_room') {
    if (actor.activeMute) {
      return { status: 403, json: { error: 'Muted accounts cannot create rooms.' } };
    }
    if (!actor.isAdmin && !isAccountOver24Hours(actor.accountCreatedAt)) {
      return {
        status: 403,
        json: { error: 'Accounts must be over 24 hours old to create rooms.' },
      };
    }

    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { count: roomCount } = await deps.supabaseAdmin
      .from('rooms')
      .select('id', { count: 'exact', head: true })
      .eq('created_by', actor.userId)
      .gte('created_at', oneDayAgo);

    if (!actor.isAdmin && (roomCount || 0) >= RATE_LIMIT_DAILY_ROOMS) {
      return {
        status: 429,
        json: { error: `You can create at most ${RATE_LIMIT_DAILY_ROOMS} rooms per day.` },
      };
    }

    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const description = typeof body?.description === 'string' ? body.description.trim() : '';
    const kind = body?.kind === 'forum' ? 'forum' : 'chat';

    const nameMod = await moderateTheatreText(name, {
      accountCreatedAt: actor.accountCreatedAt,
      maxLength: 60,
      openAiApiKey: deps.openAiApiKey,
      fetchImpl: deps.fetchImpl,
    });
    if (!nameMod.allowed) {
      const code = nameMod.category === 'moderation_unavailable' ? 503 : 400;
      return { status: code, json: { error: nameMod.reason || 'Room name rejected.' } };
    }

    if (description) {
      const descMod = await moderateTheatreText(description, {
        accountCreatedAt: actor.accountCreatedAt,
        maxLength: 280,
        openAiApiKey: deps.openAiApiKey,
        fetchImpl: deps.fetchImpl,
      });
      if (!descMod.allowed) {
        const code = descMod.category === 'moderation_unavailable' ? 503 : 400;
        return { status: code, json: { error: descMod.reason || 'Room description rejected.' } };
      }
    }

    const baseSlug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32);
    const slug = `${baseSlug || 'room'}-${randomBytes(3).toString('hex')}`;

    const { data: room, error: roomErr } = await deps.supabaseAdmin
      .from('rooms')
      .insert({
        slug,
        name,
        description,
        kind,
        created_by: actor.userId,
        is_seeded: false,
      })
      .select('id, slug, name, description, kind, is_seeded, is_archived, created_at')
      .single();

    if (roomErr || !room) {
      return { status: 500, json: { error: 'Failed to create room.' } };
    }

    return { status: 201, json: { room } };
  }

  // Action: delete_own_message
  if (action === 'delete_own_message') {
    const messageId = typeof body?.messageId === 'string' ? body.messageId : '';
    if (!messageId) return { status: 400, json: { error: 'Message ID is required.' } };

    const { data: msg } = await deps.supabaseAdmin
      .from('messages')
      .select('id, room_id, author_id, author_handle, body')
      .eq('id', messageId)
      .maybeSingle();

    if (!msg) return { status: 404, json: { error: 'Message not found.' } };
    if (msg.author_id !== actor.userId && !actor.isAdmin) {
      return { status: 403, json: { error: 'You can only delete your own messages.' } };
    }

    await Promise.all([
      deps.supabaseAdmin.from('moderation_log').insert({
        action: 'author_delete',
        target_type: 'message',
        target_id: messageId,
        target_user_id: msg.author_id,
        actor_id: actor.userId,
        original_text: msg.body || null,
        reason: 'Deleted by author',
        metadata: { author_handle: msg.author_handle, room_id: msg.room_id },
      }),
      deps.supabaseAdmin
        .from('messages')
        .update({ body: null, status: 'deleted', updated_at: new Date().toISOString() })
        .eq('id', messageId),
    ]);

    await publishToWorker(deps, msg.room_id, {
      type: 'message:removed',
      roomId: msg.room_id,
      messageId,
      status: 'deleted',
    });

    return { status: 200, json: { ok: true, messageId } };
  }

  // Action: report_item (3 distinct reports -> status = 'pending_review')
  if (action === 'report_item') {
    const targetType = body?.targetType === 'thread' ? 'thread' : 'message';
    const targetId = typeof body?.targetId === 'string' ? body.targetId : '';
    const reason =
      typeof body?.reason === 'string' && body.reason.trim()
        ? body.reason.trim().slice(0, 240)
        : 'rule_violation';

    if (!targetId) return { status: 400, json: { error: 'Target ID is required.' } };

    const table = targetType === 'thread' ? 'threads' : 'messages';
    const { data: targetRow } = await deps.supabaseAdmin
      .from(table)
      .select('id, room_id, status')
      .eq('id', targetId)
      .maybeSingle();

    if (!targetRow) return { status: 404, json: { error: 'Target not found.' } };

    const { error: repErr } = await deps.supabaseAdmin.from('reports').insert({
      target_type: targetType,
      target_id: targetId,
      reporter_id: actor.userId,
      reason,
    });

    if (repErr && repErr.code === '23505') {
      return { status: 409, json: { error: 'You have already reported this item.' } };
    }

    const { count: reportCount } = await deps.supabaseAdmin
      .from('reports')
      .select('id', { count: 'exact', head: true })
      .eq('target_type', targetType)
      .eq('target_id', targetId);

    const nextCount = reportCount || 1;
    const shouldAutoHide = nextCount >= REPORT_AUTO_HIDE_THRESHOLD && targetRow.status === 'visible';

    await deps.supabaseAdmin
      .from(table)
      .update({
        report_count: nextCount,
        ...(shouldAutoHide ? { status: 'pending_review', updated_at: new Date().toISOString() } : {}),
      })
      .eq('id', targetId);

    if (shouldAutoHide) {
      await publishToWorker(deps, targetRow.room_id, {
        type: targetType === 'thread' ? 'thread:removed' : 'message:removed',
        roomId: targetRow.room_id,
        messageId: targetType === 'message' ? targetId : undefined,
        threadId: targetType === 'thread' ? targetId : undefined,
        status: 'pending_review',
      });
    }

    return {
      status: 200,
      json: { ok: true, reportCount: nextCount, hiddenPendingReview: shouldAutoHide },
    };
  }

  // Admin-only: fetch preserved text for deleted/removed messages in a room
  if (action === 'admin_room_deleted') {
    if (!actor.isAdmin) return { status: 403, json: { error: 'Admin access required.' } };
    const roomId = typeof body?.roomId === 'string' ? body.roomId : '';
    if (!roomId) return { status: 400, json: { error: 'roomId required.' } };

    const { data: rows } = await deps.supabaseAdmin
      .from('messages')
      .select('id')
      .eq('room_id', roomId)
      .in('status', ['deleted', 'removed', 'pending_review'])
      .order('updated_at', { ascending: false })
      .limit(50);

    const ids = (rows || []).map((r: any) => r.id);
    if (ids.length === 0) {
      return { status: 200, json: { deletedBodies: {} } };
    }

    const { data: logs } = await deps.supabaseAdmin
      .from('moderation_log')
      .select('target_id, original_text, created_at')
      .in('target_id', ids)
      .not('original_text', 'is', null)
      .order('created_at', { ascending: false });

    const deletedBodies: Record<string, string> = {};
    for (const l of logs || []) {
      if (l.target_id && l.original_text && !deletedBodies[l.target_id]) {
        deletedBodies[l.target_id] = l.original_text;
      }
    }

    return { status: 200, json: { deletedBodies } };
  }

  // Admin actions
  if (action === 'admin_queue') {
    if (!actor.isAdmin) return { status: 403, json: { error: 'Admin access required.' } };

    const [{ data: pendingMessages }, { data: pendingThreads }, { data: recentBans }, { data: modLogs }] =
      await Promise.all([
        deps.supabaseAdmin
          .from('messages')
          .select('id, room_id, thread_id, author_id, author_handle, body, status, report_count, created_at')
          .in('status', ['pending_review', 'removed', 'deleted'])
          .order('updated_at', { ascending: false })
          .limit(35),
        deps.supabaseAdmin
          .from('threads')
          .select('id, room_id, author_id, author_handle, title, body, status, report_count, created_at')
          .in('status', ['pending_review', 'removed', 'deleted'])
          .order('updated_at', { ascending: false })
          .limit(20),
        deps.supabaseAdmin
          .from('bans')
          .select('id, user_id, kind, reason, expires_at, created_at')
          .order('created_at', { ascending: false })
          .limit(25),
        deps.supabaseAdmin
          .from('moderation_log')
          .select('id, action, target_type, target_id, target_user_id, original_text, reason, metadata, created_at')
          .order('created_at', { ascending: false })
          .limit(35),
      ]);

    // Enrich cleared messages/threads with preserved original_text from moderation_log
    const textByTargetId = new Map<string, string>();
    for (const l of modLogs || []) {
      if (l.target_id && l.original_text && !textByTargetId.has(l.target_id)) {
        textByTargetId.set(l.target_id, l.original_text);
      }
    }

    const enrichedMessages = (pendingMessages || []).map((m: any) => ({
      ...m,
      original_text: m.body || textByTargetId.get(m.id) || null,
    }));

    const enrichedThreads = (pendingThreads || []).map((t: any) => ({
      ...t,
      original_text: t.body || textByTargetId.get(t.id) || null,
    }));

    return {
      status: 200,
      json: {
        pendingMessages: enrichedMessages,
        pendingThreads: enrichedThreads,
        recentBans: recentBans || [],
        modLogs: modLogs || [],
      },
    };
  }

  if (action === 'admin_action') {
    if (!actor.isAdmin) return { status: 403, json: { error: 'Admin access required.' } };
    const op = typeof body?.op === 'string' ? body.op : '';
    const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 240) : '';

    if (op === 'remove' || op === 'restore') {
      const targetType = body?.targetType === 'thread' ? 'thread' : 'message';
      const targetId = typeof body?.targetId === 'string' ? body.targetId : '';
      const table = targetType === 'thread' ? 'threads' : 'messages';
      if (!targetId) return { status: 400, json: { error: 'targetId required.' } };

      const { data: row } = await deps.supabaseAdmin
        .from(table)
        .select('*')
        .eq('id', targetId)
        .maybeSingle();

      if (!row) return { status: 404, json: { error: 'Target not found.' } };

      if (op === 'remove') {
        const originalText =
          targetType === 'thread'
            ? `${row.title || ''}\n${row.body || ''}`.trim()
            : row.body || '';

        await deps.supabaseAdmin.from('moderation_log').insert({
          action: 'remove',
          target_type: targetType,
          target_id: targetId,
          target_user_id: row.author_id,
          actor_id: actor.userId,
          original_text: originalText || null,
          reason: reason || 'Admin removal',
        });

        await deps.supabaseAdmin
          .from(table)
          .update({ body: null, status: 'removed', updated_at: new Date().toISOString() })
          .eq('id', targetId);

        await publishToWorker(deps, row.room_id, {
          type: targetType === 'thread' ? 'thread:removed' : 'message:removed',
          roomId: row.room_id,
          messageId: targetType === 'message' ? targetId : undefined,
          threadId: targetType === 'thread' ? targetId : undefined,
          status: 'removed',
        });

        return { status: 200, json: { ok: true, status: 'removed' } };
      }

      // restore
      let restoredBody = row.body;
      if (!restoredBody) {
        const { data: logRow } = await deps.supabaseAdmin
          .from('moderation_log')
          .select('original_text')
          .eq('target_type', targetType)
          .eq('target_id', targetId)
          .eq('action', 'remove')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (logRow?.original_text) {
          restoredBody = logRow.original_text;
        }
      }

      await deps.supabaseAdmin
        .from(table)
        .update({
          ...(restoredBody ? { body: restoredBody } : {}),
          status: 'visible',
          updated_at: new Date().toISOString(),
        })
        .eq('id', targetId);

      await deps.supabaseAdmin.from('moderation_log').insert({
        action: 'restore',
        target_type: targetType,
        target_id: targetId,
        target_user_id: row.author_id,
        actor_id: actor.userId,
        reason: reason || 'Admin restore',
      });

      return { status: 200, json: { ok: true, status: 'visible' } };
    }

    if (op === 'ban' || op === 'mute') {
      const targetUserId = typeof body?.targetUserId === 'string' ? body.targetUserId : '';
      const hours = typeof body?.hours === 'number' && body.hours > 0 ? body.hours : null;
      const roomId = typeof body?.roomId === 'string' ? body.roomId : '';
      const offendingType = body?.offendingType === 'thread' ? 'thread' : 'message';
      const offendingId = typeof body?.offendingId === 'string' ? body.offendingId : '';
      const removeOffending = body?.removeOffending !== false;
      if (!targetUserId) return { status: 400, json: { error: 'targetUserId required.' } };

      // Prevent banning or muting another administrator (profiles.role or app_metadata.role)
      const [{ data: targetRoleRow }, authUserLookup] = await Promise.all([
        deps.supabaseAdmin
          .from('profiles')
          .select('role')
          .eq('id', targetUserId)
          .maybeSingle(),
        deps.supabaseAdmin.auth?.admin?.getUserById
          ? deps.supabaseAdmin.auth.admin.getUserById(targetUserId).catch((err: unknown) => {
              console.warn('[theatre] getUserById failed during admin guard:', err);
              return { data: { user: null }, error: err };
            })
          : Promise.resolve({ data: { user: null }, error: null }),
      ]);
      const targetAuthUser = (authUserLookup as any)?.data?.user || null;
      if ((authUserLookup as any)?.error) {
        return { status: 503, json: { error: 'Unable to verify target user role. Try again.' } };
      }
      if (targetRoleRow?.role === 'admin' || targetAuthUser?.app_metadata?.role === 'admin') {
        return { status: 403, json: { error: 'Cannot ban or mute an administrator.' } };
      }

      const expiresAt = hours ? new Date(Date.now() + hours * 3600 * 1000).toISOString() : null;

      // Capture offending message/thread + recent messages for support-appeal audit log
      let capturedText: string | null =
        typeof body?.offendingText === 'string' && body.offendingText.trim()
          ? body.offendingText.trim().slice(0, 1000)
          : null;

      if (offendingId) {
        const table = offendingType === 'thread' ? 'threads' : 'messages';
        const { data: offRow } = await deps.supabaseAdmin
          .from(table)
          .select('*')
          .eq('id', offendingId)
          .maybeSingle();

        if (offRow && offRow.author_id === targetUserId) {
          capturedText =
            offendingType === 'thread'
              ? `${offRow.title || ''}\n${offRow.body || ''}`.trim()
              : offRow.body || capturedText;

          if (removeOffending && offRow.status === 'visible') {
            await deps.supabaseAdmin
              .from(table)
              .update({ body: null, status: 'removed', updated_at: new Date().toISOString() })
              .eq('id', offendingId);

            await publishToWorker(deps, offRow.room_id, {
              type: offendingType === 'thread' ? 'thread:removed' : 'message:removed',
              roomId: offRow.room_id,
              messageId: offendingType === 'message' ? offendingId : undefined,
              threadId: offendingType === 'thread' ? offendingId : undefined,
              status: 'removed',
            });
          }
        }
      }

      const [{ data: recentMsgs }, { data: targetProfile }] = await Promise.all([
        deps.supabaseAdmin
          .from('messages')
          .select('id, room_id, body, status, created_at')
          .eq('author_id', targetUserId)
          .order('created_at', { ascending: false })
          .limit(5),
        deps.supabaseAdmin
          .from('chat_profiles')
          .select('handle')
          .eq('user_id', targetUserId)
          .maybeSingle(),
      ]);

      const targetEmail = targetAuthUser?.email || null;
      const targetHandle = targetProfile?.handle || null;
      const evidenceSummary = (recentMsgs || [])
        .filter((m: any) => m.body)
        .map((m: any) => `[${m.created_at}] ${String(m.body).slice(0, 200)}`);

      if (!capturedText && evidenceSummary.length > 0) {
        capturedText = evidenceSummary[0];
      }

      await deps.supabaseAdmin.from('bans').insert({
        user_id: targetUserId,
        kind: op,
        reason: reason || `Admin ${op}`,
        expires_at: expiresAt,
        created_by: actor.userId,
      });

      // Optional email notification via Resend (free tier, server-side only)
      let emailSent = false;
      let emailNote = 'No email provider configured (RESEND_API_KEY not set); in-app block active across all sessions.';
      if (deps.resendApiKey && targetEmail) {
        try {
          const fetchFn = deps.fetchImpl || fetch;
          const durationLabel = expiresAt ? `until ${new Date(expiresAt).toUTCString()}` : 'permanently';
          const emailRes = await fetchFn('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${deps.resendApiKey}`,
            },
            body: JSON.stringify({
              from: deps.fromEmail || 'Manekshaw.Vision <onboarding@resend.dev>',
              to: [targetEmail],
              subject: `Manekshaw.Vision Theatre: Account ${op === 'ban' ? 'Suspended' : 'Muted'}`,
              text: [
                `Hello${targetHandle ? ` @${targetHandle}` : ''},`,
                '',
                `Your access to Manekshaw.Vision Theatre has been ${op === 'ban' ? 'suspended across all rooms and sessions' : 'muted'} ${durationLabel}.`,
                `Reason: ${reason || `Admin ${op}`}`,
                '',
                'Support and appeals: support.manvis@proton.me',
              ].join('\n'),
            }),
            signal: AbortSignal.timeout(5000),
          });
          emailSent = emailRes.ok;
          emailNote = emailRes.ok
            ? 'Notification email dispatched to user inbox.'
            : `Email provider returned ${emailRes.status}; in-app block active across all sessions.`;
        } catch {
          emailNote = 'Email dispatch failed; in-app block active across all sessions.';
        }
      }

      await deps.supabaseAdmin.from('moderation_log').insert({
        action: op,
        target_type: 'user',
        target_id: offendingId || null,
        target_user_id: targetUserId,
        actor_id: actor.userId,
        original_text: capturedText,
        reason: reason || `Admin ${op}`,
        metadata: {
          expiresAt,
          targetHandle,
          offendingId: offendingId || null,
          offendingType: offendingId ? offendingType : null,
          recentMessages: evidenceSummary,
          emailSent,
        },
      });

      if (roomId) {
        await publishToWorker(deps, roomId, {
          type: 'user:banned',
          roomId,
          userId: targetUserId,
          kind: op,
          reason: reason || `Admin ${op}`,
        });
      }

      return { status: 200, json: { ok: true, op, emailSent, emailNote } };
    }

    if (op === 'archive_room' || op === 'unarchive_room') {
      const roomId = typeof body?.roomId === 'string' ? body.roomId : '';
      if (!roomId) return { status: 400, json: { error: 'roomId required.' } };
      const archived = op === 'archive_room';
      await deps.supabaseAdmin.from('rooms').update({ is_archived: archived }).eq('id', roomId);
      await deps.supabaseAdmin.from('moderation_log').insert({
        action: op,
        target_type: 'room',
        target_id: roomId,
        actor_id: actor.userId,
        reason: reason || op,
      });
      return { status: 200, json: { ok: true, isArchived: archived } };
    }

    return { status: 400, json: { error: 'Unknown admin op.' } };
  }

  return { status: 400, json: { error: 'Unknown action.' } };
}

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

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const supabaseAdmin = getSupabaseAdmin();
  if (!supabaseAdmin) {
    return res.status(503).json({ error: 'Theatre backend not configured (Supabase service key missing).' });
  }

  const authHeader = req.headers?.authorization || req.headers?.Authorization;
  const rawAuth = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  const token = rawAuth?.startsWith('Bearer ') ? rawAuth.slice(7).trim() : '';

  let parsedBody: any = {};
  if (typeof req.body === 'string') {
    try {
      parsedBody = JSON.parse(req.body || '{}');
    } catch {
      return res.status(400).json({ error: 'Invalid JSON body.' });
    }
  } else {
    parsedBody = req.body || {};
  }

  const result = await handleTheatreAction(parsedBody, token, {
    supabaseAdmin,
    openAiApiKey: process.env.OPENAI_API_KEY || '',
    workerUrl: process.env.THEATRE_WORKER_URL || '',
    workerSecret: process.env.THEATRE_WORKER_SECRET || '',
    resendApiKey: process.env.RESEND_API_KEY || '',
    fromEmail: process.env.THEATRE_FROM_EMAIL || '',
  });

  return res.status(result.status).json(result.json);
}
