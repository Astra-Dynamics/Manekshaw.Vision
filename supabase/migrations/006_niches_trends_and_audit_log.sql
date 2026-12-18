-- ====================================================================
-- Manekshaw.Vision – Migration 006: Multi-Niche Tagging, Trend Corroboration & Exposure Audit Log
-- Authors: Team Astra Dynamics
-- Target: Supabase Postgres Database
-- Description:
--   1. Extends public.articles with multi-niche array (`niches`),
--      corroboration `confidence`, `trend_velocity`, and `origin_type`.
--   2. Adds public.trend_signals (service_role & admin only) to track
--      non-raw-media multi-platform velocity safely.
--   3. Adds public.trend_clusters (public read for vetted CONFIRMED /
--      POSSIBILITY items) for cross-source emerging signals.
--   4. Adds public.intel_exposure_log (STRICT admin + service_role RLS;
--      zero anonymous read) to audit shown, suppressed, media-blocked,
--      and dark-signal items for backend review before optional public release.
-- ====================================================================

-- --------------------------------------------------------------------
-- 1. Extend public.articles for Multi-Niche & Trend Metadata
-- --------------------------------------------------------------------
ALTER TABLE public.articles
  ADD COLUMN IF NOT EXISTS niches TEXT[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS confidence TEXT NOT NULL DEFAULT 'CONFIRMED',
  ADD COLUMN IF NOT EXISTS trend_velocity NUMERIC(6,2) NOT NULL DEFAULT 1.0,
  ADD COLUMN IF NOT EXISTS origin_type TEXT NOT NULL DEFAULT 'press';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'articles_origin_type_check'
      AND conrelid = 'public.articles'::regclass
  ) THEN
    ALTER TABLE public.articles
      ADD CONSTRAINT articles_origin_type_check
      CHECK (origin_type IN ('press', 'indie', 'community'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'articles_confidence_check'
      AND conrelid = 'public.articles'::regclass
  ) THEN
    ALTER TABLE public.articles
      ADD CONSTRAINT articles_confidence_check
      CHECK (confidence IN ('CONFIRMED', 'POSSIBILITY', 'REPORTED'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_articles_niches
  ON public.articles USING GIN (niches);

CREATE INDEX IF NOT EXISTS idx_articles_confidence_published
  ON public.articles (confidence, published_at DESC);

CREATE INDEX IF NOT EXISTS idx_articles_origin_type
  ON public.articles (origin_type);

-- --------------------------------------------------------------------
-- 2. Private Trend Signals Table (service_role & admin only)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.trend_signals (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  origin_type TEXT NOT NULL DEFAULT 'community' CHECK (origin_type IN ('press', 'indie', 'community')),
  source_name TEXT NOT NULL,
  source_handle TEXT,
  title TEXT NOT NULL,
  summary TEXT,
  canonical_url TEXT,
  published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ingested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  niches TEXT[] NOT NULL DEFAULT '{}'::text[],
  entities TEXT[] NOT NULL DEFAULT '{}'::text[],
  engagement_score NUMERIC(8,2) NOT NULL DEFAULT 0,
  is_obscene_text BOOLEAN NOT NULL DEFAULT false,
  related_hotspot TEXT,
  country_code TEXT NOT NULL DEFAULT 'GLOBAL',
  region TEXT NOT NULL DEFAULT 'global'
);

CREATE INDEX IF NOT EXISTS idx_trend_signals_published_at
  ON public.trend_signals (published_at DESC);

CREATE INDEX IF NOT EXISTS idx_trend_signals_niches
  ON public.trend_signals USING GIN (niches);

CREATE INDEX IF NOT EXISTS idx_trend_signals_platform
  ON public.trend_signals (platform, published_at DESC);

ALTER TABLE public.trend_signals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS trend_signals_admin_read ON public.trend_signals;
DROP POLICY IF EXISTS trend_signals_service_all ON public.trend_signals;

CREATE POLICY trend_signals_admin_read ON public.trend_signals
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_admin()));

CREATE POLICY trend_signals_service_all ON public.trend_signals
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- --------------------------------------------------------------------
-- 3. Vetted Cross-Source Trend Clusters (Public Read for Confirmed/Possibility)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.trend_clusters (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  confidence TEXT NOT NULL DEFAULT 'POSSIBILITY' CHECK (confidence IN ('CONFIRMED', 'POSSIBILITY')),
  category TEXT NOT NULL DEFAULT 'geopolitical' CHECK (category IN ('military', 'geopolitical', 'cyber', 'natural', 'economic')),
  severity TEXT NOT NULL DEFAULT 'medium' CHECK (severity IN ('critical', 'high', 'medium', 'low')),
  niches TEXT[] NOT NULL DEFAULT '{}'::text[],
  origin_type TEXT NOT NULL DEFAULT 'community' CHECK (origin_type IN ('press', 'indie', 'community')),
  velocity_multiplier NUMERIC(6,2) NOT NULL DEFAULT 1.0,
  distinct_platforms TEXT[] NOT NULL DEFAULT '{}'::text[],
  platform_count INTEGER NOT NULL DEFAULT 1,
  dark_signal_corroborated BOOLEAN NOT NULL DEFAULT false,
  corroborated_article_id TEXT,
  source_name TEXT NOT NULL,
  canonical_url TEXT,
  coordinates JSONB NOT NULL DEFAULT '[86.35, 25.06]'::jsonb,
  related_hotspot TEXT,
  country_code TEXT NOT NULL DEFAULT 'GLOBAL',
  region TEXT NOT NULL DEFAULT 'global',
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '7 days')
);

