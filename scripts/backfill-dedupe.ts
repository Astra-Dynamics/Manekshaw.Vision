import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { sourceForUrl, TIER_PRIORITY, type SourceTier } from '../src/lib/newsSources';
import {
  areSameSourceNearDuplicates,
  canonicalizeUrl,
  computeItemIdentity,
  computeSnippetSimHash,
  countSharedTokens,
  extractEntityTokens,
  jaccardSimilarity,
  normalizeTitleForDedupe,
  simhashHammingDistance,
  titlesDifferInNumbersOrEntities,
  tokenizeTitle,
  type AlsoReportedSource,
} from '../src/lib/feedUtils';
import { buildTitleHistory, type TitleHistoryEntry } from './lib/supabaseWrite';

export interface BackfillArticleRow {
  id: string;
  title: string;
  summary: string;
  link: string;
  source_id?: string | null;
  source_name?: string | null;
  source_domain?: string | null;
  tier?: string | null;
  published_at: string;
  first_seen_at?: string | null;
  identity_key?: string | null;
  snippet_simhash?: string | null;
  title_history?: TitleHistoryEntry[] | null;
  also_reported_by?: AlsoReportedSource[] | null;
  merged_into?: string | null;
}

export interface BackfillPatch {
  id: string;
  identity_key?: string | null;
  snippet_simhash?: string | null;
  source_id?: string | null;
  title?: string;
  summary?: string;
  title_history?: TitleHistoryEntry[];
  also_reported_by?: AlsoReportedSource[];
  merged_into?: string | null;
  updated_at: string;
}

export interface BackfillSampleMerge {
  kind: 'legacy' | 'same-source' | 'cross-source-cluster';
  mergedId: string;
  mergedTitle: string;
  mergedSource: string;
  primaryId: string;
  primaryTitle: string;
  primarySource: string;
}

export interface BackfillPlan {
  totalScanned: number;
  legacyFlagged: number;
  identityAssigned: number;
  simhashAssigned: number;
  sameSourceMerged: number;
  crossSourceClustered: number;
  patches: BackfillPatch[];
  samples: BackfillSampleMerge[];
}

const SEVENTY_TWO_HOURS_MS = 72 * 60 * 60 * 1000;

