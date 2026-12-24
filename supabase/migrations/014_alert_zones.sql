-- 014_alert_zones.sql
-- "Draw a Zone" geofencing: users draw circles/polygons and get alerts when new earthquakes, ACLED events or
-- GPS-interference reports land inside. Run once in the Supabase SQL editor BEFORE deploying the matching code.
--
-- Security model:
--   * alert_zones            users manage their own rows directly (RLS).
--   * alert_channels         users can LIST their channels and toggle/delete them, but can never read the secret
--                            (email address, Telegram chat id, Discord webhook URL) back: column privileges hide it.
--                            Channels are created only by the server (service role) after verification.
--   * zone_events, zone_source_state   server only.
--   * zone_notifications     users can read their own delivery history; the server writes it.

-- ---------------------------------------------------------------- shape validation (structure and limits)
-- Geometry rules that need real computation (self-crossing outlines, area) are enforced in the app and the runner.
CREATE OR REPLACE FUNCTION public.alert_zone_shape_ok(shape jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  kind text := shape->>'type';
  pt jsonb;
  n int;
BEGIN
  IF kind = 'circle' THEN
    RETURN jsonb_typeof(shape->'center') = 'array' AND jsonb_array_length(shape->'center') = 2
       AND jsonb_typeof(shape->'center'->0) = 'number' AND jsonb_typeof(shape->'center'->1) = 'number'
       AND (shape->'center'->>0)::float BETWEEN -180 AND 180
       AND (shape->'center'->>1)::float BETWEEN -90 AND 90
       AND jsonb_typeof(shape->'radiusKm') = 'number'
       AND (shape->>'radiusKm')::float BETWEEN 1 AND 2000;
  ELSIF kind = 'polygon' THEN
    IF jsonb_typeof(shape->'ring') <> 'array' THEN RETURN false; END IF;
    n := jsonb_array_length(shape->'ring');
    IF n < 3 OR n > 50 THEN RETURN false; END IF;
    FOR pt IN SELECT * FROM jsonb_array_elements(shape->'ring') LOOP
      IF jsonb_typeof(pt) <> 'array' OR jsonb_array_length(pt) <> 2
         OR jsonb_typeof(pt->0) <> 'number' OR jsonb_typeof(pt->1) <> 'number'
         OR (pt->>0)::float NOT BETWEEN -180 AND 180 OR (pt->>1)::float NOT BETWEEN -90 AND 90 THEN
        RETURN false;
      END IF;
    END LOOP;
    RETURN true;
  END IF;
  RETURN false;
END $$;

-- ---------------------------------------------------------------- zones
CREATE TABLE IF NOT EXISTS public.alert_zones (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name          text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  shape         jsonb NOT NULL CHECK (public.alert_zone_shape_ok(shape)),
  event_types   text[] NOT NULL DEFAULT ARRAY['earthquake','acled','gps_jamming']
                CHECK (cardinality(event_types) > 0 AND event_types <@ ARRAY['earthquake','acled','gps_jamming']),
  min_magnitude numeric(3,1) NOT NULL DEFAULT 4.5 CHECK (min_magnitude BETWEEN 2.5 AND 9),
  enabled       boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_alert_zones_user ON public.alert_zones (user_id);
CREATE INDEX IF NOT EXISTS idx_alert_zones_enabled ON public.alert_zones (enabled) WHERE enabled;

CREATE OR REPLACE FUNCTION public.alert_zones_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF (SELECT count(*) FROM public.alert_zones WHERE user_id = NEW.user_id) >= 10 THEN
      RAISE EXCEPTION 'You can have at most 10 zones. Delete one to add another.' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_alert_zones_guard ON public.alert_zones;
CREATE TRIGGER trg_alert_zones_guard BEFORE INSERT OR UPDATE ON public.alert_zones
  FOR EACH ROW EXECUTE FUNCTION public.alert_zones_guard();

ALTER TABLE public.alert_zones ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS alert_zones_own ON public.alert_zones;
CREATE POLICY alert_zones_own ON public.alert_zones FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
REVOKE ALL ON public.alert_zones FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.alert_zones TO authenticated;

-- ---------------------------------------------------------------- channels
CREATE TABLE IF NOT EXISTS public.alert_channels (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind                 text NOT NULL CHECK (kind IN ('email','telegram','discord')),
  label                text NOT NULL DEFAULT '',
  secret               text,            -- email address / telegram chat id / discord webhook URL. NEVER exposed to clients.
  verify_token         text,            -- one-time Telegram deep-link token. NEVER exposed to clients.
  verify_expires       timestamptz,
  verified             boolean NOT NULL DEFAULT false,
  enabled              boolean NOT NULL DEFAULT true,
  last_status          text,
  last_error           text,
  last_sent_at         timestamptz,
  consecutive_failures integer NOT NULL DEFAULT 0,
  created_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, kind)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_alert_channels_verify_token ON public.alert_channels (verify_token) WHERE verify_token IS NOT NULL;

-- Re-enabling a channel that was switched off after failures gives it a clean slate.
CREATE OR REPLACE FUNCTION public.alert_channels_reenable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.enabled AND NOT OLD.enabled THEN
    NEW.consecutive_failures := 0;
    NEW.last_error := NULL;
    NEW.last_status := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_alert_channels_reenable ON public.alert_channels;
CREATE TRIGGER trg_alert_channels_reenable BEFORE UPDATE ON public.alert_channels
  FOR EACH ROW EXECUTE FUNCTION public.alert_channels_reenable();

ALTER TABLE public.alert_channels ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS alert_channels_select ON public.alert_channels;
DROP POLICY IF EXISTS alert_channels_update ON public.alert_channels;
DROP POLICY IF EXISTS alert_channels_delete ON public.alert_channels;
CREATE POLICY alert_channels_select ON public.alert_channels FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY alert_channels_update ON public.alert_channels FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY alert_channels_delete ON public.alert_channels FOR DELETE TO authenticated USING (user_id = auth.uid());
REVOKE ALL ON public.alert_channels FROM anon, authenticated;
-- Column-level grants: the secret and the verify token are simply not readable by browsers.
-- (Consequence: clients must list columns explicitly. select('*') is denied.)
GRANT SELECT (id, user_id, kind, label, verified, enabled, last_status, last_error, last_sent_at, created_at) ON public.alert_channels TO authenticated;
GRANT UPDATE (enabled) ON public.alert_channels TO authenticated;
GRANT DELETE ON public.alert_channels TO authenticated;

-- ---------------------------------------------------------------- events (server only)
CREATE TABLE IF NOT EXISTS public.zone_events (
  id            text PRIMARY KEY,                       -- e.g. usgs:us7000abcd, acled:IRN1234, gpsjam:2026-12-22:8a2a...
  source        text NOT NULL CHECK (source IN ('usgs','acled','gpsjam')),
  kind          text NOT NULL CHECK (kind IN ('earthquake','acled','gps_jamming')),
  lon           double precision NOT NULL,
  lat           double precision NOT NULL,
  occurred_at   timestamptz NOT NULL,
  magnitude     numeric,
  title         text NOT NULL,
  url           text,
  detail        jsonb NOT NULL DEFAULT '{}'::jsonb,
  first_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_zone_events_seen ON public.zone_events (first_seen_at DESC);
ALTER TABLE public.zone_events ENABLE ROW LEVEL SECURITY;   -- no policies: only the service role can touch it
REVOKE ALL ON public.zone_events FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.zone_source_state (
  key        text PRIMARY KEY,
  value      text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.zone_source_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.zone_source_state FROM anon, authenticated;

-- ---------------------------------------------------------------- delivery ledger
CREATE TABLE IF NOT EXISTS public.zone_notifications (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  zone_id    uuid NOT NULL REFERENCES public.alert_zones(id) ON DELETE CASCADE,
  event_id   text NOT NULL REFERENCES public.zone_events(id) ON DELETE CASCADE,
  channel_id uuid NOT NULL REFERENCES public.alert_channels(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL,
  status     text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed','skipped','expired')),
  attempts   integer NOT NULL DEFAULT 0,
  error      text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at    timestamptz,
  UNIQUE (zone_id, event_id, channel_id)                 -- the guarantee that nobody is alerted twice for the same thing
);
CREATE INDEX IF NOT EXISTS idx_zone_notifications_pending ON public.zone_notifications (created_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_zone_notifications_sent ON public.zone_notifications (channel_id, sent_at) WHERE status = 'sent';
ALTER TABLE public.zone_notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS zone_notifications_select ON public.zone_notifications;
CREATE POLICY zone_notifications_select ON public.zone_notifications FOR SELECT TO authenticated USING (user_id = auth.uid());
REVOKE ALL ON public.zone_notifications FROM anon, authenticated;
GRANT SELECT (id, zone_id, event_id, channel_id, status, created_at, sent_at) ON public.zone_notifications TO authenticated;