CREATE INDEX IF NOT EXISTS idx_trend_clusters_updated
  ON public.trend_clusters (last_updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_trend_clusters_confidence
  ON public.trend_clusters (confidence, last_updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_trend_clusters_niches
  ON public.trend_clusters USING GIN (niches);

ALTER TABLE public.trend_clusters ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS trend_clusters_public_read ON public.trend_clusters;
DROP POLICY IF EXISTS trend_clusters_service_all ON public.trend_clusters;

CREATE POLICY trend_clusters_public_read ON public.trend_clusters
  FOR SELECT
  TO anon, authenticated
  USING (confidence IN ('CONFIRMED', 'POSSIBILITY'));

CREATE POLICY trend_clusters_service_all ON public.trend_clusters
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- --------------------------------------------------------------------
-- 4. Backend-Only Exposure & Suppression Audit Log (Admin / service_role ONLY)
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.intel_exposure_log (
  id TEXT PRIMARY KEY,
  logged_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  item_key TEXT NOT NULL,
  title TEXT NOT NULL,
  source_name TEXT NOT NULL,
  origin_type TEXT NOT NULL DEFAULT 'press',
  niches TEXT[] NOT NULL DEFAULT '{}'::text[],
  status TEXT NOT NULL CHECK (
    status IN (
      'shown_confirmed',
      'shown_possibility',
      'suppressed_noise',
      'blocked_raw_media',
      'blocked_offtopic',
      'dark_signal_uncorroborated'
    )
  ),
  decision_reason TEXT NOT NULL,
  velocity_multiplier NUMERIC(6,2) NOT NULL DEFAULT 1.0,
  safe_reference_url TEXT,
  hit_count INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_intel_exposure_log_last_seen
  ON public.intel_exposure_log (last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_intel_exposure_log_status
  ON public.intel_exposure_log (status, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_intel_exposure_log_niches
  ON public.intel_exposure_log USING GIN (niches);

ALTER TABLE public.intel_exposure_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS intel_exposure_log_admin_read ON public.intel_exposure_log;
DROP POLICY IF EXISTS intel_exposure_log_service_all ON public.intel_exposure_log;

CREATE POLICY intel_exposure_log_admin_read ON public.intel_exposure_log
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_admin()));

CREATE POLICY intel_exposure_log_service_all ON public.intel_exposure_log
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);
