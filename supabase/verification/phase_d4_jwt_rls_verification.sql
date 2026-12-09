-- =============================================================================
-- SmartBuild AI — Phase D4 (Option 1, Layer 2)
-- Rollback-Safe Database-Level JWT-Context RLS Verification Script
-- File: supabase/verification/phase_d4_jwt_rls_verification.sql
--
-- IMPORTANT — EXECUTION MODE & DISTINCTION:
--   - This script performs DATABASE-LEVEL JWT-CONTEXT SIMULATION inside
--     PostgreSQL using `SET LOCAL ROLE` + `set_config('request.jwt.claims', ...)`
--     so `auth.uid()`, RLS policies, triggers, composite FKs, table grants, and
--     SECURITY DEFINER RPCs are exercised directly by PostgreSQL 15+.
--   - It does NOT replace real signed GoTrue JWT / PostgREST HTTP testing
--     (Layer 3), which tests Supabase Auth token signing, network headers, and
--     PostgREST serialization end-to-end.
--
-- SAFETY GUARANTEES:
--   - Wrapped in a single explicit `BEGIN; ... ROLLBACK;` transaction.
--   - Contains ZERO `COMMIT`, ZERO `GRANT`/`REVOKE`, ZERO `ALTER DEFAULT
--     PRIVILEGES`, and ZERO permanent DDL (only a transaction-scoped TEMP table).
--   - Leaves ZERO permanent users or records in Supabase after execution.
-- =============================================================================

BEGIN;

CREATE TEMP TABLE _d4_results (
  test_id INT GENERATED ALWAYS AS IDENTITY,
  category TEXT NOT NULL,
  role_tested TEXT NOT NULL,
  assertion TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PASS', 'FAIL')),
  detail TEXT
) ON COMMIT DROP;

DO $$
DECLARE
  -- Local test-fixture constants (NOT production defaults)
  v_test_currency CHAR(3) := 'INR';
  v_instance_id UUID := '00000000-0000-0000-0000-000000000000';

  -- Dynamic UUID Fixtures: Organizations & Buildings
  v_org_a UUID := gen_random_uuid();
  v_org_b UUID := gen_random_uuid();
  v_bld_a1 UUID := gen_random_uuid();
  v_bld_a2 UUID := gen_random_uuid();
  v_bld_b1 UUID := gen_random_uuid();

  -- Units & Residents
  v_unit_a1_1 UUID := gen_random_uuid();
  v_unit_a1_2 UUID := gen_random_uuid();
  v_unit_a2_1 UUID := gen_random_uuid();
  v_res_a1_1 UUID := gen_random_uuid();
  v_res_a1_2 UUID := gen_random_uuid();
  v_res_stu_a2 UUID := gen_random_uuid();

  -- Users (all 8 roles + cross-org owner + inactive staff + peer resident + unconfirmed user)
  v_u_super UUID := gen_random_uuid();
  v_u_owner_a UUID := gen_random_uuid();
  v_u_owner_b UUID := gen_random_uuid();
  v_u_mgr_a1 UUID := gen_random_uuid();
  v_u_fin_a1 UUID := gen_random_uuid();
  v_u_sec_a1 UUID := gen_random_uuid();
  v_u_maint_a1 UUID := gen_random_uuid();
  v_u_maint_inactive UUID := gen_random_uuid();
  v_u_res_1 UUID := gen_random_uuid();
  v_u_res_2 UUID := gen_random_uuid();
  v_u_stu_a2 UUID := gen_random_uuid();
  v_u_unconfirmed UUID := gen_random_uuid();

  -- Operational Fixtures
  v_cmp_res1 UUID := gen_random_uuid();
  v_cmp_res2 UUID := gen_random_uuid();
  v_cmp_sec UUID := gen_random_uuid();
  v_wo_assigned UUID := gen_random_uuid();
  v_wo_unassigned UUID := gen_random_uuid();
  v_ma_active UUID := gen_random_uuid();
  v_ma_inactive UUID := gen_random_uuid();
  v_inv_res1 UUID := gen_random_uuid();
  v_inv_res2 UUID := gen_random_uuid();
  v_inv_stu UUID := gen_random_uuid();
  v_pay_res1 UUID := gen_random_uuid();
  v_vis_res1 UUID := gen_random_uuid();
  v_plan_id UUID := gen_random_uuid();
  v_sub_a UUID := gen_random_uuid();
  v_sub_inv_a UUID := gen_random_uuid();
  v_sub_pay_a UUID := gen_random_uuid();
  v_ctx_a1 UUID := gen_random_uuid();
  v_dec_a1 UUID := gen_random_uuid();
  v_fb_unverified UUID := gen_random_uuid();

  -- Invitations
  v_inv_token_valid TEXT := 'd4-test-valid-invite-token-' || replace(gen_random_uuid()::text, '-', '');
  v_inv_token_expired TEXT := 'd4-test-expired-invite-token-' || replace(gen_random_uuid()::text, '-', '');
  v_inv_token_revoke TEXT := 'd4-test-revoke-invite-token-' || replace(gen_random_uuid()::text, '-', '');
  v_inv_id_valid UUID := gen_random_uuid();
  v_inv_id_expired UUID := gen_random_uuid();
  v_inv_id_revoke UUID := gen_random_uuid();

  -- Helpers
  v_preflight_ok BOOLEAN;
  v_cnt INT;
  v_rows INT;
  v_bool BOOLEAN;
  v_uuid UUID;
  v_sqlstate TEXT;
  v_err TEXT;
  v_missing_fn_list TEXT;
  v_anon_fn_list TEXT;
  v_pass_cnt INT;
  v_fail_cnt INT;
