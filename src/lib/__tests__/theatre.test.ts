import fs from 'fs';
import path from 'path';
import { describe, it, expect, vi } from 'vitest';
import {
  checkPreModeration,
  evaluateOpenAIModerationResult,
  handleTheatreAction,
  type TheatreDeps,
} from '../../../api/theatre';

function createMockSupabase(overrides: {
  banned?: boolean;
  recentMsgCount?: number;
  dailyMsgCount?: number;
  roomKind?: 'chat' | 'forum';
} = {}) {
  const inserts: Array<{ table: string; row: any }> = [];
  const updates: Array<{ table: string; patch: any }> = [];

  const mockClient: any = {
    auth: {
      getUser: vi.fn(async (token: string) => {
        if (!token) return { data: { user: null }, error: new Error('missing') };
        return {
          data: {
            user: {
              id: 'user-1',
              created_at: new Date(Date.now() - 48 * 3600 * 1000).toISOString(),
              app_metadata: { role: 'individual' },
            },
          },
          error: null,
        };
      }),
    },
    from: vi.fn((table: string) => {
      const state: { gteCol?: string; gteVal?: string; head?: boolean } = {};
      const chain: any = {
        select: (_cols: string, opts?: { count?: string; head?: boolean }) => {
          state.head = opts?.head;
          return chain;
        },
        eq: () => chain,
        gte: (col: string, val: string) => {
          state.gteCol = col;
          state.gteVal = val;
          return chain;
        },
        order: () => chain,
        limit: () => {
          if (table === 'messages' && !state.head) {
            const rows =
              (overrides.recentMsgCount ?? 0) > 0
                ? [{ id: 'm-recent', created_at: new Date().toISOString() }]
                : [];
            return Promise.resolve({ data: rows, error: null });
          }
          if (table === 'threads' && !state.head) {
            return Promise.resolve({ data: [], error: null });
          }
          return chain;
        },
        maybeSingle: async () => {
          if (table === 'chat_profiles') {
            return {
              data: {
                user_id: 'user-1',
                handle: 'sentinel_01',
                rules_accepted_at: '2026-12-01T00:00:00Z',
                age_confirmed_at: '2026-12-01T00:00:00Z',
              },
              error: null,
            };
          }
          if (table === 'profiles') return { data: { role: 'individual' }, error: null };
          if (table === 'rooms') {
            return {
              data: { id: 'room-1', kind: overrides.roomKind || 'chat', is_archived: false },
              error: null,
            };
          }
          return { data: null, error: null };
        },
        insert: (row: any) => {
          inserts.push({ table, row });
          return {
            select: () => ({
              single: async () => ({
                data: { id: 'new-id', ...row, created_at: new Date().toISOString() },
                error: null,
              }),
            }),
          };
        },
        update: (patch: any) => {
          updates.push({ table, patch });
          return { eq: async () => ({ error: null }) };
        },
        then: (resolve: any) => {
          if (table === 'bans') {
            return Promise.resolve({
              data: overrides.banned
                ? [{ kind: 'ban', reason: 'Rule violation', expires_at: null }]
                : [],
              error: null,
            }).then(resolve);
          }
          if (table === 'messages' && state.head) {
            return Promise.resolve({
              count: overrides.dailyMsgCount ?? 0,
              error: null,
            }).then(resolve);
          }
          if (table === 'threads' && state.head) {
            return Promise.resolve({ count: 0, error: null }).then(resolve);
          }
          return Promise.resolve({ data: [], count: 0, error: null }).then(resolve);
        },
      };
      return chain;
    }),
  };

  return { mockClient, inserts, updates };
}

