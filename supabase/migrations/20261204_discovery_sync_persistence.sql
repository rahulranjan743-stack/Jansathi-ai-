-- JanSathi AI: Permanent Supabase Persistence & Hardened Least-Privilege Discovery Sync
-- Safe, idempotent migration. Does NOT drop existing data, does NOT use service_role,
-- and does NOT grant any access to profiles, saved_opportunities, Firebase Auth, or Firestore.
--
-- Verified live schema alignment on public.opportunities (18 columns):
--   id (uuid), category (text), title (text), description (text), department (text),
--   state_scope (text), state (text), district (text), eligibility (jsonb), benefits (jsonb),
--   application_url (text), application_deadline (date), source_id (uuid),
--   verification_status (text), status (text), last_verified_at (timestamptz),
--   created_at (timestamptz), updated_at (timestamptz).
-- Verified absent columns (no is_verified / is_published / verified_by flags exist in DB).
--
-- Manual one-time setup after running this migration in Supabase SQL Editor (as postgres):
-- 1. Create a dedicated Supabase Auth user (Email/Password) matching SUPABASE_SYNC_EMAIL / SUPABASE_SYNC_PASSWORD.
-- 2. Tag ONLY that user's server-controlled raw_app_meta_data with role = 'discovery_sync':
--      UPDATE auth.users
--      SET raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role": "discovery_sync"}'::jsonb
--      WHERE email = '<your-SUPABASE_SYNC_EMAIL>';
-- 3. Add SUPABASE_SYNC_EMAIL and SUPABASE_SYNC_PASSWORD to server-side secrets only.
--
-- Recommended DBA read-only verification queries (run in SQL Editor):
--   SELECT proname, pg_catalog.pg_get_userbyid(proowner) AS owner, prosecdef, proconfig
--     FROM pg_catalog.pg_proc
--     WHERE pronamespace = 'public'::regnamespace
--       AND proname IN (
--         'is_discovery_sync_user', 'is_official_indian_gov_url',
--         'enforce_discovery_sync_opportunity_guard', 'sync_upsert_discovery_source',
--         'sync_upsert_pending_opportunity', 'sync_mark_expired_opportunities'
--       );
--   SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
--     FROM pg_catalog.pg_policies WHERE schemaname = 'public' ORDER BY tablename, policyname;

-- ---------------------------------------------------------------------------
-- 1. Performance index for filtered catalog queries
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_opportunities_status_verification
  ON public.opportunities (status, verification_status);

-- ---------------------------------------------------------------------------
-- 2. Prevent object-creation / search_path shadowing in public schema
-- ---------------------------------------------------------------------------
REVOKE CREATE ON SCHEMA public FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Hardened helper functions (SECURITY INVOKER, SET search_path = pg_catalog)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_discovery_sync_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
  SELECT
    auth.role() = 'authenticated'
    AND auth.uid() IS NOT NULL
    AND COALESCE(auth.jwt() ->> 'role', '') = 'authenticated'
    AND COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'discovery_sync';
$$;

CREATE OR REPLACE FUNCTION public.is_catalog_admin_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
  SELECT
    auth.role() = 'authenticated'
    AND auth.uid() IS NOT NULL
    AND COALESCE(auth.jwt() ->> 'role', '') = 'authenticated'
    AND COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '') IN ('admin', 'curator', 'catalog_admin')
    AND NOT public.is_discovery_sync_user();
$$;

