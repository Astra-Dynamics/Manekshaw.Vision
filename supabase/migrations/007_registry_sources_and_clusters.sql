-- 007_registry_sources_and_clusters.sql
-- Extends public.articles with curated 128-source registry metadata,
-- source tier, topics, state-affiliation flag, and cross-source cluster attribution.

ALTER TABLE public.articles
  ADD COLUMN IF NOT EXISTS source_id TEXT,
  ADD COLUMN IF NOT EXISTS tier TEXT,
  ADD COLUMN IF NOT EXISTS topics JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS state_affiliated BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS also_reported_by JSONB DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_articles_source_id
  ON public.articles (source_id);

CREATE INDEX IF NOT EXISTS idx_articles_tier
  ON public.articles (tier);

CREATE INDEX IF NOT EXISTS idx_articles_state_affiliated
  ON public.articles (state_affiliated);
