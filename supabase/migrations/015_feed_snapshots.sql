-- 015_feed_snapshots.sql
-- Stores last-known-good snapshots (current + previous) for every live dataset.
-- Service-role only: RLS enabled with no policies; all privileges revoked from anon and authenticated.

CREATE TABLE IF NOT EXISTS public.feed_snapshots (
  key TEXT NOT NULL,
  slot TEXT NOT NULL CHECK (slot IN ('current', 'previous')),
  payload JSONB NOT NULL,
  schema_version INT NOT NULL DEFAULT 1,
  item_count INT NOT NULL DEFAULT 0,
  newest_item_at TIMESTAMPTZ,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  checksum TEXT NOT NULL,
  size_bytes INT NOT NULL DEFAULT 0,
  last_write_result TEXT DEFAULT 'ok',
  PRIMARY KEY (key, slot)
);

CREATE INDEX IF NOT EXISTS idx_feed_snapshots_generated_at
  ON public.feed_snapshots (generated_at DESC);

ALTER TABLE public.feed_snapshots ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.feed_snapshots FROM PUBLIC;
REVOKE ALL ON TABLE public.feed_snapshots FROM anon;
REVOKE ALL ON TABLE public.feed_snapshots FROM authenticated;
GRANT ALL ON TABLE public.feed_snapshots TO service_role;
