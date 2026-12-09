-- ============================================================================
-- SmartBuild AI — Phase P1: Non-Destructive Hackathon Demo Seed Script
-- File: supabase/seed/phase_p1_hackathon_demo_seed.sql
--
-- PURPOSE:
--   Idempotently seeds synthetic [DEMO] organizations, buildings (Apartment +
--   Student Hostel), units, residents, memberships for all 8 roles, complaints,
--   maintenance work orders & assignments, visitors, invoices, PENDING-ONLY
--   payments, resolution feedback, and SaaS subscription records.
--
-- STRICT SAFETY GUARANTEES:
--   1. Does NOT modify D1–D4 migrations, RLS policies, grants, or triggers.
--   2. Does NOT overwrite, update, or delete any existing user accounts or rows.
--   3. Uses fixed deterministic DEMO UUIDs (d0000000-0000-4000-8000-...) and
--      ON CONFLICT DO NOTHING so re-running is 100% idempotent.
--   4. Does NOT auto-promote any user to Platform Super Admin. Explicit manual
--      confirmation SQL is provided in a commented-out section at the bottom.
--   5. NEVER creates fake confirmed/paid payments (all payments use
--      status = 'pending', confirmed_by_user_id = NULL, confirmed_at = NULL).
--   6. All synthetic records are clearly marked with [DEMO] / DEMO- identifiers.
--
-- PREREQUISITE (Supabase Dashboard → Authentication → Users → Add User):
--   Create these 9 Auth users with "Auto Confirm User" checked:
--     1. demo.superadmin@smartbuild.ai   (Platform Super Admin — opt-in promotion below)
--     2. demo.owner@smartbuild.ai        (Organization Owner — Primary Demo Org)
--     3. demo.manager@smartbuild.ai      (Building Manager — Skyline Residency only)
--     4. demo.finance@smartbuild.ai      (Finance Manager — Skyline Residency)
--     5. demo.guard@smartbuild.ai        (Security Guard — Skyline Residency)
--     6. demo.maintenance@smartbuild.ai  (Maintenance Staff — Skyline Residency)
--     7. demo.resident@smartbuild.ai     (Resident — Unit A-101, Skyline Residency)
--     8. demo.student@smartbuild.ai      (Student — Room H-101, Campus Crest Hostel)
--     9. demo.otherorg@smartbuild.ai     (Org Owner — Isolated Secondary Demo Org)
-- ============================================================================

BEGIN;

