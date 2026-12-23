import { z } from 'zod';
import { getSourceById, TIER_PRIORITY, type SourceTier } from '../../src/lib/newsSources';
import {
  areSameSourceNearDuplicates,
  countSharedTokens,
  extractEntityTokens,
  jaccardSimilarity,
  normalizeTitleForDedupe,
  simhashHammingDistance,
  titlesDifferInNumbersOrEntities,
  tokenizeTitle,
  type AlsoReportedSource,
} from '../../src/lib/feedUtils';
import { INTEL_NICHE_IDS } from '../../src/config/niches';
import type { IntelNiche } from '../../src/types';

export const TitleHistoryEntrySchema = z.object({
  title: z.string(),
  seenAt: z.string(),
});

export type TitleHistoryEntry = z.infer<typeof TitleHistoryEntrySchema>;

export const ArticleDbPayloadSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  summary: z.string().min(1),
  source: z.string().min(1),
  source_name: z.string().min(1),
  source_domain: z.string().min(1),
  source_id: z.string().min(1),
  tier: z.string().min(1),
  topics: z.array(z.string()),
  state_affiliated: z.boolean(),
  via_pib: z.boolean(),
  also_reported_by: z.array(
    z.object({
      sourceId: z.string(),
      sourceName: z.string(),
      tier: z.string(),
      link: z.string(),
    })
  ),
  link: z.string().url(),
  published_at: z.string().min(1),
  first_seen_at: z.string().min(1),
  updated_at: z.string().optional(),
  identity_key: z.string().nullable().optional(),
  guid: z.string().nullable().optional(),
  snippet_simhash: z.string().nullable().optional(),
  title_history: z.array(TitleHistoryEntrySchema).max(5).optional(),
  merged_into: z.string().nullable().optional(),
  category: z.string().min(1),
  severity: z.string().min(1),
  // null = location unknown. Never fall back to the publisher's home country.
  coordinates: z.tuple([z.number(), z.number()]).nullable(),
  related_hotspot: z.string().nullable().optional(),
  region: z.string().min(1),
  country_code: z.string().nullable(),
  niches: z.array(z.enum(INTEL_NICHE_IDS)),
  confidence: z.string().min(1),
  origin_type: z.string().min(1),
});

export type ArticleDbPayload = z.infer<typeof ArticleDbPayloadSchema>;

export interface IngestRecordInput {
  id: string;
  canonicalUrl: string;
  title: string;
  summary: string;
  publishedAt: string;
  sourceId: string;
  sourceName: string;
  tier: SourceTier;
  region: string;
  topics: string[];
  stateAffiliated: boolean;
  viaPib: boolean;
  alsoReportedBy: AlsoReportedSource[];
  identityKey?: string | null;
  guid?: string | null;
  snippetSimhash?: string | null;
  category: string;
  severity: string;
  coordinates: [number, number] | null;
  countryCode?: string | null;
  relatedHotspot?: string | null;
  niches: IntelNiche[];
}

export interface ExistingArticleMeta {
  id?: string;
  title?: string;
  published_at: string;
  first_seen_at?: string;
  identity_key?: string | null;
  title_history?: TitleHistoryEntry[];
  also_reported_by?: AlsoReportedSource[];
  source_id?: string | null;
  source_name?: string | null;
  tier?: string | null;
  link?: string | null;
  snippet_simhash?: string | null;
}

export interface SupabaseWriteClient {
  fetchExistingIds(ids: string[]): Promise<Map<string, ExistingArticleMeta>>;
  fetchExistingByIdentityKeys?(keys: string[]): Promise<Map<string, ExistingArticleMeta>>;
  fetchRecentArticles?(windowHours: number): Promise<ExistingArticleMeta[]>;
  upsertBatch(rows: ArticleDbPayload[]): Promise<void>;
  /** Deletes non-key articles older than cutoffIso, and key events older than keyCutoffIso (defaults to cutoffIso). */
  pruneOlderThan(cutoffIso: string, keyCutoffIso?: string): Promise<number>;
}

