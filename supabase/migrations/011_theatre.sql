-- ====================================================================
-- Manekshaw.Vision – Migration 011: /theatre Community Chat & Forum
-- Authors: Team Astra Dynamics
-- Target: Supabase Postgres Database (Run manually in SQL Editor)
-- ====================================================================

-- --------------------------------------------------------------------
-- 1. Tables
-- --------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.chat_profiles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  handle TEXT NOT NULL UNIQUE CHECK (
    char_length(handle) BETWEEN 3 AND 24
    AND handle ~ '^[a-z0-9][a-z0-9_-]{2,23}$'
  ),
  rules_accepted_at TIMESTAMPTZ NOT NULL,
  age_confirmed_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE CHECK (
    char_length(slug) BETWEEN 2 AND 40
    AND slug ~ '^[a-z0-9][a-z0-9-]{1,39}$'
  ),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 60),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 280),
  kind TEXT NOT NULL CHECK (kind IN ('chat', 'forum')),
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  is_seeded BOOLEAN NOT NULL DEFAULT false,
  is_archived BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.threads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  author_handle TEXT NOT NULL,
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 3 AND 140),
  body TEXT CHECK (body IS NULL OR char_length(body) <= 1000),
  status TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'pending_review', 'removed', 'deleted')),
  report_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  thread_id UUID REFERENCES public.threads(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  author_handle TEXT NOT NULL,
  body TEXT CHECK (body IS NULL OR char_length(body) <= 1000),
  status TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'pending_review', 'removed', 'deleted')),
  report_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_type TEXT NOT NULL CHECK (target_type IN ('message', 'thread')),
  target_id UUID NOT NULL,
  reporter_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL DEFAULT 'rule_violation' CHECK (char_length(reason) <= 240),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (target_type, target_id, reporter_id)
);

CREATE TABLE IF NOT EXISTS public.bans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'ban' CHECK (kind IN ('ban', 'mute')),
  reason TEXT NOT NULL DEFAULT '' CHECK (char_length(reason) <= 280),
  expires_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.moderation_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  action TEXT NOT NULL CHECK (char_length(action) <= 64),
  target_type TEXT NOT NULL CHECK (char_length(target_type) <= 32),
  target_id UUID,
  target_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  original_text TEXT,
  reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- --------------------------------------------------------------------
