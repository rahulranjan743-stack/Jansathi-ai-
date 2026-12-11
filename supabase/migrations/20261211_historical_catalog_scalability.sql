-- JanSathi AI: Proposed Additive Historical Government Schemes Catalog Scalability & Audit Migration
-- IMPORTANT: Review before executing in Supabase SQL Editor. Do NOT execute automatically.
-- Preserves all verified records, discovery_sync invariants, Firebase Auth, Firestore,
-- profiles, saved_opportunities, and RLS boundaries. Never uses service_role.
--
-- Prerequisite: 20261204_discovery_sync_persistence.sql and 20261210_historical_related_opportunities_read.sql.

-- ---------------------------------------------------------------------------
-- 1. Additive Scalability & Provenance Columns on public.opportunities
-- ---------------------------------------------------------------------------
ALTER TABLE public.opportunities
  ADD COLUMN IF NOT EXISTS topical_category text,
  ADD COLUMN IF NOT EXISTS subcategory text,
  ADD COLUMN IF NOT EXISTS beneficiary_groups text[],
  ADD COLUMN IF NOT EXISTS application_process jsonb,
  ADD COLUMN IF NOT EXISTS official_source_url text,
  ADD COLUMN IF NOT EXISTS launch_date date,
  ADD COLUMN IF NOT EXISTS last_checked_at timestamptz,
  ADD COLUMN IF NOT EXISTS canonical_slug text,
  ADD COLUMN IF NOT EXISTS aliases text[],
  ADD COLUMN IF NOT EXISTS external_scheme_id text,
  ADD COLUMN IF NOT EXISTS import_batch_id text;

-- ---------------------------------------------------------------------------
-- 2. Performance Indexes for 5,000+ Scheme Filtering & Deduplication
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_opportunities_topical_cat
  ON public.opportunities (topical_category, subcategory);

CREATE INDEX IF NOT EXISTS idx_opportunities_state_scope_state
  ON public.opportunities (state_scope, state);

CREATE INDEX IF NOT EXISTS idx_opportunities_canonical_slug
  ON public.opportunities (canonical_slug);

CREATE INDEX IF NOT EXISTS idx_opportunities_beneficiary_groups
  ON public.opportunities USING GIN (beneficiary_groups);

CREATE INDEX IF NOT EXISTS idx_opportunities_import_batch
  ON public.opportunities (import_batch_id);

-- ---------------------------------------------------------------------------
-- 3. Public Read RLS Policy (Include 'discontinued' lifecycle status cleanly)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Public read verified and historical opportunities" ON public.opportunities;
CREATE POLICY "Public read verified and historical opportunities"
  ON public.opportunities
  FOR SELECT
  TO anon, authenticated
  USING (
    pg_catalog.lower(COALESCE(verification_status, '')) IN ('verified', 'pending')
    AND pg_catalog.lower(COALESCE(status, '')) IN ('active', 'expired', 'inactive', 'discontinued')
  );

-- ---------------------------------------------------------------------------
-- 4. Catalog Import Audit Trail Table (Read-only for catalog admins)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.catalog_import_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id text NOT NULL UNIQUE,
  phase text NOT NULL,
  approved_by text,
  imported_by text,
  inserted_count integer NOT NULL DEFAULT 0,
  updated_count integer NOT NULL DEFAULT 0,
  skipped_verified_count integer NOT NULL DEFAULT 0,
  skipped_duplicate_count integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'imported',
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  rolled_back_at timestamptz
);

ALTER TABLE public.catalog_import_runs ENABLE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.catalog_import_runs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.catalog_import_runs TO authenticated;

DROP POLICY IF EXISTS "Catalog admin read import runs" ON public.catalog_import_runs;
CREATE POLICY "Catalog admin read import runs"
  ON public.catalog_import_runs
  FOR SELECT
  TO authenticated
  USING (public.is_catalog_admin_user());

