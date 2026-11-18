-- ====================================================================
-- Manekshaw.Vision – Migration 004: Lock Down Privileges & Profile Security
-- Authors: Team Astra Dynamics
-- Target: Supabase Postgres Database
-- Description:
--   1. Restricts prune_old_intel stored procedures to service_role only,
--      revoking broad execute permissions from PUBLIC, anon, and authenticated.
--      Pins search_path to public and adds defensive bounds checking to
--      prevent destructive deletions via PostgREST RPC.
--   2. Hardens public.profiles RLS policies:
--      - Prevents unauthenticated data harvesting by replacing profiles_select_all
--        with profiles_select_own (authenticated users may only read their own profile).
--      - Prevents self-elevation on insert by requiring role = 'individual'
--        in profiles_insert_auth.
--      - Tightens update and service_role policies with explicit role targets.
--   3. Adds a SECURITY DEFINER helper public.is_admin() with pinned search_path
--      so server and backend checks can verify admin status safely without
--      exposing profile rows.
--   4. Configures a robust, idempotent user creation trigger on auth.users
--      defaulting newly registered accounts to role 'individual'.
-- ====================================================================

-- --------------------------------------------------------------------
-- 1. Lock Down prune_old_intel() Stored Procedures
-- --------------------------------------------------------------------

-- 1.1 Zero-argument overload: prune_old_intel()
-- Pin search_path to public to prevent search-path injection in SECURITY DEFINER
ALTER FUNCTION public.prune_old_intel() SET search_path = public;

-- Revoke execute permissions from PUBLIC, anon, and authenticated roles
REVOKE ALL ON FUNCTION public.prune_old_intel() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.prune_old_intel() FROM anon, authenticated;

-- Restrict execution strictly to service_role backend workers
GRANT EXECUTE ON FUNCTION public.prune_old_intel() TO service_role;


-- 1.2 Parameterized overload: prune_old_intel(retention_days INTEGER)
-- Recreate with defense-in-depth bounds validation: prevent negative or zero retention windows
CREATE OR REPLACE FUNCTION public.prune_old_intel(retention_days INTEGER)
RETURNS TABLE (pruned_articles INTEGER, pruned_clusters INTEGER) AS $$
DECLARE
  v_articles_count INTEGER;
  v_clusters_count INTEGER;
  v_cutoff TIMESTAMPTZ;
BEGIN
  -- Strict input validation: retention_days must be a positive integer (minimum 1 day)
  -- This prevents catastrophic wipeout if an invalid or hostile value is supplied
  IF retention_days IS NULL OR retention_days < 1 THEN
    RAISE EXCEPTION 'Security validation failed: retention_days must be an integer >= 1 (received: %)', retention_days;
  END IF;

  v_cutoff := NOW() - (retention_days * INTERVAL '1 day');

  DELETE FROM public.articles
  WHERE published_at < v_cutoff;
  GET DIAGNOSTICS v_articles_count = ROW_COUNT;

  DELETE FROM public.clusters
  WHERE last_updated < v_cutoff;
  GET DIAGNOSTICS v_clusters_count = ROW_COUNT;

  RETURN QUERY SELECT v_articles_count, v_clusters_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Revoke execute permissions from PUBLIC, anon, and authenticated roles
REVOKE ALL ON FUNCTION public.prune_old_intel(INTEGER) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.prune_old_intel(INTEGER) FROM anon, authenticated;

-- Restrict execution strictly to service_role backend workers
GRANT EXECUTE ON FUNCTION public.prune_old_intel(INTEGER) TO service_role;


-- --------------------------------------------------------------------
-- 2. Harden public.profiles Row Level Security (RLS)
-- --------------------------------------------------------------------

-- Ensure RLS remains enabled on profiles table
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- 2.1 Drop insecure permissive select policy
DROP POLICY IF EXISTS profiles_select_all ON public.profiles;
DROP POLICY IF EXISTS profiles_select_own ON public.profiles;

-- Create hardened select policy: Authenticated users can ONLY read their own profile row.
-- Anonymous visitors (anon) have NO select policy, preventing harvesting of emails and roles.
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = id);


-- 2.2 Drop and recreate insert policy with mandatory role restriction
DROP POLICY IF EXISTS profiles_insert_auth ON public.profiles;

-- Create hardened insert policy: Authenticated users can insert ONLY their own profile row
-- and MUST have role = 'individual'. Self-elevation to 'admin' at insert time is strictly blocked.
CREATE POLICY profiles_insert_auth ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = id AND
    role = 'individual'
  );


-- 2.3 Recreate update policy with explicit TO authenticated clause
DROP POLICY IF EXISTS profiles_update_own ON public.profiles;

-- Authenticated users can update their own row (e.g. full_name) but CANNOT modify role.
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (
    auth.uid() = id AND
    role = (SELECT p.role FROM public.profiles p WHERE p.id = auth.uid())
  );


-- 2.4 Recreate service_role policy with explicit TO service_role clause
DROP POLICY IF EXISTS profiles_service_all ON public.profiles;

CREATE POLICY profiles_service_all ON public.profiles
  FOR ALL
  TO service_role
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');


-- 2.5 Table-level privilege hardening
-- Revoke all table-level access from anon to guarantee defense-in-depth at grant level
REVOKE ALL ON TABLE public.profiles FROM anon;
GRANT SELECT, INSERT, UPDATE ON TABLE public.profiles TO authenticated;
GRANT ALL ON TABLE public.profiles TO service_role;


-- --------------------------------------------------------------------
-- 3. Security Definer Helper: public.is_admin()
-- --------------------------------------------------------------------
-- Provides safe, server-side admin verification without exposing profile rows.
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin'
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public;

-- Revoke execution from PUBLIC and anon; allow only authenticated users and service_role
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;


-- --------------------------------------------------------------------
-- 4. Automated User Creation Trigger (auth.users -> public.profiles)
-- --------------------------------------------------------------------
-- Handles profile initialization on signup, guaranteeing default role = 'individual'.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(NEW.raw_user_meta_data->>'full_name', ''),
    'individual'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Revoke execution from PUBLIC and anon
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO service_role;

-- Attach trigger to auth.users if permissions allow (idempotent DO block)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'auth' AND table_name = 'users'
  ) THEN
    BEGIN
      DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
      CREATE TRIGGER on_auth_user_created
        AFTER INSERT ON auth.users
        FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
    EXCEPTION WHEN OTHERS THEN
      -- If execution role lacks trigger creation rights on auth schema, log notice
      RAISE NOTICE 'Trigger creation on auth.users skipped (managed by Supabase Dashboard Auth Hooks): %', SQLERRM;
    END;
  END IF;
END $$;
