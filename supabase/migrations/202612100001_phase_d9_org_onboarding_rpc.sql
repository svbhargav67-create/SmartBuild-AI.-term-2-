-- ============================================================================
-- SmartBuild AI — Phase D9: Secure Atomic Organization Onboarding RPC
-- File: supabase/migrations/202612100001_phase_d9_org_onboarding_rpc.sql
--
-- PURPOSE:
--   Allows an authenticated user with a confirmed email and synced profile
--   to create a BRAND-NEW organization and atomically receive the initial
--   `organization_owner` membership, without weakening D1–D4 RLS policies.
--
-- SECURITY GUARANTEES:
--   1. SECURITY DEFINER with `SET search_path = ''` and fully qualified names.
--   2. Uses `auth.uid()` exclusively — NEVER accepts a client-supplied user ID
--      or role parameter.
--   3. Verifies confirmed email (`auth.users.email_confirmed_at IS NOT NULL`)
--      and existing synced `public.profiles` row before writing anything.
--   4. Always generates a brand-new organization UUID server-side — callers
--      can NEVER attach themselves to an existing organization.
--   5. Creates `public.organizations`, `public.organization_memberships`, and
--      `public.audit_logs` atomically inside a single transaction.
--   6. Revokes EXECUTE from PUBLIC and anon; grants EXECUTE ONLY to authenticated.
--   7. Does NOT modify any existing D1–D4 tables, policies, triggers, or grants.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.create_organization_with_owner(
  p_name TEXT,
  p_organization_type TEXT,
  p_currency_code TEXT,
  p_contact_email TEXT DEFAULT NULL,
  p_contact_phone TEXT DEFAULT NULL,
  p_address TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_confirmed_email TEXT;
  v_profile_email TEXT;
  v_name TEXT;
  v_org_type TEXT;
  v_currency TEXT;
  v_contact_email TEXT;
  v_contact_phone TEXT;
  v_address TEXT;
  v_org_id UUID;
BEGIN
  -- 1. Require authenticated caller
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to create an organization.'
      USING ERRCODE = '42501';
  END IF;

  -- 2. Verify confirmed email in auth.users
  SELECT pg_catalog.lower(u.email)
  INTO v_confirmed_email
  FROM auth.users AS u
  WHERE u.id = v_user_id
    AND u.email_confirmed_at IS NOT NULL;

  IF v_confirmed_email IS NULL THEN
    RAISE EXCEPTION 'A confirmed account email is required to register an organization.'
      USING ERRCODE = '42501';
  END IF;

  -- 3. Verify synced public.profiles row exists
  SELECT p.email
  INTO v_profile_email
  FROM public.profiles AS p
  WHERE p.id = v_user_id;

  IF v_profile_email IS NULL THEN
    RAISE EXCEPTION 'User profile not found. Please contact support or re-sync your account.'
      USING ERRCODE = 'P0001';
  END IF;

  -- 4. Validate and normalize inputs
  v_name := pg_catalog.btrim(COALESCE(p_name, ''));
  v_org_type := pg_catalog.btrim(COALESCE(p_organization_type, ''));
  v_currency := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_currency_code, '')));
  v_contact_email := pg_catalog.lower(
    pg_catalog.btrim(COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_contact_email, '')), ''), v_profile_email))
  );
  v_contact_phone := NULLIF(pg_catalog.btrim(COALESCE(p_contact_phone, '')), '');
  v_address := NULLIF(pg_catalog.btrim(COALESCE(p_address, '')), '');

  IF pg_catalog.char_length(v_name) < 2 THEN
    RAISE EXCEPTION 'Organization name must be at least 2 characters.'
      USING ERRCODE = '22023';
  END IF;

  IF pg_catalog.char_length(v_org_type) < 2 THEN
    RAISE EXCEPTION 'Organization type must be at least 2 characters.'
      USING ERRCODE = '22023';
  END IF;

  IF v_currency !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'Currency code must be a valid 3-letter ISO-4217 code (e.g., INR, USD).'
      USING ERRCODE = '22023';
  END IF;

  IF v_contact_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'A valid organization contact email is required.'
      USING ERRCODE = '22023';
  END IF;

  -- 5. Generate brand-new organization ID server-side and insert organization
  v_org_id := pg_catalog.gen_random_uuid();

  INSERT INTO public.organizations (
    id,
    name,
    organization_type,
    currency_code,
    contact_email,
    contact_phone,
    address,
    is_active
  )
  VALUES (
    v_org_id,
    v_name,
    v_org_type,
    v_currency::pg_catalog.bpchar,
    v_contact_email,
    v_contact_phone,
    v_address,
    TRUE
  );

  -- 6. Atomically assign initial organization_owner membership to auth.uid() ONLY
  INSERT INTO public.organization_memberships (
    organization_id,
    user_id,
    role,
    is_active
  )
  VALUES (
    v_org_id,
    v_user_id,
    'organization_owner'::public.org_role,
    TRUE
  );

  -- 7. Record audit log entry using the exact D1 public.audit_logs schema
  INSERT INTO public.audit_logs (
    organization_id,
    building_id,
    actor_user_id,
    actor_role,
    entity_type,
    entity_id,
    action,
    metadata
  )
  VALUES (
    v_org_id,
    NULL,
    v_user_id,
    'organization_owner',
    'organization',
    v_org_id,
    'organization_created',
    pg_catalog.jsonb_build_object(
      'organization_name', v_name,
      'organization_type', v_org_type,
      'currency_code', v_currency,
      'onboarding_flow', 'create_organization_with_owner'
    )
  );

  RETURN v_org_id;
END;
$$;

-- Strict least-privilege function grants (D4-compliant: revoke from PUBLIC and anon)
REVOKE ALL ON FUNCTION public.create_organization_with_owner(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_organization_with_owner(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.create_organization_with_owner(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

COMMIT;
