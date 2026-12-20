import { z } from 'zod';
import layersJson from '../../config/layers.json';
import type { LayerKey } from '../types';

export const LayerKindSchema = z.enum([
  'live',
  'ingested',
  'static-sourced',
  'static-unsourced',
  'archive',
]);

export type LayerKind = z.infer<typeof LayerKindSchema>;

export const LayerCategorySchema = z.enum(['kinetic', 'military', 'infra', 'geo']);
export type LayerCategory = z.infer<typeof LayerCategorySchema>;

export const LayerProvenanceSchema = z.enum(['upstream', 'curated']);
export type LayerProvenance = z.infer<typeof LayerProvenanceSchema>;

export const AsOfBasisSchema = z.enum(['data', 'file-edit']);
export type AsOfBasis = z.infer<typeof AsOfBasisSchema>;

export const CURATED_DISCLAIMER =
  'Hand-curated by Team Astra Dynamics from public information. Individual records are not independently verified.';

export const LayerRegistryEntrySchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    shortName: z.string().min(1).max(20),
    fullName: z.string().min(1).optional(),
    shortLabel: z.string().min(1),
    icon: z.string().min(1),
    color: z.string().min(1),
    category: LayerCategorySchema,
    kind: LayerKindSchema,
    provenance: LayerProvenanceSchema.default('curated'),
    provider: z.string().min(1),
    sourceUrl: z.string().min(1).optional(),
    licence: z.string().min(1),
    refreshCadence: z.string().min(1),
    expectedMaxAgeMinutes: z.number().positive().optional(),
    asOfDate: z.string().min(4).optional(),
    asOfBasis: AsOfBasisSchema.optional(),
    dataTimestampField: z.string().min(1),
    defaultEnabled: z.boolean().default(true),
    notes: z.string().min(1),
  })
  .superRefine((entry, ctx) => {
    if (entry.kind === 'live' || entry.kind === 'ingested') {
      if (!entry.expectedMaxAgeMinutes) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Layer "${entry.id}" (${entry.kind}) must define expectedMaxAgeMinutes`,
          path: ['expectedMaxAgeMinutes'],
        });
      }
      if (!entry.sourceUrl) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Layer "${entry.id}" (${entry.kind}) must define sourceUrl`,
          path: ['sourceUrl'],
        });
      }
    }

    if (entry.kind === 'static-sourced' || entry.kind === 'archive') {
      if (!entry.asOfDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Layer "${entry.id}" (${entry.kind}) must define asOfDate`,
          path: ['asOfDate'],
        });
      }
      if (!entry.asOfBasis) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Layer "${entry.id}" (${entry.kind}) must define asOfBasis ("data" or "file-edit")`,
          path: ['asOfBasis'],
        });
      }
      if (entry.provenance === 'upstream' && !entry.sourceUrl) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Layer "${entry.id}" with upstream provenance must define sourceUrl`,
          path: ['sourceUrl'],
        });
      }
    }
  });

export type LayerRegistryEntry = z.infer<typeof LayerRegistryEntrySchema>;

export const LayerRegistryArraySchema = z.array(LayerRegistryEntrySchema).min(1);

export function validateLayerRegistry(data: unknown): LayerRegistryEntry[] {
  const parsed = LayerRegistryArraySchema.parse(data);
  const seen = new Set<string>();
  for (const entry of parsed) {
    if (seen.has(entry.id)) {
      throw new Error(`Duplicate layer id in config/layers.json: ${entry.id}`);
    }
    seen.add(entry.id);
  }
  return parsed;
}

export const LAYER_REGISTRY: LayerRegistryEntry[] = validateLayerRegistry(layersJson);

export const LAYER_REGISTRY_MAP: Record<string, LayerRegistryEntry> = Object.fromEntries(
  LAYER_REGISTRY.map((entry) => [entry.id, entry])
);

export function getLayerConfig(id: LayerKey | string): LayerRegistryEntry {
  const found = LAYER_REGISTRY_MAP[id];
  if (!found) {
    throw new Error(`Unregistered map layer: "${id}". Register it in config/layers.json.`);
  }
  return found;
}

export type LayerFreshnessStatus =
  | 'FRESH'
  | 'DELAYED'
  | 'STALE'
  | 'UNAVAILABLE'
  | 'STATIC'
  | 'ARCHIVE';

export interface LayerRuntimeState {
  id: string;
  status: LayerFreshnessStatus;
  lastUpdated: string | null;
  ageMinutes: number | null;
  fetchFailed?: boolean;
}

export function computeLayerFreshness(
  entry: LayerRegistryEntry,
  opts: {
    lastUpdated?: string | null;
    fetchFailed?: boolean;
    nowMs?: number;
  }
): LayerRuntimeState {
  if (entry.kind === 'archive') {
    return {
      id: entry.id,
      status: 'ARCHIVE',
      lastUpdated: entry.asOfDate ?? null,
      ageMinutes: null,
    };
  }
  if (entry.kind === 'static-sourced' || entry.kind === 'static-unsourced') {
    return {
      id: entry.id,
      status: 'STATIC',
      lastUpdated: entry.asOfDate ?? null,
      ageMinutes: null,
    };
  }

  if (opts.fetchFailed || !opts.lastUpdated) {
    return {
      id: entry.id,
      status: 'UNAVAILABLE',
      lastUpdated: opts.lastUpdated ?? null,
      ageMinutes: null,
      fetchFailed: true,
    };
  }

  const ts = Date.parse(opts.lastUpdated);
  if (Number.isNaN(ts)) {
    return {
      id: entry.id,
      status: 'UNAVAILABLE',
      lastUpdated: null,
      ageMinutes: null,
      fetchFailed: true,
    };
  }

  const now = opts.nowMs ?? Date.now();
  const ageMinutes = Math.max(0, Math.round((now - ts) / 60000));
  const maxAge = entry.expectedMaxAgeMinutes ?? 120;

  let status: LayerFreshnessStatus = 'FRESH';
  if (ageMinutes > maxAge * 3) {
    status = 'STALE';
  } else if (ageMinutes > maxAge) {
    status = 'DELAYED';
  }

  return {
    id: entry.id,
    status,
    lastUpdated: new Date(ts).toISOString(),
    ageMinutes,
  };
}

export function formatAgeLabel(ageMinutes: number | null): string {
  if (ageMinutes === null) return 'offline';
  if (ageMinutes < 1) return '0m';
  if (ageMinutes < 60) return `${ageMinutes}m`;
  const hours = Math.floor(ageMinutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d`;
}

const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatCompactMonthYear(isoDate?: string | null): string {
  if (!isoDate) return 'Static';
  const m = isoDate.match(/^(\d{4})-(\d{2})/);
  if (!m) return isoDate;
  const monthIdx = Number(m[2]) - 1;
  const abbr = MONTH_ABBR[monthIdx] || m[2];
  return `${abbr} ${m[1]}`;
}

export function formatPopoverDateLabel(entry: LayerRegistryEntry, lastUpdated?: string | null): {
  label: string;
  value: string;
} {
  if (entry.kind === 'static-sourced' || entry.kind === 'archive') {
    if (entry.asOfBasis === 'file-edit') {
      return {
        label: 'Compiled/last edited',
        value: entry.asOfDate || 'Unknown',
      };
    }
    return {
      label: 'Data as of',
      value: entry.asOfDate || 'Unknown',
    };
  }
  return {
    label: 'Last update',
    value: lastUpdated ? lastUpdated.replace('T', ' ').slice(0, 16) + ' UTC' : 'Offline',
  };
}