describe('/theatre security, moderation & rate limiting', () => {
  it('SQL migration revokes direct client writes and blocks browser inserts into messages', () => {
    const sqlPath = path.resolve('supabase/migrations/011_theatre.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');

    expect(sql).toContain('ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;');
    expect(sql).toContain('REVOKE ALL ON TABLE public.messages FROM anon, authenticated;');
    expect(sql).toContain('REVOKE ALL ON TABLE public.threads FROM anon, authenticated;');
    expect(sql).toContain('REVOKE ALL ON TABLE public.rooms FROM anon, authenticated;');
    expect(sql).toContain('REVOKE ALL ON TABLE public.bans FROM anon, authenticated;');
    expect(sql).toContain('REVOKE ALL ON TABLE public.moderation_log FROM anon, authenticated;');

    // No client INSERT/UPDATE/DELETE policies exist for authenticated or anon
    expect(sql).not.toMatch(/FOR\s+INSERT\s+TO\s+(anon|authenticated)/i);
    expect(sql).not.toMatch(/FOR\s+UPDATE\s+TO\s+(anon|authenticated)/i);
    expect(sql).not.toMatch(/FOR\s+DELETE\s+TO\s+(anon|authenticated)/i);
  });

  it('prevents a banned user from posting any message', async () => {
    const { mockClient, inserts } = createMockSupabase({ banned: true });
    const deps: TheatreDeps = {
      supabaseAdmin: mockClient,
      openAiApiKey: 'test-key',
      workerUrl: '',
      workerSecret: '',
    };

    const res = await handleTheatreAction(
      { action: 'post_message', roomId: 'room-1', body: 'Hello theatre' },
      'valid-jwt',
      deps
    );

    expect(res.status).toBe(403);
    expect(res.json.banned).toBe(true);
    expect(inserts).toHaveLength(0);
  });

  it('never stores a flagged message (blocklist, OpenAI sexual/hate, or OpenAI outage)', async () => {
    const { mockClient, inserts } = createMockSupabase();

    // 1. Hinglish / English / Hindi blocklist
    const blockedRes = await handleTheatreAction(
      { action: 'post_message', roomId: 'room-1', body: 'you are a chutiya' },
      'valid-jwt',
      { supabaseAdmin: mockClient, openAiApiKey: 'test-key', workerUrl: '', workerSecret: '' }
    );
    expect(blockedRes.status).toBe(400);
    expect(inserts).toHaveLength(0);

    // 2. OpenAI flagged sexual/hate
    const openaiFlaggedFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          results: [{ flagged: true, categories: { hate: true, violence: false } }],
        }),
        { status: 200 }
      )
    ) as unknown as typeof fetch;

    const flaggedRes = await handleTheatreAction(
      { action: 'post_message', roomId: 'room-1', body: 'Some hostile hate speech' },
      'valid-jwt',
      {
        supabaseAdmin: mockClient,
        openAiApiKey: 'test-key',
        workerUrl: '',
        workerSecret: '',
        fetchImpl: openaiFlaggedFetch,
      }
    );
    expect(flaggedRes.status).toBe(400);
    expect(inserts).toHaveLength(0);

    // 3. OpenAI error/timeout fails closed ("try again") and never stores
    const failingFetch = vi.fn(async () => new Response('err', { status: 500 })) as unknown as typeof fetch;
    const failClosedRes = await handleTheatreAction(
      { action: 'post_message', roomId: 'room-1', body: 'Clean analytical update on Red Sea.' },
      'valid-jwt',
      {
        supabaseAdmin: mockClient,
        openAiApiKey: 'test-key',
        workerUrl: '',
        workerSecret: '',
        fetchImpl: failingFetch,
      }
    );
    expect(failClosedRes.status).toBe(503);
    expect(String(failClosedRes.json.error).toLowerCase()).toContain('try again');
    expect(inserts).toHaveLength(0);
  });

  it('allows normal war news with plain violence category alone, while blocking PII and new-account links', () => {
    const warNewsDecision = evaluateOpenAIModerationResult({
      flagged: true,
      categories: { violence: true, 'violence/graphic': false, sexual: false, hate: false },
    });
    expect(warNewsDecision.allowed).toBe(true);

    const newAccAge = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
    expect(checkPreModeration('Check https://example.com', { accountCreatedAt: newAccAge }).allowed).toBe(false);
    expect(checkPreModeration('Email me at test@example.com', {}).allowed).toBe(false);
    expect(checkPreModeration('Call +91 98765 43210 now', {}).allowed).toBe(false);
  });

  it('enforces database-backed 3s cooldown and 100/day rate limit', async () => {
    // 1 per 3 seconds
    const { mockClient: coolClient, inserts: coolInserts } = createMockSupabase({ recentMsgCount: 1 });
    const coolRes = await handleTheatreAction(
      { action: 'post_message', roomId: 'room-1', body: 'Second rapid message' },
      'valid-jwt',
      { supabaseAdmin: coolClient, openAiApiKey: 'test-key', workerUrl: '', workerSecret: '' }
    );
    expect(coolRes.status).toBe(429);
    expect(coolInserts).toHaveLength(0);

    // 100 per day
    const { mockClient: dailyClient, inserts: dailyInserts } = createMockSupabase({ dailyMsgCount: 100 });
    const dailyRes = await handleTheatreAction(
      { action: 'post_message', roomId: 'room-1', body: 'Message 101 today' },
      'valid-jwt',
      { supabaseAdmin: dailyClient, openAiApiKey: 'test-key', workerUrl: '', workerSecret: '' }
    );
    expect(dailyRes.status).toBe(429);
    expect(dailyInserts).toHaveLength(0);
  });

  it('prevents banning an administrator whose role is set only in app_metadata', async () => {
    const { mockClient, inserts } = createMockSupabase();
    mockClient.auth.getUser = vi.fn(async () => ({
      data: {
        user: {
          id: 'admin-1',
          created_at: new Date(Date.now() - 48 * 3600 * 1000).toISOString(),
          app_metadata: { role: 'admin' },
        },
      },
      error: null,
    }));
    mockClient.auth.admin = {
      getUserById: vi.fn(async () => ({
        data: { user: { id: 'admin-2', app_metadata: { role: 'admin' } } },
        error: null,
      })),
    };

    const res = await handleTheatreAction(
      { action: 'admin_action', op: 'ban', targetUserId: 'admin-2', reason: 'test' },
      'admin-jwt',
      { supabaseAdmin: mockClient, openAiApiKey: 'test-key', workerUrl: '', workerSecret: '' }
    );

    expect(res.status).toBe(403);
    expect(inserts).toHaveLength(0);
  });
});
