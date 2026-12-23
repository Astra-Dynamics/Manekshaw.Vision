/**
 * Recomputes hotspot_scores from stored key events (last 7 days).
 * Score = recency-weighted event points; delta = score now minus the score as of 24h ago.
 * Replaces the old logic that gave every hotspot 65 and counted articles x 0.8 as a "delta".
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { formatDelta, hotspotScoreAt, hotspotTrend, trendIsReliable } from '../src/lib/keyEvents';

async function main() {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !serviceKey) {
    console.log('score-hotspots: no Supabase credentials, skipping.');
    return;
  }
  const headers: Record<string, string> = { apikey: serviceKey, 'Content-Type': 'application/json' };
  if (serviceKey.split('.').length === 3) headers.Authorization = `Bearer ${serviceKey}`;

  const gaz = JSON.parse(await fs.readFile(path.resolve(process.cwd(), 'config', 'gazetteer.json'), 'utf8'));
  const hotspots: Record<string, any> = gaz.hotspots || {};

  const cutoff = new Date(Date.now() - 8 * 86400000).toISOString();
  const res = await fetch(
    `${supabaseUrl}/rest/v1/articles?select=related_hotspot,significance,published_at,link` +
      `&is_key_event=eq.true&related_hotspot=not.is.null&merged_into=is.null` +
      `&published_at=gte.${encodeURIComponent(cutoff)}&limit=2000`,
    { headers }
  );
  if (!res.ok) {
    console.error(`score-hotspots: fetch failed (${res.status}). Has migration 012 been run?`);
    process.exit(1);
  }
  const events = (await res.json()) as Array<{ related_hotspot: string; significance: number; published_at: string; link: string }>;

  const now = Date.now();

  // Is yesterday's data judged well enough to show a trend? (See trendIsReliable.)
  const countIn = async (extra: string): Promise<number> => {
    const from = new Date(now - 48 * 3600000).toISOString();
    const to = new Date(now - 24 * 3600000).toISOString();
    const r = await fetch(
      `${supabaseUrl}/rest/v1/articles?select=id&merged_into=is.null&published_at=gte.${encodeURIComponent(from)}&published_at=lt.${encodeURIComponent(to)}${extra}`,
      { headers: { ...headers, Prefer: 'count=exact', Range: '0-0' } }
    );
    const m = (r.headers.get('content-range') || '').match(/\/(\d+)$/);
    return m ? Number(m[1]) : 0;
  };
  const totalYesterday = await countIn('');
  const judgedYesterday = await countIn('&judged_at=not.is.null');
  const trendOk = trendIsReliable(totalYesterday, judgedYesterday);
  console.log(`score-hotspots: yesterday judged ${judgedYesterday}/${totalYesterday} -> trend ${trendOk ? 'shown' : 'suppressed'}`);

  const rows = Object.entries(hotspots).map(([id, h]) => {
    const mine = events
      .filter((e) => e.related_hotspot === id)
      .map((e) => ({ significance: e.significance, publishedAt: e.published_at }));
    const cur = hotspotScoreAt(mine, now);
    const prev = hotspotScoreAt(mine, now - 24 * 3600000);
    const delta = trendOk ? cur.score - prev.score : 0;
    const crit = mine.filter((e) => e.significance >= 5).length;
    const links = events.filter((e) => e.related_hotspot === id).slice(0, 4).map((e) => e.link);
    const nowIso = new Date(now).toISOString();
    return {
      id,
      hotspot_id: id,
      name: h.name || id,
      coordinates: h.coords || h.coordinates,
      escalation_score: cur.score,
      score: cur.score,
      escalation_trend: hotspotTrend(delta),
      escalation_delta: formatDelta(delta),
      delta,
      region: h.region || h.theater || null,
      country_code: h.countryCode || h.country || null,
      telemetry: { activeReports: cur.count, criticalAlerts: crit, window: '7d', trendReliable: trendOk },
      description: cur.count > 0 ? `${cur.count} key event${cur.count === 1 ? '' : 's'} reported in the last 7 days.` : 'No key events reported in the last 7 days.',
      why_it_matters: h.whyItMatters || 'Strategic defence, chokepoint security or border integrity.',
      contributing_links: links,
      article_count: cur.count,
      updated_at: nowIso,
      last_updated_at: nowIso,
    };
  });

  const up = await fetch(`${supabaseUrl}/rest/v1/hotspot_scores?on_conflict=id`, {
    method: 'POST',
    headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(rows),
  });
  if (!up.ok) {
    console.error(`score-hotspots: upsert failed (${up.status}) ${(await up.text()).slice(0, 300)}`);
    process.exit(1);
  }
  const active = rows.filter((r) => r.article_count > 0).length;
  console.log(`score-hotspots: ${rows.length} hotspots scored, ${active} with recent events.`);
}

main().catch((e) => {
  console.error('score-hotspots failed:', e);
  process.exit(1);
});