DO $$
DECLARE
  -- Fixed Deterministic Demo UUIDs
  v_org_primary   CONSTANT UUID := 'd0000000-0000-4000-8000-000000000001';
  v_org_isolated  CONSTANT UUID := 'd0000000-0000-4000-8000-000000000002';

  v_bld_apt       CONSTANT UUID := 'd0000000-0000-4000-8000-000000000011';
  v_bld_hostel    CONSTANT UUID := 'd0000000-0000-4000-8000-000000000012';
  v_bld_isolated  CONSTANT UUID := 'd0000000-0000-4000-8000-000000000013';

  v_unit_a101     CONSTANT UUID := 'd0000000-0000-4000-8000-000000000021';
  v_unit_a102     CONSTANT UUID := 'd0000000-0000-4000-8000-000000000022';
  v_unit_a201     CONSTANT UUID := 'd0000000-0000-4000-8000-000000000023';
  v_unit_h101     CONSTANT UUID := 'd0000000-0000-4000-8000-000000000024';
  v_unit_h102     CONSTANT UUID := 'd0000000-0000-4000-8000-000000000025';
  v_unit_h201     CONSTANT UUID := 'd0000000-0000-4000-8000-000000000026';

  v_res_apt       CONSTANT UUID := 'd0000000-0000-4000-8000-000000000031';
  v_res_student   CONSTANT UUID := 'd0000000-0000-4000-8000-000000000032';

  v_cmp_1         CONSTANT UUID := 'd0000000-0000-4000-8000-000000000041';
  v_cmp_2         CONSTANT UUID := 'd0000000-0000-4000-8000-000000000042';
  v_cmp_3         CONSTANT UUID := 'd0000000-0000-4000-8000-000000000043';
  v_cmp_4         CONSTANT UUID := 'd0000000-0000-4000-8000-000000000044';
  v_cmp_5         CONSTANT UUID := 'd0000000-0000-4000-8000-000000000045';
  v_cmp_6         CONSTANT UUID := 'd0000000-0000-4000-8000-000000000046';

  v_wo_1          CONSTANT UUID := 'd0000000-0000-4000-8000-000000000051';
  v_wo_2          CONSTANT UUID := 'd0000000-0000-4000-8000-000000000052';
  v_asg_1         CONSTANT UUID := 'd0000000-0000-4000-8000-000000000061';
  v_asg_2         CONSTANT UUID := 'd0000000-0000-4000-8000-000000000062';

  v_vis_1         CONSTANT UUID := 'd0000000-0000-4000-8000-000000000071';
  v_vis_2         CONSTANT UUID := 'd0000000-0000-4000-8000-000000000072';
  v_vis_3         CONSTANT UUID := 'd0000000-0000-4000-8000-000000000073';

  v_inv_res_1     CONSTANT UUID := 'd0000000-0000-4000-8000-000000000081';
  v_inv_res_2     CONSTANT UUID := 'd0000000-0000-4000-8000-000000000082';
  v_inv_stu_1     CONSTANT UUID := 'd0000000-0000-4000-8000-000000000083';
  v_pay_res_1     CONSTANT UUID := 'd0000000-0000-4000-8000-000000000085';

  v_fb_1          CONSTANT UUID := 'd0000000-0000-4000-8000-000000000091';
  v_fb_2          CONSTANT UUID := 'd0000000-0000-4000-8000-000000000092';

  v_plan_demo     CONSTANT UUID := 'd0000000-0000-4000-8000-000000000101';
  v_sub_primary   CONSTANT UUID := 'd0000000-0000-4000-8000-000000000102';
  v_sub_inv_1     CONSTANT UUID := 'd0000000-0000-4000-8000-000000000103';
  v_sub_pay_1     CONSTANT UUID := 'd0000000-0000-4000-8000-000000000104';

  -- Resolved Auth/Profile UUIDs (never overwritten)
  u_superadmin UUID;
  u_owner      UUID;
  u_manager    UUID;
  u_finance    UUID;
  u_guard      UUID;
  u_maint      UUID;
  u_resident   UUID;
  u_student    UUID;
  u_otherorg   UUID;
  v_superadmin_promoted BOOLEAN;
