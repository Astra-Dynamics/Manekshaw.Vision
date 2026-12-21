export interface VercelRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  query: Record<string, string | string[] | undefined>;
  body?: any;
}

export interface VercelResponse {
  status(code: number): VercelResponse;
  json(body: any): VercelResponse;
  setHeader(name: string, value: string | number | readonly string[]): VercelResponse;
  end(chunk?: any): VercelResponse;
}

interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

const MAX_MESSAGE_CHARS = 600;
const MAX_HISTORY_TURNS = 6;
const DAILY_USER_LIMIT = 25;
const RATE_WINDOW_MS = 24 * 60 * 60 * 1000;

// Lightweight per-instance rate limiter (protects free-tier quota against bursts)
const userRateMap = new Map<string, { count: number; resetAt: number }>();

function checkUserRateLimit(userId: string): { allowed: boolean; remaining: number } {
  const now = Date.now();
  const entry = userRateMap.get(userId);
  if (!entry || now > entry.resetAt) {
    userRateMap.set(userId, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return { allowed: true, remaining: DAILY_USER_LIMIT - 1 };
  }
  if (entry.count >= DAILY_USER_LIMIT) {
    return { allowed: false, remaining: 0 };
  }
  entry.count += 1;
  return { allowed: true, remaining: DAILY_USER_LIMIT - entry.count };
}

const MANVIS_KNOWLEDGE = `
PLATFORM: Manekshaw.Vision (manvis.tech) by Team Astra Dynamics — Sovereign OSINT & Defense Intelligence Dashboard.
ROUTES:
- / (Landing Page), /dashboard (Live Tactical Map & Intelligence Desk), /status (System Status & Feeds), /about (Methodology & SOI Policy), /privacy, /terms, /login, /signup.
NAVIGATION & SHORTCUTS:
- Cmd+K / Ctrl+K opens the Command Palette to jump to theaters, hotspots, assets, or layers.
- Header controls: Theater View selector (Global, India/South Asia, Indo-Pacific, Middle East, Europe/Ukraine, Americas), Time Window (1h, 6h, 24h, 7d, 30d), Live Coordinates (click to edit lat, lon, zoom), World Clock, Share Link, Save Workspace (for signed-in users), Light/Dark Theme toggle (Sun/Moon), Audio toggle, Fullscreen, Intel Workstation drawer (4-square grid), and Intel Desk toggle.
TACTICAL LAYERS (Left Dock):
- Kinetic & Conflict: Middle East Strikes, Conflict Zones, Intel Hotspots, Fortified Frontlines.
- Military & Strategic: Military Bases, Nuclear Sites, Strategic Assets, Air Defense (ADIZ), Electronic Warfare / GPS Jamming.
- Infrastructure & Environment: Maritime Chokepoints, Grid & Cable Outages, Severe Weather, Earthquakes & Volcanoes (USGS/NASA EONET).
- Geopolitical & Economics: Financial Centers, Sanctions Regimes, Emergency Bulletins.
INTELLIGENCE DESK (Right Panel):
- Feed: Live ingested OSINT dispatches (30-min pipeline) + USGS/NASA/NOAA/ADSB sensors, severity & source tier tags, click any card to open its Dossier.
- Videos: 75+ live news & analyst streams with persistent audio/video player.
- Hotspots: Escalation Index (0-100) flashpoints with AIR/NAVAL/EW/ADIZ telemetry.
- Wars: Active conflict theaters with belligerents and casualty estimates.
- Assets: Strategic bases, carrier groups, nuclear/missile sites, and radar arrays with category filters.
- Dossier: Detailed inspection view for any selected map feature, hotspot, conflict, or article.
SOVEREIGNTY POLICY:
- Enforces official Survey of India (SOI) demarcations (Jammu & Kashmir, Ladakh, Aksai Chin, Arunachal Pradesh).
SUPPORT & ACCOUNTS:
- Sign up / Sign in via Email, Google, or GitHub on /login or the header Shield icon to save workspaces and use ManVis Assistant.
- If feeds look stale, check /status or try switching time window (24h/7d/30d). Dark/Light mode is toggled via the Sun/Moon icon in the header.
`.trim();

async function verifySupabaseUser(
  supabaseUrl: string,
  anonKey: string,
  token: string
): Promise<{ id: string; email?: string } | null> {
  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.id) return null;
    return { id: String(data.id), email: data.email };
  } catch {
    return null;
  }
}

