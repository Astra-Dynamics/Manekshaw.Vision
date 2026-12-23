/**
 * Merges duplicate reports of the same incident among recent key events, so one incident is one row
 * with "+N outlets" instead of three rows. Runs after judge-key-events.ts.
 *
 *   npx tsx scripts/cluster-key-events.ts [--dry-run]
 */
import { clusterEvents, mergeAlsoReported, pickLead, type ClusterRow } from './lib/clusterEvents';

const WINDOW_HOURS = 48;

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !serviceKey) {
    console.log('cluster-key-events: no Supabase credentials, nothing to do.');
    return;
  }
  const headers: Record<string, string> = { apikey: serviceKey, 'Content-Type': 'application/json' };
  if (serviceKey.split('.').length === 3) headers.Authorization = `Bearer ${serviceKey}`;
  const env = {
    groqKey: (process.env.GROQ_API_KEY || '').trim() || undefined,
    geminiKey: (process.env.GEMINI_API_KEY || '').trim() || undefined,
    log: (m: string) => console.warn(`[cluster] ${m}`),
  };
  if (!env.groqKey && !env.geminiKey) {
    console.log('cluster-key-events: no LLM keys, skipping.');
    return;
  }

  const cutoff = new Date(Date.now() - WINDOW_HOURS * 3600000).toISOString();
  const res = await fetch(
    `${supabaseUrl}/rest/v1/articles?select=id,brief,place,event_type,significance,tier,source_id,source_name,link,published_at,also_reported_by` +
      `&is_key_event=eq.true&merged_into=is.null&brief=not.is.null&published_at=gte.${encodeURIComponent(cutoff)}` +
      `&order=published_at.desc&limit=300`,
    { headers }
  );
  if (!res.ok) {
    console.error(`cluster-key-events: fetch failed (${res.status}) ${(await res.text()).slice(0, 200)}`);
    process.exit(1);
  }
  const raw = (await res.json()) as any[];
  const rows: ClusterRow[] = raw.map((r) => ({
    id: r.id,
    brief: r.brief,
    place: r.place,
    eventType: r.event_type,
    significance: Number(r.significance) || 3,
    tier: r.tier,
    sourceId: r.source_id,
    sourceName: r.source_name,
    link: r.link,
    publishedAt: r.published_at,
    alsoReportedBy: Array.isArray(r.also_reported_by) ? r.also_reported_by : [],
  }));
  if (rows.length < 2) {
    console.log('cluster-key-events: fewer than 2 key events in window.');
    return;
  }

  const groups = await clusterEvents(rows, env);
  const byId = new Map(rows.map((r) => [r.id, r]));
  let merged = 0;
  for (const ids of groups) {
    const members = ids.map((id) => byId.get(id)!);
    const lead = pickLead(members);
    const others = members.filter((m) => m.id !== lead.id);
    console.log(`${dryRun ? '[dry] ' : ''}merge ${others.length} into "${lead.brief}"`);
    others.forEach((o) => console.log(`        - ${o.brief}`));
    if (dryRun) continue;

    const alsoReported = mergeAlsoReported(lead, others);
    const patch = async (id: string, body: Record<string, unknown>) => {
      const r = await fetch(`${supabaseUrl}/rest/v1/articles?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { ...headers, Prefer: 'return=minimal' },
        body: JSON.stringify(body),
      });
      if (!r.ok) console.warn(`[cluster] PATCH ${id} failed (${r.status})`);
      return r.ok;
    };
    // Lead first, so a failure never hides an incident entirely.
    if (!(await patch(lead.id, { also_reported_by: alsoReported }))) continue;
    for (const o of others) if (await patch(o.id, { merged_into: lead.id })) merged++;
  }
  console.log(`cluster-key-events: examined=${rows.length} groups=${groups.length} merged=${merged}`);
}

main().catch((e) => {
  console.error('cluster-key-events failed:', e);
  process.exit(1);
});
