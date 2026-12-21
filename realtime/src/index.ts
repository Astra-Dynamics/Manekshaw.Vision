import { DurableObject } from 'cloudflare:workers';

export interface Env {
  THEATRE_ROOM: DurableObjectNamespace<TheatreRoomDO>;
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  THEATRE_WORKER_SECRET: string;
  GITHUB_DISPATCH_TOKEN?: string;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyTheatreConnection(
  token: string,
  env: Env
): Promise<{ ok: boolean; userId?: string; status?: number; reason?: string }> {
  if (!token) {
    return { ok: false, status: 401, reason: 'Missing authentication token' };
  }

  const baseUrl = (env.SUPABASE_URL || '').replace(/\/$/, '');
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!baseUrl || !serviceKey) {
    return { ok: false, status: 503, reason: 'Realtime verification unavailable' };
  }

  try {
    // 1. Verify Supabase JWT without logging the token
    const userRes = await fetch(`${baseUrl}/auth/v1/user`, {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!userRes.ok) {
      return { ok: false, status: 401, reason: 'Invalid session' };
    }
    const userJson = (await userRes.json()) as { id?: string };
    const userId = userJson?.id;
    if (!userId) {
      return { ok: false, status: 401, reason: 'Invalid user' };
    }

    // 2. Verify Theatre profile exists & user has no active ban
    const [profileRes, banRes] = await Promise.all([
      fetch(
        `${baseUrl}/rest/v1/chat_profiles?user_id=eq.${encodeURIComponent(userId)}&select=user_id&limit=1`,
        {
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
          },
        }
      ),
      fetch(
        `${baseUrl}/rest/v1/bans?user_id=eq.${encodeURIComponent(userId)}&kind=eq.ban&select=expires_at`,
        {
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
          },
        }
      ),
    ]);

    if (!profileRes.ok || !banRes.ok) {
      return { ok: false, status: 503, reason: 'Membership check failed' };
    }

    const profiles = (await profileRes.json()) as Array<{ user_id: string }>;
    if (!Array.isArray(profiles) || profiles.length === 0) {
      return { ok: false, status: 403, reason: 'Theatre profile required' };
    }

    const bans = (await banRes.json()) as Array<{ expires_at: string | null }>;
    const now = Date.now();
    const isBanned =
      Array.isArray(bans) &&
      bans.some((b) => !b.expires_at || Date.parse(b.expires_at) > now);
    if (isBanned) {
      return { ok: false, status: 403, reason: 'Banned from Theatre' };
    }

    return { ok: true, userId };
  } catch {
    return { ok: false, status: 503, reason: 'Verification error' };
  }
}