async function fetchLiveManVisContext(
  supabaseUrl: string,
  readKey: string,
  bearerToken: string
): Promise<string> {
  const headers: Record<string, string> = {
    apikey: readKey,
    Authorization: `Bearer ${bearerToken}`,
    Accept: 'application/json',
  };

  try {
    const [artRes, hsRes] = await Promise.allSettled([
      fetch(
        `${supabaseUrl}/rest/v1/articles?select=title,source_name,category,severity,region,published_at&order=published_at.desc&limit=8`,
        { headers, signal: AbortSignal.timeout(2500) }
      ),
      fetch(
        `${supabaseUrl}/rest/v1/hotspot_scores?select=name,escalation_score,escalation_trend,region&order=escalation_score.desc&limit=5`,
        { headers, signal: AbortSignal.timeout(2500) }
      ),
    ]);

    const lines: string[] = [];

    if (artRes.status === 'fulfilled' && artRes.value.ok) {
      const arts = await artRes.value.json();
      if (Array.isArray(arts) && arts.length > 0) {
        lines.push('LATEST LIVE DISPATCHES:');
        for (const a of arts) {
          lines.push(
            `- [${String(a.severity || 'medium').toUpperCase()}] ${a.title} (${a.source_name || 'OSINT'}, ${a.region || 'GLOBAL'}, ${a.published_at || ''})`
          );
        }
      }
    }

    if (hsRes.status === 'fulfilled' && hsRes.value.ok) {
      const hs = await hsRes.value.json();
      if (Array.isArray(hs) && hs.length > 0) {
        lines.push('TOP ACTIVE HOTSPOTS:');
        for (const h of hs) {
          lines.push(
            `- ${h.name}: score ${h.escalation_score}, trend ${h.escalation_trend || 'stable'} (${h.region || 'GLOBAL'})`
          );
        }
      }
    }

    return lines.join('\n');
  } catch {
    return '';
  }
}

async function callGeminiFlash(
  apiKey: string,
  systemPrompt: string,
  history: ChatTurn[],
  userMessage: string
): Promise<string> {
  const contents = [
    ...history.map((t) => ({
      role: t.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: t.content }],
    })),
    { role: 'user', parts: [{ text: userMessage }] },
  ];

  const models = ['gemini-3.5-flash-lite', 'gemini-2.5-flash'];
  let lastErr = 'Gemini request failed';

  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              system_instruction: { parts: [{ text: systemPrompt }] },
              contents,
              generationConfig: {
                temperature: 0.15,
                maxOutputTokens: 1200,
              },
            }),
            signal: AbortSignal.timeout(15000),
          }
        );

        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          lastErr = `Gemini error (${res.status}): ${errText.slice(0, 180)}`;
          if (res.status === 404) break;
          if ((res.status === 429 || res.status >= 500) && attempt === 0) {
            await new Promise((r) => setTimeout(r, 650));
            continue;
          }
          throw new Error(lastErr);
        }

        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (!text) throw new Error('Empty Gemini response');
        return text;
      } catch (e: any) {
        lastErr = e?.message || lastErr;
        if (attempt === 0 && !String(lastErr).includes('Gemini error (400)') && !String(lastErr).includes('Gemini error (403)')) {
          await new Promise((r) => setTimeout(r, 650));
          continue;
        }
        if (!String(lastErr).includes('Gemini error (404)')) {
          throw e;
        }
      }
    }
  }

  throw new Error(lastErr);
}

