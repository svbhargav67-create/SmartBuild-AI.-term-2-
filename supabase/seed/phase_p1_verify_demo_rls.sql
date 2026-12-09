-- ============================================================================
-- SmartBuild AI — Phase P1: Read-Only Demo RLS Verification Script
-- File: supabase/seed/phase_p1_verify_demo_rls.sql
--
-- PURPOSE:
--   Verifies all 8 seeded demo roles + cross-organization isolation against
--   live PostgreSQL RLS policies using JWT-context simulation inside a
--   strictly read-only, rollback-safe transaction (BEGIN; ... ROLLBACK;).
--
-- STRICT SAFETY GUARANTEES:
--   - Zero COMMIT, INSERT, UPDATE, DELETE, GRANT, REVOKE, or DDL.
--   - Ends with ROLLBACK so zero session or database state is altered.
-- ============================================================================

BEGIN;

CREATE TEMP TABLE _p1_rls_results (
  check_id TEXT PRIMARY KEY,
  role_tested TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PASS', 'FAIL')),
  detail TEXT NOT NULL
) ON COMMIT DROP;

DO $$
DECLARE
  v_org_primary   CONSTANT UUID := 'd0000000-0000-4000-8000-000000000001';
  v_org_isolated  CONSTANT UUID := 'd0000000-0000-4000-8000-000000000002';
  v_bld_apt       CONSTANT UUID := 'd0000000-0000-4000-8000-000000000011';
  v_bld_hostel    CONSTANT UUID := 'd0000000-0000-4000-8000-000000000012';

  u_superadmin UUID;
  u_owner      UUID;
  u_manager    UUID;
  u_finance    UUID;
  u_guard      UUID;
  u_maint      UUID;
  u_resident   UUID;
  u_student    UUID;
  u_otherorg   UUID;
  v_is_psa     BOOLEAN;
  v_cnt        INTEGER;
  v_cnt2       INTEGER;