CREATE OR REPLACE FUNCTION public.is_official_indian_gov_url(raw_url text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
  SELECT
    raw_url IS NOT NULL
    AND pg_catalog.char_length(pg_catalog.btrim(raw_url)) BETWEEN 10 AND 400
    AND pg_catalog.btrim(raw_url) !~ '[\s@\\]'
    AND pg_catalog.btrim(raw_url) ~* '^https?://([a-z0-9-]+\.)*(gov|nic)\.in(:[0-9]+)?(/|\?|#|$)';
$$;

-- ---------------------------------------------------------------------------
-- 4. RLS enforcement, read-only public/sync table grants, & zero direct writes
-- ---------------------------------------------------------------------------
ALTER TABLE public.sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opportunities ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT ON TABLE public.sources TO anon, authenticated;
GRANT SELECT ON TABLE public.opportunities TO anon, authenticated;

-- Revoke ALL direct table write privileges from PUBLIC, anon, and authenticated.
-- All automated writes MUST pass through the validated SECURITY DEFINER RPCs below.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.sources FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.opportunities FROM PUBLIC, anon, authenticated;

-- Clean up any previously created direct-write permissive policies on catalog tables
DROP POLICY IF EXISTS "Discovery sync insert sources" ON public.sources;
DROP POLICY IF EXISTS "Discovery sync update sources" ON public.sources;
DROP POLICY IF EXISTS "Discovery sync insert pending opportunities" ON public.opportunities;
DROP POLICY IF EXISTS "Discovery sync update pending or expire active opportunities" ON public.opportunities;

-- Read-only SELECT policies for public catalog & sync deduplication
DROP POLICY IF EXISTS "Public read active pending opportunities" ON public.opportunities;
CREATE POLICY "Public read active pending opportunities"
  ON public.opportunities
  FOR SELECT
  TO anon, authenticated
  USING (
    pg_catalog.lower(COALESCE(status, '')) = 'active'
    AND pg_catalog.lower(COALESCE(verification_status, '')) = 'pending'
  );

DROP POLICY IF EXISTS "Discovery sync read all opportunities" ON public.opportunities;
CREATE POLICY "Discovery sync read all opportunities"
  ON public.opportunities
  FOR SELECT
  TO authenticated
  USING (public.is_discovery_sync_user());

DROP POLICY IF EXISTS "Discovery sync read all sources" ON public.sources;
CREATE POLICY "Discovery sync read all sources"
  ON public.sources
  FOR SELECT
  TO authenticated
  USING (public.is_discovery_sync_user());

DROP POLICY IF EXISTS "Catalog admin read all opportunities" ON public.opportunities;
CREATE POLICY "Catalog admin read all opportunities"
  ON public.opportunities
  FOR SELECT
  TO authenticated
  USING (public.is_catalog_admin_user());

DROP POLICY IF EXISTS "Catalog admin read all sources" ON public.sources;
CREATE POLICY "Catalog admin read all sources"
  ON public.sources
  FOR SELECT
  TO authenticated
  USING (public.is_catalog_admin_user());

-- ---------------------------------------------------------------------------
-- 5. Non-bypassable BEFORE trigger enforcing sync immutability & expiry rules
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_discovery_sync_opportunity_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
DECLARE
  v_new_status text := pg_catalog.lower(COALESCE(NEW.status, ''));
  v_old_status text := CASE WHEN TG_OP = 'UPDATE' THEN pg_catalog.lower(COALESCE(OLD.status, '')) ELSE '' END;
  v_old_verif text := CASE WHEN TG_OP = 'UPDATE' THEN pg_catalog.lower(COALESCE(OLD.verification_status, '')) ELSE '' END;
BEGIN
  -- Restrict only calls executing with a discovery_sync JWT; Postgres/Studio admins are unaffected.
  IF NOT public.is_discovery_sync_user() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT public.is_official_indian_gov_url(NEW.application_url) THEN
      RAISE EXCEPTION 'Discovery sync requires an official .gov.in or .nic.in application_url'
        USING ERRCODE = '42501';
    END IF;

    NEW.verification_status := 'pending';
    NEW.last_verified_at := NULL;

    IF v_new_status NOT IN ('active', 'expired') THEN
      v_new_status := 'active';
    END IF;

    IF NEW.application_deadline IS NOT NULL AND NEW.application_deadline < CURRENT_DATE THEN
      IF v_new_status = 'active' THEN
        RAISE EXCEPTION 'Discovery sync cannot insert an active opportunity with a past application_deadline'
          USING ERRCODE = '42501';
      END IF;
      v_new_status := 'expired';
    END IF;

    NEW.status := v_new_status;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.id := OLD.id;
    NEW.created_at := OLD.created_at;

    -- Verified records: sync may ONLY expire past-deadline active rows, preserving all other fields
    IF v_old_verif = 'verified' THEN
      IF v_old_status = 'active'
         AND v_new_status = 'expired'
         AND OLD.application_deadline IS NOT NULL
         AND OLD.application_deadline < CURRENT_DATE THEN
        NEW.category := OLD.category;
        NEW.title := OLD.title;
        NEW.description := OLD.description;
        NEW.department := OLD.department;
        NEW.state_scope := OLD.state_scope;
        NEW.state := OLD.state;
        NEW.district := OLD.district;
        NEW.eligibility := OLD.eligibility;
        NEW.benefits := OLD.benefits;
        NEW.application_url := OLD.application_url;
        NEW.application_deadline := OLD.application_deadline;
        NEW.source_id := OLD.source_id;
        NEW.verification_status := OLD.verification_status;
        NEW.last_verified_at := OLD.last_verified_at;
        NEW.status := 'expired';
        RETURN NEW;
      END IF;

      RAISE EXCEPTION 'Discovery sync cannot modify verified opportunities except expiring past-deadline active rows'
        USING ERRCODE = '42501';
    END IF;

    -- Protect moderator-rejected or any non-pending rows from sync modification
    IF v_old_verif <> 'pending' THEN
      RAISE EXCEPTION 'Discovery sync cannot modify non-pending opportunities'
        USING ERRCODE = '42501';
    END IF;

    -- Pending rows: block promotion to verified or setting last_verified_at
    IF pg_catalog.lower(COALESCE(NEW.verification_status, '')) <> 'pending'
       OR NEW.last_verified_at IS NOT NULL THEN
      RAISE EXCEPTION 'Discovery sync cannot mark pending opportunities as verified'
        USING ERRCODE = '42501';
    END IF;

    IF NOT public.is_official_indian_gov_url(NEW.application_url) THEN
      RAISE EXCEPTION 'Discovery sync requires an official .gov.in or .nic.in application_url'
        USING ERRCODE = '42501';
    END IF;

    IF v_new_status NOT IN ('active', 'expired') THEN
      RAISE EXCEPTION 'Discovery sync status must be active or expired'
        USING ERRCODE = '42501';
    END IF;

    -- Prevent setting status=active when the application deadline has already passed
    IF NEW.application_deadline IS NOT NULL
       AND NEW.application_deadline < CURRENT_DATE
       AND v_new_status <> 'expired' THEN
      RAISE EXCEPTION 'Discovery sync cannot mark an opportunity active when application_deadline has passed'
        USING ERRCODE = '42501';
    END IF;

    -- Prevent clearing an expired past-deadline date or reactivating an expired past-deadline record
    IF OLD.application_deadline IS NOT NULL
       AND OLD.application_deadline < CURRENT_DATE
       AND NEW.application_deadline IS NULL THEN
      RAISE EXCEPTION 'Discovery sync cannot clear an already-expired application_deadline'
        USING ERRCODE = '42501';
    END IF;

    IF v_old_status = 'expired'
       AND v_new_status <> 'expired'
       AND (
         (OLD.application_deadline IS NOT NULL AND OLD.application_deadline < CURRENT_DATE)
         OR NEW.application_deadline IS NULL
         OR NEW.application_deadline < CURRENT_DATE
       ) THEN
      RAISE EXCEPTION 'Discovery sync cannot reactivate an expired opportunity whose deadline has passed'
        USING ERRCODE = '42501';
    END IF;

    NEW.verification_status := 'pending';
    NEW.last_verified_at := NULL;
    NEW.status := v_new_status;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_discovery_sync_opportunity_guard ON public.opportunities;
CREATE TRIGGER trg_enforce_discovery_sync_opportunity_guard
  BEFORE INSERT OR UPDATE ON public.opportunities
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_discovery_sync_opportunity_guard();

-- ---------------------------------------------------------------------------
-- 6. Hardened SECURITY DEFINER RPCs
--    - SET search_path = pg_catalog (eliminates public/pg_temp resolution)
--    - All table & helper references schema-qualified (public.*)
--    - Trusted ownership enforced below (postgres)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_upsert_discovery_source(
  p_name text,
  p_website_url text,
  p_source_type text DEFAULT 'rss_feed',
  p_checked_at timestamptz DEFAULT pg_catalog.now()
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_source_id uuid;
  v_clean_url text := pg_catalog.btrim(COALESCE(p_website_url, ''));
  v_clean_name text := pg_catalog.left(pg_catalog.btrim(COALESCE(p_name, '')), 200);
  v_clean_type text := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_source_type, 'rss_feed')));
