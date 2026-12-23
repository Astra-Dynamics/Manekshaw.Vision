-- 012_key_events.sql
-- Key-events feed: LLM/rule-judged one-line briefs, significance, and honest geolocation.
-- Run once in the Supabase SQL editor BEFORE deploying the matching code.

ALTER TABLE public.articles
  ADD COLUMN IF NOT EXISTS brief        TEXT,
  ADD COLUMN IF NOT EXISTS significance SMALLINT CHECK (significance BETWEEN 1 AND 5),
  ADD COLUMN IF NOT EXISTS is_key_event BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS judged_at    TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS place        TEXT,
  ADD COLUMN IF NOT EXISTS event_type   TEXT;

-- Unknown location is now stored as NULL instead of the old default pin (86.35, 25.06).
ALTER TABLE public.articles ALTER COLUMN coordinates DROP DEFAULT;
ALTER TABLE public.articles ALTER COLUMN coordinates DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_articles_key_events
  ON public.articles (published_at DESC)
  WHERE is_key_event = true AND merged_into IS NULL;

CREATE INDEX IF NOT EXISTS idx_articles_unjudged
  ON public.articles (published_at DESC)
  WHERE judged_at IS NULL AND merged_into IS NULL;

-- The return columns of the old functions differ between environments, so replace them cleanly.
DROP FUNCTION IF EXISTS public.prune_old_intel(INTEGER);
DROP FUNCTION IF EXISTS public.prune_old_intel();

-- Key events are kept 35 days (powers the 30D window); everything else 14 days.
CREATE OR REPLACE FUNCTION public.prune_old_intel(retention_days INTEGER)
RETURNS TABLE (pruned_articles INTEGER, pruned_clusters INTEGER) AS $$
DECLARE
  v_articles_count INTEGER;
  v_clusters_count INTEGER;
BEGIN
  DELETE FROM public.articles
  WHERE (is_key_event = false AND published_at < NOW() - INTERVAL '14 days')
     OR published_at < NOW() - (GREATEST(retention_days, 35) * INTERVAL '1 day');
  GET DIAGNOSTICS v_articles_count = ROW_COUNT;

  DELETE FROM public.clusters
  WHERE last_updated < NOW() - (GREATEST(retention_days, 35) * INTERVAL '1 day');
  GET DIAGNOSTICS v_clusters_count = ROW_COUNT;

  RETURN QUERY SELECT v_articles_count, v_clusters_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE FUNCTION public.prune_old_intel()
RETURNS TABLE (pruned_articles INTEGER, pruned_clusters INTEGER) AS $$
  SELECT * FROM public.prune_old_intel(35);
$$ LANGUAGE sql SECURITY DEFINER;
