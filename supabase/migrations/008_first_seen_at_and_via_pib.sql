-- 008_first_seen_at_and_via_pib.sql
-- Adds first_seen_at (immutable on re-ingest) and via_pib attribution flag on public.articles.

ALTER TABLE public.articles
  ADD COLUMN IF NOT EXISTS first_seen_at TIMESTAMPTZ DEFAULT now(),
  ADD COLUMN IF NOT EXISTS via_pib BOOLEAN DEFAULT FALSE;
