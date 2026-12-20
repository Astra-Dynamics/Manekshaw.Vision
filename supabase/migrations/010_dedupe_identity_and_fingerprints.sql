-- 010_dedupe_identity_and_fingerprints.sql
-- Adds stable item identity, feed guid, 64-bit snippet SimHash, title_history,
-- soft-merge pointer (merged_into), and updated_at to public.articles.

ALTER TABLE public.articles
  ADD COLUMN IF NOT EXISTS identity_key TEXT,
  ADD COLUMN IF NOT EXISTS guid TEXT,
  ADD COLUMN IF NOT EXISTS snippet_simhash TEXT,
  ADD COLUMN IF NOT EXISTS title_history JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS merged_into TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_articles_identity_key
  ON public.articles (identity_key)
  WHERE identity_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_articles_merged_into
  ON public.articles (merged_into)
  WHERE merged_into IS NULL;

CREATE INDEX IF NOT EXISTS idx_articles_source_pub
  ON public.articles (source_id, published_at DESC)
  WHERE merged_into IS NULL;

CREATE INDEX IF NOT EXISTS idx_articles_snippet_simhash
  ON public.articles (snippet_simhash)
  WHERE snippet_simhash IS NOT NULL AND merged_into IS NULL;
