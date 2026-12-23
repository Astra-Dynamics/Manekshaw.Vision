/**
 * Judges stored articles: is it a key event, what is the one-line brief, where did it happen.
 * Runs after ingest-feeds.ts in the ingest workflow.
 *
 *   npx tsx scripts/judge-key-events.ts                       # judge unjudged rows, then refresh locations
 *   npx tsx scripts/judge-key-events.ts --dry-run             # print verdicts, write nothing
 *   npx tsx scripts/judge-key-events.ts --file in.json        # judge [{id,title,snippet,source}] from a file, no DB
 *   npx tsx scripts/judge-key-events.ts --rejudge-key-events  # re-judge existing key events with the current prompt
 *
 * Only model-judged items are ever published as key events. A rules-only guess has the headline as its "brief",
 * no place and no type, so it is never shown (set JUDGE_ALLOW_RULE_KEEPS=1 to override, e.g. with no API keys).
 */
import fs from 'node:fs/promises';
import { judgeItems, ruleVerdict, type JudgeInput, type Verdict } from './lib/keyEventJudge';
import { loadLocationResolver } from './lib/geo';
import { triageBacklog, type QueueRow } from './lib/judgeQueue';
import { buildJudgedPatch } from './lib/keyEventWrite';

const WINDOW_DAYS = 14;
const KEY_WINDOW_DAYS = 35;
const FETCH_LIMIT = 1200; // rows examined per run
const LLM_BUDGET = Number(process.env.JUDGE_LLM_BUDGET) || 90; // items sent to the model per run (free-tier friendly)
const STALE_UNSIGNALLED_HOURS = 12; // unsignalled items the budget never reached are settled as dropped after this long
const PATCH_CONCURRENCY = 6;
const ALLOW_RULE_KEEPS = process.env.JUDGE_ALLOW_RULE_KEEPS === '1';