-- 2. Indexes
-- --------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_messages_room_created
  ON public.messages (room_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_messages_thread_created
  ON public.messages (thread_id, created_at ASC)
  WHERE thread_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_messages_author_created
  ON public.messages (author_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_threads_room_created
  ON public.threads (room_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_threads_author_created
  ON public.threads (author_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_rooms_created_by_created
  ON public.rooms (created_by, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bans_user_active
  ON public.bans (user_id, kind, expires_at);

CREATE INDEX IF NOT EXISTS idx_moderation_log_created
  ON public.moderation_log (created_at DESC);

-- --------------------------------------------------------------------
-- 3. Seed Rooms
-- --------------------------------------------------------------------

INSERT INTO public.rooms (slug, name, description, kind, is_seeded)
VALUES
  ('general', 'General Briefing', 'Open unclassified strategic discussion and platform updates.', 'chat', true),
  ('indo-pacific', 'Indo-Pacific', 'Maritime domain awareness, island chains, and naval posture.', 'chat', true),
  ('south-asia', 'South Asia', 'Regional border telemetry, LoC/LAC updates, and defense policy.', 'chat', true),
  ('middle-east', 'Middle East', 'Red Sea, Persian Gulf, Levant, and airspace corridor watch.', 'chat', true),
  ('europe', 'Europe', 'Black Sea, Eastern flank, NATO posture, and energy security.', 'chat', true),
  ('tech-and-cyber', 'Tech & Cyber', 'EW/GNSS interference, space assets, cyber advisories, and OSINT methods.', 'forum', true)
ON CONFLICT (slug) DO NOTHING;

-- --------------------------------------------------------------------
-- 4. Security Definer Membership & Ban Helpers
-- --------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_theatre_banned(p_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN AS $$
BEGIN
  IF p_user_id IS NULL THEN
    RETURN true;
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.bans b
    WHERE b.user_id = p_user_id
      AND b.kind = 'ban'
      AND (b.expires_at IS NULL OR b.expires_at > now())
  );
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

CREATE OR REPLACE FUNCTION public.is_theatre_member()
RETURNS BOOLEAN AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;
  IF public.is_theatre_banned(auth.uid()) THEN
    RETURN false;
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.chat_profiles cp
    WHERE cp.user_id = auth.uid()
  );
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.is_theatre_banned(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_theatre_banned(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_theatre_member() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_theatre_member() TO authenticated, service_role;

-- --------------------------------------------------------------------
-- 5. Row Level Security (RLS) & Table Privileges
--    All writes go strictly through server API using service_role.
-- --------------------------------------------------------------------

ALTER TABLE public.chat_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moderation_log ENABLE ROW LEVEL SECURITY;

-- Revoke all direct write privileges from anon and authenticated
REVOKE ALL ON TABLE public.chat_profiles FROM anon, authenticated;
REVOKE ALL ON TABLE public.rooms FROM anon, authenticated;
REVOKE ALL ON TABLE public.threads FROM anon, authenticated;
REVOKE ALL ON TABLE public.messages FROM anon, authenticated;
REVOKE ALL ON TABLE public.reports FROM anon, authenticated;
REVOKE ALL ON TABLE public.bans FROM anon, authenticated;
REVOKE ALL ON TABLE public.moderation_log FROM anon, authenticated;

-- Grant read-only SELECT where appropriate to authenticated
GRANT SELECT ON TABLE public.chat_profiles TO authenticated;
GRANT SELECT ON TABLE public.rooms TO authenticated;
GRANT SELECT ON TABLE public.threads TO authenticated;
GRANT SELECT ON TABLE public.messages TO authenticated;
GRANT SELECT ON TABLE public.bans TO authenticated;
GRANT SELECT ON TABLE public.moderation_log TO authenticated;
GRANT SELECT ON TABLE public.reports TO authenticated;

-- Full privileges for service_role
GRANT ALL ON TABLE public.chat_profiles TO service_role;
GRANT ALL ON TABLE public.rooms TO service_role;
GRANT ALL ON TABLE public.threads TO service_role;
GRANT ALL ON TABLE public.messages TO service_role;
GRANT ALL ON TABLE public.reports TO service_role;
GRANT ALL ON TABLE public.bans TO service_role;
GRANT ALL ON TABLE public.moderation_log TO service_role;

-- chat_profiles: own profile or admin
DROP POLICY IF EXISTS theatre_profiles_select ON public.chat_profiles;
CREATE POLICY theatre_profiles_select ON public.chat_profiles
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.is_admin());

-- rooms: signed-in, non-banned members with a chat_profile (or admins)
DROP POLICY IF EXISTS theatre_rooms_select ON public.rooms;
CREATE POLICY theatre_rooms_select ON public.rooms
  FOR SELECT TO authenticated
  USING (public.is_theatre_member() OR public.is_admin());

-- threads: signed-in, non-banned members with a chat_profile (admins also see pending_review)
DROP POLICY IF EXISTS theatre_threads_select ON public.threads;
CREATE POLICY theatre_threads_select ON public.threads
  FOR SELECT TO authenticated
  USING (
    (public.is_theatre_member() AND status IN ('visible', 'removed', 'deleted'))
    OR public.is_admin()
  );

-- messages: signed-in, non-banned members with a chat_profile (admins also see pending_review)
DROP POLICY IF EXISTS theatre_messages_select ON public.messages;
CREATE POLICY theatre_messages_select ON public.messages
  FOR SELECT TO authenticated
  USING (
    (public.is_theatre_member() AND status IN ('visible', 'removed', 'deleted'))
    OR public.is_admin()
  );

-- bans: users can check their own active ban/mute status; admins see all
DROP POLICY IF EXISTS theatre_bans_select ON public.bans;
CREATE POLICY theatre_bans_select ON public.bans
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.is_admin());

-- reports & moderation_log: admin-only SELECT
DROP POLICY IF EXISTS theatre_reports_admin_select ON public.reports;
CREATE POLICY theatre_reports_admin_select ON public.reports
  FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS theatre_modlog_admin_select ON public.moderation_log;
CREATE POLICY theatre_modlog_admin_select ON public.moderation_log
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- service_role full access policies
DROP POLICY IF EXISTS theatre_profiles_service ON public.chat_profiles;
CREATE POLICY theatre_profiles_service ON public.chat_profiles
  FOR ALL TO service_role USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS theatre_rooms_service ON public.rooms;
CREATE POLICY theatre_rooms_service ON public.rooms
  FOR ALL TO service_role USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS theatre_threads_service ON public.threads;
CREATE POLICY theatre_threads_service ON public.threads
  FOR ALL TO service_role USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS theatre_messages_service ON public.messages;
CREATE POLICY theatre_messages_service ON public.messages
  FOR ALL TO service_role USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS theatre_reports_service ON public.reports;
CREATE POLICY theatre_reports_service ON public.reports
  FOR ALL TO service_role USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS theatre_bans_service ON public.bans;
CREATE POLICY theatre_bans_service ON public.bans
  FOR ALL TO service_role USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS theatre_modlog_service ON public.moderation_log;
CREATE POLICY theatre_modlog_service ON public.moderation_log
  FOR ALL TO service_role USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

-- --------------------------------------------------------------------
-- 6. Retention & pg_cron Cleanup (500 MB Free Cap Protection)
--    - Deletes chat messages (thread_id IS NULL) older than 30 days
--    - Keeps forum threads and forum replies
--    - Deletes moderation_log rows older than 90 days
-- --------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.prune_theatre_retention()
RETURNS TABLE (pruned_chat_messages INTEGER, pruned_moderation_logs INTEGER) AS $$
DECLARE
  v_msgs INTEGER;
  v_logs INTEGER;
BEGIN
  DELETE FROM public.messages
  WHERE thread_id IS NULL
    AND created_at < now() - INTERVAL '30 days';
  GET DIAGNOSTICS v_msgs = ROW_COUNT;

  DELETE FROM public.moderation_log
  WHERE created_at < now() - INTERVAL '90 days';
  GET DIAGNOSTICS v_logs = ROW_COUNT;

  RETURN QUERY SELECT v_msgs, v_logs;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.prune_theatre_retention() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.prune_theatre_retention() FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prune_theatre_retention() TO service_role;

DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    PERFORM cron.unschedule('manvis-theatre-retention')
    WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'manvis-theatre-retention');

    PERFORM cron.schedule(
      'manvis-theatre-retention',
      '0 3 * * *',
      'SELECT public.prune_theatre_retention();'
    );
  END IF;
EXCEPTION
  WHEN OTHERS THEN
    RAISE NOTICE 'pg_cron scheduling skipped: %', SQLERRM;
END $$;
