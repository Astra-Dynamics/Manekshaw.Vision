import React, { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Search, ShieldAlert } from 'lucide-react';
import { NEWS_SOURCES, TIER_LABELS, type SourceTier } from '../lib/newsSources';
import { OutletLogo } from './OutletLogo';

interface SourceHealthRow {
  sourceId: string;
  name: string;
  tier: SourceTier;
  region: string;
  topics: string[];
  stateAffiliated: boolean;
  feedUrl: string | null;
  status: 'live' | 'no-feed' | 'error';
  lastSuccess: string | null;
  lastError: string | null;
  itemsLast24h: number;
}

interface IngestHealthPayload {
  generatedAt: string;
  totalSources: number;
  liveFeeds: number;
  noFeedCount: number;
  errorFeeds: number;
  sources: SourceHealthRow[];
}

interface SourcesPanelProps {
  isLight: boolean;
}

const TIER_BADGE_STYLES: Record<
  SourceTier,
  { dark: string; light: string }
> = {
  official: {
    dark: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
    light: 'bg-amber-50 text-amber-900 border-amber-300',
  },
  wire: {
    dark: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
    light: 'bg-sky-50 text-sky-900 border-sky-300',
  },
  specialist: {
    dark: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    light: 'bg-emerald-50 text-emerald-900 border-emerald-300',
  },
  media: {
    dark: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/40',
    light: 'bg-indigo-50 text-indigo-900 border-indigo-300',
  },
  analysis: {
    dark: 'bg-violet-500/15 text-violet-300 border-violet-500/40',
    light: 'bg-violet-50 text-violet-900 border-violet-300',
  },
  'think-tank': {
    dark: 'bg-teal-500/15 text-teal-300 border-teal-500/40',
    light: 'bg-teal-50 text-teal-900 border-teal-300',
  },
  'state-media': {
    dark: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
    light: 'bg-rose-50 text-rose-900 border-rose-300',
  },
};

export function getTierBadgeClasses(tier: SourceTier, isLight: boolean): string {
  const entry = TIER_BADGE_STYLES[tier] ?? TIER_BADGE_STYLES.media;
  return isLight ? entry.light : entry.dark;
}

export const SourcesPanel: React.FC<SourcesPanelProps> = ({ isLight }) => {
  const [health, setHealth] = useState<IngestHealthPayload | null>(null);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'live' | 'no-feed'>('all');

  useEffect(() => {
    let cancelled = false;
    fetch('/data/ingest-health.json')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && Array.isArray(data.sources)) {
          setHealth(data);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const rows: SourceHealthRow[] = useMemo(() => {
    const byId = new Map<string, SourceHealthRow>();
    if (health?.sources) {
      for (const s of health.sources) {
        byId.set(s.sourceId, s);
      }
    }
    return NEWS_SOURCES.map((src) => {
      const h = byId.get(src.id);
      return (
        h ?? {
          sourceId: src.id,
          name: src.name,
          tier: src.tier,
          region: src.region,
          topics: src.topics,
          stateAffiliated: src.stateAffiliated,
          feedUrl: null,
          status: 'no-feed',
          lastSuccess: null,
          lastError: null,
          itemsLast24h: 0,
        }
      );
    });
  }, [health]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter === 'live' && r.status !== 'live') return false;
      if (statusFilter === 'no-feed' && r.status === 'live') return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.region.toLowerCase().includes(q) ||
        r.tier.toLowerCase().includes(q) ||
        r.topics.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [rows, query, statusFilter]);

  const liveCount = rows.filter((r) => r.status === 'live').length;
  const noFeedCount = rows.length - liveCount;

  return (
    <div className="p-3 space-y-3">
      <div
        className={`p-3 rounded-lg border ${
          isLight
            ? 'bg-[var(--bg-surface-subtle)] border-[var(--border-subtle)]'
            : 'bg-[var(--bg-surface-elevated)] border-[var(--border-subtle)]'
        }`}
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <div>
            <h3
              className="text-xs font-bold uppercase tracking-wider"
              style={{ color: 'var(--text-primary)' }}
            >
              Curated Source Registry ({rows.length})
            </h3>
            <p className="text-[11px] font-mono text-[var(--text-muted)]">
              {liveCount} live feeds · {noFeedCount} no feed
              {health?.generatedAt
                ? ` · updated ${new Date(health.generatedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}`
                : ''}
            </p>
          </div>
          <div className="flex items-center gap-1">
            {(['all', 'live', 'no-feed'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2 py-1 rounded text-[10px] font-mono uppercase cursor-pointer border transition-colors ${
                  statusFilter === st
                    ? isLight
                      ? 'bg-[var(--accent)] text-white border-[var(--accent)] font-semibold'
                      : 'bg-sky-500/20 text-sky-300 border-sky-400/50 font-semibold'
                    : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
                }`}
              >
                {st === 'no-feed' ? 'No feed' : st}
              </button>
            ))}
          </div>
        </div>

        <div className="relative">
          <Search
            size={12}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${NEWS_SOURCES.length} sources by name, region, tier, topic...`}
            aria-label="Search curated sources"
            className={`w-full pl-7 pr-2.5 py-1.5 text-[11px] border outline-none ${
              isLight
                ? 'rounded-md bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-primary)]'
                : 'rounded bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-primary)] font-mono'
            }`}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        {filteredRows.map((row) => {
          const srcMeta = NEWS_SOURCES.find((s) => s.id === row.sourceId);
          return (
            <div
              key={row.sourceId}
              className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 ${
                isLight
                  ? 'bg-[var(--surface)] border-[var(--border-subtle)]'
                  : 'bg-[var(--bg-surface-elevated)] border-[var(--border-subtle)]'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <OutletLogo source={row.name} size={22} />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className="text-[12px] font-semibold truncate"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {row.name}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 text-[9.5px] font-mono uppercase rounded border ${getTierBadgeClasses(
                        row.tier,
                        isLight
                      )}`}
                    >
                      {TIER_LABELS[row.tier]}
                    </span>
                    {row.stateAffiliated && (
                      <span
                        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[9.5px] font-mono rounded border ${
                          isLight
                            ? 'bg-rose-50 text-rose-900 border-rose-300'
                            : 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                        }`}
                        title="Published or controlled by a government; treat as an official position, not neutral reporting."
                      >
                        <ShieldAlert size={9} />
                        State-affiliated
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[10px] font-mono text-[var(--text-muted)] mt-0.5">
                    <span>{row.region}</span>
                    <span>•</span>
                    <span>
                      {row.status === 'live'
                        ? `Live (${row.itemsLast24h} in 24h)`
                        : row.status === 'error'
                        ? 'Feed error'
                        : 'No feed'}
                    </span>
                  </div>
                </div>
              </div>

              {srcMeta?.homepage && (
                <a
                  href={srcMeta.homepage}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open ${row.name} homepage`}
                  className="p-1.5 rounded border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0"
                  title={srcMeta.homepage}
                >
                  <ExternalLink size={12} />
                </a>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