export class TheatreRoomDO extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // SQLite-backed Durable Object metadata table (lightweight room state)
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS room_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // WebSocket upgrade (receive-only via WebSocket Hibernation API)
    if (request.headers.get('Upgrade') === 'websocket') {
      const userId = request.headers.get('X-Theatre-User-Id') || 'anon';
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);

      // Hibernation API: zero compute cost while room is idle
      this.ctx.acceptWebSocket(server, [`user:${userId}`]);
      return new Response(null, { status: 101, webSocket: client });
    }

    // Internal broadcast endpoint called from api/theatre.ts
    if (request.method === 'POST' && url.pathname === '/broadcast') {
      const payload = (await request.json().catch(() => null)) as {
        event?: { type?: string; userId?: string; [k: string]: unknown };
      } | null;

      if (!payload?.event) {
        return Response.json({ error: 'Missing event payload' }, { status: 400 });
      }

      const serialized = JSON.stringify(payload.event);
      const sockets = this.ctx.getWebSockets();

      for (const ws of sockets) {
        try {
          ws.send(serialized);
        } catch {
          try {
            ws.close(1011, 'Send failed');
          } catch {
            // Ignore closed socket
          }
        }
      }

      // If a user was banned, immediately close their active sockets in this room
      if (payload.event.type === 'user:banned' && typeof payload.event.userId === 'string') {
        const bannedSockets = this.ctx.getWebSockets(`user:${payload.event.userId}`);
        for (const ws of bannedSockets) {
          try {
            ws.close(4003, 'Banned');
          } catch {
            // Ignore
          }
        }
      }

      return Response.json({ ok: true, delivered: sockets.length });
    }

    return new Response('Not found', { status: 404 });
  }

  // Receive-only sockets: ignore/reject any client-initiated frames
  async webSocketMessage(ws: WebSocket, _message: string | ArrayBuffer): Promise<void> {
    try {
      ws.send(JSON.stringify({ type: 'error', error: 'receive_only_socket' }));
    } catch {
      // Ignore
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code, reason);
    } catch {
      // Ignore
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    try {
      ws.close(1011, 'Socket error');
    } catch {
      // Ignore
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/health') {
      return Response.json({ ok: true, service: 'manvis-theatre-realtime' });
    }

    // Internal publish route called by Vercel /api/theatre with shared secret
    if (request.method === 'POST' && url.pathname === '/internal/publish') {
      const auth = request.headers.get('Authorization') || '';
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
      if (!env.THEATRE_WORKER_SECRET || !constantTimeEqual(token, env.THEATRE_WORKER_SECRET)) {
        return Response.json({ error: 'Unauthorized' }, { status: 401 });
      }

      const body = (await request.json().catch(() => null)) as {
        roomId?: string;
        event?: Record<string, unknown>;
      } | null;

      if (!body?.roomId || !body?.event) {
        return Response.json({ error: 'roomId and event are required' }, { status: 400 });
      }

      const stub = env.THEATRE_ROOM.get(env.THEATRE_ROOM.idFromName(body.roomId));
      return stub.fetch('https://do.internal/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: body.event }),
      });
    }

    // Public WebSocket connect route: /ws?room=<roomId>&token=<jwt>
    if (url.pathname === '/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') {
        return Response.json({ error: 'Expected WebSocket upgrade' }, { status: 426 });
      }

      const roomId = url.searchParams.get('room') || '';
      if (!roomId || !/^[0-9a-f-]{8,64}$/i.test(roomId)) {
        return Response.json({ error: 'Invalid room' }, { status: 400 });
      }

      // Accept JWT from query param or Bearer header; never log token or full URL
      const authHeader = request.headers.get('Authorization') || '';
      const token =
        (authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '') ||
        url.searchParams.get('token') ||
        '';

      const check = await verifyTheatreConnection(token, env);
      if (!check.ok || !check.userId) {
        return Response.json({ error: check.reason || 'Forbidden' }, { status: check.status || 403 });
      }

      const stub = env.THEATRE_ROOM.get(env.THEATRE_ROOM.idFromName(roomId));
      const doHeaders = new Headers(request.headers);
      doHeaders.set('X-Theatre-User-Id', check.userId);
      return stub.fetch(new Request('https://do.internal/ws', { headers: doHeaders }));
    }

    return Response.json({ error: 'Not found' }, { status: 404 });
  },

  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    if (!env.GITHUB_DISPATCH_TOKEN) {
      console.warn('[cron] GITHUB_DISPATCH_TOKEN not set; skipping ingest-intel dispatch');
      return;
    }

    const dispatchPromise = fetch(
      'https://api.github.com/repos/Astra-Dynamics/Manekshaw.Vision/actions/workflows/ingest-intel.yml/dispatches',
      {
        method: 'POST',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
          'User-Agent': 'ManekshawVisionBot/1.0 (+https://manvis.tech)',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ref: 'main' }),
      }
    )
      .then((res) => {
        if (!res.ok) {
          console.error(`[cron] ingest-intel dispatch failed: HTTP ${res.status}`);
        } else {
          console.log('[cron] ingest-intel workflow_dispatch triggered');
        }
      })
      .catch((err) => {
        console.error('[cron] ingest-intel dispatch error:', err instanceof Error ? err.message : String(err));
      });

    ctx.waitUntil(dispatchPromise);
  },
};
