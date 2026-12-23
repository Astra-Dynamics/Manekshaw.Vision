-- 013_key_events_cleanup.sql
-- Data cleanup after the first live rollout of the key-events feed. Idempotent; safe to run more than once.

-- 1) Rows that were published from the rules fallback (no model judgement) had the headline as their "brief",
--    no place and no type. Return them to the judge queue; only model-judged items are published from now on.
UPDATE public.articles
SET is_key_event = false,
    brief        = NULL,
    significance = NULL,
    place        = NULL,
    event_type   = NULL
WHERE is_key_event = true
  AND judged_at IS NULL;

-- 2) The old default map pin (Bihar) and the "global" fallback pin were never real locations.
UPDATE public.articles
SET coordinates = NULL
WHERE is_key_event = false
  AND (coordinates = '[86.35, 25.06]'::jsonb OR coordinates = '[20, 20]'::jsonb);