BEGIN
  IF NOT public.is_discovery_sync_user() THEN
    RAISE EXCEPTION 'Unauthorized: discovery_sync role required' USING ERRCODE = '42501';
  END IF;

  IF v_clean_name = '' OR NOT public.is_official_indian_gov_url(v_clean_url) THEN
    RAISE EXCEPTION 'Invalid official government source name or URL' USING ERRCODE = '22023';
  END IF;

  IF v_clean_type NOT IN ('rss_feed', 'atom_feed', 'official_api', 'portal') THEN
    v_clean_type := 'rss_feed';
  END IF;

  SELECT s.id
  INTO v_source_id
  FROM public.sources s
  WHERE pg_catalog.lower(pg_catalog.btrim(s.name)) = pg_catalog.lower(v_clean_name)
     OR pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(COALESCE(s.website_url, '')), '/+$', '')) =
        pg_catalog.lower(pg_catalog.regexp_replace(v_clean_url, '/+$', ''))
  LIMIT 1
  FOR UPDATE;

  IF v_source_id IS NOT NULL THEN
    UPDATE public.sources
    SET is_active = true,
        last_checked_at = COALESCE(p_checked_at, pg_catalog.now())
    WHERE id = v_source_id;
    RETURN v_source_id;
  END IF;

  INSERT INTO public.sources (name, website_url, source_type, is_active, last_checked_at)
  VALUES (v_clean_name, v_clean_url, v_clean_type, true, COALESCE(p_checked_at, pg_catalog.now()))
  RETURNING id INTO v_source_id;

  RETURN v_source_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_upsert_pending_opportunity(
  p_id uuid,
  p_category text,
  p_title text,
  p_description text,
  p_department text,
  p_state_scope text,
  p_state text,
  p_eligibility jsonb,
  p_benefits jsonb,
  p_application_url text,
  p_application_deadline text,
  p_source_id uuid,
  p_status text DEFAULT 'active'
)
RETURNS TABLE (opportunity_id uuid, action text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_existing RECORD;
  v_inserted_id uuid := NULL;
  v_target_status text := CASE WHEN pg_catalog.lower(COALESCE(p_status, '')) = 'expired' THEN 'expired' ELSE 'active' END;
  v_norm_category text := CASE WHEN pg_catalog.lower(COALESCE(p_category, '')) = 'job' THEN 'job' ELSE 'scheme' END;
  v_norm_state_scope text := CASE WHEN pg_catalog.lower(COALESCE(p_state_scope, '')) = 'state' THEN 'state' ELSE 'national' END;
  v_norm_state text := COALESCE(NULLIF(pg_catalog.left(pg_catalog.btrim(p_state), 80), ''), 'All India');
  v_norm_department text := pg_catalog.left(pg_catalog.btrim(COALESCE(p_department, '')), 160);
  v_norm_description text := pg_catalog.left(pg_catalog.btrim(COALESCE(p_description, '')), 1500);
  v_clean_title text := pg_catalog.left(pg_catalog.btrim(COALESCE(p_title, '')), 200);
  v_clean_url text := pg_catalog.btrim(COALESCE(p_application_url, ''));
  v_source_url text := pg_catalog.btrim(COALESCE(p_eligibility -> '_sourceMeta' ->> 'sourceUrl', ''));
  v_deadline_date date := NULL;
  v_effective_deadline date := NULL;
BEGIN
  IF NOT public.is_discovery_sync_user() THEN
    RAISE EXCEPTION 'Unauthorized: discovery_sync role required' USING ERRCODE = '42501';
  END IF;

  IF p_id IS NULL THEN
    RAISE EXCEPTION 'Opportunity UUID is required' USING ERRCODE = '22023';
  END IF;

  IF v_clean_title = '' OR pg_catalog.char_length(v_clean_title) < 6 THEN
    RAISE EXCEPTION 'Invalid opportunity title' USING ERRCODE = '22023';
  END IF;

  IF NOT public.is_official_indian_gov_url(v_clean_url) THEN
    RAISE EXCEPTION 'Only official .gov.in / .nic.in application URLs are permitted' USING ERRCODE = '42501';
  END IF;

  IF v_source_url <> '' AND NOT public.is_official_indian_gov_url(v_source_url) THEN
    RAISE EXCEPTION 'Only official .gov.in / .nic.in _sourceMeta URLs are permitted' USING ERRCODE = '42501';
  END IF;

  IF p_source_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.sources s WHERE s.id = p_source_id) THEN
    RAISE EXCEPTION 'Referenced source_id does not exist' USING ERRCODE = '23503';
  END IF;

  IF p_application_deadline IS NOT NULL AND pg_catalog.btrim(p_application_deadline) ~ '^\d{4}-\d{2}-\d{2}$' THEN
    BEGIN
      v_deadline_date := pg_catalog.btrim(p_application_deadline)::date;
    EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN
      v_deadline_date := NULL;
    END;
  END IF;

  -- Deduplicate by deterministic UUID, canonical application/source URL, OR scoped title
  -- (scoped by source_id, category, department, state_scope, and state—never globally by title alone).
  SELECT o.id, o.verification_status, o.status, o.application_deadline
  INTO v_existing
  FROM public.opportunities o
  WHERE o.id = p_id
     OR pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(COALESCE(o.application_url, '')), '/+$', '')) =
        pg_catalog.lower(pg_catalog.regexp_replace(v_clean_url, '/+$', ''))
     OR (
       v_source_url <> ''
       AND pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(COALESCE(o.eligibility -> '_sourceMeta' ->> 'sourceUrl', '')), '/+$', '')) =
           pg_catalog.lower(pg_catalog.regexp_replace(v_source_url, '/+$', ''))
     )
     OR (
       pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(o.title), '\s+', ' ', 'g')) =
         pg_catalog.lower(pg_catalog.regexp_replace(v_clean_title, '\s+', ' ', 'g'))
       AND pg_catalog.lower(pg_catalog.btrim(COALESCE(o.category, ''))) = v_norm_category
       AND pg_catalog.lower(pg_catalog.btrim(COALESCE(o.department, ''))) = pg_catalog.lower(v_norm_department)
       AND pg_catalog.lower(pg_catalog.btrim(COALESCE(o.state_scope, ''))) = v_norm_state_scope
       AND pg_catalog.lower(pg_catalog.btrim(COALESCE(o.state, ''))) = pg_catalog.lower(v_norm_state)
       AND o.source_id IS NOT DISTINCT FROM p_source_id
     )
  ORDER BY
    CASE
      WHEN o.id = p_id THEN 0
      WHEN pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(COALESCE(o.application_url, '')), '/+$', '')) =
           pg_catalog.lower(pg_catalog.regexp_replace(v_clean_url, '/+$', ''))
        OR (
          v_source_url <> ''
          AND pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(COALESCE(o.eligibility -> '_sourceMeta' ->> 'sourceUrl', '')), '/+$', '')) =
              pg_catalog.lower(pg_catalog.regexp_replace(v_source_url, '/+$', ''))
        ) THEN 1
      ELSE 2
    END
  LIMIT 1
  FOR UPDATE;

  IF v_existing.id IS NOT NULL THEN
    -- Never overwrite existing verified or moderator-reviewed records
    IF pg_catalog.lower(COALESCE(v_existing.verification_status, '')) = 'verified' THEN
      RETURN QUERY SELECT v_existing.id, 'skipped_verified'::text;
      RETURN;
    END IF;

    IF pg_catalog.lower(COALESCE(v_existing.verification_status, '')) <> 'pending' THEN
      RETURN QUERY SELECT v_existing.id, 'skipped_non_pending'::text;
      RETURN;
    END IF;

    v_effective_deadline := COALESCE(v_deadline_date, v_existing.application_deadline);

    -- Never reactivate if deadline has passed or if already expired without a valid future deadline
    IF v_effective_deadline IS NOT NULL AND v_effective_deadline < CURRENT_DATE THEN
      v_target_status := 'expired';
    ELSIF pg_catalog.lower(COALESCE(v_existing.status, '')) = 'expired'
          AND (
            (v_existing.application_deadline IS NOT NULL AND v_existing.application_deadline < CURRENT_DATE)
            OR v_deadline_date IS NULL
            OR v_deadline_date < CURRENT_DATE
          ) THEN
      v_target_status := 'expired';
      v_effective_deadline := v_existing.application_deadline;
    END IF;

    UPDATE public.opportunities
    SET description = COALESCE(NULLIF(v_norm_description, ''), description),
        department = COALESCE(NULLIF(v_norm_department, ''), department),
        state_scope = CASE
          WHEN pg_catalog.lower(COALESCE(p_state_scope, '')) = 'state' THEN 'state'
          WHEN pg_catalog.lower(COALESCE(p_state_scope, '')) = 'national' THEN 'national'
          ELSE state_scope
        END,
        state = COALESCE(NULLIF(pg_catalog.left(pg_catalog.btrim(p_state), 80), ''), state),
        eligibility = COALESCE(p_eligibility, eligibility),
        benefits = COALESCE(p_benefits, benefits),
        application_url = v_clean_url,
        application_deadline = v_effective_deadline,
        source_id = COALESCE(p_source_id, source_id),
        status = v_target_status,
        verification_status = 'pending',
        last_verified_at = NULL,
        updated_at = pg_catalog.now()
    WHERE id = v_existing.id;

    RETURN QUERY SELECT v_existing.id, 'updated_pending'::text;
    RETURN;
  END IF;

  IF v_deadline_date IS NOT NULL AND v_deadline_date < CURRENT_DATE THEN
    v_target_status := 'expired';
  END IF;

  -- Restrict INSERT to strictly required discovery columns; check whether a row was actually inserted.
  INSERT INTO public.opportunities (
    id, category, title, description, department, state_scope, state,
    eligibility, benefits, application_url, application_deadline, source_id,
    verification_status, status, last_verified_at, updated_at
  )
  VALUES (
    p_id,
    v_norm_category,
    v_clean_title,
    v_norm_description,
    v_norm_department,
    v_norm_state_scope,
    v_norm_state,
    p_eligibility,
    p_benefits,
    v_clean_url,
    v_deadline_date,
    p_source_id,
    'pending',
    v_target_status,
    NULL,
    pg_catalog.now()
  )
  ON CONFLICT (id) DO NOTHING
  RETURNING id INTO v_inserted_id;

  IF v_inserted_id IS NOT NULL THEN
    RETURN QUERY SELECT v_inserted_id, 'inserted_pending'::text;
  ELSE
    RETURN QUERY SELECT p_id, 'skipped_existing'::text;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_mark_expired_opportunities(p_ids uuid[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_updated integer := 0;
BEGIN
  IF NOT public.is_discovery_sync_user() THEN
    RAISE EXCEPTION 'Unauthorized: discovery_sync role required' USING ERRCODE = '42501';
  END IF;

  IF p_ids IS NULL OR pg_catalog.cardinality(p_ids) = 0 THEN
    RETURN 0;
  END IF;

  IF pg_catalog.cardinality(p_ids) > 200 THEN
    RAISE EXCEPTION 'Batch size limit exceeded (max 200 UUIDs per call)' USING ERRCODE = '22023';
  END IF;

  UPDATE public.opportunities
  SET status = 'expired',
      updated_at = pg_catalog.now()
  WHERE id = ANY(p_ids)
    AND pg_catalog.lower(COALESCE(status, '')) = 'active'
    AND application_deadline IS NOT NULL
    AND application_deadline < CURRENT_DATE;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

-- ---------------------------------------------------------------------------
-- 7. Narrowly scoped curator/admin verification & moderation RPC
--    - Preserves manual verification & editing while keeping direct table writes revoked
--    - Strictly rejects discovery_sync and non-curator authenticated users (42501)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_review_opportunity(
  p_id uuid,
  p_verification_status text,
  p_status text DEFAULT NULL,
  p_title text DEFAULT NULL,
  p_description text DEFAULT NULL,
  p_department text DEFAULT NULL,
  p_state_scope text DEFAULT NULL,
  p_state text DEFAULT NULL,
  p_district text DEFAULT NULL,
  p_eligibility jsonb DEFAULT NULL,
  p_benefits jsonb DEFAULT NULL,
  p_application_url text DEFAULT NULL,
  p_application_deadline text DEFAULT NULL
)
RETURNS TABLE (
  opp_id uuid,
  out_verification_status text,
  out_status text,
  out_last_verified_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_existing public.opportunities%ROWTYPE;
  v_target_verif text := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_verification_status, '')));
  v_target_status text;
  v_target_scope text;
  v_clean_url text;
  v_deadline_date date;
  v_last_verified timestamptz;
