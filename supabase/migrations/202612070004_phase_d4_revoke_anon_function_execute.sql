-- ============================================================================
-- SmartBuild AI — Phase D4 Function-Permission Correction Migration
-- File: supabase/migrations/202612070004_phase_d4_revoke_anon_function_execute.sql
--
-- PURPOSE:
--   Revoke unintended direct EXECUTE privileges granted to the `anon` role
--   (originating from Supabase's default public-schema function ACLs) on all
--   19 Phase D2 and Phase D3 PostgreSQL functions.
--
-- CONFIRMED PRE-MIGRATION LIVE ACL BASELINE (READ-ONLY AUDIT):
--   - All 19 functions exist in schema `public`.
--   - All 19 functions are owned by `postgres`.
--   - None of the 19 functions has a direct `PUBLIC` EXECUTE grant.
--   - All 19 functions have direct EXECUTE grants to `anon`, `authenticated`,
--     and `service_role`.
--
-- STRICT SCOPE GUARDRAILS:
--   1. REVOKE EXECUTE FROM anon on all 19 D2/D3 functions ONLY.
--   2. Do NOT modify `authenticated` permissions.
--   3. Do NOT modify `service_role` permissions.
--   4. Do NOT modify `postgres` permissions or function ownership.
--   5. Do NOT modify `PUBLIC` permissions.
--   6. Do NOT modify `ALTER DEFAULT PRIVILEGES`.
--   7. Do NOT modify D1, D2, or D3 migrations.
--   8. Do NOT modify tables, RLS policies, triggers, or function definitions.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. PRE-MIGRATION ACL VERIFICATION & BASELINE SNAPSHOT
-- ============================================================================
CREATE TEMP TABLE _d4_pre_acl (
  signature              TEXT PRIMARY KEY,
  func_oid               OID NOT NULL,
  pre_owner              TEXT NOT NULL,
  pre_public_exec        BOOLEAN NOT NULL,
  pre_anon_exec          BOOLEAN NOT NULL,
  pre_authenticated_exec BOOLEAN NOT NULL,
  pre_service_role_exec  BOOLEAN NOT NULL,
  pre_authenticated_acl  BOOLEAN NOT NULL,
  pre_service_role_acl   BOOLEAN NOT NULL,
  pre_proacl             TEXT
) ON COMMIT DROP;

DO $$
DECLARE
  v_signatures CONSTANT TEXT[] := ARRAY[
    -- D2 Authorization Helper Functions (8)
    'public.is_platform_super_admin()',
    'public.is_org_member(uuid)',
    'public.has_org_role(uuid, public.org_role[])',
    'public.has_building_role(uuid, uuid, public.building_role[])',
    'public.is_building_member(uuid, uuid)',
    'public.is_resident_owner(uuid, uuid, uuid)',
    'public.is_assigned_to_work_order(uuid, uuid, uuid)',
    'public.is_complaint_submitter(uuid, uuid, uuid)',
    -- D2 Client-Callable RPC Functions (2)
    'public.request_subscription_cancellation(uuid, uuid)',
    'public.verify_resolution_feedback(uuid, uuid, uuid)',
    -- D2 Trigger Functions (6)
    'public.protect_profile_privilege_escalation()',
    'public.handle_new_auth_user()',
    'public.handle_auth_user_email_updated()',
    'public.protect_complaint_tenant_scope()',
    'public.protect_maintenance_assignment_scope()',
    'public.protect_adaptive_decision_review_integrity()',
    -- D3 Invitation Functions (3)
    'public.protect_invitation_immutability()',
    'public.hash_invitation_token(text)',
    'public.accept_organization_invitation(text)'
  ];
  v_sig TEXT;
  v_oid OID;
  v_owner TEXT;
  v_pub BOOLEAN;
  v_anon BOOLEAN;
  v_auth BOOLEAN;
  v_svc BOOLEAN;
  v_auth_direct BOOLEAN;
  v_svc_direct BOOLEAN;
  v_proacl TEXT;
  v_anon_grant_count INTEGER := 0;
BEGIN
  FOREACH v_sig IN ARRAY v_signatures LOOP
    v_oid := to_regprocedure(v_sig);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION 'PRE-MIGRATION CHECK FAILED: Expected function signature does not exist: %', v_sig;
    END IF;

    SELECT
      pg_get_userbyid(p.proowner),
      has_function_privilege('public', p.oid, 'EXECUTE'),
      has_function_privilege('anon', p.oid, 'EXECUTE'),
      has_function_privilege('authenticated', p.oid, 'EXECUTE'),
      has_function_privilege('service_role', p.oid, 'EXECUTE'),
      EXISTS (
        SELECT 1
        FROM aclexplode(COALESCE(p.proacl, ARRAY[]::aclitem[])) AS a
        WHERE a.grantee = 'authenticated'::regrole
          AND a.privilege_type = 'EXECUTE'
      ),
      EXISTS (
        SELECT 1
        FROM aclexplode(COALESCE(p.proacl, ARRAY[]::aclitem[])) AS a
        WHERE a.grantee = 'service_role'::regrole
          AND a.privilege_type = 'EXECUTE'
      ),
      p.proacl::text
    INTO
      v_owner,
      v_pub,
      v_anon,
      v_auth,
      v_svc,
      v_auth_direct,
      v_svc_direct,
      v_proacl
    FROM pg_catalog.pg_proc AS p
    WHERE p.oid = v_oid;

    IF v_owner <> 'postgres' THEN
      RAISE EXCEPTION 'PRE-MIGRATION CHECK FAILED: Function % is owned by %, expected postgres', v_sig, v_owner;
    END IF;

    IF v_pub IS TRUE THEN
      RAISE EXCEPTION 'PRE-MIGRATION CHECK FAILED: Function % has PUBLIC EXECUTE enabled; aborting to avoid unexpected ACL state', v_sig;
    END IF;

    IF v_auth IS NOT TRUE OR v_auth_direct IS NOT TRUE THEN
      RAISE EXCEPTION 'PRE-MIGRATION CHECK FAILED: Function % is missing expected direct authenticated EXECUTE grant', v_sig;
    END IF;

    IF v_svc IS NOT TRUE OR v_svc_direct IS NOT TRUE THEN
      RAISE EXCEPTION 'PRE-MIGRATION CHECK FAILED: Function % is missing expected direct service_role EXECUTE grant', v_sig;
    END IF;

    IF v_anon THEN
      v_anon_grant_count := v_anon_grant_count + 1;
    END IF;

    INSERT INTO _d4_pre_acl (
      signature,
      func_oid,
      pre_owner,
      pre_public_exec,
      pre_anon_exec,
      pre_authenticated_exec,
      pre_service_role_exec,
      pre_authenticated_acl,
      pre_service_role_acl,
      pre_proacl
    ) VALUES (
      v_sig,
      v_oid,
      v_owner,
      v_pub,
      v_anon,
      v_auth,
      v_svc,
      v_auth_direct,
      v_svc_direct,
      v_proacl
    );
  END LOOP;

  RAISE NOTICE 'PRE-MIGRATION CHECK PASSED: 19/19 functions verified (owner=postgres, PUBLIC=false, authenticated=true, service_role=true, anon_with_execute=%/19).', v_anon_grant_count;
END $$;

-- ============================================================================
-- 2. REVOKE EXECUTE FROM anon ON ALL 19 D2/D3 FUNCTIONS (EXACT SIGNATURES)
-- ============================================================================

-- D2 Authorization Helper Functions (8)
REVOKE EXECUTE ON FUNCTION public.is_platform_super_admin() FROM anon;
REVOKE EXECUTE ON FUNCTION public.is_org_member(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.has_org_role(uuid, public.org_role[]) FROM anon;
REVOKE EXECUTE ON FUNCTION public.has_building_role(uuid, uuid, public.building_role[]) FROM anon;
REVOKE EXECUTE ON FUNCTION public.is_building_member(uuid, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.is_resident_owner(uuid, uuid, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.is_assigned_to_work_order(uuid, uuid, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.is_complaint_submitter(uuid, uuid, uuid) FROM anon;

-- D2 Client-Callable RPC Functions (2)
REVOKE EXECUTE ON FUNCTION public.request_subscription_cancellation(uuid, uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.verify_resolution_feedback(uuid, uuid, uuid) FROM anon;

-- D2 Trigger Functions (6)
REVOKE EXECUTE ON FUNCTION public.protect_profile_privilege_escalation() FROM anon;
REVOKE EXECUTE ON FUNCTION public.handle_new_auth_user() FROM anon;
REVOKE EXECUTE ON FUNCTION public.handle_auth_user_email_updated() FROM anon;
REVOKE EXECUTE ON FUNCTION public.protect_complaint_tenant_scope() FROM anon;
REVOKE EXECUTE ON FUNCTION public.protect_maintenance_assignment_scope() FROM anon;
REVOKE EXECUTE ON FUNCTION public.protect_adaptive_decision_review_integrity() FROM anon;

-- D3 Invitation Functions (3)
REVOKE EXECUTE ON FUNCTION public.protect_invitation_immutability() FROM anon;
REVOKE EXECUTE ON FUNCTION public.hash_invitation_token(text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.accept_organization_invitation(text) FROM anon;

-- ============================================================================
-- 3. POST-MIGRATION ACL VERIFICATION (ATOMIC — ABORTS ON ANY DRIFT)
-- ============================================================================
DO $$
DECLARE
  r RECORD;
  v_post_owner TEXT;
  v_post_pub BOOLEAN;
  v_post_anon BOOLEAN;
  v_post_auth BOOLEAN;
  v_post_svc BOOLEAN;
  v_post_anon_direct BOOLEAN;
  v_post_auth_direct BOOLEAN;
  v_post_svc_direct BOOLEAN;
  v_post_pub_direct BOOLEAN;
  v_verified_count INTEGER := 0;
BEGIN
  FOR r IN SELECT * FROM _d4_pre_acl ORDER BY signature LOOP
    SELECT
      pg_get_userbyid(p.proowner),
      has_function_privilege('public', p.oid, 'EXECUTE'),
      has_function_privilege('anon', p.oid, 'EXECUTE'),
      has_function_privilege('authenticated', p.oid, 'EXECUTE'),
      has_function_privilege('service_role', p.oid, 'EXECUTE'),
      EXISTS (
        SELECT 1
        FROM aclexplode(COALESCE(p.proacl, ARRAY[]::aclitem[])) AS a
        WHERE a.grantee = 'anon'::regrole
          AND a.privilege_type = 'EXECUTE'
      ),
      EXISTS (
        SELECT 1
        FROM aclexplode(COALESCE(p.proacl, ARRAY[]::aclitem[])) AS a
        WHERE a.grantee = 'authenticated'::regrole
          AND a.privilege_type = 'EXECUTE'
      ),
      EXISTS (
        SELECT 1
        FROM aclexplode(COALESCE(p.proacl, ARRAY[]::aclitem[])) AS a
        WHERE a.grantee = 'service_role'::regrole
          AND a.privilege_type = 'EXECUTE'
      ),
      EXISTS (
        SELECT 1
        FROM aclexplode(COALESCE(p.proacl, ARRAY[]::aclitem[])) AS a
        WHERE a.grantee = 0
          AND a.privilege_type = 'EXECUTE'
      )
    INTO
      v_post_owner,
      v_post_pub,
      v_post_anon,
      v_post_auth,
      v_post_svc,
      v_post_anon_direct,
      v_post_auth_direct,
      v_post_svc_direct,
      v_post_pub_direct
    FROM pg_catalog.pg_proc AS p
    WHERE p.oid = r.func_oid;

    -- 1. anon EXECUTE must now be FALSE (both effective and direct ACL)
    IF v_post_anon IS TRUE OR v_post_anon_direct IS TRUE THEN
      RAISE EXCEPTION 'POST-MIGRATION CHECK FAILED: anon still has EXECUTE on %', r.signature;
    END IF;

    -- 2. authenticated EXECUTE must remain unchanged (effective and direct ACL)
    IF v_post_auth IS DISTINCT FROM r.pre_authenticated_exec
       OR v_post_auth_direct IS DISTINCT FROM r.pre_authenticated_acl THEN
      RAISE EXCEPTION 'POST-MIGRATION CHECK FAILED: authenticated EXECUTE changed on %', r.signature;
    END IF;

    -- 3. service_role EXECUTE must remain unchanged (effective and direct ACL)
    IF v_post_svc IS DISTINCT FROM r.pre_service_role_exec
       OR v_post_svc_direct IS DISTINCT FROM r.pre_service_role_acl THEN
      RAISE EXCEPTION 'POST-MIGRATION CHECK FAILED: service_role EXECUTE changed on %', r.signature;
    END IF;

    -- 4. PUBLIC EXECUTE must remain unchanged (FALSE, no direct PUBLIC grant)
    IF v_post_pub IS DISTINCT FROM r.pre_public_exec
       OR v_post_pub_direct IS TRUE THEN
      RAISE EXCEPTION 'POST-MIGRATION CHECK FAILED: PUBLIC EXECUTE changed on %', r.signature;
    END IF;

    -- 5. Function ownership must remain unchanged (postgres)
    IF v_post_owner IS DISTINCT FROM r.pre_owner THEN
      RAISE EXCEPTION 'POST-MIGRATION CHECK FAILED: Owner changed on % (was %, now %)', r.signature, r.pre_owner, v_post_owner;
    END IF;

    v_verified_count := v_verified_count + 1;
  END LOOP;

  IF v_verified_count <> 19 THEN
    RAISE EXCEPTION 'POST-MIGRATION CHECK FAILED: Expected 19 verified functions, got %', v_verified_count;
  END IF;

  RAISE NOTICE 'POST-MIGRATION CHECK PASSED: 19/19 functions verified (anon=false, PUBLIC=false, authenticated=true unchanged, service_role=true unchanged, owner=postgres unchanged).';
END $$;

COMMIT;

-- ============================================================================
-- ROLLBACK PLAN (REFERENCE ONLY — NOT EXECUTED BY THIS MIGRATION)
-- ============================================================================
-- Based strictly on the confirmed original live ACLs from the read-only audit:
--   - All 19 functions were owned by `postgres`.
--   - None had a direct `PUBLIC` grant.
--   - All 19 had direct EXECUTE grants to `anon`, `authenticated`, and `service_role`.
--
-- Because this migration ONLY revokes direct EXECUTE from `anon` on the 19
-- functions, restoring the exact original ACL state requires ONLY re-granting
-- EXECUTE to `anon` on the same 19 exact signatures:
--
-- BEGIN;
--   GRANT EXECUTE ON FUNCTION public.is_platform_super_admin() TO anon;
--   GRANT EXECUTE ON FUNCTION public.is_org_member(uuid) TO anon;
--   GRANT EXECUTE ON FUNCTION public.has_org_role(uuid, public.org_role[]) TO anon;
--   GRANT EXECUTE ON FUNCTION public.has_building_role(uuid, uuid, public.building_role[]) TO anon;
--   GRANT EXECUTE ON FUNCTION public.is_building_member(uuid, uuid) TO anon;
--   GRANT EXECUTE ON FUNCTION public.is_resident_owner(uuid, uuid, uuid) TO anon;
--   GRANT EXECUTE ON FUNCTION public.is_assigned_to_work_order(uuid, uuid, uuid) TO anon;
--   GRANT EXECUTE ON FUNCTION public.is_complaint_submitter(uuid, uuid, uuid) TO anon;
--   GRANT EXECUTE ON FUNCTION public.request_subscription_cancellation(uuid, uuid) TO anon;
--   GRANT EXECUTE ON FUNCTION public.verify_resolution_feedback(uuid, uuid, uuid) TO anon;
--   GRANT EXECUTE ON FUNCTION public.protect_profile_privilege_escalation() TO anon;
--   GRANT EXECUTE ON FUNCTION public.handle_new_auth_user() TO anon;
--   GRANT EXECUTE ON FUNCTION public.handle_auth_user_email_updated() TO anon;
--   GRANT EXECUTE ON FUNCTION public.protect_complaint_tenant_scope() TO anon;
--   GRANT EXECUTE ON FUNCTION public.protect_maintenance_assignment_scope() TO anon;
--   GRANT EXECUTE ON FUNCTION public.protect_adaptive_decision_review_integrity() TO anon;
--   GRANT EXECUTE ON FUNCTION public.protect_invitation_immutability() TO anon;
--   GRANT EXECUTE ON FUNCTION public.hash_invitation_token(text) TO anon;
--   GRANT EXECUTE ON FUNCTION public.accept_organization_invitation(text) TO anon;
-- COMMIT;
-- ============================================================================