export interface WriteStats {
  inserted: number;
  updated: number;
  skipped: number;
  deleted: number;
}

export function buildTitleHistory(
  existingTitle: string | undefined,
  existingHistory: TitleHistoryEntry[] | undefined,
  newTitle: string,
  nowIso: string
): TitleHistoryEntry[] {
  const history: TitleHistoryEntry[] = Array.isArray(existingHistory)
    ? [...existingHistory]
    : [];
  if (
    existingTitle &&
    existingTitle.trim() &&
    existingTitle.trim() !== newTitle.trim() &&
    !history.some((h) => h.title === existingTitle.trim())
  ) {
    history.unshift({ title: existingTitle.trim(), seenAt: nowIso });
  }
  return history.slice(0, 5);
}

export function buildArticlePayload(
  r: IngestRecordInput,
  nowIso: string,
  existing?: ExistingArticleMeta,
  mergedInto: string | null = null
): ArticleDbPayload {
  const titleHistory = buildTitleHistory(
    existing?.title,
    existing?.title_history,
    r.title,
    nowIso
  );
  const mergedAlsoReported: AlsoReportedSource[] = [...(r.alsoReportedBy || [])];
  if (Array.isArray(existing?.also_reported_by)) {
    const seen = new Set(mergedAlsoReported.map((a) => a.sourceId));
    for (const alt of existing.also_reported_by) {
      if (!seen.has(alt.sourceId) && alt.sourceId !== r.sourceId) {
        seen.add(alt.sourceId);
        mergedAlsoReported.push(alt);
      }
    }
  }

  const payload: ArticleDbPayload = {
    id: existing?.id || r.id,
    title: r.title,
    summary: r.summary,
    source: r.sourceName,
    source_name: r.sourceName,
    source_domain: new URL(r.canonicalUrl).hostname.replace(/^www\./, ''),
    source_id: r.sourceId,
    tier: r.tier,
    topics: r.topics,
    state_affiliated: r.stateAffiliated,
    via_pib: r.viaPib,
    also_reported_by: mergedAlsoReported,
    link: r.canonicalUrl,
    // Never overwrite published_at or first_seen_at on re-ingest
    published_at: existing?.published_at || r.publishedAt,
    first_seen_at: existing?.first_seen_at || nowIso,
    updated_at: nowIso,
    identity_key: r.identityKey ?? existing?.identity_key ?? null,
    guid: r.guid ?? null,
    snippet_simhash: r.snippetSimhash ?? null,
    title_history: titleHistory,
    merged_into: mergedInto,
    category: r.category,
    severity: r.severity,
    coordinates: r.coordinates,
    related_hotspot: r.relatedHotspot ?? null,
    region: r.region,
    country_code: r.countryCode || null,
    niches: r.niches,
    confidence: 'CONFIRMED',
    origin_type: 'press',
  };
  return ArticleDbPayloadSchema.parse(payload);
}

/** Columns owned by the judge step once a row exists; ingest must not overwrite them on re-ingest. */
const PRESERVED_ON_UPDATE = ['coordinates', 'region', 'country_code', 'related_hotspot', 'category', 'severity', 'niches', 'merged_into'] as const;

export const EXISTENCE_CHUNK_SIZE = 100;
export const UPSERT_BATCH_SIZE = 500;
const MAX_TRANSIENT_RETRIES = 3;