BEGIN
  IF public.is_discovery_sync_user() OR NOT public.is_catalog_admin_user() THEN
    RAISE EXCEPTION 'Unauthorized: catalog admin or curator role required' USING ERRCODE = '42501';
  END IF;

  IF p_id IS NULL THEN
    RAISE EXCEPTION 'Opportunity UUID is required' USING ERRCODE = '22023';
  END IF;

  IF v_target_verif NOT IN ('verified', 'pending', 'rejected') THEN
    RAISE EXCEPTION 'verification_status must be verified, pending, or rejected' USING ERRCODE = '22023';
  END IF;

  SELECT o.*
  INTO v_existing
  FROM public.opportunities o
  WHERE o.id = p_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Opportunity not found' USING ERRCODE = 'P0002';
  END IF;

  IF p_status IS NULL OR pg_catalog.btrim(p_status) = '' THEN
    v_target_status := v_existing.status;
  ELSE
    v_target_status := pg_catalog.lower(pg_catalog.btrim(p_status));
    IF v_target_status NOT IN ('active', 'expired', 'draft', 'archived') THEN
      RAISE EXCEPTION 'Invalid opportunity status' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF p_state_scope IS NULL OR pg_catalog.btrim(p_state_scope) = '' THEN
    v_target_scope := v_existing.state_scope;
  ELSE
    v_target_scope := pg_catalog.lower(pg_catalog.btrim(p_state_scope));
    IF v_target_scope NOT IN ('national', 'state', 'central') THEN
      RAISE EXCEPTION 'Invalid state_scope value' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF p_application_url IS NOT NULL AND pg_catalog.btrim(p_application_url) <> '' THEN
    v_clean_url := pg_catalog.btrim(p_application_url);
    IF pg_catalog.char_length(v_clean_url) > 400
       OR v_clean_url ~ '[\s@\\]'
       OR v_clean_url !~* '^https?://[a-z0-9.-]+' THEN
      RAISE EXCEPTION 'Invalid application_url format' USING ERRCODE = '22023';
    END IF;
  ELSE
    v_clean_url := v_existing.application_url;
  END IF;

  v_deadline_date := v_existing.application_deadline;
  IF p_application_deadline IS NOT NULL THEN
    IF pg_catalog.btrim(p_application_deadline) = '' THEN
      v_deadline_date := NULL;
    ELSIF pg_catalog.btrim(p_application_deadline) ~ '^\d{4}-\d{2}-\d{2}$' THEN
      BEGIN
        v_deadline_date := pg_catalog.btrim(p_application_deadline)::date;
      EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN
        RAISE EXCEPTION 'Invalid application_deadline date' USING ERRCODE = '22023';
      END;
    ELSE
      RAISE EXCEPTION 'application_deadline must use YYYY-MM-DD format' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF v_target_verif = 'verified' THEN
    IF pg_catalog.lower(COALESCE(v_existing.verification_status, '')) <> 'verified' THEN
      v_last_verified := pg_catalog.now();
    ELSE
      v_last_verified := COALESCE(v_existing.last_verified_at, pg_catalog.now());
    END IF;
  ELSE
    v_last_verified := NULL;
  END IF;

  UPDATE public.opportunities o
  SET verification_status = v_target_verif,
      status = v_target_status,
      title = COALESCE(NULLIF(pg_catalog.left(pg_catalog.btrim(p_title), 200), ''), o.title),
      description = COALESCE(NULLIF(pg_catalog.left(pg_catalog.btrim(p_description), 1500), ''), o.description),
      department = COALESCE(NULLIF(pg_catalog.left(pg_catalog.btrim(p_department), 160), ''), o.department),
      state_scope = v_target_scope,
      state = COALESCE(NULLIF(pg_catalog.left(pg_catalog.btrim(p_state), 80), ''), o.state),
      district = CASE
        WHEN p_district IS NULL THEN o.district
        ELSE NULLIF(pg_catalog.left(pg_catalog.btrim(p_district), 100), '')
      END,
      eligibility = COALESCE(p_eligibility, o.eligibility),
      benefits = COALESCE(p_benefits, o.benefits),
      application_url = v_clean_url,
      application_deadline = v_deadline_date,
      last_verified_at = v_last_verified,
      updated_at = pg_catalog.now()
  WHERE o.id = v_existing.id
  RETURNING o.id, o.verification_status, o.status, o.last_verified_at
  INTO opp_id, out_verification_status, out_status, out_last_verified_at;

  RETURN NEXT;