export function planBackfillDedupe(
  rawRows: BackfillArticleRow[],
  nowIso: string = new Date().toISOString()
): BackfillPlan {
  const activeRows = rawRows.filter((r) => !r.merged_into);
  const patchMap = new Map<string, BackfillPatch>();
  const samples: BackfillSampleMerge[] = [];

  let legacyFlagged = 0;
  let identityAssigned = 0;
  let simhashAssigned = 0;
  let sameSourceMerged = 0;
  let crossSourceClustered = 0;

  const ensurePatch = (id: string): BackfillPatch => {
    let p = patchMap.get(id);
    if (!p) {
      p = { id, updated_at: nowIso };
      patchMap.set(id, p);
    }
    return p;
  };

  interface EnrichedRow {
    row: BackfillArticleRow;
    sourceId: string;
    sourceName: string;
    tier: SourceTier;
    canonicalUrl: string;
    identityKey: string;
    simhash: string | null;
    pubTs: number;
    firstSeenTs: number;
    mergedInto: string | null;
  }

  const enriched: EnrichedRow[] = [];

  // 1. Flag legacy Google News / search URLs & compute identity_key + snippet_simhash
  for (const row of activeRows) {
    const link = row.link || '';
    if (/news\.google\.com|\/search\?(q|hl)=/i.test(link)) {
      const p = ensurePatch(row.id);
      p.merged_into = 'legacy_google_news';
      legacyFlagged++;
      if (samples.length < 20) {
        samples.push({
          kind: 'legacy',
          mergedId: row.id,
          mergedTitle: row.title,
          mergedSource: row.source_name || row.source_domain || 'legacy',
          primaryId: 'legacy_google_news',
          primaryTitle: 'Filtered legacy redirect URL',
          primarySource: 'system',
        });
      }
      continue;
    }

    const canonicalUrl = canonicalizeUrl(link) || link;
    const reg = sourceForUrl(canonicalUrl);
    const sourceId = row.source_id || reg?.id || row.source_domain || 'unknown';
    const sourceName = row.source_name || reg?.name || row.source_domain || sourceId;
    const tier: SourceTier =
      (row.tier as SourceTier) && TIER_PRIORITY[row.tier as SourceTier]
        ? (row.tier as SourceTier)
        : reg?.tier || 'media';

    const identity = computeItemIdentity({
      sourceId,
      canonicalUrl,
      title: row.title,
    });
    const simhash = computeSnippetSimHash(row.summary || row.title);

    if (row.identity_key !== identity.identityKey) {
      const p = ensurePatch(row.id);
      p.identity_key = identity.identityKey;
      if (!row.source_id && reg?.id) p.source_id = reg.id;
      identityAssigned++;
    }
    if (simhash && row.snippet_simhash !== simhash) {
      const p = ensurePatch(row.id);
      p.snippet_simhash = simhash;
      simhashAssigned++;
    }

    enriched.push({
      row,
      sourceId,
      sourceName,
      tier,
      canonicalUrl,
      identityKey: identity.identityKey,
      simhash,
      pubTs: Date.parse(row.published_at) || 0,
      firstSeenTs: Date.parse(row.first_seen_at || row.published_at) || 0,
      mergedInto: null,
    });
  }

  // 2. Same-source deduplication (identityKey + canonicalUrl + 72h near-duplicate)
  const bySource = new Map<string, EnrichedRow[]>();
  for (const item of enriched) {
    const list = bySource.get(item.sourceId) || [];
    list.push(item);
    bySource.set(item.sourceId, list);
  }

  const survivors: EnrichedRow[] = [];
  for (const [, list] of bySource.entries()) {
    // Oldest first_seen_at first so primary keeps earliest first_seen_at
    list.sort((a, b) => a.firstSeenTs - b.firstSeenTs);
    const kept: EnrichedRow[] = [];

    for (const item of list) {
      const match = kept.find(
        (prev) =>
          prev.identityKey === item.identityKey ||
          prev.canonicalUrl === item.canonicalUrl ||
          areSameSourceNearDuplicates(
            {
              title: prev.row.title,
              publishedAt: prev.row.published_at,
              snippetSimhash: prev.simhash,
              identityKey: prev.identityKey,
            },
            {
              title: item.row.title,
              publishedAt: item.row.published_at,
              snippetSimhash: item.simhash,
              identityKey: item.identityKey,
            }
          )
      );

      if (!match) {
        kept.push(item);
        continue;
      }

      sameSourceMerged++;
      item.mergedInto = match.row.id;
      const mp = ensurePatch(item.row.id);
      mp.merged_into = match.row.id;

      // Update primary with newest title and preserve old title in title_history
      if (item.pubTs > match.pubTs && item.row.title !== match.row.title) {
        const pp = ensurePatch(match.row.id);
        pp.title_history = buildTitleHistory(
          match.row.title,
          pp.title_history ?? match.row.title_history ?? undefined,
          item.row.title,
          nowIso
        );
        pp.title = item.row.title;
        pp.summary = item.row.summary;
        match.row.title = item.row.title;
        match.pubTs = item.pubTs;
      }

      if (samples.length < 20) {
        samples.push({
          kind: 'same-source',
          mergedId: item.row.id,
          mergedTitle: item.row.title,
          mergedSource: item.sourceName,
          primaryId: match.row.id,
          primaryTitle: match.row.title,
          primarySource: match.sourceName,
        });
      }
    }
    survivors.push(...kept);
  }

  // 3. Cross-source clustering (72h, SimHash <= 3 or Jaccard >= 0.58 + >= 2 shared entities)
  const tokenized = survivors.map((s) => {
    const norm = normalizeTitleForDedupe(s.row.title);
    return {
      entry: s,
      tokens: tokenizeTitle(norm),
      entities: extractEntityTokens(norm),
    };
  });

  const clusters: Array<typeof tokenized> = [];
  for (const item of tokenized) {
    let targetCluster: (typeof tokenized) | null = null;
    for (const cls of clusters) {
      const rep = cls[0];
      if (Math.abs(item.entry.pubTs - rep.entry.pubTs) > SEVENTY_TWO_HOURS_MS) continue;
      if (item.entry.sourceId === rep.entry.sourceId) continue;
      if (titlesDifferInNumbersOrEntities(item.entry.row.title, rep.entry.row.title)) continue;

      const simhashOk =
        Boolean(item.entry.simhash && rep.entry.simhash) &&
        simhashHammingDistance(item.entry.simhash!, rep.entry.simhash!) <= 3;

      const sim = jaccardSimilarity(item.tokens, rep.tokens);
      const sharedEnt = countSharedTokens(item.entities, rep.entities);

      if (simhashOk || (sim >= 0.58 && sharedEnt >= 2)) {
        targetCluster = cls;
        break;
      }
    }
    if (targetCluster) {
      targetCluster.push(item);
    } else {
      clusters.push([item]);
    }
  }

  for (const cls of clusters) {
    if (cls.length < 2) continue;
    // Pick highest tier priority, then newest published_at
    const sorted = [...cls].sort((a, b) => {
      const pDiff = (TIER_PRIORITY[b.entry.tier] ?? 0) - (TIER_PRIORITY[a.entry.tier] ?? 0);
      if (pDiff !== 0) return pDiff;
      return b.entry.pubTs - a.entry.pubTs;
    });
    const primary = sorted[0].entry;
    const seenSrc = new Set<string>([primary.sourceId]);
    const alsoReported: AlsoReportedSource[] = Array.isArray(primary.row.also_reported_by)
      ? [...primary.row.also_reported_by]
      : [];
    for (const a of alsoReported) seenSrc.add(a.sourceId);

    for (let i = 1; i < sorted.length; i++) {
      const member = sorted[i].entry;
      if (!seenSrc.has(member.sourceId)) {
        seenSrc.add(member.sourceId);
        alsoReported.push({
          sourceId: member.sourceId,
          sourceName: member.sourceName,
          tier: member.tier,
          link: member.canonicalUrl,
        });
      }
      const mp = ensurePatch(member.row.id);
      mp.merged_into = primary.row.id;
      crossSourceClustered++;

      if (samples.length < 20) {
        samples.push({
          kind: 'cross-source-cluster',
          mergedId: member.row.id,
          mergedTitle: member.row.title,
          mergedSource: member.sourceName,
          primaryId: primary.row.id,
          primaryTitle: primary.row.title,
          primarySource: primary.sourceName,
        });
      }
    }

    const pp = ensurePatch(primary.row.id);
    pp.also_reported_by = alsoReported;
  }

  return {
    totalScanned: rawRows.length,
    legacyFlagged,
    identityAssigned,
    simhashAssigned,
    sameSourceMerged,
    crossSourceClustered,
    patches: Array.from(patchMap.values()),
    samples: samples.slice(0, 20),
  };
}