BEGIN
  -- ===========================================================================
  -- 0A. PRE-FLIGHT ENVIRONMENT & ROLE-SWITCHING CHECKS
  -- ===========================================================================
  -- MEMBER is the PostgreSQL 15 requirement for SET LOCAL ROLE; USAGE is also
  -- inspected and reported in detail for full role-inheritance visibility.
  v_preflight_ok := (
    pg_catalog.to_regclass('auth.users') IS NOT NULL
    AND pg_catalog.to_regprocedure('auth.uid()') IS NOT NULL
    AND EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon')
    AND EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated')
    AND pg_catalog.pg_has_role(current_user, 'anon', 'MEMBER')
    AND pg_catalog.pg_has_role(current_user, 'authenticated', 'MEMBER')
  );

  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES (
    'Preflight',
    current_user,
    'Supabase auth schema, auth.uid(), and MEMBER role-switching to anon/authenticated are available',
    CASE WHEN v_preflight_ok THEN 'PASS' ELSE 'FAIL' END,
    'runner=' || current_user
      || ', pg=' || current_setting('server_version')
      || ', anon_member=' || pg_catalog.pg_has_role(current_user, 'anon', 'MEMBER')::text
      || ', anon_usage=' || pg_catalog.pg_has_role(current_user, 'anon', 'USAGE')::text
      || ', auth_member=' || pg_catalog.pg_has_role(current_user, 'authenticated', 'MEMBER')::text
      || ', auth_usage=' || pg_catalog.pg_has_role(current_user, 'authenticated', 'USAGE')::text
  );

  IF pg_catalog.to_regclass('auth.instances') IS NOT NULL THEN
    SELECT COALESCE((SELECT id FROM auth.instances LIMIT 1), v_instance_id) INTO v_instance_id;
  END IF;

  -- ===========================================================================
  -- 0. DIAGNOSTIC: VERIFY ALL 19 D2/D3 FUNCTION SIGNATURES & EFFECTIVE ANON ACL
  -- ===========================================================================
  WITH expected_fns(sig) AS (
    VALUES
      ('public.is_platform_super_admin()'),
      ('public.is_org_member(uuid)'),
      ('public.has_org_role(uuid, public.org_role[])'),
      ('public.has_building_role(uuid, uuid, public.building_role[])'),
      ('public.is_building_member(uuid, uuid)'),
      ('public.is_resident_owner(uuid, uuid, uuid)'),
      ('public.is_assigned_to_work_order(uuid, uuid, uuid)'),
      ('public.is_complaint_submitter(uuid, uuid, uuid)'),
      ('public.protect_profile_privilege_escalation()'),
      ('public.handle_new_auth_user()'),
      ('public.handle_auth_user_email_updated()'),
      ('public.request_subscription_cancellation(uuid, uuid)'),
      ('public.protect_complaint_tenant_scope()'),
      ('public.protect_maintenance_assignment_scope()'),
      ('public.protect_adaptive_decision_review_integrity()'),
      ('public.verify_resolution_feedback(uuid, uuid, uuid)'),
      ('public.protect_invitation_immutability()'),
      ('public.hash_invitation_token(text)'),
      ('public.accept_organization_invitation(text)')
  ),
  resolved AS (
    SELECT sig, pg_catalog.to_regprocedure(sig) AS fn_oid
    FROM expected_fns
  )
  SELECT
    COALESCE(string_agg(sig, ', ' ORDER BY sig) FILTER (WHERE fn_oid IS NULL), 'NONE'),
    COALESCE(
      string_agg(sig, ', ' ORDER BY sig) FILTER (
        WHERE fn_oid IS NOT NULL
          AND (
            pg_catalog.has_function_privilege('anon', fn_oid, 'EXECUTE')
            OR pg_catalog.has_function_privilege('public', fn_oid, 'EXECUTE')
          )
      ),
      'NONE'
    )
  INTO v_missing_fn_list, v_anon_fn_list
  FROM resolved;

  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES (
    'Diagnostic',
    'anon',
    'All 19 expected D2/D3 function signatures exist and none grant effective anon/PUBLIC EXECUTE',
    CASE WHEN v_missing_fn_list = 'NONE' AND v_anon_fn_list = 'NONE' THEN 'PASS' ELSE 'FAIL' END,
    CASE
      WHEN v_missing_fn_list = 'NONE' AND v_anon_fn_list = 'NONE'
        THEN 'All 19 signatures present; zero effective anon/PUBLIC EXECUTE privileges'
      ELSE
        'MISSING_FUNCTIONS=' || v_missing_fn_list || ' | UNEXPECTED_ANON_EXECUTE=' || v_anon_fn_list
    END
  );

  -- ===========================================================================
  -- 1. SEED ISOLATED FIXTURES (AS PRIVILEGED RUNNER WITH auth.uid() IS NULL)
  -- ===========================================================================
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);

  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES (
    'Preflight',
    current_user,
    'auth.uid() is NULL during privileged fixture setup',
    CASE WHEN auth.uid() IS NULL THEN 'PASS' ELSE 'FAIL' END,
    'auth.uid()=' || COALESCE(auth.uid()::text, 'NULL')
  );

  INSERT INTO auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  )
  VALUES
    (v_u_super,          v_instance_id, 'authenticated', 'authenticated', 'd4.super.'    || v_u_super          || '@test.local', '', NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"D4 Super Admin"}'::jsonb,     NOW(), NOW()),
    (v_u_owner_a,        v_instance_id, 'authenticated', 'authenticated', 'd4.ownera.'   || v_u_owner_a        || '@test.local', '', NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"D4 Owner A"}'::jsonb,         NOW(), NOW()),
    (v_u_owner_b,        v_instance_id, 'authenticated', 'authenticated', 'd4.ownerb.'   || v_u_owner_b        || '@test.local', '', NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"D4 Owner B"}'::jsonb,         NOW(), NOW()),
    (v_u_mgr_a1,         v_instance_id, 'authenticated', 'authenticated', 'd4.mgra1.'    || v_u_mgr_a1         || '@test.local', '', NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"D4 Manager A1"}'::jsonb,      NOW(), NOW()),
    (v_u_fin_a1,         v_instance_id, 'authenticated', 'authenticated', 'd4.fina1.'    || v_u_fin_a1         || '@test.local', '', NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"D4 Finance A1"}'::jsonb,      NOW(), NOW()),
    (v_u_sec_a1,         v_instance_id, 'authenticated', 'authenticated', 'd4.seca1.'    || v_u_sec_a1         || '@test.local', '', NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"D4 Security A1"}'::jsonb,     NOW(), NOW()),
    (v_u_maint_a1,       v_instance_id, 'authenticated', 'authenticated', 'd4.mainta1.'  || v_u_maint_a1       || '@test.local', '', NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"D4 Maint A1"}'::jsonb,        NOW(), NOW()),
    (v_u_maint_inactive, v_instance_id, 'authenticated', 'authenticated', 'd4.maintin.'  || v_u_maint_inactive || '@test.local', '', NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"D4 Maint Inactive"}'::jsonb,  NOW(), NOW()),
    (v_u_res_1,          v_instance_id, 'authenticated', 'authenticated', 'd4.res1.'     || v_u_res_1          || '@test.local', '', NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"D4 Resident 1"}'::jsonb,      NOW(), NOW()),
    (v_u_res_2,          v_instance_id, 'authenticated', 'authenticated', 'd4.res2.'     || v_u_res_2          || '@test.local', '', NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"D4 Resident 2"}'::jsonb,      NOW(), NOW()),
    (v_u_stu_a2,         v_instance_id, 'authenticated', 'authenticated', 'd4.stua2.'    || v_u_stu_a2         || '@test.local', '', NOW(), '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"D4 Student A2"}'::jsonb,      NOW(), NOW()),
    (v_u_unconfirmed,    v_instance_id, 'authenticated', 'authenticated', 'd4.unconf.'   || v_u_unconfirmed    || '@test.local', '', NULL,  '{"provider":"email","providers":["email"]}'::jsonb, '{"full_name":"D4 Unconfirmed"}'::jsonb,     NOW(), NOW());

  -- Verify on_auth_user_created synced all 12 profiles with is_platform_super_admin = FALSE
  SELECT count(*) INTO v_cnt
  FROM public.profiles
  WHERE id IN (
    v_u_super, v_u_owner_a, v_u_owner_b, v_u_mgr_a1, v_u_fin_a1, v_u_sec_a1,
    v_u_maint_a1, v_u_maint_inactive, v_u_res_1, v_u_res_2, v_u_stu_a2, v_u_unconfirmed
  )
    AND is_platform_super_admin = FALSE;

  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Auth Sync', 'postgres', 'on_auth_user_created auto-creates 12 profiles with is_platform_super_admin = FALSE',
          CASE WHEN v_cnt = 12 THEN 'PASS' ELSE 'FAIL' END, 'synced_count=' || v_cnt);

  -- Promote v_u_super as privileged runner (auth.uid() IS NULL)
  UPDATE public.profiles SET is_platform_super_admin = TRUE WHERE id = v_u_super;

  INSERT INTO public.organizations (id, name, organization_type, currency_code, contact_email)
  VALUES
    (v_org_a, 'D4 Test Org A', 'property_management', v_test_currency, 'orga@test.local'),
    (v_org_b, 'D4 Test Org B', 'property_management', v_test_currency, 'orgb@test.local');

  INSERT INTO public.buildings (id, organization_id, name, building_type, floors_count, units_count, total_capacity, address, currency_code)
  VALUES
    (v_bld_a1, v_org_a, 'D4 Tower A1', 'apartment',         5, 20, 60, '100 Main St',   v_test_currency),
    (v_bld_a2, v_org_a, 'D4 Dorm A2',  'student_residence', 4, 40, 80, '200 Campus Rd', v_test_currency),
    (v_bld_b1, v_org_b, 'D4 Tower B1', 'apartment',         3, 10, 30, '300 Other Ave', v_test_currency);

  INSERT INTO public.organization_memberships (organization_id, user_id, role, is_active)
  VALUES
    (v_org_a, v_u_owner_a, 'organization_owner', TRUE),
    (v_org_b, v_u_owner_b, 'organization_owner', TRUE);

  INSERT INTO public.building_memberships (organization_id, building_id, user_id, role, is_active)
  VALUES
    (v_org_a, v_bld_a1, v_u_mgr_a1,         'building_manager',  TRUE),
    (v_org_a, v_bld_a1, v_u_fin_a1,         'finance_manager',   TRUE),
    (v_org_a, v_bld_a1, v_u_sec_a1,         'security_guard',    TRUE),
    (v_org_a, v_bld_a1, v_u_maint_a1,       'maintenance_staff', TRUE),
    (v_org_a, v_bld_a1, v_u_maint_inactive, 'maintenance_staff', FALSE),
    (v_org_a, v_bld_a1, v_u_res_1,          'resident',          TRUE),
    (v_org_a, v_bld_a1, v_u_res_2,          'resident',          TRUE),
    (v_org_a, v_bld_a2, v_u_stu_a2,         'student',           TRUE);

  INSERT INTO public.units (id, organization_id, building_id, unit_code, floor_number, capacity, is_occupied)
  VALUES
    (v_unit_a1_1, v_org_a, v_bld_a1, 'A1-101', 1, 2, TRUE),
    (v_unit_a1_2, v_org_a, v_bld_a1, 'A1-102', 1, 2, TRUE),
    (v_unit_a2_1, v_org_a, v_bld_a2, 'A2-201', 2, 1, TRUE);

  INSERT INTO public.residents (id, organization_id, building_id, unit_id, user_id, resident_type, move_in_date)
  VALUES
    (v_res_a1_1,   v_org_a, v_bld_a1, v_unit_a1_1, v_u_res_1,  'resident', CURRENT_DATE - 30),
    (v_res_a1_2,   v_org_a, v_bld_a1, v_unit_a1_2, v_u_res_2,  'resident', CURRENT_DATE - 20),
    (v_res_stu_a2, v_org_a, v_bld_a2, v_unit_a2_1, v_u_stu_a2, 'student',  CURRENT_DATE - 10);

  INSERT INTO public.complaints (
    id, complaint_code, organization_id, building_id, unit_id, resident_id,
    submitted_by_user_id, title, description, category, urgency, status
  )
  VALUES
    (v_cmp_res1, 'D4-CMP-1', v_org_a, v_bld_a1, v_unit_a1_1, v_res_a1_1, v_u_res_1,  'Pipe leak', 'Kitchen pipe leaking', 'plumbing',   'high',   'resolved'),
    (v_cmp_res2, 'D4-CMP-2', v_org_a, v_bld_a1, v_unit_a1_2, v_res_a1_2, v_u_res_2,  'AC issue',  'Bedroom AC noise',     'electrical', 'medium', 'pending'),
    (v_cmp_sec,  'D4-CMP-3', v_org_a, v_bld_a1, NULL,        NULL,       v_u_mgr_a1, 'Gate lock', 'Main gate latch loose','security',   'high',   'pending');

  INSERT INTO public.maintenance_work_orders (
    id, organization_id, building_id, complaint_id, title, description, category, priority, status, created_by_user_id
  )
  VALUES
    (v_wo_assigned,   v_org_a, v_bld_a1, v_cmp_res1, 'Fix pipe', 'Replace kitchen valve', 'plumbing',   'high',   'assigned', v_u_mgr_a1),
    (v_wo_unassigned, v_org_a, v_bld_a1, v_cmp_res2, 'Check AC', 'Inspect AC unit',       'electrical', 'medium', 'open',     v_u_mgr_a1);

  INSERT INTO public.maintenance_assignments (
    id, organization_id, building_id, work_order_id, assigned_to_user_id, assigned_by_user_id, assignment_status
  )
  VALUES
    (v_ma_active,   v_org_a, v_bld_a1, v_wo_assigned, v_u_maint_a1,       v_u_mgr_a1, 'accepted'),
    (v_ma_inactive, v_org_a, v_bld_a1, v_wo_assigned, v_u_maint_inactive, v_u_mgr_a1, 'pending');

  INSERT INTO public.invoices (
    id, invoice_number, organization_id, building_id, resident_id, unit_id,
    category, description, amount_minor, currency_code, due_date, issued_by_user_id
  )
  VALUES
    (v_inv_res1, 'D4-INV-1', v_org_a, v_bld_a1, v_res_a1_1,   v_unit_a1_1, 'rent',        'Monthly rent', 1500000, v_test_currency, CURRENT_DATE + 10, v_u_fin_a1),
    (v_inv_res2, 'D4-INV-2', v_org_a, v_bld_a1, v_res_a1_2,   v_unit_a1_2, 'rent',        'Monthly rent', 1600000, v_test_currency, CURRENT_DATE + 10, v_u_fin_a1),
    (v_inv_stu,  'D4-INV-3', v_org_a, v_bld_a2, v_res_stu_a2, v_unit_a2_1, 'hostel_fees', 'Hostel fees',   800000, v_test_currency, CURRENT_DATE + 10, v_u_owner_a);

  INSERT INTO public.payments (
    id, organization_id, building_id, invoice_id, resident_id, amount_minor, currency_code, payment_method, status
  )
  VALUES
    (v_pay_res1, v_org_a, v_bld_a1, v_inv_res1, v_res_a1_1, 500000, v_test_currency, 'upi', 'pending');

  INSERT INTO public.visitors (
    id, organization_id, building_id, unit_id, host_resident_id, visitor_name, purpose, pass_code, status, logged_by_user_id
  )
  VALUES
    (v_vis_res1, v_org_a, v_bld_a1, v_unit_a1_1, v_res_a1_1, 'Guest One', 'Family visit', 'D4-PASS-1', 'pre_approved', v_u_res_1);

  INSERT INTO public.subscription_plans (
    id, plan_code, plan_name, billing_cycle, price_minor, currency_code, max_buildings, max_residents, monthly_ai_request_limit
  )
  VALUES
    (v_plan_id, 'D4-PLAN-' || left(v_plan_id::text, 8), 'D4 Enterprise', 'monthly', 990000, v_test_currency, 10, 500, 10000);

  INSERT INTO public.subscriptions (id, organization_id, plan_id, status, current_period_start, current_period_end)
  VALUES
    (v_sub_a, v_org_a, v_plan_id, 'active', NOW() - INTERVAL '5 days', NOW() + INTERVAL '25 days');

  INSERT INTO public.subscription_invoices (id, organization_id, subscription_id, invoice_number, amount_minor, currency_code, due_date)
  VALUES
    (v_sub_inv_a, v_org_a, v_sub_a, 'D4-SUB-INV-' || left(v_sub_inv_a::text, 8), 990000, v_test_currency, CURRENT_DATE + 15);

  INSERT INTO public.subscription_payments (id, organization_id, subscription_invoice_id, amount_minor, currency_code, status)
  VALUES
    (v_sub_pay_a, v_org_a, v_sub_inv_a, 990000, v_test_currency, 'pending');

  INSERT INTO public.intelligence_contexts (id, organization_id, building_id, building_type, actor_user_id, actor_role)
  VALUES
    (v_ctx_a1, v_org_a, v_bld_a1, 'apartment', v_u_mgr_a1, 'building_manager');

  INSERT INTO public.adaptive_decisions (
    id, organization_id, building_id, context_id, related_complaint_id,
    title, recommended_action, rationale, urgency, confidence, requires_human_approval, status, inference_source
  )
  VALUES
    (v_dec_a1, v_org_a, v_bld_a1, v_ctx_a1, v_cmp_res1, 'Dispatch plumber', 'Assign certified plumber', 'Repeated leak', 'high', 0.900, TRUE, 'pending_approval', 'local_rule_engine');

  -- Insert valid, expired (created_at < expires_at < NOW() directly without extra UPDATE), and revocable invitations
  INSERT INTO public.organization_invitations (
    id, organization_id, building_id, invited_email, building_role, token_hash, status, invited_by_user_id, created_at, expires_at
  )
  VALUES
    (v_inv_id_valid,   v_org_a, v_bld_a1, 'd4.stua2.'  || v_u_stu_a2      || '@test.local', 'resident', public.hash_invitation_token(v_inv_token_valid),   'pending', v_u_owner_a, NOW(),                     NOW() + INTERVAL '2 days'),
    (v_inv_id_expired, v_org_a, v_bld_a1, 'd4.stua2.'  || v_u_stu_a2      || '@test.local', 'resident', public.hash_invitation_token(v_inv_token_expired), 'pending', v_u_owner_a, NOW() - INTERVAL '2 days', NOW() - INTERVAL '1 hour'),
    (v_inv_id_revoke,  v_org_a, v_bld_a1, 'd4.unconf.' || v_u_unconfirmed || '@test.local', 'resident', public.hash_invitation_token(v_inv_token_revoke),  'pending', v_u_owner_a, NOW(),                     NOW() + INTERVAL '2 days');

  -- ===========================================================================
  -- 2. ROLE: `anon` (UNAUTHENTICATED — SQLSTATE-BASED PRIVILEGE VERIFICATION)
  -- ===========================================================================
  v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE anon;
    PERFORM set_config('request.jwt.claim.sub', '', TRUE);
    PERFORM set_config('request.jwt.claim.role', 'anon', TRUE);
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', TRUE);
    PERFORM 1 FROM public.organizations LIMIT 1;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES (
    'Table Grants', 'anon', 'SELECT public.organizations denied for anon (SQLSTATE 42501)',
    CASE WHEN v_sqlstate = '42501' THEN 'PASS' ELSE 'FAIL' END,
    CASE WHEN v_sqlstate = '42501' THEN 'PRIVILEGE_DENIED [SQLSTATE=42501]: ' || v_err
         WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err
         ELSE 'UNEXPECTED_SUCCESS' END
  );

  v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE anon;
    PERFORM set_config('request.jwt.claim.sub', '', TRUE);
    PERFORM set_config('request.jwt.claim.role', 'anon', TRUE);
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', TRUE);
    PERFORM public.request_subscription_cancellation(v_org_a, v_sub_a);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES (
    'RPC Auth', 'anon', 'request_subscription_cancellation denied at PostgreSQL privilege layer for anon (SQLSTATE 42501)',
    CASE WHEN v_sqlstate = '42501' THEN 'PASS' ELSE 'FAIL' END,
    CASE WHEN v_sqlstate = '42501' THEN 'PRIVILEGE_DENIED [SQLSTATE=42501]: ' || v_err
         WHEN v_sqlstate = 'P0001' AND v_err ILIKE '%Authentication required%' THEN 'FUNCTION_AUTH_DENIED [SQLSTATE=P0001] (anon EXECUTE granted): ' || v_err
         WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err
         ELSE 'UNEXPECTED_SUCCESS' END
  );

  v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE anon;
    PERFORM set_config('request.jwt.claim.sub', '', TRUE);
    PERFORM set_config('request.jwt.claim.role', 'anon', TRUE);
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', TRUE);
    PERFORM public.verify_resolution_feedback(v_org_a, v_bld_a1, v_fb_unverified);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES (
    'RPC Auth', 'anon', 'verify_resolution_feedback denied at PostgreSQL privilege layer for anon (SQLSTATE 42501)',
    CASE WHEN v_sqlstate = '42501' THEN 'PASS' ELSE 'FAIL' END,
    CASE WHEN v_sqlstate = '42501' THEN 'PRIVILEGE_DENIED [SQLSTATE=42501]: ' || v_err
         WHEN v_sqlstate = 'P0001' AND v_err ILIKE '%Authentication required%' THEN 'FUNCTION_AUTH_DENIED [SQLSTATE=P0001] (anon EXECUTE granted): ' || v_err
         WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err
         ELSE 'UNEXPECTED_SUCCESS' END
  );

  v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE anon;
    PERFORM set_config('request.jwt.claim.sub', '', TRUE);
    PERFORM set_config('request.jwt.claim.role', 'anon', TRUE);
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', TRUE);
    PERFORM public.accept_organization_invitation(v_inv_token_valid);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES (
    'RPC Auth', 'anon', 'accept_organization_invitation denied at PostgreSQL privilege layer for anon (SQLSTATE 42501)',
    CASE WHEN v_sqlstate = '42501' THEN 'PASS' ELSE 'FAIL' END,
    CASE WHEN v_sqlstate = '42501' THEN 'PRIVILEGE_DENIED [SQLSTATE=42501]: ' || v_err
         WHEN v_sqlstate = 'P0001' AND v_err ILIKE '%Authentication required%' THEN 'FUNCTION_AUTH_DENIED [SQLSTATE=P0001] (anon EXECUTE granted): ' || v_err
         WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err
         ELSE 'UNEXPECTED_SUCCESS' END
  );

  -- ===========================================================================
  -- 3. ROLE 1: `platform_super_admin`
  -- ===========================================================================
  v_cnt := 0; v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_super::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_super::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    SELECT count(*) INTO v_cnt FROM public.organizations WHERE id IN (v_org_a, v_org_b);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Platform Admin', 'platform_super_admin', 'Can SELECT across Org A and Org B',
          CASE WHEN v_sqlstate IS NULL AND v_cnt = 2 THEN 'PASS' ELSE 'FAIL' END,
          CASE WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err ELSE 'visible_orgs=' || v_cnt END);

  -- Verify JWT cleanup leaves auth.uid() NULL before privileged operations
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('JWT Cleanup', current_user, 'auth.uid() is NULL immediately after RESET ROLE and JWT GUC cleanup',
          CASE WHEN auth.uid() IS NULL THEN 'PASS' ELSE 'FAIL' END, 'auth.uid()=' || COALESCE(auth.uid()::text, 'NULL'));

  -- BEFORE UPDATE trigger trg_profiles_protect_platform_admin raises P0001
  v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_super::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_super::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    UPDATE public.profiles SET email = 'spoof@test.local' WHERE id = v_u_super;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Profile Guard', 'platform_super_admin', 'profiles.email modification blocked by trigger under JWT session (SQLSTATE P0001)',
          CASE WHEN v_sqlstate = 'P0001' AND v_err ILIKE '%Email modification prohibited%' THEN 'PASS' ELSE 'FAIL' END,
          COALESCE('[SQLSTATE=' || v_sqlstate || '] ' || v_err, 'UNEXPECTED_SUCCESS'));

  -- ===========================================================================
  -- 4. ROLE 2: `organization_owner` (Org A vs Org B Isolation + SaaS + Invites)
  -- ===========================================================================
  v_cnt := -1; v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_owner_b::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_owner_b::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    SELECT count(*) INTO v_cnt FROM public.invoices WHERE organization_id = v_org_a;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Org Isolation', 'organization_owner (Org B)', 'Sees 0 invoices belonging to Org A',
          CASE WHEN v_sqlstate IS NULL AND v_cnt = 0 THEN 'PASS' ELSE 'FAIL' END,
          CASE WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err ELSE 'visible_org_a_invoices=' || v_cnt END);

  -- BEFORE UPDATE trigger trg_profiles_protect_platform_admin fires before RLS WITH CHECK -> P0001
  v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_owner_a::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_owner_a::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    UPDATE public.profiles SET is_platform_super_admin = TRUE WHERE id = v_u_owner_a;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Privilege Escalation', 'organization_owner', 'Cannot escalate own is_platform_super_admin flag (SQLSTATE P0001)',
          CASE WHEN v_sqlstate = 'P0001' AND v_err ILIKE '%Privilege escalation prohibited%' THEN 'PASS' ELSE 'FAIL' END,
          COALESCE('[SQLSTATE=' || v_sqlstate || '] ' || v_err, 'UNEXPECTED_SUCCESS'));

  v_rows := -1; v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_owner_a::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_owner_a::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    UPDATE public.subscriptions SET status = 'cancelled' WHERE id = v_sub_a;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('SaaS Protection', 'organization_owner', 'Direct UPDATE on subscriptions affects 0 rows (blocked by RLS USING)',
          CASE WHEN v_sqlstate IS NULL AND v_rows = 0 THEN 'PASS' ELSE 'FAIL' END,
          CASE WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err ELSE 'updated_rows=' || v_rows END);

  -- Table-level REVOKE UPDATE on subscription_payments -> SQLSTATE 42501
  v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_owner_a::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_owner_a::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    UPDATE public.subscription_payments SET status = 'paid' WHERE id = v_sub_pay_a;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Append-Only', 'organization_owner', 'UPDATE on subscription_payments denied at table-grant layer (SQLSTATE 42501)',
          CASE WHEN v_sqlstate = '42501' THEN 'PASS' ELSE 'FAIL' END,
          COALESCE('[SQLSTATE=' || v_sqlstate || '] ' || v_err, 'UNEXPECTED_SUCCESS'));

  v_bool := FALSE; v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_owner_a::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_owner_a::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    v_bool := public.request_subscription_cancellation(v_org_a, v_sub_a);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('RPC Auth', 'organization_owner', 'request_subscription_cancellation succeeds for own org active subscription',
          CASE WHEN v_sqlstate IS NULL AND v_bool IS TRUE THEN 'PASS' ELSE 'FAIL' END,
          CASE WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err ELSE 'result=' || COALESCE(v_bool::text, 'NULL') END);

  v_rows := 0; v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_owner_a::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_owner_a::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    UPDATE public.organization_invitations SET status = 'revoked' WHERE id = v_inv_id_revoke;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Invitations', 'organization_owner', 'Can revoke pending invitation (pending -> revoked)',
          CASE WHEN v_sqlstate IS NULL AND v_rows = 1 THEN 'PASS' ELSE 'FAIL' END,
          CASE WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err ELSE 'updated_rows=' || v_rows END);

  -- ===========================================================================
  -- 5. ROLE 3: `building_manager` (Building A1 vs A2 + Decisions Attribution)
  -- ===========================================================================
  v_cnt := -1; v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_mgr_a1::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_mgr_a1::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    SELECT count(*) INTO v_cnt FROM public.residents WHERE building_id = v_bld_a2;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Building Isolation', 'building_manager (A1)', 'Sees 0 residents in Building A2',
          CASE WHEN v_sqlstate IS NULL AND v_cnt = 0 THEN 'PASS' ELSE 'FAIL' END,
          CASE WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err ELSE 'visible_a2_residents=' || v_cnt END);

  -- BEFORE UPDATE trigger trg_adaptive_decisions_protect_review_integrity raises P0001
  v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_mgr_a1::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_mgr_a1::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    UPDATE public.adaptive_decisions SET requires_human_approval = FALSE WHERE id = v_dec_a1;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('AI Governance', 'building_manager', 'Cannot disable requires_human_approval on adaptive_decisions (SQLSTATE P0001)',
          CASE WHEN v_sqlstate = 'P0001' AND v_err ILIKE '%Governance violation%' THEN 'PASS' ELSE 'FAIL' END,
          COALESCE('[SQLSTATE=' || v_sqlstate || '] ' || v_err, 'UNEXPECTED_SUCCESS'));

  -- BEFORE UPDATE trigger trg_adaptive_decisions_protect_review_integrity raises P0001
  v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_mgr_a1::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_mgr_a1::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    UPDATE public.adaptive_decisions SET status = 'approved', reviewed_by_user_id = v_u_owner_a, reviewed_at = NOW() WHERE id = v_dec_a1;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('AI Governance', 'building_manager', 'Cannot spoof reviewed_by_user_id to another user (SQLSTATE P0001)',
          CASE WHEN v_sqlstate = 'P0001' AND v_err ILIKE '%Attribution violation%' THEN 'PASS' ELSE 'FAIL' END,
          COALESCE('[SQLSTATE=' || v_sqlstate || '] ' || v_err, 'UNEXPECTED_SUCCESS'));

  v_rows := 0; v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_mgr_a1::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_mgr_a1::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    UPDATE public.adaptive_decisions SET status = 'approved', reviewed_by_user_id = v_u_mgr_a1, reviewed_by_role = 'building_manager', reviewed_at = NOW() WHERE id = v_dec_a1;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('AI Governance', 'building_manager', 'Can legitimately approve adaptive_decision with own reviewed_by_user_id',
          CASE WHEN v_sqlstate IS NULL AND v_rows = 1 THEN 'PASS' ELSE 'FAIL' END,
          CASE WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err ELSE 'updated_rows=' || v_rows END);

  -- ===========================================================================
  -- 6. ROLE 4: `finance_manager` (A1 Finance + Strict SaaS Separation)
  -- ===========================================================================
  v_cnt := -1; v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_fin_a1::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_fin_a1::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    SELECT count(*) INTO v_cnt FROM public.invoices WHERE building_id = v_bld_a1;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Financial Scope', 'finance_manager (A1)', 'Sees Building A1 resident invoices (2)',
          CASE WHEN v_sqlstate IS NULL AND v_cnt = 2 THEN 'PASS' ELSE 'FAIL' END,
          CASE WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err ELSE 'visible_a1_invoices=' || v_cnt END);

  v_cnt := -1; v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_fin_a1::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_fin_a1::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    SELECT count(*) INTO v_cnt FROM public.subscriptions WHERE organization_id = v_org_a;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('SaaS Separation', 'finance_manager (A1)', 'Sees 0 SaaS subscription records',
          CASE WHEN v_sqlstate IS NULL AND v_cnt = 0 THEN 'PASS' ELSE 'FAIL' END,
          CASE WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err ELSE 'visible_subscriptions=' || v_cnt END);

  -- RPC authorization guard raises P0001
  v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_fin_a1::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_fin_a1::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    PERFORM public.request_subscription_cancellation(v_org_a, v_sub_a);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('RPC Auth', 'finance_manager (A1)', 'Blocked from calling request_subscription_cancellation (SQLSTATE P0001)',
          CASE WHEN v_sqlstate = 'P0001' AND v_err ILIKE '%Only organization owners%' THEN 'PASS' ELSE 'FAIL' END,
          COALESCE('[SQLSTATE=' || v_sqlstate || '] ' || v_err, 'UNEXPECTED_SUCCESS'));

  -- ===========================================================================
  -- 7. ROLE 5: `security_guard` (Visitors + Security Complaints Only)
  -- ===========================================================================
  v_cnt := -1; v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_sec_a1::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_sec_a1::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    SELECT count(*) INTO v_cnt FROM public.complaints WHERE building_id = v_bld_a1;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Security Scope', 'security_guard (A1)', 'Sees ONLY security-category complaints in A1 (1 of 3)',
          CASE WHEN v_sqlstate IS NULL AND v_cnt = 1 THEN 'PASS' ELSE 'FAIL' END,
          CASE WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err ELSE 'visible_complaints=' || v_cnt END);

  v_cnt := -1; v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_sec_a1::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_sec_a1::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    SELECT count(*) INTO v_cnt FROM public.invoices WHERE building_id = v_bld_a1;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Financial Privacy', 'security_guard (A1)', 'Sees 0 invoices in Building A1',
          CASE WHEN v_sqlstate IS NULL AND v_cnt = 0 THEN 'PASS' ELSE 'FAIL' END,
          CASE WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err ELSE 'visible_invoices=' || v_cnt END);

  -- ===========================================================================
  -- 8. ROLE 6: `maintenance_staff` (Assigned vs Unassigned + Scope Guard + Inactive)
  -- ===========================================================================
  v_rows := 0; v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_maint_a1::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_maint_a1::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    UPDATE public.maintenance_work_orders SET status = 'in_progress' WHERE id = v_wo_assigned;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Maintenance', 'maintenance_staff (active)', 'Can UPDATE assigned work order status',
          CASE WHEN v_sqlstate IS NULL AND v_rows = 1 THEN 'PASS' ELSE 'FAIL' END,
          CASE WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err ELSE 'updated_rows=' || v_rows END);

  v_rows := -1; v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_maint_a1::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_maint_a1::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    UPDATE public.maintenance_work_orders SET status = 'in_progress' WHERE id = v_wo_unassigned;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Maintenance', 'maintenance_staff (active)', 'Cannot UPDATE unassigned work order (0 rows affected)',
          CASE WHEN v_sqlstate IS NULL AND v_rows = 0 THEN 'PASS' ELSE 'FAIL' END,
          CASE WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err ELSE 'updated_rows=' || v_rows END);

  -- BEFORE UPDATE trigger trg_maintenance_assignments_protect_scope raises P0001
  v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_maint_a1::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_maint_a1::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    UPDATE public.maintenance_assignments SET work_order_id = v_wo_unassigned WHERE id = v_ma_active;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Maintenance Guard', 'maintenance_staff (active)', 'Cannot mutate work_order_id on maintenance_assignments (SQLSTATE P0001)',
          CASE WHEN v_sqlstate = 'P0001' AND v_err ILIKE '%Scope violation%' THEN 'PASS' ELSE 'FAIL' END,
          COALESCE('[SQLSTATE=' || v_sqlstate || '] ' || v_err, 'UNEXPECTED_SUCCESS'));

  v_rows := -1; v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_maint_inactive::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_maint_inactive::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    UPDATE public.maintenance_assignments SET assignment_status = 'accepted' WHERE id = v_ma_inactive;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Maintenance Guard', 'maintenance_staff (inactive)', 'Deactivated maintenance staff cannot UPDATE own assignment (0 rows)',
          CASE WHEN v_sqlstate IS NULL AND v_rows = 0 THEN 'PASS' ELSE 'FAIL' END,
          CASE WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err ELSE 'updated_rows=' || v_rows END);

  -- ===========================================================================
  -- 9. ROLE 7: `resident` (Privacy + Complaint Reopen + Visitors + Payments + Feedback)
  -- ===========================================================================
  v_cnt := -1; v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_res_1::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_res_1::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    SELECT count(*) INTO v_cnt FROM public.invoices WHERE id = v_inv_res2;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Financial Privacy', 'resident (Res 1)', 'Sees 0 invoices belonging to peer Resident 2',
          CASE WHEN v_sqlstate IS NULL AND v_cnt = 0 THEN 'PASS' ELSE 'FAIL' END,
          CASE WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err ELSE 'visible_res2_invoices=' || v_cnt END);

  -- RLS WITH CHECK violation on complaints_update -> SQLSTATE 42501
  v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_res_1::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_res_1::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    UPDATE public.complaints SET status = 'reopened', resident_id = v_res_a1_2 WHERE id = v_cmp_res1;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Complaint Ownership', 'resident (Res 1)', 'Cannot attach peer resident_id during complaint update (SQLSTATE 42501)',
          CASE WHEN v_sqlstate = '42501' THEN 'PASS' ELSE 'FAIL' END,
          COALESCE('[SQLSTATE=' || v_sqlstate || '] ' || v_err, 'UNEXPECTED_SUCCESS'));

  v_rows := 0; v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_res_1::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_res_1::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    UPDATE public.complaints SET status = 'reopened' WHERE id = v_cmp_res1;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Complaint Ownership', 'resident (Res 1)', 'Can legitimately reopen own resolved complaint',
          CASE WHEN v_sqlstate IS NULL AND v_rows = 1 THEN 'PASS' ELSE 'FAIL' END,
          CASE WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err ELSE 'updated_rows=' || v_rows END);

  -- RLS WITH CHECK violation on visitors_insert -> SQLSTATE 42501
  v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_res_1::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_res_1::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    INSERT INTO public.visitors (organization_id, building_id, unit_id, host_resident_id, visitor_name, purpose, pass_code, status, checked_in_at, logged_by_user_id)
    VALUES (v_org_a, v_bld_a1, v_unit_a1_1, v_res_a1_1, 'Spoof Guest', 'Test', 'D4-PASS-SPOOF', 'checked_in', NOW(), v_u_res_1);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Visitor Security', 'resident (Res 1)', 'Cannot insert visitor with status = checked_in (SQLSTATE 42501)',
          CASE WHEN v_sqlstate = '42501' THEN 'PASS' ELSE 'FAIL' END,
          COALESCE('[SQLSTATE=' || v_sqlstate || '] ' || v_err, 'UNEXPECTED_SUCCESS'));

  -- RLS WITH CHECK violation on payments_insert -> SQLSTATE 42501
  v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_res_1::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_res_1::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    INSERT INTO public.payments (organization_id, building_id, invoice_id, resident_id, amount_minor, currency_code, payment_method, status, confirmed_by_user_id)
    VALUES (v_org_a, v_bld_a1, v_inv_res1, v_res_a1_1, 10000, v_test_currency, 'upi', 'pending', v_u_fin_a1);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Payment Guard', 'resident (Res 1)', 'Cannot insert payment with non-null confirmed_by_user_id (SQLSTATE 42501)',
          CASE WHEN v_sqlstate = '42501' THEN 'PASS' ELSE 'FAIL' END,
          COALESCE('[SQLSTATE=' || v_sqlstate || '] ' || v_err, 'UNEXPECTED_SUCCESS'));

  -- RLS WITH CHECK violation on resolution_feedback_insert (DEFAULT TRUE) -> SQLSTATE 42501
  v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_res_1::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_res_1::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    INSERT INTO public.resolution_feedback (
      organization_id, building_id, complaint_id, building_type,
      predicted_category, verified_category, predicted_urgency, verified_urgency,
      was_recommendation_helpful, verified_resolution_action, verified_by_user_id, verified_by_role
    )
    VALUES (
      v_org_a, v_bld_a1, v_cmp_res1, 'apartment',
      'plumbing', 'plumbing', 'high', 'high',
      TRUE, 'Pipe fixed', v_u_res_1, 'resident'
    );
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Feedback Integrity', 'resident (Res 1)', 'Omitting is_verified (DEFAULT TRUE) is rejected for resident (SQLSTATE 42501)',
          CASE WHEN v_sqlstate = '42501' THEN 'PASS' ELSE 'FAIL' END,
          COALESCE('[SQLSTATE=' || v_sqlstate || '] ' || v_err, 'UNEXPECTED_SUCCESS'));

  v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_res_1::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_res_1::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    INSERT INTO public.resolution_feedback (
      id, organization_id, building_id, complaint_id, building_type,
      predicted_category, verified_category, predicted_urgency, verified_urgency,
      was_recommendation_helpful, verified_resolution_action, verified_by_user_id, verified_by_role, is_verified
    )
    VALUES (
      v_fb_unverified, v_org_a, v_bld_a1, v_cmp_res1, 'apartment',
      'plumbing', 'plumbing', 'high', 'high',
      TRUE, 'Pipe fixed', v_u_res_1, 'resident', FALSE
    );
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Feedback Integrity', 'resident (Res 1)', 'Can insert unverified feedback (is_verified = FALSE) on own complaint',
          CASE WHEN v_sqlstate IS NULL THEN 'PASS' ELSE 'FAIL' END,
          COALESCE('UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err, 'INSERTED'));

  -- RPC authorization guard raises P0001
  v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_res_1::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_res_1::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    PERFORM public.verify_resolution_feedback(v_org_a, v_bld_a1, v_fb_unverified);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('RPC Auth', 'resident (Res 1)', 'Blocked from calling verify_resolution_feedback (SQLSTATE P0001)',
          CASE WHEN v_sqlstate = 'P0001' AND v_err ILIKE '%Only organization owners, building managers, or maintenance staff%' THEN 'PASS' ELSE 'FAIL' END,
          COALESCE('[SQLSTATE=' || v_sqlstate || '] ' || v_err, 'UNEXPECTED_SUCCESS'));

  v_bool := FALSE; v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_mgr_a1::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_mgr_a1::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    v_bool := public.verify_resolution_feedback(v_org_a, v_bld_a1, v_fb_unverified);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('RPC Auth', 'building_manager', 'verify_resolution_feedback promotes unverified feedback to is_verified = TRUE',
          CASE WHEN v_sqlstate IS NULL AND v_bool IS TRUE THEN 'PASS' ELSE 'FAIL' END,
          CASE WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err ELSE 'result=' || COALESCE(v_bool::text, 'NULL') END);

  v_cnt := 0; v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_res_1::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_res_1::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    SELECT count(*) INTO v_cnt FROM public.resolution_feedback WHERE id = v_fb_unverified AND is_verified = TRUE;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Feedback Integrity', 'resident (Res 1)', 'Original submitter can still SELECT own feedback after manager verification',
          CASE WHEN v_sqlstate IS NULL AND v_cnt = 1 THEN 'PASS' ELSE 'FAIL' END,
          CASE WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err ELSE 'visible_verified_rows=' || v_cnt END);

  -- ===========================================================================
  -- 10. ROLE 8: `student` (Independent from Resident + Invitation Acceptance)
  -- ===========================================================================
  v_cnt := -1; v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_stu_a2::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_stu_a2::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    SELECT count(*) INTO v_cnt FROM public.invoices WHERE building_id = v_bld_a1;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Student Isolation', 'student (A2)', 'Sees 0 Building A1 resident invoices',
          CASE WHEN v_sqlstate IS NULL AND v_cnt = 0 THEN 'PASS' ELSE 'FAIL' END,
          CASE WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err ELSE 'visible_a1_invoices=' || v_cnt END);

  -- RPC confirmed-email guard raises P0001
  v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_unconfirmed::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_unconfirmed::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    PERFORM public.accept_organization_invitation(v_inv_token_valid);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Invitations', 'unconfirmed user', 'Unconfirmed email account rejected by accept_organization_invitation (SQLSTATE P0001)',
          CASE WHEN v_sqlstate = 'P0001' AND v_err ILIKE '%confirmed account email%' THEN 'PASS' ELSE 'FAIL' END,
          COALESCE('[SQLSTATE=' || v_sqlstate || '] ' || v_err, 'UNEXPECTED_SUCCESS'));

  v_uuid := NULL; v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_stu_a2::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_stu_a2::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    v_uuid := public.accept_organization_invitation(v_inv_token_valid);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Invitations', 'student (A2)', 'Confirmed matching email accepts valid invitation and returns org_id',
          CASE WHEN v_sqlstate IS NULL AND v_uuid = v_org_a THEN 'PASS' ELSE 'FAIL' END,
          CASE WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err ELSE 'returned_org=' || COALESCE(v_uuid::text, 'NULL') END);

  -- RPC single-use guard raises P0001
  v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_stu_a2::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_stu_a2::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    PERFORM public.accept_organization_invitation(v_inv_token_valid);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Invitations', 'student (A2)', 'Single-use enforcement rejects second acceptance of same token (SQLSTATE P0001)',
          CASE WHEN v_sqlstate = 'P0001' AND v_err ILIKE '%no longer pending%' THEN 'PASS' ELSE 'FAIL' END,
          COALESCE('[SQLSTATE=' || v_sqlstate || '] ' || v_err, 'UNEXPECTED_SUCCESS'));

  -- RPC expiry guard raises P0001
  v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_stu_a2::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_stu_a2::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    PERFORM public.accept_organization_invitation(v_inv_token_expired);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Invitations', 'student (A2)', 'Expired invitation token is rejected (SQLSTATE P0001)',
          CASE WHEN v_sqlstate = 'P0001' AND v_err ILIKE '%expired%' THEN 'PASS' ELSE 'FAIL' END,
          COALESCE('[SQLSTATE=' || v_sqlstate || '] ' || v_err, 'UNEXPECTED_SUCCESS'));

  v_rows := -1; v_sqlstate := NULL; v_err := NULL;
  BEGIN
    SET LOCAL ROLE authenticated;
    PERFORM set_config('request.jwt.claim.sub', v_u_owner_a::text, TRUE);
    PERFORM set_config('request.jwt.claim.role', 'authenticated', TRUE);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_u_owner_a::text, 'role', 'authenticated', 'aud', 'authenticated')::text, TRUE);
    DELETE FROM public.organization_invitations WHERE id = v_inv_id_valid;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', TRUE);
  PERFORM set_config('request.jwt.claim.role', '', TRUE);
  PERFORM set_config('request.jwt.claims', '', TRUE);
  INSERT INTO _d4_results (category, role_tested, assertion, status, detail)
  VALUES ('Invitations', 'organization_owner', 'Cannot DELETE accepted invitation (0 rows affected; audit preserved)',
          CASE WHEN v_sqlstate IS NULL AND v_rows = 0 THEN 'PASS' ELSE 'FAIL' END,
          CASE WHEN v_sqlstate IS NOT NULL THEN 'UNEXPECTED_ERROR [SQLSTATE=' || v_sqlstate || ']: ' || v_err ELSE 'deleted_rows=' || v_rows END);

  SELECT count(*) FILTER (WHERE status = 'PASS'), count(*) FILTER (WHERE status = 'FAIL')
  INTO v_pass_cnt, v_fail_cnt
  FROM _d4_results;

  RAISE NOTICE 'D4 JWT-Context RLS Verification Complete — PASS: %, FAIL: % (Transaction will now ROLLBACK; 0 rows persisted)', v_pass_cnt, v_fail_cnt;
END;
$$;

SELECT test_id, category, role_tested, assertion, status, detail
FROM _d4_results
ORDER BY test_id;

ROLLBACK;
