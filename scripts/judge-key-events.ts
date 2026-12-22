/**
 * Judges stored articles: is it a key event, what is the one-line brief, where did it happen.
 * Runs after ingest-feeds.ts in the ingest workflow (and can be run locally with --file for a dry look).
 *
 *   npx tsx scripts/judge-key-events.ts                 # judge unjudged rows in Supabase
 *   npx tsx scripts/judge-key-events.ts --dry-run       # print verdicts, write nothing
 *   npx tsx scripts/judge-key-events.ts --file in.json  # judge [{id,title,snippet,source}] from a file, no DB
 */
import fs from 'node:fs/promises';
import { ruleGate } from '../src/lib/keyEvents';
import { judgeItems, ruleVerdict, type JudgeInput, type Verdict } from './lib/keyEventJudge';
import { loadGeoMatcher } from './lib/geo';

const WINDOW_DAYS = 14;
const FETCH_LIMIT = 400; // rows examined per run
const LLM_BUDGET = 90; // items sent to the model per run (free-tier friendly)
const PATCH_CONCURRENCY = 6;

interface Row {
  id: string;
  title: string;
  summary: string | null;
  source_name: string | null;
  published_at: string;
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function mapLimit<T>(items: T[], limit: number, fn: (x: T) => Promise<void>) {
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (cursor < items.length) await fn(items[cursor++]);
    })
  );
}

function printVerdicts(inputs: JudgeInput[], verdicts: Verdict[]) {
  inputs.forEach((i, n) => {
    const v = verdicts[n];
    console.log(`${v.keep ? 'KEEP' : 'drop'} sig=${v.significance} [${v.via}] ${v.keep ? `${v.brief} | ${v.place || '-'}` : i.title.slice(0, 80)}`);
  });
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const env = {
    groqKey: (process.env.GROQ_API_KEY || '').trim() || undefined,
    geminiKey: (process.env.GEMINI_API_KEY || '').trim() || undefined,
    log: (m: string) => console.warn(`[judge] ${m}`),
  };

  const file = arg('--file');
  if (file) {
    const inputs = JSON.parse(await fs.readFile(file, 'utf8')) as JudgeInput[];
    printVerdicts(inputs, await judgeItems(inputs, env));
    return;
  }

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !serviceKey) {
    console.log('judge-key-events: no Supabase credentials, nothing to do.');
    return;
  }
  const headers: Record<string, string> = { apikey: serviceKey, 'Content-Type': 'application/json' };
  if (serviceKey.split('.').length === 3) headers.Authorization = `Bearer ${serviceKey}`;

  const cutoff = new Date(Date.now() - WINDOW_DAYS * 86400000).toISOString();
  const url =
    `${supabaseUrl}/rest/v1/articles?select=id,title,summary,source_name,published_at` +
    `&judged_at=is.null&merged_into=is.null&published_at=gte.${encodeURIComponent(cutoff)}` +
    `&order=published_at.desc&limit=${FETCH_LIMIT}`;
  const res = await fetch(url, { headers });
  if (!res.ok) {
    console.error(`judge-key-events: fetch failed (${res.status}) ${(await res.text()).slice(0, 200)}`);
    console.error('Has supabase/migrations/012_key_events.sql been run?');
    process.exit(1);
  }
  const rows = (await res.json()) as Row[];
  if (rows.length === 0) {
    console.log('judge-key-events: nothing unjudged.');
    return;
  }

  const inputs: JudgeInput[] = rows.map((r) => ({
    id: r.id,
    title: r.title,
    snippet: r.summary || '',
    source: r.source_name || '',
  }));

  // 1) Deterministic pre-filter: sport/entertainment/corporate noise never reaches the model.
  const final = new Map<string, { verdict: Verdict; settled: boolean }>();
  const toLlm: JudgeInput[] = [];
  for (const i of inputs) {
    const gate = ruleGate(i.title, i.snippet);
    if (!gate.keep && gate.reason === 'noise') {
      final.set(i.id, { verdict: ruleVerdict(i), settled: true });
    } else if (toLlm.length < LLM_BUDGET) {
      toLlm.push(i);
    } else {
      // Over budget: apply rules now (visible immediately) but leave unjudged so the model reviews it next run.
      final.set(i.id, { verdict: ruleVerdict(i), settled: false });
    }
  }

  // 2) Model judgement for the rest.
  const llm = await judgeItems(toLlm, env);
  llm.forEach((v) => final.set(v.id, { verdict: v, settled: v.via === 'llm' }));

  const geo = await loadGeoMatcher();
  const byId = new Map(rows.map((r) => [r.id, r]));
  const nowIso = new Date().toISOString();

  if (dryRun) {
    printVerdicts(inputs, inputs.map((i) => final.get(i.id)!.verdict));
    return;
  }

  let kept = 0;
  let dropped = 0;
  let failed = 0;
  await mapLimit(Array.from(final.entries()), PATCH_CONCURRENCY, async ([id, { verdict: v, settled }]) => {
    const row = byId.get(id)!;
    const body: Record<string, unknown> = {
      is_key_event: v.keep,
      significance: v.significance,
      brief: v.keep ? v.brief : null,
      place: v.keep && v.place ? v.place : null,
      event_type: v.keep ? v.eventType : null,
      judged_at: settled ? nowIso : null,
    };
    if (v.keep) {
      const g = geo(`${row.title}. ${row.summary || ''}. ${v.place}`);
      body.coordinates = g.coordinates; // null when unknown: never the publisher's home country
      body.country_code = g.countryCode;
      body.related_hotspot = g.hotspot;
      body.region = g.region || 'global';
    }
    const r = await fetch(`${supabaseUrl}/rest/v1/articles?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { ...headers, Prefer: 'return=minimal' },
      body: JSON.stringify(body),
    });
    if (!r.ok) {
      failed++;
      if (failed <= 3) console.warn(`[judge] PATCH ${id} failed (${r.status}) ${(await r.text()).slice(0, 160)}`);
    } else if (v.keep) kept++;
    else dropped++;
  });

  const viaLlm = llm.filter((v) => v.via === 'llm').length;
  console.log(
    `judge-key-events: examined=${rows.length} llm=${viaLlm}/${toLlm.length} kept=${kept} dropped=${dropped} failed=${failed}`
  );
  if (failed > rows.length / 2) process.exit(1);
}

main().catch((e) => {
  console.error('judge-key-events failed:', e);
  process.exit(1);
});