async function loadEnvFallback(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const name of ['.env.local', '.env']) {
    try {
      const raw = await fs.readFile(path.resolve(process.cwd(), name), 'utf8');
      for (const line of raw.split(/\r?\n/)) {
        const m = line.match(/^([^#=]+)=(.*)$/);
        if (m) out[m[1].trim()] = m[2].trim().replace(/^["']|["']$/g, '');
      }
    } catch {
      // ignore missing env file
    }
  }
  return out;
}

async function main() {
  const apply = process.argv.includes('--apply');
  const dryRun = !apply;
  const envFile = await loadEnvFallback();
  const supabaseUrl = (process.env.SUPABASE_URL || envFile.SUPABASE_URL || '').trim().replace(/\/$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || envFile.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const readKey = serviceKey || (process.env.SUPABASE_ANON_KEY || envFile.SUPABASE_ANON_KEY || '').trim();

  if (!supabaseUrl || !readKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY/SUPABASE_ANON_KEY');
  }
  if (apply && !serviceKey) {
    throw new Error('--apply requires SUPABASE_SERVICE_ROLE_KEY');
  }

  const headers: Record<string, string> = {
    apikey: readKey,
    Authorization: `Bearer ${readKey}`,
    'Content-Type': 'application/json',
  };

  const cutoffIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const rows: BackfillArticleRow[] = [];
  let offset = 0;
  const pageSize = 1000;

  let selectCols =
    'id,title,summary,link,source_id,source_name,source_domain,tier,published_at,first_seen_at,identity_key,snippet_simhash,title_history,also_reported_by,merged_into';

  while (true) {
    const url = `${supabaseUrl}/rest/v1/articles?select=${selectCols}&published_at=gte.${encodeURIComponent(cutoffIso)}&order=published_at.desc&limit=${pageSize}&offset=${offset}`;
    let res = await fetch(url, { headers });
    if (!res.ok && res.status === 400 && dryRun && selectCols.includes('identity_key')) {
      selectCols =
        'id,title,summary,link,source_id,source_name,source_domain,tier,published_at,first_seen_at,also_reported_by';
      const fallbackUrl = `${supabaseUrl}/rest/v1/articles?select=${selectCols}&published_at=gte.${encodeURIComponent(cutoffIso)}&order=published_at.desc&limit=${pageSize}&offset=${offset}`;
      res = await fetch(fallbackUrl, { headers });
    }
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Fetch 30d articles failed (${res.status}): ${body.slice(0, 200)}`);
    }
    const batch = (await res.json()) as BackfillArticleRow[];
    rows.push(...batch);
    if (batch.length < pageSize) break;
    offset += pageSize;
  }

  const plan = planBackfillDedupe(rows);
  console.log(
    JSON.stringify(
      {
        mode: dryRun ? 'dry-run' : 'apply',
        totalScanned: plan.totalScanned,
        legacyFlagged: plan.legacyFlagged,
        identityAssigned: plan.identityAssigned,
        simhashAssigned: plan.simhashAssigned,
        sameSourceMerged: plan.sameSourceMerged,
        crossSourceClustered: plan.crossSourceClustered,
        totalPatches: plan.patches.length,
      },
      null,
      2
    )
  );

  console.log('\n--- 20 SAMPLE MERGES ---');
  for (const s of plan.samples) {
    console.log(
      `[${s.kind}] (${s.mergedSource}) "${s.mergedTitle}" -> (${s.primarySource}) "${s.primaryTitle}"`
    );
  }

  if (dryRun) {
    console.log('\nDry-run complete. Re-run with --apply and SUPABASE_SERVICE_ROLE_KEY to persist.');
    return;
  }

  // Apply patches in chunked batches (<= 100 per group or single-row PATCH)
  let applied = 0;
  for (const p of plan.patches) {
    const { id, ...fields } = p;
    const res = await fetch(
      `${supabaseUrl}/rest/v1/articles?id=eq.${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        headers: { ...headers, Prefer: 'return=minimal' },
        body: JSON.stringify(fields),
      }
    );
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`PATCH ${id} failed (${res.status}): ${body.slice(0, 200)}`);
    }
    applied++;
  }
  console.log(`Applied ${applied} patches cleanly.`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('Backfill failed:', err);
    process.exit(1);
  });
}