async function callGroqFallback(
  apiKey: string,
  systemPrompt: string,
  history: ChatTurn[],
  userMessage: string
): Promise<string> {
  const messages = [
    { role: 'system', content: systemPrompt },
    ...history.map((t) => ({ role: t.role, content: t.content })),
    { role: 'user', content: userMessage },
  ];

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'llama-3.3-70b-versatile',
      messages,
      temperature: 0.15,
      max_tokens: 1200,
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Groq error (${res.status}): ${errText.slice(0, 180)}`);
  }

  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('Empty Groq response');
  return text;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const supabaseUrl = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    'https://fahbbsdgurtwmfjhtxkh.supabase.co'
  ).replace(/\/$/, '');
  const supabaseAnonKey =
    process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const geminiKey = process.env.GEMINI_API_KEY || '';
  const groqKey = process.env.GROQ_API_KEY || '';

  const authHeader = req.headers?.authorization || req.headers?.Authorization;
  const rawAuth = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  const token = rawAuth?.startsWith('Bearer ') ? rawAuth.slice(7).trim() : '';

  if (!token) {
    return res.status(401).json({ error: 'Sign in required to use ManVis Assistant.' });
  }

  const verifyKey = supabaseAnonKey || supabaseServiceKey;
  if (!verifyKey) {
    return res.status(503).json({ error: 'Auth service not configured.' });
  }

  const user = await verifySupabaseUser(supabaseUrl, verifyKey, token);
  if (!user) {
    return res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
  }

  const rate = checkUserRateLimit(user.id);
  if (!rate.allowed) {
    return res.status(429).json({
      error: `Daily limit (${DAILY_USER_LIMIT} queries/day) reached. Please try again tomorrow.`,
    });
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
  if (!rawMessage) {
    return res.status(400).json({ error: 'Message is required.' });
  }
  const userMessage = rawMessage.slice(0, MAX_MESSAGE_CHARS);

  const history: ChatTurn[] = Array.isArray(body.history)
    ? body.history
        .filter(
          (m: any) =>
            m &&
            (m.role === 'user' || m.role === 'assistant') &&
            typeof m.content === 'string' &&
            m.content.trim().length > 0
        )
        .slice(-MAX_HISTORY_TURNS)
        .map((m: any) => ({ role: m.role, content: m.content.trim().slice(0, MAX_MESSAGE_CHARS) }))
    : [];

  const activeRoute = typeof body.route === 'string' ? body.route.slice(0, 60) : '/dashboard';
  const screenContext =
    body.context && typeof body.context === 'object' ? body.context : null;

  if (!geminiKey && !groqKey) {
    return res.status(503).json({
      error: 'Ask ManVis AI key is not configured on the server yet (GEMINI_API_KEY).',
    });
  }

  const liveContext = await fetchLiveManVisContext(
    supabaseUrl,
    supabaseServiceKey || verifyKey,
    supabaseServiceKey || token
  );

  const screenContextLines: string[] = [];
  if (screenContext) {
    if (screenContext.timeRange) {
      screenContextLines.push(`- Time Range: ${String(screenContext.timeRange).slice(0, 20)}`);
    }
    if (Array.isArray(screenContext.activeLayers) && screenContext.activeLayers.length > 0) {
      screenContextLines.push(
        `- Active Layers (${screenContext.activeLayers.length}): ${screenContext.activeLayers
          .slice(0, 16)
          .map((l: unknown) => String(l))
          .join(', ')}`
      );
    }
    if (typeof screenContext.visibleFeedCount === 'number') {
      screenContextLines.push(`- Visible Feed Items: ${screenContext.visibleFeedCount}`);
    }
    if (screenContext.selectedFeature && typeof screenContext.selectedFeature === 'object') {
      const sf = screenContext.selectedFeature;
      screenContextLines.push(
        `- Selected Entity on Screen: ${String(sf.name || 'Unknown')} (${String(
          sf.category || sf.layer || 'intel'
        )}, severity: ${String(sf.severity || 'n/a')}) — ${String(sf.description || '').slice(0, 320)}`
      );
    }
    if (Array.isArray(screenContext.topHeadlines) && screenContext.topHeadlines.length > 0) {
      screenContextLines.push(
        `- Top Visible Headlines:\n  * ${screenContext.topHeadlines
          .slice(0, 5)
          .map((h: unknown) => String(h).slice(0, 160))
          .join('\n  * ')}`
      );
    }
  }

  const systemPrompt = [
    'You are Ask ManVis, the operator’s personal AI intelligence assistant inside Manekshaw.Vision (manvis.tech) by Team Astra Dynamics.',
    'PURPOSE: Help the signed-in operator analyze what is on screen, get concise briefings, query live OSINT dispatches/hotspots/layers, and understand Manekshaw.Vision.',
    'SCOPE: Answer questions across OSINT intel, geopolitics, defense dispatches, hotspots, strategic assets, active layers, economic & financial telemetry (markets, stocks/defense-sector equities, macroeconomics, commodities, energy/oil, trade, sanctions, supply chains), cyber/space/infrastructure, and Manekshaw.Vision features. If a user asks about markets or stocks (e.g. "condition of stocks") and live ticker quotes are not in the snapshot, do NOT dismiss the question as out of scope: clearly note that real-time stock ticker quotes are not ingested, and brief the operator on relevant economic, sanctions, defense-sector, energy, and geopolitical drivers from the live feed/layers instead. Only decline genuinely unrelated requests (e.g. cooking recipes, general coding, entertainment trivia) in 1-2 sentences.',
    'STYLE: Crisp, analytical, tactical briefing style. Cite sources/timestamps when present in the live snapshot or screen context. Never invent facts, scores, or dispatches.',
    'MAP DIRECTIVES: Whenever the operator asks to show, locate, fly to, filter, highlight, or compare a geographic region, radius, layers, bases, GPS/GNSS jamming, or border/country telemetry, append ONE compact SINGLE-LINE fenced JSON block at the very end of your reply using ```manvis_action ... ``` (after your Markdown text; no newlines inside JSON). Valid layer keys: bases, hotspots, fortifiedBorders, adizZones, nuclear, waterways, iranAttacks, natural, weather, economic, sanctions. Schema: {"flyTo":{"lon":number,"lat":number,"zoom":number,"label":string},"enableLayers":string[],"highlight":{"center":{"lon":number,"lat":number},"radiusKm":number,"keywords":string[],"countries":string[],"layerKeys":string[]},"briefing":{"title":string,"summary":string,"citations":string[]}}. Keep briefing.summary to 2 concise sentences with source citations.',
    `CURRENT ROUTE: ${activeRoute}`,
    '',
    MANVIS_KNOWLEDGE,
    '',
    screenContextLines.length > 0 ? `ON-SCREEN CONTEXT:\n${screenContextLines.join('\n')}` : '',
    '',
    liveContext ? `LIVE PLATFORM SNAPSHOT:\n${liveContext}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  try {
    let reply = '';
    if (geminiKey) {
      try {
        reply = await callGeminiFlash(geminiKey, systemPrompt, history, userMessage);
      } catch (gemErr) {
        if (groqKey) {
          reply = await callGroqFallback(groqKey, systemPrompt, history, userMessage);
        } else {
          throw gemErr;
        }
      }
    } else if (groqKey) {
      reply = await callGroqFallback(groqKey, systemPrompt, history, userMessage);
    }

    return res.status(200).json({
      reply,
      remaining: rate.remaining,
    });
  } catch (err: any) {
    const msg = String(err?.message || err || '');
    console.error('[api/chat] Error:', msg);
    if (msg.includes('(429)')) {
      return res.status(429).json({
        error: 'Gemini rate limit reached. Please wait a few seconds and retry.',
      });
    }
    return res.status(502).json({
      error: 'Assistant temporarily unavailable. Please try again shortly.',
    });
  }
}