async function fetchWithTransientRetry(
  url: string,
  init: RequestInit,
  opName: string
): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= MAX_TRANSIENT_RETRIES; attempt++) {
    try {
      const res = await fetch(url, init);
      if (res.ok) return res;

      const isTransient = res.status === 429 || res.status >= 500;
      const body = await res.text().catch(() => '');
      if (!isTransient || attempt === MAX_TRANSIENT_RETRIES) {
        throw new Error(`${opName} failed (${res.status}): ${body.slice(0, 200)}`);
      }
      const backoffMs = 400 * Math.pow(2, attempt);
      await new Promise((r) => setTimeout(r, backoffMs));
    } catch (err) {
      lastErr = err;
      const isHttpError =
        err instanceof Error && err.message.startsWith(`${opName} failed (`);
      if (isHttpError || attempt === MAX_TRANSIENT_RETRIES) {
        throw err instanceof Error ? err : new Error(String(err));
      }
      const backoffMs = 400 * Math.pow(2, attempt);
      await new Promise((r) => setTimeout(r, backoffMs));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(`${opName} failed`);
}

export async function persistIngestRecords(
  records: IngestRecordInput[],
  client: SupabaseWriteClient | null,
  opts: { dryRun?: boolean; retentionDays?: number; keyRetentionDays?: number; nowIso?: string } = {}
): Promise<WriteStats> {
  const nowIso = opts.nowIso ?? new Date().toISOString();
  const retentionDays = opts.retentionDays ?? 14;
  const stats: WriteStats = { inserted: 0, updated: 0, skipped: 0, deleted: 0 };

  if (opts.dryRun || !client) {
    for (const r of records) {
      buildArticlePayload(r, nowIso);
      stats.skipped++;
    }
    return stats;
  }

  const allIds = records.map((r) => r.id);
  const existingMap = new Map<string, ExistingArticleMeta>();
  for (let i = 0; i < allIds.length; i += EXISTENCE_CHUNK_SIZE) {
    const chunkMap = await client.fetchExistingIds(
      allIds.slice(i, i + EXISTENCE_CHUNK_SIZE)
    );
    for (const [k, v] of chunkMap.entries()) {
      existingMap.set(k, { ...v, id: v.id || k });
    }
  }

  const byIdentityKey = new Map<string, ExistingArticleMeta>();
  if (client.fetchExistingByIdentityKeys) {
    const keys = records
      .map((r) => r.identityKey)
      .filter((k): k is string => Boolean(k));
    for (let i = 0; i < keys.length; i += EXISTENCE_CHUNK_SIZE) {
      const keyMap = await client.fetchExistingByIdentityKeys(
        keys.slice(i, i + EXISTENCE_CHUNK_SIZE)
      );
      for (const [k, v] of keyMap.entries()) {
        byIdentityKey.set(k, v);
      }
    }
  }

  const recentArticles = client.fetchRecentArticles
    ? await client.fetchRecentArticles(72)
    : [];
  const recentBySource = new Map<string, ExistingArticleMeta[]>();
  for (const row of recentArticles) {
    if (!row.source_id) continue;
    const list = recentBySource.get(row.source_id) || [];
    list.push(row);
    recentBySource.set(row.source_id, list);
  }

  // Collapse same-source near-duplicates within this batch (keep newest title, oldest first_seen_at)
  // Indexed by identityKey, title tokens, and 16-bit SimHash chunks to avoid O(N^2) scans on large batches.
  interface SourceBatchIndex {
    byIdentity: Map<string, IngestRecordInput>;
    byToken: Map<string, IngestRecordInput[]>;
    bySimhashChunk: Map<string, IngestRecordInput[]>;
  }
  const batchIndexBySource = new Map<string, SourceBatchIndex>();
  const collapsedRecords: IngestRecordInput[] = [];

  for (const r of records) {
    let idx = batchIndexBySource.get(r.sourceId);
    if (!idx) {
      idx = {
        byIdentity: new Map(),
        byToken: new Map(),
        bySimhashChunk: new Map(),
      };
      batchIndexBySource.set(r.sourceId, idx);
    }

    const candidates = new Set<IngestRecordInput>();
    if (r.identityKey) {
      const idMatch = idx.byIdentity.get(r.identityKey);
      if (idMatch) candidates.add(idMatch);
    }

    const tok = tokenizeTitle(normalizeTitleForDedupe(r.title));
    if (tok.size >= 3) {
      const counts = new Map<IngestRecordInput, number>();
      for (const t of tok) {
        const list = idx.byToken.get(t);
        if (!list) continue;
        for (const item of list) {
          const c = (counts.get(item) || 0) + 1;
          counts.set(item, c);
          if (c >= 3) candidates.add(item);
        }
      }
    }

    if (r.snippetSimhash && r.snippetSimhash.length === 16) {
      for (let off = 0; off < 16; off += 4) {
        const chunk = `${off}:${r.snippetSimhash.slice(off, off + 4)}`;
        const list = idx.bySimhashChunk.get(chunk);
        if (!list) continue;
        for (const item of list) candidates.add(item);
      }
    }

    let matchedPrev: IngestRecordInput | undefined;
    for (const prev of candidates) {
      if (
        areSameSourceNearDuplicates(
          {
            title: prev.title,
            publishedAt: prev.publishedAt,
            snippetSimhash: prev.snippetSimhash,
            identityKey: prev.identityKey,
          },
          {
            title: r.title,
            publishedAt: r.publishedAt,
            snippetSimhash: r.snippetSimhash,
            identityKey: r.identityKey,
          }
        )
      ) {
        matchedPrev = prev;
        break;
      }
    }

    if (matchedPrev) {
      const prevTs = Date.parse(matchedPrev.publishedAt) || 0;
      const curTs = Date.parse(r.publishedAt) || 0;
      if (curTs > prevTs) {
        matchedPrev.title = r.title;
        matchedPrev.summary = r.summary;
        matchedPrev.snippetSimhash = r.snippetSimhash ?? matchedPrev.snippetSimhash;
      }
      stats.skipped++;
    } else {
      if (r.identityKey) idx.byIdentity.set(r.identityKey, r);
      for (const t of tok) {
        const list = idx.byToken.get(t) || [];
        list.push(r);
        idx.byToken.set(t, list);
      }
      if (r.snippetSimhash && r.snippetSimhash.length === 16) {
        for (let off = 0; off < 16; off += 4) {
          const chunk = `${off}:${r.snippetSimhash.slice(off, off + 4)}`;
          const list = idx.bySimhashChunk.get(chunk) || [];
          list.push(r);
          idx.bySimhashChunk.set(chunk, list);
        }
      }
      collapsedRecords.push(r);
    }
  }

  const payloadsById = new Map<string, ArticleDbPayload>();
  const existingIdsInBatch = new Set<string>();
  for (const r of collapsedRecords) {
    let existing =
      existingMap.get(r.id) ||
      (r.identityKey ? byIdentityKey.get(r.identityKey) : undefined);

    // Same-source 72h near-duplicate lookup against DB
    if (!existing) {
      const candidates = recentBySource.get(r.sourceId) || [];
      existing = candidates.find((c) =>
        areSameSourceNearDuplicates(
          {
            title: c.title || '',
            publishedAt: c.published_at,
            snippetSimhash: c.snippet_simhash,
            identityKey: c.identity_key,
          },
          {
            title: r.title,
            publishedAt: r.publishedAt,
            snippetSimhash: r.snippetSimhash,
            identityKey: r.identityKey,
          }
        )
      );
    }

    // Cross-run clustering against last 72h DB items from other sources
    let mergedInto: string | null = null;
    if (!existing && recentArticles.length > 0) {
      const normR = normalizeTitleForDedupe(r.title);
      const tokR = tokenizeTitle(normR);
      const entR = extractEntityTokens(normR);
      const rTs = Date.parse(r.publishedAt) || 0;

      for (const dbRow of recentArticles) {
        if (!dbRow.id || !dbRow.source_id || dbRow.source_id === r.sourceId) continue;
        const dbTs = Date.parse(dbRow.published_at) || 0;
        if (Math.abs(rTs - dbTs) > 72 * 60 * 60 * 1000) continue;
        if (titlesDifferInNumbersOrEntities(r.title, dbRow.title || '')) continue;

        const simhashMatch =
          Boolean(r.snippetSimhash && dbRow.snippet_simhash) &&
          simhashHammingDistance(r.snippetSimhash!, dbRow.snippet_simhash!) <= 3;

        const normDb = normalizeTitleForDedupe(dbRow.title || '');
        const titleSim = jaccardSimilarity(tokR, tokenizeTitle(normDb));
        const sharedEnt = countSharedTokens(entR, extractEntityTokens(normDb));

        if (simhashMatch || (titleSim >= 0.58 && sharedEnt >= 2)) {
          const dbTier = (dbRow.tier as SourceTier) || 'media';
          if ((TIER_PRIORITY[dbTier] ?? 0) >= (TIER_PRIORITY[r.tier] ?? 0)) {
            mergedInto = dbRow.id;
          }
          break;
        }
      }
    }

    if (existing) {
      stats.updated++;
      existingIdsInBatch.add(existing.id || r.id);
    } else {
      stats.inserted++;
    }
    const built = buildArticlePayload(r, nowIso, existing, mergedInto);
    payloadsById.set(built.id, built);
  }

  // New rows get the full payload. Rows that already exist must not have their judged fields
  // (geo, hotspot, category, severity, niches) overwritten by raw ingest-time guesses, so they are
  // sent separately with those columns omitted. (PostgREST fills missing keys with NULL in mixed
  // batches, hence two uniform batches rather than one mixed batch.)
  const newPayloads: ArticleDbPayload[] = [];
  const existingPayloads: ArticleDbPayload[] = [];
  for (const [id, payload] of payloadsById) {
    if (existingIdsInBatch.has(id)) {
      const reduced: Record<string, unknown> = { ...payload };
      for (const k of PRESERVED_ON_UPDATE) delete reduced[k];
      existingPayloads.push(reduced as unknown as ArticleDbPayload);
    } else {
      newPayloads.push(payload);
    }
  }
  for (const group of [newPayloads, existingPayloads]) {
    for (let i = 0; i < group.length; i += UPSERT_BATCH_SIZE) {
      await client.upsertBatch(group.slice(i, i + UPSERT_BATCH_SIZE));
    }
  }

  const cutoffIso = new Date(
    Date.parse(nowIso) - retentionDays * 24 * 60 * 60 * 1000
  ).toISOString();
  const keyCutoffIso = new Date(
    Date.parse(nowIso) - (opts.keyRetentionDays ?? 35) * 24 * 60 * 60 * 1000
  ).toISOString();
  stats.deleted = await client.pruneOlderThan(cutoffIso, keyCutoffIso);

  return stats;
}

export function createRestSupabaseClient(
  supabaseUrl: string,
  serviceKey: string
): SupabaseWriteClient {
  const baseUrl = supabaseUrl.trim().replace(/\/$/, '');
  const headers: Record<string, string> = {
    apikey: serviceKey,
    'Content-Type': 'application/json',
  };
  if (serviceKey.split('.').length === 3) {
    headers.Authorization = `Bearer ${serviceKey}`;
  }

  return {
    async fetchExistingIds(ids: string[]) {
      const map = new Map<string, ExistingArticleMeta>();
      for (let i = 0; i < ids.length; i += EXISTENCE_CHUNK_SIZE) {
        const chunk = ids.slice(i, i + EXISTENCE_CHUNK_SIZE);
        if (chunk.length === 0) continue;
        const inList = chunk.map((id) => `"${id.replace(/"/g, '')}"`).join(',');
        const url = `${baseUrl}/rest/v1/articles?select=id,title,published_at,first_seen_at,identity_key,title_history,also_reported_by&id=in.(${encodeURIComponent(inList)})`;
        const res = await fetchWithTransientRetry(url, { headers }, 'Supabase fetchExistingIds');
        const rows = (await res.json()) as Array<ExistingArticleMeta & { id: string }>;
        for (const row of rows) {
          map.set(String(row.id), row);
        }
      }
      return map;
    },

    async fetchExistingByIdentityKeys(keys: string[]) {
      const map = new Map<string, ExistingArticleMeta>();
      for (let i = 0; i < keys.length; i += EXISTENCE_CHUNK_SIZE) {
        const chunk = keys.slice(i, i + EXISTENCE_CHUNK_SIZE);
        if (chunk.length === 0) continue;
        const inList = chunk.map((k) => `"${k.replace(/"/g, '')}"`).join(',');
        const url = `${baseUrl}/rest/v1/articles?select=id,title,published_at,first_seen_at,identity_key,title_history,also_reported_by&merged_into=is.null&identity_key=in.(${encodeURIComponent(inList)})`;
        const res = await fetchWithTransientRetry(url, { headers }, 'Supabase fetchExistingByIdentityKeys');
        const rows = (await res.json()) as Array<ExistingArticleMeta & { id: string }>;
        for (const row of rows) {
          if (row.identity_key) {
            map.set(row.identity_key, row);
          }
        }
      }
      return map;
    },

    async fetchRecentArticles(windowHours: number) {
      const cutoffIso = new Date(Date.now() - windowHours * 60 * 60 * 1000).toISOString();
      const url = `${baseUrl}/rest/v1/articles?select=id,title,published_at,first_seen_at,identity_key,title_history,also_reported_by,source_id,source_name,tier,link,snippet_simhash&merged_into=is.null&published_at=gte.${encodeURIComponent(cutoffIso)}&order=published_at.desc&limit=1000`;
      const res = await fetchWithTransientRetry(url, { headers }, 'Supabase fetchRecentArticles');
      return (await res.json()) as ExistingArticleMeta[];
    },

    async upsertBatch(rows: ArticleDbPayload[]) {
      for (let i = 0; i < rows.length; i += UPSERT_BATCH_SIZE) {
        const slice = rows.slice(i, i + UPSERT_BATCH_SIZE);
        await fetchWithTransientRetry(
          `${baseUrl}/rest/v1/articles?on_conflict=id`,
          {
            method: 'POST',
            headers: {
              ...headers,
              Prefer: 'resolution=merge-duplicates,return=minimal',
            },
            body: JSON.stringify(slice),
          },
          'Supabase upsertBatch'
        );
      }
    },

    async pruneOlderThan(cutoffIso: string, keyCutoffIso: string = cutoffIso) {
      // Non-key articles expire at cutoffIso; key events (is_key_event = true) live until keyCutoffIso.
      const filter = `or=(and(is_key_event.eq.false,published_at.lt.${encodeURIComponent(cutoffIso)}),published_at.lt.${encodeURIComponent(keyCutoffIso)})`;
      const res = await fetchWithTransientRetry(
        `${baseUrl}/rest/v1/articles?${filter}`,
        {
          method: 'DELETE',
          headers: {
            ...headers,
            Prefer: 'return=representation',
          },
        },
        'Supabase pruneOlderThan'
      );
      const deletedRows = (await res.json().catch(() => [])) as unknown[];
      return Array.isArray(deletedRows) ? deletedRows.length : 0;
    },
  };
}

export function mapPibMinistrySource(
  ministryText: string | undefined,
  title: string
): { sourceId: string; sourceName: string; tier: SourceTier; viaPib: boolean } {
  const combined = `${ministryText || ''} ${title}`.toLowerCase();

  let targetId = 'pib';
  if (/ministry of defence|raksha|indian army|indian navy|indian air force|drdo/.test(combined)) {
    targetId = 'mod-in';
  } else if (/ministry of external affairs|\bmea\b|foreign secretary/.test(combined)) {
    targetId = 'mea';
  } else if (/ministry of home affairs|\bmha\b|union home minister/.test(combined)) {
    targetId = 'mha';
  } else if (/prime minister'?s office|\bpmo\b/.test(combined)) {
    targetId = 'pmo';
  } else if (/department of space|\bisro\b/.test(combined)) {
    targetId = 'isro';
  }

  const reg = getSourceById(targetId) ?? getSourceById('pib');
  return {
    sourceId: reg?.id ?? 'pib',
    sourceName: reg?.name ?? 'Press Information Bureau',
    tier: reg?.tier ?? 'official',
    viaPib: targetId !== 'pib',
  };
}