interface Row {
  id: string;
  title: string;
  summary: string | null;
  source_name: string | null;
  published_at: string;
  place?: string | null;
  coordinates?: [number, number] | null;
  country_code?: string | null;
  related_hotspot?: string | null;
  region?: string | null;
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
    console.log(`${v.keep ? 'KEEP' : 'drop'} sig=${v.significance} [${v.via}] ${v.keep ? `${v.brief} | ${v.place || '-'} | ${v.eventType}` : i.title.slice(0, 80)}`);
  });
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const rejudge = process.argv.includes('--rejudge-key-events');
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

  const get = async (query: string): Promise<Row[]> => {
    const res = await fetch(`${supabaseUrl}/rest/v1/articles?${query}`, { headers });
    if (!res.ok) {
      console.error(`judge-key-events: fetch failed (${res.status}) ${(await res.text()).slice(0, 200)}`);
      console.error('Has supabase/migrations/012_key_events.sql been run?');
      process.exit(1);
    }
    return (await res.json()) as Row[];
  };
  const patch = async (id: string, body: Record<string, unknown>): Promise<boolean> => {
    const r = await fetch(`${supabaseUrl}/rest/v1/articles?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { ...headers, Prefer: 'return=minimal' },
      body: JSON.stringify(body),
    });
    if (!r.ok) console.warn(`[judge] PATCH ${id} failed (${r.status}) ${(await r.text()).slice(0, 160)}`);
    return r.ok;
  };

  const locator = await loadLocationResolver();
  const nowIso = new Date().toISOString();
  const cols = 'id,title,summary,source_name,published_at';

  /* ---------------- mode: re-judge existing key events (model verdicts only) ---------------- */
  if (rejudge) {
    const cutoff = new Date(Date.now() - KEY_WINDOW_DAYS * 86400000).toISOString();
    const rows = await get(`select=${cols}&is_key_event=eq.true&merged_into=is.null&published_at=gte.${encodeURIComponent(cutoff)}&order=published_at.desc&limit=600`);
    const inputs: JudgeInput[] = rows.map((r) => ({ id: r.id, title: r.title, snippet: r.summary || '', source: r.source_name || '' }));
    const verdicts = (await judgeItems(inputs, env)).filter((v) => v.via === 'llm');
    const byId = new Map(rows.map((r) => [r.id, r]));
    if (dryRun) {
      printVerdicts(verdicts.map((v) => inputs.find((i) => i.id === v.id)!), verdicts);
      return;
    }
    let ok = 0;
    let nowDropped = 0;
    await mapLimit(verdicts, PATCH_CONCURRENCY, async (v) => {
      const row = byId.get(v.id)!;
      const loc = locator.resolve({ title: row.title, summary: row.summary || '', place: v.place });
      if (await patch(v.id, buildJudgedPatch(v, row, loc, nowIso, true))) {
        ok++;
        if (!v.keep) nowDropped++;
      }
    });
    console.log(`judge-key-events --rejudge-key-events: examined=${rows.length} rejudged=${verdicts.length} updated=${ok} nowDropped=${nowDropped}`);
    return;
  }

  /* ---------------- mode: judge the unjudged backlog ---------------- */
  const cutoff = new Date(Date.now() - WINDOW_DAYS * 86400000).toISOString();
  const rows = await get(
    `select=${cols}&judged_at=is.null&merged_into=is.null&published_at=gte.${encodeURIComponent(cutoff)}&order=published_at.desc&limit=${FETCH_LIMIT}`
  );

  if (rows.length === 0) {
    console.log('judge-key-events: nothing unjudged.');
  } else {
    const byIdSource = new Map(rows.map((r) => [r.id, r.source_name || '']));
    const inputs: JudgeInput[] = rows.map((r) => ({ id: r.id, title: r.title, snippet: r.summary || '', source: r.source_name || '' }));

    // 1) Deterministic triage (scripts/lib/judgeQueue.ts): noise is settled without a model call, event-keyword
    //    items go to the model first, and unreached stale items are settled so the backlog always shrinks.
    const queue: QueueRow[] = rows.map((r) => ({ id: r.id, title: r.title, snippet: r.summary || '', publishedAt: r.published_at }));
    const plan = triageBacklog(queue, { budget: LLM_BUDGET, staleHours: STALE_UNSIGNALLED_HOURS });
    const toInput = (r: QueueRow): JudgeInput => ({ id: r.id, title: r.title, snippet: r.snippet, source: byIdSource.get(r.id) || '' });
    const final = new Map<string, { verdict: Verdict; settled: boolean }>();
    for (const r of plan.settleDrop) final.set(r.id, { verdict: ruleVerdict(toInput(r)), settled: true });
    for (const r of plan.unsettledRuleKeep) final.set(r.id, { verdict: ruleVerdict(toInput(r)), settled: false });
    const toLlm = plan.llm.map(toInput);

    // 2) Model judgement for the queued items.
    const llm = await judgeItems(toLlm, env);
    llm.forEach((v) => final.set(v.id, { verdict: v, settled: v.via === 'llm' }));

    if (dryRun) {
      printVerdicts(inputs, inputs.map((i) => final.get(i.id)?.verdict ?? ruleVerdict(i)));
    } else {
      const byId = new Map(rows.map((r) => [r.id, r]));
      let kept = 0;
      let dropped = 0;
      let failed = 0;
      // Published = settled verdicts only (model-judged, or rules-dropped). A rules-only "keep" is never published.
      const writes = Array.from(final.entries()).filter(([, { verdict: v, settled }]) => settled || (v.keep && ALLOW_RULE_KEEPS));
      await mapLimit(writes, PATCH_CONCURRENCY, async ([id, { verdict: v, settled }]) => {
        const row = byId.get(id)!;
        const loc = v.keep ? locator.resolve({ title: row.title, summary: row.summary || '', place: v.place }) : null;
        const ok = await patch(id, buildJudgedPatch(v, row, loc ?? { coordinates: null, countryCode: null, region: null, hotspot: null, matched: null, source: 'none' }, nowIso, settled));
        if (!ok) failed++;
        else if (v.keep) kept++;
        else dropped++;
      });
      const viaLlm = llm.filter((v) => v.via === 'llm').length;
      console.log(
        `judge-key-events: examined=${rows.length} llm=${viaLlm}/${toLlm.length} kept=${kept} dropped=${dropped} carriedOver=${plan.carriedOver.length} waitingForModel=${plan.unsettledRuleKeep.length + (toLlm.length - viaLlm)} failed=${failed}`
      );
      if (failed > rows.length / 2) process.exit(1);
    }
  }

  /* ---------------- refresh locations of existing key events from their stored place text (no model) ---------------- */
  if (!dryRun) {
    const keyCutoff = new Date(Date.now() - KEY_WINDOW_DAYS * 86400000).toISOString();
    const keys = await get(
      `select=id,title,summary,place,coordinates,country_code,related_hotspot,region,published_at,source_name&is_key_event=eq.true&merged_into=is.null&published_at=gte.${encodeURIComponent(keyCutoff)}&limit=800`
    );
    let moved = 0;
    await mapLimit(keys, PATCH_CONCURRENCY, async (r) => {
      const loc = locator.resolve({ title: r.title, summary: r.summary || '', place: r.place || '' });
      const same =
        JSON.stringify(r.coordinates ?? null) === JSON.stringify(loc.coordinates) &&
        (r.country_code ?? null) === loc.countryCode &&
        (r.related_hotspot ?? null) === loc.hotspot;
      if (same) return;
      if (await patch(r.id, { coordinates: loc.coordinates, country_code: loc.countryCode, related_hotspot: loc.hotspot, region: loc.region || 'global' })) moved++;
    });
    if (moved) console.log(`judge-key-events: relocated ${moved} key events from their stored place text`);
  }
}

main().catch((e) => {
  console.error('judge-key-events failed:', e);
  process.exit(1);
});