BEGIN
  SELECT id, is_platform_super_admin INTO u_superadmin, v_is_psa
  FROM public.profiles WHERE lower(email) = 'demo.superadmin@smartbuild.ai';
  SELECT id INTO u_owner    FROM public.profiles WHERE lower(email) = 'demo.owner@smartbuild.ai';
  SELECT id INTO u_manager  FROM public.profiles WHERE lower(email) = 'demo.manager@smartbuild.ai';
  SELECT id INTO u_finance  FROM public.profiles WHERE lower(email) = 'demo.finance@smartbuild.ai';
  SELECT id INTO u_guard    FROM public.profiles WHERE lower(email) = 'demo.guard@smartbuild.ai';
  SELECT id INTO u_maint    FROM public.profiles WHERE lower(email) = 'demo.maintenance@smartbuild.ai';
  SELECT id INTO u_resident FROM public.profiles WHERE lower(email) = 'demo.resident@smartbuild.ai';
  SELECT id INTO u_student  FROM public.profiles WHERE lower(email) = 'demo.student@smartbuild.ai';
  SELECT id INTO u_otherorg FROM public.profiles WHERE lower(email) = 'demo.otherorg@smartbuild.ai';

  -- 1. Organization Owner: sees primary org & subscription, sees 0 rows in isolated org
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u_owner::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_cnt  FROM public.subscriptions WHERE organization_id = v_org_primary;
  SELECT count(*) INTO v_cnt2 FROM public.buildings     WHERE organization_id = v_org_isolated;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO _p1_rls_results VALUES (
    'P1-01', 'organization_owner',
    CASE WHEN v_cnt >= 1 AND v_cnt2 = 0 THEN 'PASS' ELSE 'FAIL' END,
    format('primary_subs=%s (exp>=1), isolated_org_buildings=%s (exp=0)', v_cnt, v_cnt2)
  );

  -- 2. Cross-Tenant Owner (Org B): sees 0 complaints & 0 subscriptions from Primary Org
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u_otherorg::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_cnt  FROM public.complaints    WHERE organization_id = v_org_primary;
  SELECT count(*) INTO v_cnt2 FROM public.subscriptions WHERE organization_id = v_org_primary;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO _p1_rls_results VALUES (
    'P1-02', 'cross_tenant_org_owner',
    CASE WHEN v_cnt = 0 AND v_cnt2 = 0 THEN 'PASS' ELSE 'FAIL' END,
    format('primary_complaints_visible=%s (exp=0), primary_subs_visible=%s (exp=0)', v_cnt, v_cnt2)
  );

  -- 3. Building Manager (Apartment only): sees Apartment complaints, 0 Hostel complaints, 0 SaaS subs
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u_manager::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_cnt  FROM public.complaints WHERE building_id = v_bld_apt;
  SELECT count(*) INTO v_cnt2 FROM public.complaints WHERE building_id = v_bld_hostel;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO _p1_rls_results VALUES (
    'P1-03', 'building_manager',
    CASE WHEN v_cnt >= 5 AND v_cnt2 = 0 THEN 'PASS' ELSE 'FAIL' END,
    format('apt_complaints=%s (exp>=5), hostel_complaints=%s (exp=0)', v_cnt, v_cnt2)
  );

  -- 4. Finance Manager: sees Apartment invoices, 0 Hostel invoices, 0 SaaS subscriptions
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u_finance::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_cnt  FROM public.invoices      WHERE building_id = v_bld_apt;
  SELECT count(*) INTO v_cnt2 FROM public.subscriptions WHERE organization_id = v_org_primary;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO _p1_rls_results VALUES (
    'P1-04', 'finance_manager',
    CASE WHEN v_cnt >= 2 AND v_cnt2 = 0 THEN 'PASS' ELSE 'FAIL' END,
    format('apt_invoices=%s (exp>=2), saas_subs=%s (exp=0)', v_cnt, v_cnt2)
  );

  -- 5. Security Guard: sees Apartment visitors, 0 invoices
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u_guard::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_cnt  FROM public.visitors WHERE building_id = v_bld_apt;
  SELECT count(*) INTO v_cnt2 FROM public.invoices WHERE organization_id = v_org_primary;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO _p1_rls_results VALUES (
    'P1-05', 'security_guard',
    CASE WHEN v_cnt >= 3 AND v_cnt2 = 0 THEN 'PASS' ELSE 'FAIL' END,
    format('apt_visitors=%s (exp>=3), invoices=%s (exp=0)', v_cnt, v_cnt2)
  );

  -- 6. Maintenance Staff: sees assigned work orders, 0 invoices
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u_maint::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_cnt  FROM public.maintenance_assignments WHERE assigned_to_user_id = u_maint;
  SELECT count(*) INTO v_cnt2 FROM public.invoices                WHERE organization_id = v_org_primary;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO _p1_rls_results VALUES (
    'P1-06', 'maintenance_staff',
    CASE WHEN v_cnt >= 2 AND v_cnt2 = 0 THEN 'PASS' ELSE 'FAIL' END,
    format('own_assignments=%s (exp>=2), invoices=%s (exp=0)', v_cnt, v_cnt2)
  );

  -- 7. Resident (Apartment): sees own invoices, 0 Student Hostel invoices, 0 SaaS subs
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u_resident::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_cnt  FROM public.invoices WHERE building_id = v_bld_apt;
  SELECT count(*) INTO v_cnt2 FROM public.invoices WHERE building_id = v_bld_hostel;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO _p1_rls_results VALUES (
    'P1-07', 'resident',
    CASE WHEN v_cnt >= 2 AND v_cnt2 = 0 THEN 'PASS' ELSE 'FAIL' END,
    format('own_apt_invoices=%s (exp>=2), hostel_invoices=%s (exp=0)', v_cnt, v_cnt2)
  );

  -- 8. Student (Hostel): sees own Hostel invoice, 0 Apartment invoices & 0 Apartment visitors
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u_student::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_cnt  FROM public.invoices WHERE building_id = v_bld_hostel;
  SELECT count(*) INTO v_cnt2 FROM public.invoices WHERE building_id = v_bld_apt;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO _p1_rls_results VALUES (
    'P1-08', 'student',
    CASE WHEN v_cnt >= 1 AND v_cnt2 = 0 THEN 'PASS' ELSE 'FAIL' END,
    format('own_hostel_invoices=%s (exp>=1), apt_invoices=%s (exp=0)', v_cnt, v_cnt2)
  );

  -- 9. Platform Super Admin (checks promoted status honestly)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u_superadmin::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_cnt  FROM public.organizations WHERE id IN (v_org_primary, v_org_isolated);
  SELECT count(*) INTO v_cnt2 FROM public.invoices      WHERE organization_id = v_org_primary;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  INSERT INTO _p1_rls_results VALUES (
    'P1-09', 'platform_super_admin',
    CASE WHEN (v_is_psa AND v_cnt = 2 AND v_cnt2 = 0) OR (NOT v_is_psa AND v_cnt = 0) THEN 'PASS' ELSE 'FAIL' END,
    format('promoted=%s, demo_orgs_visible=%s, resident_invoices_visible=%s (exp=0)', v_is_psa, v_cnt, v_cnt2)
  );
END $$;

SELECT check_id, role_tested, status, detail
FROM _p1_rls_results
ORDER BY check_id;

ROLLBACK;