-- ---------------------------------------------------------------------------
-- 5. Hardened Curator-Only Controlled Import & Rollback RPCs
--    - Strictly rejects discovery_sync JWTs and ordinary citizens (42501)
--    - Enforces verification_status = 'pending' on auto-acquired catalog imports
--    - Never overwrites existing verified records
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_upsert_catalog_scheme(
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
  p_application_deadline text DEFAULT NULL,
  p_status text DEFAULT 'active',
  p_verification_status text DEFAULT 'pending',
  p_topical_category text DEFAULT NULL,
  p_subcategory text DEFAULT NULL,
  p_beneficiary_groups text[] DEFAULT NULL,
  p_official_source_url text DEFAULT NULL,
  p_canonical_slug text DEFAULT NULL,
  p_aliases text[] DEFAULT NULL,
  p_import_batch_id text DEFAULT NULL
)
RETURNS TABLE (opportunity_id uuid, action text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_existing RECORD;
  v_inserted_id uuid := NULL;
  v_clean_title text := pg_catalog.left(pg_catalog.btrim(COALESCE(p_title, '')), 240);
  v_clean_url text := pg_catalog.btrim(COALESCE(p_application_url, ''));
  v_clean_src_url text := pg_catalog.btrim(COALESCE(p_official_source_url, v_clean_url));
  v_norm_scope text := CASE
    WHEN pg_catalog.lower(COALESCE(p_state_scope, '')) IN ('state', 'ut') THEN 'state'
    ELSE 'national'
  END;
  v_norm_state text := COALESCE(NULLIF(pg_catalog.left(pg_catalog.btrim(p_state), 80), ''), 'All India');
  v_norm_status text := CASE
    WHEN pg_catalog.lower(COALESCE(p_status, '')) IN ('expired', 'inactive', 'discontinued') THEN pg_catalog.lower(p_status)
    ELSE 'active'
  END;
  v_deadline_date date := NULL;
BEGIN
  IF public.is_discovery_sync_user() OR NOT public.is_catalog_admin_user() THEN
    RAISE EXCEPTION 'Unauthorized: catalog admin or curator role required' USING ERRCODE = '42501';
  END IF;

  IF p_id IS NULL OR pg_catalog.char_length(v_clean_title) < 5 THEN
    RAISE EXCEPTION 'Valid opportunity UUID and title are required' USING ERRCODE = '22023';
  END IF;

  -- Enforce pending-only invariant on controlled catalog staging imports
  IF pg_catalog.lower(COALESCE(p_verification_status, 'pending')) <> 'pending' THEN
    RAISE EXCEPTION 'Controlled catalog imports must enter with verification_status = pending' USING ERRCODE = '42501';
  END IF;

  IF v_clean_src_url !~* '^https?://([a-z0-9-]+\.)*((gov|nic)\.in|sfacindia\.com|ncdc\.in)(:[0-9]+)?(/|\?|#|$)' THEN
    RAISE EXCEPTION 'Official Indian government portal URL required for catalog import' USING ERRCODE = '42501';
  END IF;

  IF p_application_deadline IS NOT NULL AND pg_catalog.btrim(p_application_deadline) ~ '^\d{4}-\d{2}-\d{2}$' THEN
    BEGIN
      v_deadline_date := pg_catalog.btrim(p_application_deadline)::date;
    EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN
      v_deadline_date := NULL;
    END;
  END IF;

  IF v_deadline_date IS NOT NULL AND v_deadline_date < CURRENT_DATE AND v_norm_status = 'active' THEN
    v_norm_status := 'expired';
  END IF;

  SELECT o.id, o.verification_status
  INTO v_existing
  FROM public.opportunities o
  WHERE o.id = p_id
     OR (
       v_clean_src_url <> ''
       AND pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(COALESCE(o.official_source_url, o.application_url, '')), '/+$', '')) =
           pg_catalog.lower(pg_catalog.regexp_replace(v_clean_src_url, '/+$', ''))
     )
     OR (
       p_canonical_slug IS NOT NULL
       AND pg_catalog.btrim(p_canonical_slug) <> ''
       AND pg_catalog.lower(COALESCE(o.canonical_slug, '')) = pg_catalog.lower(pg_catalog.btrim(p_canonical_slug))
     )
  LIMIT 1
  FOR UPDATE;

  IF v_existing.id IS NOT NULL THEN
    IF pg_catalog.lower(COALESCE(v_existing.verification_status, '')) = 'verified' THEN
      RETURN QUERY SELECT v_existing.id, 'skipped_verified'::text;
      RETURN;
    END IF;

    UPDATE public.opportunities
    SET description = COALESCE(NULLIF(pg_catalog.btrim(p_description), ''), description),
        department = COALESCE(NULLIF(pg_catalog.btrim(p_department), ''), department),
        state_scope = v_norm_scope,
        state = v_norm_state,
        eligibility = COALESCE(p_eligibility, eligibility),
        benefits = COALESCE(p_benefits, benefits),
        application_url = v_clean_url,
        application_deadline = COALESCE(v_deadline_date, application_deadline),
        status = v_norm_status,
        topical_category = COALESCE(NULLIF(pg_catalog.btrim(p_topical_category), ''), topical_category),
        subcategory = COALESCE(NULLIF(pg_catalog.btrim(p_subcategory), ''), subcategory),
        beneficiary_groups = COALESCE(p_beneficiary_groups, beneficiary_groups),
        official_source_url = v_clean_src_url,
        canonical_slug = COALESCE(NULLIF(pg_catalog.btrim(p_canonical_slug), ''), canonical_slug),
        aliases = COALESCE(p_aliases, aliases),
        import_batch_id = COALESCE(NULLIF(pg_catalog.btrim(p_import_batch_id), ''), import_batch_id),
        last_checked_at = pg_catalog.now(),
        verification_status = 'pending',
        last_verified_at = NULL,
        updated_at = pg_catalog.now()
    WHERE id = v_existing.id;

    RETURN QUERY SELECT v_existing.id, 'updated_pending'::text;
    RETURN;
  END IF;

  INSERT INTO public.opportunities (
    id, category, title, description, department, state_scope, state,
    eligibility, benefits, application_url, application_deadline,
    verification_status, status, last_verified_at, updated_at,
    topical_category, subcategory, beneficiary_groups, official_source_url,
    canonical_slug, aliases, import_batch_id, last_checked_at
  )
  VALUES (
    p_id,
    CASE WHEN pg_catalog.lower(COALESCE(p_category, '')) = 'job' THEN 'job' ELSE 'scheme' END,
    v_clean_title,
    pg_catalog.btrim(COALESCE(p_description, v_clean_title)),
    pg_catalog.btrim(COALESCE(p_department, 'Government of India')),
    v_norm_scope,
    v_norm_state,
    p_eligibility,
    p_benefits,
    v_clean_url,
    v_deadline_date,
    'pending',
    v_norm_status,
    NULL,
    pg_catalog.now(),
    NULLIF(pg_catalog.btrim(COALESCE(p_topical_category, '')), ''),
    NULLIF(pg_catalog.btrim(COALESCE(p_subcategory, '')), ''),
    p_beneficiary_groups,
    v_clean_src_url,
    NULLIF(pg_catalog.btrim(COALESCE(p_canonical_slug, '')), ''),
    p_aliases,
    NULLIF(pg_catalog.btrim(COALESCE(p_import_batch_id, '')), ''),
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

CREATE OR REPLACE FUNCTION public.admin_rollback_import_batch(
  p_batch_id text,
  p_ids uuid[]
)
RETURNS TABLE (inactivated_count integer, skipped_verified_count integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_inactivated integer := 0;
  v_skipped integer := 0;
BEGIN
  IF public.is_discovery_sync_user() OR NOT public.is_catalog_admin_user() THEN
    RAISE EXCEPTION 'Unauthorized: catalog admin or curator role required' USING ERRCODE = '42501';
  END IF;

  IF p_ids IS NULL OR pg_catalog.cardinality(p_ids) = 0 THEN
    RETURN QUERY SELECT 0, 0;
    RETURN;
  END IF;

  SELECT pg_catalog.count(*)::integer
  INTO v_skipped
  FROM public.opportunities o
  WHERE (o.id = ANY(p_ids) OR (p_batch_id IS NOT NULL AND o.import_batch_id = p_batch_id))
    AND pg_catalog.lower(COALESCE(o.verification_status, '')) = 'verified';

  UPDATE public.opportunities o
  SET status = 'inactive',
      updated_at = pg_catalog.now()
  WHERE (o.id = ANY(p_ids) OR (p_batch_id IS NOT NULL AND o.import_batch_id = p_batch_id))
    AND pg_catalog.lower(COALESCE(o.verification_status, '')) = 'pending';

  GET DIAGNOSTICS v_inactivated = ROW_COUNT;

  IF p_batch_id IS NOT NULL AND pg_catalog.btrim(p_batch_id) <> '' THEN
    UPDATE public.catalog_import_runs r
    SET status = 'rolled_back',
        rolled_back_at = pg_catalog.now()
    WHERE r.batch_id = pg_catalog.btrim(p_batch_id);
  END IF;

  RETURN QUERY SELECT v_inactivated, v_skipped;
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. Read-Only Aggregated Stats Helper (SECURITY INVOKER, RLS-enforced)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_catalog_stats()
RETURNS TABLE (
  total_opportunities bigint,
  total_schemes bigint,
  total_jobs bigint,
  verified_count bigint,
  pending_count bigint,
  central_count bigint,
  state_ut_count bigint
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog
AS $$
  SELECT
    pg_catalog.count(*)::bigint AS total_opportunities,
    pg_catalog.count(*) FILTER (WHERE pg_catalog.lower(COALESCE(category, '')) = 'scheme')::bigint AS total_schemes,
    pg_catalog.count(*) FILTER (WHERE pg_catalog.lower(COALESCE(category, '')) = 'job')::bigint AS total_jobs,
    pg_catalog.count(*) FILTER (WHERE pg_catalog.lower(COALESCE(verification_status, '')) = 'verified')::bigint AS verified_count,
    pg_catalog.count(*) FILTER (WHERE pg_catalog.lower(COALESCE(verification_status, '')) = 'pending')::bigint AS pending_count,
    pg_catalog.count(*) FILTER (WHERE pg_catalog.lower(COALESCE(state_scope, '')) IN ('national', 'central'))::bigint AS central_count,
    pg_catalog.count(*) FILTER (WHERE pg_catalog.lower(COALESCE(state_scope, '')) IN ('state', 'ut'))::bigint AS state_ut_count
  FROM public.opportunities
  WHERE pg_catalog.lower(COALESCE(verification_status, '')) IN ('verified', 'pending')
    AND pg_catalog.lower(COALESCE(status, '')) IN ('active', 'expired', 'inactive', 'discontinued');
$$;

-- ---------------------------------------------------------------------------
-- 7. Ownership & Least-Privilege Grants
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'postgres')
     AND pg_catalog.pg_has_role(current_user, 'postgres', 'MEMBER') THEN
    ALTER FUNCTION public.admin_upsert_catalog_scheme(
      uuid, text, text, text, text, text, text, jsonb, jsonb, text, text, text, text, text, text, text[], text, text, text[], text
    ) OWNER TO postgres;
    ALTER FUNCTION public.admin_rollback_import_batch(text, uuid[]) OWNER TO postgres;
    ALTER FUNCTION public.get_catalog_stats() OWNER TO postgres;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_upsert_catalog_scheme(
  uuid, text, text, text, text, text, text, jsonb, jsonb, text, text, text, text, text, text, text[], text, text, text[], text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_upsert_catalog_scheme(
  uuid, text, text, text, text, text, text, jsonb, jsonb, text, text, text, text, text, text, text[], text, text, text[], text
) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_rollback_import_batch(text, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_rollback_import_batch(text, uuid[]) TO authenticated;

REVOKE ALL ON FUNCTION public.get_catalog_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_catalog_stats() TO anon, authenticated;
