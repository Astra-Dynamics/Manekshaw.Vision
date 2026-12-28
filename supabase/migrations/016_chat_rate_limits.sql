-- 016_chat_rate_limits.sql
-- Durable per-user daily quota for /api/chat (Ask ManVis).
-- Note: numbered after untracked 015_pragya_schema.sql; reorder if merging to main without Pragya.

CREATE TABLE IF NOT EXISTS public.chat_rate_limits (
  day           date NOT NULL DEFAULT CURRENT_DATE,
  user_id       uuid NOT NULL,
  request_count integer NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (day, user_id)
);

ALTER TABLE public.chat_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.chat_rate_limits FROM anon, authenticated;
GRANT ALL ON public.chat_rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.increment_chat_usage(
  p_day date,
  p_user_id uuid,
  p_limit integer
)
RETURNS TABLE (allowed boolean, remaining integer, request_count integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_count integer;
BEGIN
  INSERT INTO public.chat_rate_limits AS crl (day, user_id, request_count, updated_at)
  VALUES (p_day, p_user_id, 0, now())
  ON CONFLICT ON CONSTRAINT chat_rate_limits_pkey DO NOTHING;

  SELECT crl.request_count INTO v_count
  FROM public.chat_rate_limits crl
  WHERE crl.day = p_day AND crl.user_id = p_user_id
  FOR UPDATE;

  IF v_count >= p_limit THEN
    RETURN QUERY SELECT false, 0, v_count;
    RETURN;
  END IF;

  UPDATE public.chat_rate_limits crl
  SET request_count = crl.request_count + 1, updated_at = now()
  WHERE crl.day = p_day AND crl.user_id = p_user_id
  RETURNING crl.request_count INTO v_count;

  RETURN QUERY SELECT true, GREATEST(0, p_limit - v_count), v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.increment_chat_usage(date, uuid, integer) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_chat_usage(date, uuid, integer) TO service_role;
