-- JanSathi AI: Additive Read-Only RLS Policy for Historical Related Schemes
-- Idempotent migration. Preserves all write restrictions, never uses service_role,
-- and does NOT modify Firebase Auth, Firestore, profiles, or saved_opportunities.
--
-- Purpose: Allows public catalog queries and GET /api/opportunities/:id/related
-- to surface historical (expired / inactive) verified and pending government schemes
-- with clear status labels, while keeping all write privileges locked down.

DROP POLICY IF EXISTS "Public read verified and historical opportunities" ON public.opportunities;
CREATE POLICY "Public read verified and historical opportunities"
  ON public.opportunities
  FOR SELECT
  TO anon, authenticated
  USING (
    pg_catalog.lower(COALESCE(verification_status, '')) IN ('verified', 'pending')
    AND pg_catalog.lower(COALESCE(status, '')) IN ('active', 'expired', 'inactive')
  );
