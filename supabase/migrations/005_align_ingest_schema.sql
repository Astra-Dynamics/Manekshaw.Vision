-- ====================================================================
-- Manekshaw.Vision - Migration 005: Align Live Schema with Ingestion
-- Description: Adds columns introduced in Stage 2/3 that were skipped
--              when tables were originally created with CREATE TABLE IF
--              NOT EXISTS, and reloads the PostgREST schema cache.
-- Safe to run multiple times (idempotent ADD COLUMN IF NOT EXISTS).
-- ====================================================================

-- 1. Articles table alignment
ALTER TABLE public.articles
  ADD COLUMN IF NOT EXISTS source_name TEXT,
  ADD COLUMN IF NOT EXISTS source_url TEXT,
  ADD COLUMN IF NOT EXISTS source_tier SMALLINT CHECK (source_tier IN (1, 2, 3)),
  ADD COLUMN IF NOT EXISTS url TEXT,
  ADD COLUMN IF NOT EXISTS ingested_at TIMESTAMPTZ DEFAULT now(),
  ADD COLUMN IF NOT EXISTS region TEXT;

CREATE INDEX IF NOT EXISTS idx_articles_region ON public.articles (region);

-- 2. Clusters table alignment
ALTER TABLE public.clusters
  ADD COLUMN IF NOT EXISTS cluster_id TEXT,
  ADD COLUMN IF NOT EXISTS title TEXT,
  ADD COLUMN IF NOT EXISTS related_hotspots TEXT[],
  ADD COLUMN IF NOT EXISTS source_count INTEGER DEFAULT 1,
  ADD COLUMN IF NOT EXISTS highest_tier SMALLINT DEFAULT 2,
  ADD COLUMN IF NOT EXISTS article_ids TEXT[],
  ADD COLUMN IF NOT EXISTS categories TEXT[],
  ADD COLUMN IF NOT EXISTS escalation_score INTEGER DEFAULT 50,
  ADD COLUMN IF NOT EXISTS first_seen_at TIMESTAMPTZ DEFAULT now(),
  ADD COLUMN IF NOT EXISTS last_updated_at TIMESTAMPTZ DEFAULT now();

-- 3. Hotspot scores table alignment
ALTER TABLE public.hotspot_scores
  ADD COLUMN IF NOT EXISTS hotspot_id TEXT,
  ADD COLUMN IF NOT EXISTS score INTEGER CHECK (score BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS delta INTEGER,
  ADD COLUMN IF NOT EXISTS article_count INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS top_category TEXT,
  ADD COLUMN IF NOT EXISTS last_updated_at TIMESTAMPTZ DEFAULT now();

-- 4. YouTube streams table alignment
ALTER TABLE public.youtube_streams
  ADD COLUMN IF NOT EXISTS channel_name TEXT,
  ADD COLUMN IF NOT EXISTS status TEXT,
  ADD COLUMN IF NOT EXISTS video_id TEXT,
  ADD COLUMN IF NOT EXISTS last_checked_at TIMESTAMPTZ DEFAULT now();

-- 5. Feed health & LLM usage table alignment
ALTER TABLE public.feed_health
  ADD COLUMN IF NOT EXISTS domain TEXT,
  ADD COLUMN IF NOT EXISTS status INTEGER,
  ADD COLUMN IF NOT EXISTS error_message TEXT,
  ADD COLUMN IF NOT EXISTS articles_fetched INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_fetch_at TIMESTAMPTZ DEFAULT now();

ALTER TABLE public.llm_usage
  ADD COLUMN IF NOT EXISTS prompt_tokens INTEGER DEFAULT 0 CHECK (prompt_tokens >= 0),
  ADD COLUMN IF NOT EXISTS completion_tokens INTEGER DEFAULT 0 CHECK (completion_tokens >= 0),
  ADD COLUMN IF NOT EXISTS cost_estimate NUMERIC(10, 6) DEFAULT 0.0,
  ADD COLUMN IF NOT EXISTS timestamp TIMESTAMPTZ DEFAULT now();

-- 6. Refresh PostgREST schema cache so new columns are visible immediately
NOTIFY pgrst, 'reload schema';