BEGIN
  -- --------------------------------------------------------------------------
  -- 1. PREFLIGHT: Verify all 9 demo Auth users exist in public.profiles
  -- --------------------------------------------------------------------------
  SELECT id, is_platform_super_admin INTO u_superadmin, v_superadmin_promoted
  FROM public.profiles WHERE lower(email) = 'demo.superadmin@smartbuild.ai';
  SELECT id INTO u_owner      FROM public.profiles WHERE lower(email) = 'demo.owner@smartbuild.ai';
  SELECT id INTO u_manager    FROM public.profiles WHERE lower(email) = 'demo.manager@smartbuild.ai';
  SELECT id INTO u_finance    FROM public.profiles WHERE lower(email) = 'demo.finance@smartbuild.ai';
  SELECT id INTO u_guard      FROM public.profiles WHERE lower(email) = 'demo.guard@smartbuild.ai';
  SELECT id INTO u_maint      FROM public.profiles WHERE lower(email) = 'demo.maintenance@smartbuild.ai';
  SELECT id INTO u_resident   FROM public.profiles WHERE lower(email) = 'demo.resident@smartbuild.ai';
  SELECT id INTO u_student    FROM public.profiles WHERE lower(email) = 'demo.student@smartbuild.ai';
  SELECT id INTO u_otherorg   FROM public.profiles WHERE lower(email) = 'demo.otherorg@smartbuild.ai';

  IF u_superadmin IS NULL OR u_owner IS NULL OR u_manager IS NULL
     OR u_finance IS NULL OR u_guard IS NULL OR u_maint IS NULL
     OR u_resident IS NULL OR u_student IS NULL OR u_otherorg IS NULL THEN
    RAISE EXCEPTION
      'DEMO SEED ABORTED: One or more required demo accounts are missing from public.profiles. '
      'Create all 9 demo users in Supabase Auth (with Auto Confirm User enabled) first. '
      'Found -> superadmin:%, owner:%, manager:%, finance:%, guard:%, maintenance:%, resident:%, student:%, otherorg:%',
      u_superadmin IS NOT NULL, u_owner IS NOT NULL, u_manager IS NOT NULL,
      u_finance IS NOT NULL, u_guard IS NOT NULL, u_maint IS NOT NULL,
      u_resident IS NOT NULL, u_student IS NOT NULL, u_otherorg IS NOT NULL;
  END IF;

  IF NOT v_superadmin_promoted THEN
    RAISE NOTICE
      'NOTE: demo.superadmin@smartbuild.ai is NOT yet promoted to is_platform_super_admin = TRUE. '
      'This seed script intentionally does NOT modify user privileges automatically. '
      'Run the explicit confirmation snippet at the bottom of this file if you wish to promote it.';
  END IF;

  -- --------------------------------------------------------------------------
  -- 2. ORGANIZATIONS (Primary Demo Org + Isolated Secondary Demo Org)
  -- --------------------------------------------------------------------------
  INSERT INTO public.organizations (id, name, organization_type, currency_code, contact_email, contact_phone, address, is_active)
  VALUES
    (v_org_primary,  'SmartBuild Demo Estates [DEMO]',   'Multi-Property Management', 'INR', 'demo.owner@smartbuild.ai',    '+91-80-4000-0100', '100 Residency Road, Bengaluru [DEMO]', TRUE),
    (v_org_isolated, 'Horizon Isolated Demo Org [DEMO]', 'Residential Society',       'INR', 'demo.otherorg@smartbuild.ai', '+91-80-4000-0200', '200 Isolated Ave, Bengaluru [DEMO]',   TRUE)
  ON CONFLICT (id) DO NOTHING;

  -- --------------------------------------------------------------------------
  -- 3. BUILDINGS (Apartment + Student Hostel in Primary Org, 1 in Isolated Org)
  -- --------------------------------------------------------------------------
  INSERT INTO public.buildings (
    id, organization_id, name, building_type, floors_count, units_count,
    total_capacity, address, contact_email, contact_phone, currency_code, is_active
  )
  VALUES
    (v_bld_apt,      v_org_primary,  'Skyline Residency [DEMO]',    'apartment',         8, 32, 120, 'Block A, 100 Residency Road [DEMO]', 'skyline.demo@smartbuild.ai',  '+91-80-4000-0101', 'INR', TRUE),
    (v_bld_hostel,   v_org_primary,  'Campus Crest Hostel [DEMO]',  'student_residence', 5, 40, 160, 'Block B, University Link Rd [DEMO]', 'hostel.demo@smartbuild.ai',   '+91-80-4000-0102', 'INR', TRUE),
    (v_bld_isolated, v_org_isolated, 'Horizon Court [DEMO]',        'apartment',         4, 16,  64, '200 Isolated Ave [DEMO]',            'horizon.demo@smartbuild.ai',  '+91-80-4000-0201', 'INR', TRUE)
  ON CONFLICT (id) DO NOTHING;

  -- --------------------------------------------------------------------------
  -- 4. UNITS & HOSTEL ROOMS
  -- --------------------------------------------------------------------------
  INSERT INTO public.units (id, organization_id, building_id, unit_code, floor_number, capacity, is_occupied)
  VALUES
    (v_unit_a101, v_org_primary, v_bld_apt,    'A-101', 1, 4, TRUE),
    (v_unit_a102, v_org_primary, v_bld_apt,    'A-102', 1, 4, FALSE),
    (v_unit_a201, v_org_primary, v_bld_apt,    'A-201', 2, 4, FALSE),
    (v_unit_h101, v_org_primary, v_bld_hostel, 'H-101', 1, 2, TRUE),
    (v_unit_h102, v_org_primary, v_bld_hostel, 'H-102', 1, 2, FALSE),
    (v_unit_h201, v_org_primary, v_bld_hostel, 'H-201', 2, 2, FALSE)
  ON CONFLICT (id) DO NOTHING;

  -- --------------------------------------------------------------------------
  -- 5. ORGANIZATION & BUILDING MEMBERSHIPS (All Operational Roles)
  -- --------------------------------------------------------------------------
  INSERT INTO public.organization_memberships (organization_id, user_id, role, is_active)
  VALUES
    (v_org_primary,  u_owner,    'organization_owner', TRUE),
    (v_org_isolated, u_otherorg, 'organization_owner', TRUE)
  ON CONFLICT (organization_id, user_id, role) DO NOTHING;

  INSERT INTO public.building_memberships (organization_id, building_id, user_id, role, is_active)
  VALUES
    -- Skyline Residency (Apartment) staff + resident
    (v_org_primary, v_bld_apt,    u_manager,  'building_manager',  TRUE),
    (v_org_primary, v_bld_apt,    u_finance,  'finance_manager',   TRUE),
    (v_org_primary, v_bld_apt,    u_guard,    'security_guard',    TRUE),
    (v_org_primary, v_bld_apt,    u_maint,    'maintenance_staff', TRUE),
    (v_org_primary, v_bld_apt,    u_resident, 'resident',          TRUE),
    -- Campus Crest Hostel (Student Residence) student
    (v_org_primary, v_bld_hostel, u_student,  'student',           TRUE)
  ON CONFLICT (organization_id, building_id, user_id, role) DO NOTHING;

  -- --------------------------------------------------------------------------
  -- 6. RESIDENT & STUDENT OCCUPANCY RECORDS
  -- --------------------------------------------------------------------------
  INSERT INTO public.residents (id, organization_id, building_id, unit_id, user_id, resident_type, move_in_date, is_active)
  VALUES
    (v_res_apt,     v_org_primary, v_bld_apt,    v_unit_a101, u_resident, 'resident', DATE '2026-06-01', TRUE),
    (v_res_student, v_org_primary, v_bld_hostel, v_unit_h101, u_student,  'student',  DATE '2026-08-01', TRUE)
  ON CONFLICT (id) DO NOTHING;

  -- --------------------------------------------------------------------------
  -- 7. COMPLAINTS (5 in Skyline Residency for Predictive Intelligence + 1 Hostel)
  -- --------------------------------------------------------------------------
  INSERT INTO public.complaints (
    id, complaint_code, organization_id, building_id, unit_id, resident_id,
    submitted_by_user_id, input_modality, language, title, description, area,
    category, urgency, status, resident_confirmed, resolved_at, created_at
  )
  VALUES
    (v_cmp_1, 'DEMO-CMP-001', v_org_primary, v_bld_apt, v_unit_a101, v_res_apt, u_resident, 'text', 'en',
     '[DEMO] Kitchen sink pipe leaking', 'Continuous water leak under the kitchen sink cabinet in A-101.', 'Floor 1 / A-101',
     'plumbing', 'high', 'in_progress', TRUE, NULL, NOW() - INTERVAL '4 days'),
    (v_cmp_2, 'DEMO-CMP-002', v_org_primary, v_bld_apt, v_unit_a101, v_res_apt, u_resident, 'text', 'kn',
     '[DEMO] ನೀರು ಸೋರಿಕೆ ಪೈಪ್ ಸಮಸ್ಯೆ', '1ನೇ ಮಹಡಿಯ ಕಾರಿಡಾರ್ ಪೈಪ್‌ನಲ್ಲಿ ನೀರು ಸೋರಿಕೆ ಆಗುತ್ತಿದೆ.', 'Floor 1 Corridor',
     'plumbing', 'high', 'assigned', TRUE, NULL, NOW() - INTERVAL '3 days'),
    (v_cmp_3, 'DEMO-CMP-003', v_org_primary, v_bld_apt, v_unit_a101, v_res_apt, u_resident, 'text', 'hi',
     '[DEMO] बाथरूम पाइप लीकेज', 'बाथरूम के मुख्य पाइप से पानी टपक रहा है।', 'Floor 1 / A-101',
     'plumbing', 'medium', 'pending', TRUE, NULL, NOW() - INTERVAL '2 days'),
    (v_cmp_4, 'DEMO-CMP-004', v_org_primary, v_bld_apt, NULL, NULL, u_manager, 'text', 'en',
     '[DEMO] Passenger lift door sensor delay', 'Lift B door hesitates before closing on Floor 2.', 'Tower A Lift Lobby',
     'lift_elevator', 'high', 'resolved', TRUE, NOW() - INTERVAL '1 day', NOW() - INTERVAL '5 days'),
    (v_cmp_5, 'DEMO-CMP-005', v_org_primary, v_bld_apt, NULL, NULL, u_guard, 'text', 'en',
     '[DEMO] Main gate CCTV camera flicker', 'Gate 1 entry camera intermittently drops night feed.', 'Main Gate 1',
     'security', 'medium', 'pending', TRUE, NULL, NOW() - INTERVAL '1 day'),
    (v_cmp_6, 'DEMO-CMP-006', v_org_primary, v_bld_hostel, v_unit_h101, v_res_student, u_student, 'text', 'ta',
     '[DEMO] ஹாஸ்டல் வைஃபை இணைப்பு இல்லை', 'Floor 1 study room and H-101 Wi-Fi router disconnected since morning.', 'Hostel Floor 1 / H-101',
     'internet_wifi', 'high', 'pending', TRUE, NULL, NOW() - INTERVAL '12 hours')
  ON CONFLICT (id) DO NOTHING;

  -- --------------------------------------------------------------------------
  -- 8. MAINTENANCE WORK ORDERS & STAFF ASSIGNMENTS
  -- --------------------------------------------------------------------------
  INSERT INTO public.maintenance_work_orders (
    id, organization_id, building_id, complaint_id, title, description,
    category, priority, status, created_by_user_id
  )
  VALUES
    (v_wo_1, v_org_primary, v_bld_apt, v_cmp_1,
     '[DEMO] Replace kitchen trap valve in A-101', 'Inspect under-sink valve and replace worn pressure gasket.',
     'plumbing', 'high', 'in_progress', u_manager),
    (v_wo_2, v_org_primary, v_bld_apt, v_cmp_2,
     '[DEMO] Inspect Floor 1 corridor riser pipe', 'Check riser joints for recurring leak pattern.',
     'plumbing', 'high', 'assigned', u_manager)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.maintenance_assignments (
    id, organization_id, building_id, work_order_id, assigned_to_user_id,
    assigned_by_user_id, assignment_status, notes, responded_at
  )
  VALUES
    (v_asg_1, v_org_primary, v_bld_apt, v_wo_1, u_maint, u_manager, 'accepted',
     '[DEMO] Accepted work order; replacement valve sourced.', NOW() - INTERVAL '1 day'),
    (v_asg_2, v_org_primary, v_bld_apt, v_wo_2, u_maint, u_manager, 'pending',
     '[DEMO] Awaiting technician acceptance during demo walkthrough.', NULL)
  ON CONFLICT (id) DO NOTHING;

  -- --------------------------------------------------------------------------
  -- 9. VISITOR REGISTRATIONS (Pre-Approved + Gate Checked-In + Checked-Out)
  -- --------------------------------------------------------------------------
  INSERT INTO public.visitors (
    id, organization_id, building_id, unit_id, host_resident_id,
    visitor_name, visitor_phone, purpose, pass_code, status,
    checked_in_at, checked_out_at, logged_by_user_id
  )
  VALUES
    (v_vis_1, v_org_primary, v_bld_apt, v_unit_a101, v_res_apt,
     'Ananya Rao [DEMO]', '+91-90000-00001', '[DEMO] Family visit', 'DEMO-VIS-001', 'pre_approved',
     NULL, NULL, u_resident),
    (v_vis_2, v_org_primary, v_bld_apt, v_unit_a101, v_res_apt,
     'Karthik Plumbing Vendor [DEMO]', '+91-90000-00002', '[DEMO] Valve delivery', 'DEMO-VIS-002', 'checked_in',
     NOW() - INTERVAL '2 hours', NULL, u_guard),
    (v_vis_3, v_org_primary, v_bld_apt, v_unit_a101, v_res_apt,
     'Parcel Courier [DEMO]', '+91-90000-00003', '[DEMO] Package drop-off', 'DEMO-VIS-003', 'checked_out',
     NOW() - INTERVAL '1 day', NOW() - INTERVAL '23 hours', u_guard)
  ON CONFLICT (id) DO NOTHING;

  -- --------------------------------------------------------------------------
  -- 10. INVOICES & HONEST PENDING-ONLY PAYMENTS (ZERO FAKE PAID CONFIRMATIONS)
  -- --------------------------------------------------------------------------
  INSERT INTO public.invoices (
    id, invoice_number, organization_id, building_id, resident_id, unit_id,
    category, description, amount_minor, currency_code, due_date, status, issued_by_user_id
  )
  VALUES
    (v_inv_res_1, 'DEMO-INV-A101-01', v_org_primary, v_bld_apt, v_res_apt, v_unit_a101,
     'maintenance_charges', '[DEMO] Monthly Apartment Maintenance (Dec)', 450000, 'INR', CURRENT_DATE + 10, 'unpaid', u_finance),
    (v_inv_res_2, 'DEMO-INV-A101-02', v_org_primary, v_bld_apt, v_res_apt, v_unit_a101,
     'water', '[DEMO] Water Utility Share (Nov)', 85000, 'INR', CURRENT_DATE - 5, 'overdue', u_finance),
    (v_inv_stu_1, 'DEMO-INV-H101-01', v_org_primary, v_bld_hostel, v_res_student, v_unit_h101,
     'hostel_fees', '[DEMO] Semester Hostel Fee Installment', 1800000, 'INR', CURRENT_DATE + 15, 'unpaid', u_owner)
  ON CONFLICT (id) DO NOTHING;

  -- Pending payment ONLY (confirmed_by_user_id = NULL, confirmed_at = NULL)
  INSERT INTO public.payments (
    id, organization_id, building_id, invoice_id, resident_id,
    amount_minor, refunded_amount_minor, currency_code, payment_method,
    provider_reference, status, confirmed_by_user_id, confirmed_at
  )
  VALUES
    (v_pay_res_1, v_org_primary, v_bld_apt, v_inv_res_2, v_res_apt,
     85000, 0, 'INR', 'upi', 'DEMO-PENDING-UPI-001', 'pending', NULL, NULL)
  ON CONFLICT (id) DO NOTHING;

  -- --------------------------------------------------------------------------
  -- 11. RESOLUTION FEEDBACK (1 Unverified Resident + 1 Manager-Verified)
  -- --------------------------------------------------------------------------
  INSERT INTO public.resolution_feedback (
    id, organization_id, building_id, complaint_id, building_type,
    predicted_category, verified_category, predicted_urgency, verified_urgency,
    was_recommendation_helpful, verified_resolution_action, resolution_notes,
    verified_by_user_id, verified_by_role, is_verified
  )
  VALUES
    (v_fb_1, v_org_primary, v_bld_apt, v_cmp_4, 'apartment',
     'lift_elevator', 'lift_elevator', 'high', 'high',
     TRUE, '[DEMO] Recalibrated optical door sensor on Lift B', '[DEMO] Verified by Building Manager.',
     u_manager, 'building_manager', TRUE),
    (v_fb_2, v_org_primary, v_bld_apt, v_cmp_1, 'apartment',
     'plumbing', 'plumbing', 'high', 'high',
     TRUE, '[DEMO] Resident confirmed temporary shutoff stopped leak', '[DEMO] Unverified resident feedback ready for verify_resolution_feedback RPC.',
     u_resident, 'resident', FALSE)
  ON CONFLICT (id) DO NOTHING;

  -- --------------------------------------------------------------------------
  -- 12. SAAS PLAN, ORGANIZATION SUBSCRIPTION & PENDING SAAS BILLING
  -- --------------------------------------------------------------------------
  INSERT INTO public.subscription_plans (
    id, plan_code, plan_name, billing_cycle, price_minor, currency_code,
    max_buildings, max_residents, monthly_ai_request_limit, features, is_active
  )
  VALUES
    (v_plan_demo, 'demo_growth_monthly', 'Growth Portfolio [DEMO]', 'monthly', 999900, 'INR',
     5, 500, 2000,
     '{"description":"[DEMO] Configurable multi-building SaaS plan","maxUsers":25,"entitlements":["Multi-building isolation","5 Intelligence Engines","Visitor & Finance modules"]}'::jsonb,
     TRUE)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.subscriptions (
    id, organization_id, plan_id, status, current_period_start, current_period_end, cancel_at_period_end
  )
  VALUES
    (v_sub_primary, v_org_primary, v_plan_demo, 'active', NOW() - INTERVAL '5 days', NOW() + INTERVAL '25 days', FALSE)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.subscription_invoices (
    id, organization_id, subscription_id, invoice_number, amount_minor, currency_code, due_date, status
  )
  VALUES
    (v_sub_inv_1, v_org_primary, v_sub_primary, 'DEMO-SAAS-INV-001', 999900, 'INR', CURRENT_DATE + 10, 'unpaid')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.subscription_payments (
    id, organization_id, subscription_invoice_id, amount_minor, currency_code,
    provider_reference, status, confirmed_at
  )
  VALUES
    (v_sub_pay_1, v_org_primary, v_sub_inv_1, 999900, 'INR', 'DEMO-SAAS-PENDING-001', 'pending', NULL)
  ON CONFLICT (id) DO NOTHING;

  RAISE NOTICE 'PHASE P1 DEMO SEED COMPLETED SAFELY (idempotent, zero existing records modified, zero fake confirmed payments).';
END $$;

COMMIT;

-- ============================================================================
-- EXPLICIT OPT-IN ONLY: PLATFORM SUPER ADMIN PROMOTION (NOT EXECUTED ABOVE)
-- ============================================================================
-- Only run the block below AFTER explicitly confirming the exact user UUID
-- of demo.superadmin@smartbuild.ai in your Supabase Auth Users dashboard:
--
-- SELECT id, email, is_platform_super_admin
-- FROM public.profiles
-- WHERE lower(email) = 'demo.superadmin@smartbuild.ai';
--
-- BEGIN;
--   UPDATE public.profiles
--   SET is_platform_super_admin = TRUE
--   WHERE lower(email) = 'demo.superadmin@smartbuild.ai';
-- COMMIT;
-- ============================================================================