END;
$$;

-- ---------------------------------------------------------------------------
-- 8. Enforce trusted ownership (postgres) when executed by privileged admin
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'postgres')
     AND pg_catalog.pg_has_role(current_user, 'postgres', 'MEMBER') THEN
    ALTER FUNCTION public.is_discovery_sync_user() OWNER TO postgres;
    ALTER FUNCTION public.is_catalog_admin_user() OWNER TO postgres;
    ALTER FUNCTION public.is_official_indian_gov_url(text) OWNER TO postgres;
    ALTER FUNCTION public.enforce_discovery_sync_opportunity_guard() OWNER TO postgres;
    ALTER FUNCTION public.sync_upsert_discovery_source(text, text, text, timestamptz) OWNER TO postgres;
    ALTER FUNCTION public.sync_upsert_pending_opportunity(
      uuid, text, text, text, text, text, text, jsonb, jsonb, text, text, uuid, text
    ) OWNER TO postgres;
    ALTER FUNCTION public.sync_mark_expired_opportunities(uuid[]) OWNER TO postgres;
    ALTER FUNCTION public.admin_review_opportunity(
      uuid, text, text, text, text, text, text, text, text, jsonb, jsonb, text, text
    ) OWNER TO postgres;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 9. Strict function EXECUTE revocations & least-privilege grants
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.is_discovery_sync_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_discovery_sync_user() TO authenticated;

REVOKE ALL ON FUNCTION public.is_catalog_admin_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_catalog_admin_user() TO authenticated;

REVOKE ALL ON FUNCTION public.is_official_indian_gov_url(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_official_indian_gov_url(text) TO authenticated;

REVOKE ALL ON FUNCTION public.enforce_discovery_sync_opportunity_guard() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.sync_upsert_discovery_source(text, text, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_upsert_discovery_source(text, text, text, timestamptz) TO authenticated;

REVOKE ALL ON FUNCTION public.sync_upsert_pending_opportunity(
  uuid, text, text, text, text, text, text, jsonb, jsonb, text, text, uuid, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_upsert_pending_opportunity(
  uuid, text, text, text, text, text, text, jsonb, jsonb, text, text, uuid, text
) TO authenticated;

REVOKE ALL ON FUNCTION public.sync_mark_expired_opportunities(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_mark_expired_opportunities(uuid[]) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_review_opportunity(
  uuid, text, text, text, text, text, text, text, text, jsonb, jsonb, text, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_opportunity(
  uuid, text, text, text, text, text, text, text, text, jsonb, jsonb, text, text
) TO authenticated;
