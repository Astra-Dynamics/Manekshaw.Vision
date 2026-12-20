import { z } from 'zod';
import { getSourceById, type SourceTier } from '../../src/lib/newsSources';
import type { AlsoReportedSource } from '../../src/lib/feedUtils';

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
  category: z.string().min(1),
  severity: z.string().min(1),
  coordinates: z.tuple([z.number(), z.number()]),
  region: z.string().min(1),
  country_code: z.string().nullable(),
  niches: z.array(z.string()),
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
  category: string;
  severity: string;
  coordinates: [number, number];
  countryCode?: string;
  niches: string[];
}

export interface SupabaseWriteClient {
  fetchExistingIds(ids: string[]): Promise<Map<string, { published_at: string; first_seen_at?: string }>>;
  upsertBatch(rows: ArticleDbPayload[]): Promise<void>;
  pruneOlderThan(cutoffIso: string): Promise<number>;
}

export interface WriteStats {
  inserted: number;
  updated: number;
  skipped: number;
  deleted: number;
}

export function buildArticlePayload(
  r: IngestRecordInput,
  nowIso: string,
  existing?: { published_at: string; first_seen_at?: string }
): ArticleDbPayload {
  const payload: ArticleDbPayload = {
    id: r.id,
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
    also_reported_by: r.alsoReportedBy,
    link: r.canonicalUrl,
    // Never overwrite published_at or first_seen_at on re-ingest
    published_at: existing?.published_at || r.publishedAt,
    first_seen_at: existing?.first_seen_at || nowIso,
    category: r.category,
    severity: r.severity,
    coordinates: r.coordinates,
    region: r.region,
    country_code: r.countryCode || null,
    niches: r.niches,
    confidence: 'CONFIRMED',
    origin_type: 'press',
  };
  return ArticleDbPayloadSchema.parse(payload);
}

export async function persistIngestRecords(
  records: IngestRecordInput[],
  client: SupabaseWriteClient | null,
  opts: { dryRun?: boolean; retentionDays?: number; nowIso?: string } = {}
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

  const existingMap = await client.fetchExistingIds(records.map((r) => r.id));
  const payloads: ArticleDbPayload[] = [];

  for (const r of records) {
    const existing = existingMap.get(r.id);
    if (existing) {
      stats.updated++;
    } else {
      stats.inserted++;
    }
    payloads.push(buildArticlePayload(r, nowIso, existing));
  }

  const batchSize = 100;
  for (let i = 0; i < payloads.length; i += batchSize) {
    await client.upsertBatch(payloads.slice(i, i + batchSize));
  }

  const cutoffIso = new Date(
    Date.parse(nowIso) - retentionDays * 24 * 60 * 60 * 1000
  ).toISOString();
  stats.deleted = await client.pruneOlderThan(cutoffIso);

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
      const map = new Map<string, { published_at: string; first_seen_at?: string }>();
      const chunkSize = 80;
      for (let i = 0; i < ids.length; i += chunkSize) {
        const chunk = ids.slice(i, i + chunkSize);
        if (chunk.length === 0) continue;
        const inList = chunk.map((id) => `"${id.replace(/"/g, '')}"`).join(',');
        const url = `${baseUrl}/rest/v1/articles?select=id,published_at,first_seen_at&id=in.(${encodeURIComponent(inList)})`;
        const res = await fetch(url, { headers });
        if (!res.ok) {
          const body = await res.text().catch(() => '');
          throw new Error(`Supabase fetchExistingIds failed (${res.status}): ${body.slice(0, 200)}`);
        }
        const rows = (await res.json()) as Array<{
          id: string;
          published_at: string;
          first_seen_at?: string;
        }>;
        for (const row of rows) {
          map.set(String(row.id), {
            published_at: row.published_at,
            first_seen_at: row.first_seen_at,
          });
        }
      }
      return map;
    },

    async upsertBatch(rows: ArticleDbPayload[]) {
      const res = await fetch(`${baseUrl}/rest/v1/articles?on_conflict=id`, {
        method: 'POST',
        headers: {
          ...headers,
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify(rows),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Supabase upsertBatch failed (${res.status}): ${body.slice(0, 200)}`);
      }
    },

    async pruneOlderThan(cutoffIso: string) {
      const res = await fetch(
        `${baseUrl}/rest/v1/articles?published_at=lt.${encodeURIComponent(cutoffIso)}`,
        {
          method: 'DELETE',
          headers: {
            ...headers,
            Prefer: 'return=representation',
          },
        }
      );
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Supabase pruneOlderThan failed (${res.status}): ${body.slice(0, 200)}`);
      }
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
