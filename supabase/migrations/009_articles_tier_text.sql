-- 009_articles_tier_text.sql
-- Migration 007 used ADD COLUMN IF NOT EXISTS tier TEXT, which was a no-op
-- because 001_intel_schema.sql had already created tier SMALLINT DEFAULT 2 CHECK (tier IN (1, 2, 3)).
-- Convert public.articles.tier to TEXT storing SourceTier labels.

ALTER TABLE public.articles
  DROP CONSTRAINT IF EXISTS articles_tier_check;

ALTER TABLE public.articles
  ALTER COLUMN tier DROP DEFAULT;

ALTER TABLE public.articles
  ALTER COLUMN tier TYPE TEXT
  USING CASE tier::text
    WHEN '1' THEN 'wire'
    WHEN '2' THEN 'media'
    WHEN '3' THEN 'specialist'
    ELSE COALESCE(NULLIF(tier::text, ''), 'media')
  END;

ALTER TABLE public.articles
  ALTER COLUMN tier SET DEFAULT 'media';

ALTER TABLE public.articles
  ADD CONSTRAINT articles_tier_check
  CHECK (tier IN ('official', 'wire', 'specialist', 'media', 'analysis', 'think-tank', 'state-media'));
