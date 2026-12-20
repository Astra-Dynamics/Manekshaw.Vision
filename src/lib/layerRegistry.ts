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

export const LayerRegistryEntrySchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    shortLabel: z.string().min(1),
    icon: z.string().min(1),
    color: z.string().min(1),
    category: LayerCategorySchema,
    kind: LayerKindSchema,
    provider: z.string().min(1),
    sourceUrl: z.string().min(1).optional(),
    licence: z.string().min(1),
    refreshCadence: z.string().min(1),
    expectedMaxAgeMinutes: z.number().positive().optional(),
    asOfDate: z.string().min(4).optional(),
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
      if (!entry.sourceUrl) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Layer "${entry.id}" (${entry.kind}) must define sourceUrl`,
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
  if (ageMinutes === null) return 'unavailable';
  if (ageMinutes < 1) return 'just now';
  if (ageMinutes < 60) return `${ageMinutes}m ago`;
  const hours = Math.floor(ageMinutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
