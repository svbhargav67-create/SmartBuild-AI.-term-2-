-- =============================================================================
-- SmartBuild AI — Phase D2 Row Level Security, SECURITY DEFINER Helpers &
-- Minimal Auth Profile Synchronization
-- File: supabase/migrations/202612070002_phase_d2_rls_and_auth_sync.sql
--
-- STATUS: MIGRATION DRAFT — DO NOT EXECUTE AGAINST LIVE SUPABASE WITHOUT APPROVAL.
-- DEPENDS ON: supabase/migrations/202612070001_phase_d1_core_schema.sql
--
-- SECURITY GUARANTEES:
-- 1. Default-deny RLS across all 30 tables (zero USING (true) / WITH CHECK (true)).
-- 2. All SECURITY DEFINER helpers lock `SET search_path = pg_catalog, public`,
--    use schema-qualified references, revoke PUBLIC, and grant EXECUTE only to
--    `authenticated` (never `anon`).
-- 3. Zero RLS recursion: policies on profiles, organization_memberships, and
--    building_memberships never query themselves directly.
-- 4. Platform Super Admin privileges cannot be self-assigned or escalated.
-- 5. Atomic execution via explicit BEGIN / COMMIT transaction wrapper.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. SECURITY DEFINER AUTHORIZATION HELPER FUNCTIONS
-- -----------------------------------------------------------------------------

-- 1.1 Check whether current authenticated user is a Platform Super Admin
CREATE OR REPLACE FUNCTION public.is_platform_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT COALESCE(
    (
      SELECT p.is_platform_super_admin
      FROM public.profiles AS p
      WHERE p.id = auth.uid()
    ),
    FALSE
  );
$$;

REVOKE ALL ON FUNCTION public.is_platform_super_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_platform_super_admin() TO authenticated;

-- 1.2 Check whether current authenticated user belongs to an active organization
--     (via organization_memberships OR building_memberships in that organization)
CREATE OR REPLACE FUNCTION public.is_org_member(target_org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_memberships AS om
    WHERE om.organization_id = target_org_id
      AND om.user_id = auth.uid()
      AND om.is_active = TRUE
  )
  OR EXISTS (
    SELECT 1
    FROM public.building_memberships AS bm
    WHERE bm.organization_id = target_org_id
      AND bm.user_id = auth.uid()
      AND bm.is_active = TRUE
  );
$$;

REVOKE ALL ON FUNCTION public.is_org_member(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_org_member(UUID) TO authenticated;

-- 1.3 Check whether current authenticated user holds specific organization-level roles
CREATE OR REPLACE FUNCTION public.has_org_role(
  target_org_id UUID,
  allowed_roles public.org_role[]
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_memberships AS om
    WHERE om.organization_id = target_org_id
      AND om.user_id = auth.uid()
      AND om.is_active = TRUE
      AND om.role = ANY(allowed_roles)
  );
$$;

REVOKE ALL ON FUNCTION public.has_org_role(UUID, public.org_role[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_org_role(UUID, public.org_role[]) TO authenticated;

-- 1.4 Check whether current authenticated user holds specific building-level roles
CREATE OR REPLACE FUNCTION public.has_building_role(
  target_org_id UUID,
  target_building_id UUID,
  allowed_roles public.building_role[]
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.building_memberships AS bm
    WHERE bm.organization_id = target_org_id
      AND bm.building_id = target_building_id
      AND bm.user_id = auth.uid()
      AND bm.is_active = TRUE
      AND bm.role = ANY(allowed_roles)
  );
$$;

REVOKE ALL ON FUNCTION public.has_building_role(UUID, UUID, public.building_role[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_building_role(UUID, UUID, public.building_role[]) TO authenticated;

-- 1.5 Check whether current authenticated user is any active member of a building
CREATE OR REPLACE FUNCTION public.is_building_member(
  target_org_id UUID,
  target_building_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT public.has_org_role(target_org_id, ARRAY['organization_owner']::public.org_role[])
  OR EXISTS (
    SELECT 1
    FROM public.building_memberships AS bm
    WHERE bm.organization_id = target_org_id
      AND bm.building_id = target_building_id
      AND bm.user_id = auth.uid()
      AND bm.is_active = TRUE
  );
$$;

REVOKE ALL ON FUNCTION public.is_building_member(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_building_member(UUID, UUID) TO authenticated;

-- 1.6 Check whether a resident_id belongs to the current authenticated user
CREATE OR REPLACE FUNCTION public.is_resident_owner(
  target_org_id UUID,
  target_building_id UUID,
  target_resident_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.residents AS r
    WHERE r.organization_id = target_org_id
      AND r.building_id = target_building_id
      AND r.id = target_resident_id
      AND r.user_id = auth.uid()
  );
$$;

REVOKE ALL ON FUNCTION public.is_resident_owner(UUID, UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_resident_owner(UUID, UUID, UUID) TO authenticated;

-- 1.7 Check whether current authenticated user is actively assigned to a work order
CREATE OR REPLACE FUNCTION public.is_assigned_to_work_order(
  target_org_id UUID,
  target_building_id UUID,
  target_work_order_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.maintenance_assignments AS ma
    WHERE ma.organization_id = target_org_id
      AND ma.building_id = target_building_id
      AND ma.work_order_id = target_work_order_id
      AND ma.assigned_to_user_id = auth.uid()
      AND ma.assignment_status IN ('pending', 'accepted')
  );
$$;

REVOKE ALL ON FUNCTION public.is_assigned_to_work_order(UUID, UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_assigned_to_work_order(UUID, UUID, UUID) TO authenticated;

-- 1.8 Check whether current authenticated user submitted the target complaint in org+building scope
CREATE OR REPLACE FUNCTION public.is_complaint_submitter(
  target_org_id UUID,
  target_building_id UUID,
  target_complaint_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.complaints AS c
    WHERE c.organization_id = target_org_id
      AND c.building_id = target_building_id
      AND c.id = target_complaint_id
      AND c.submitted_by_user_id = auth.uid()
  );
$$;

REVOKE ALL ON FUNCTION public.is_complaint_submitter(UUID, UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_complaint_submitter(UUID, UUID, UUID) TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. PLATFORM ADMIN PRIVILEGE ESCALATION GUARD & MINIMAL AUTH PROFILE SYNC
-- -----------------------------------------------------------------------------

-- 2.1 Prevent any authenticated client session from mutating is_platform_super_admin or email
CREATE OR REPLACE FUNCTION public.protect_profile_privilege_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.is_platform_super_admin IS DISTINCT FROM OLD.is_platform_super_admin THEN
    -- auth.uid() is non-null for any JWT-authenticated user session; only service-role
    -- / database owner migrations (where auth.uid() IS NULL) may modify this flag.
    IF auth.uid() IS NOT NULL THEN
      RAISE EXCEPTION 'Privilege escalation prohibited: is_platform_super_admin cannot be modified via client sessions.';
    END IF;
  END IF;

  IF NEW.email IS DISTINCT FROM OLD.email THEN
    -- Email must stay synchronized strictly from trusted auth.users changes, never client profile edits.
    IF auth.uid() IS NOT NULL THEN
      RAISE EXCEPTION 'Email modification prohibited: profiles.email is synchronized exclusively from auth.users.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_profile_privilege_escalation() FROM PUBLIC;

CREATE TRIGGER trg_profiles_protect_platform_admin
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_profile_privilege_escalation();

-- 2.2 Minimal Auth Profile Synchronization on auth.users INSERT
--     Always initializes is_platform_super_admin = FALSE regardless of client metadata.
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  derived_name TEXT;
  derived_lang public.supported_language;
BEGIN
  derived_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
    'SmartBuild User'
  );

  derived_lang := CASE
    WHEN (NEW.raw_user_meta_data ->> 'preferred_language') IN ('en', 'kn', 'hi', 'ta', 'te')
      THEN (NEW.raw_user_meta_data ->> 'preferred_language')::public.supported_language
    ELSE 'en'::public.supported_language
  END;

  INSERT INTO public.profiles (
    id,
    full_name,
    email,
    phone,
    preferred_language,
    is_platform_super_admin
  )
  VALUES (
    NEW.id,
    derived_name,
    COALESCE(NEW.email, NEW.id::text || '@pending.local'),
    NULLIF(trim(NEW.raw_user_meta_data ->> 'phone'), ''),
    derived_lang,
    FALSE
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_auth_user();

-- 2.3 Synchronize legitimate email changes from auth.users -> public.profiles
CREATE OR REPLACE FUNCTION public.handle_auth_user_email_updated()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.email IS DISTINCT FROM OLD.email AND NEW.email IS NOT NULL THEN
    UPDATE public.profiles
    SET email = NEW.email
    WHERE id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_auth_user_email_updated() FROM PUBLIC;

CREATE TRIGGER on_auth_user_email_updated
  AFTER UPDATE OF email ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_auth_user_email_updated();

-- 2.4 Restricted RPC allowing Organization Owners to request period-end cancellation ONLY
CREATE OR REPLACE FUNCTION public.request_subscription_cancellation(
  target_org_id UUID,
  target_subscription_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF NOT public.has_org_role(target_org_id, ARRAY['organization_owner']::public.org_role[]) THEN
    RAISE EXCEPTION 'Only organization owners may request subscription cancellation.';
  END IF;

  UPDATE public.subscriptions
  SET cancel_at_period_end = TRUE
  WHERE id = target_subscription_id
    AND organization_id = target_org_id
    AND status IN ('trialing', 'active');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active subscription not found for this organization.';
  END IF;

  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.request_subscription_cancellation(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_subscription_cancellation(UUID, UUID) TO authenticated;

-- 2.5 Prevent changing tenant/building ownership on existing complaints
CREATE OR REPLACE FUNCTION public.protect_complaint_tenant_scope()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.building_id IS DISTINCT FROM OLD.building_id
     OR NEW.submitted_by_user_id IS DISTINCT FROM OLD.submitted_by_user_id THEN
    RAISE EXCEPTION 'Tenant scope violation: organization_id, building_id, and submitted_by_user_id are immutable on complaints.';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_complaint_tenant_scope() FROM PUBLIC;

CREATE TRIGGER trg_complaints_protect_tenant_scope
  BEFORE UPDATE ON public.complaints
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_complaint_tenant_scope();

-- 2.6 Prevent cross-scope or ownership tampering on maintenance_assignments
CREATE OR REPLACE FUNCTION public.protect_maintenance_assignment_scope()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.building_id IS DISTINCT FROM OLD.building_id
     OR NEW.work_order_id IS DISTINCT FROM OLD.work_order_id THEN
    RAISE EXCEPTION 'Scope violation: organization_id, building_id, and work_order_id are immutable on maintenance_assignments.';
  END IF;

  IF auth.uid() IS NOT NULL
     AND NOT public.has_org_role(OLD.organization_id, ARRAY['organization_owner']::public.org_role[])
     AND NOT public.has_building_role(OLD.organization_id, OLD.building_id, ARRAY['building_manager']::public.building_role[]) THEN
    IF NEW.assigned_to_user_id IS DISTINCT FROM OLD.assigned_to_user_id
       OR NEW.assigned_by_user_id IS DISTINCT FROM OLD.assigned_by_user_id THEN
      RAISE EXCEPTION 'Assignment ownership violation: maintenance staff cannot modify assigned_to_user_id or assigned_by_user_id.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_maintenance_assignment_scope() FROM PUBLIC;

CREATE TRIGGER trg_maintenance_assignments_protect_scope
  BEFORE UPDATE ON public.maintenance_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_maintenance_assignment_scope();

-- 2.7 Protect human-in-the-loop requirement & review/outcome attribution on adaptive_decisions
CREATE OR REPLACE FUNCTION public.protect_adaptive_decision_review_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.building_id IS DISTINCT FROM OLD.building_id
     OR NEW.context_id IS DISTINCT FROM OLD.context_id THEN
    RAISE EXCEPTION 'Scope violation: organization_id, building_id, and context_id are immutable on adaptive_decisions.';
  END IF;

  IF NEW.requires_human_approval IS NOT TRUE THEN
    RAISE EXCEPTION 'Governance violation: requires_human_approval must remain TRUE on adaptive_decisions.';
  END IF;

  IF auth.uid() IS NOT NULL THEN
    IF NEW.reviewed_by_user_id IS DISTINCT FROM OLD.reviewed_by_user_id
       AND NEW.reviewed_by_user_id IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'Attribution violation: reviewed_by_user_id must match the authenticated reviewer.';
    END IF;

    IF NEW.outcome_recorded_by_user_id IS DISTINCT FROM OLD.outcome_recorded_by_user_id
       AND NEW.outcome_recorded_by_user_id IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'Attribution violation: outcome_recorded_by_user_id must match the authenticated actor.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_adaptive_decision_review_integrity() FROM PUBLIC;

CREATE TRIGGER trg_adaptive_decisions_protect_review_integrity
  BEFORE UPDATE ON public.adaptive_decisions
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_adaptive_decision_review_integrity();

-- 2.8 Restricted RPC allowing authorized managers/staff to verify unverified resident feedback
CREATE OR REPLACE FUNCTION public.verify_resolution_feedback(
  target_org_id UUID,
  target_building_id UUID,
  target_feedback_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_verifier_role TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF public.has_org_role(target_org_id, ARRAY['organization_owner']::public.org_role[]) THEN
    v_verifier_role := 'organization_owner';
  ELSIF public.has_building_role(target_org_id, target_building_id, ARRAY['building_manager']::public.building_role[]) THEN
    v_verifier_role := 'building_manager';
  ELSIF public.has_building_role(target_org_id, target_building_id, ARRAY['maintenance_staff']::public.building_role[]) THEN
    v_verifier_role := 'maintenance_staff';
  ELSE
    RAISE EXCEPTION 'Only organization owners, building managers, or maintenance staff may verify resolution feedback.';
  END IF;

  UPDATE public.resolution_feedback
  SET
    is_verified = TRUE,
    verified_by_user_id = auth.uid(),
    verified_by_role = v_verifier_role
  WHERE id = target_feedback_id
    AND organization_id = target_org_id
    AND building_id = target_building_id
    AND is_verified = FALSE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unverified resolution feedback not found for this building scope.';
  END IF;

  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.verify_resolution_feedback(UUID, UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_resolution_feedback(UUID, UUID, UUID) TO authenticated;

-- -----------------------------------------------------------------------------
-- 3. RLS POLICIES FOR ALL 30 TABLES (Default-Deny, Separated by Operation)
-- -----------------------------------------------------------------------------

-- === 1) organizations ===
CREATE POLICY organizations_select ON public.organizations
  FOR SELECT TO authenticated
  USING (
    public.is_platform_super_admin()
    OR public.is_org_member(id)
  );

CREATE POLICY organizations_insert ON public.organizations
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_platform_super_admin()
  );

CREATE POLICY organizations_update ON public.organizations
  FOR UPDATE TO authenticated
  USING (
    public.is_platform_super_admin()
    OR public.has_org_role(id, ARRAY['organization_owner']::public.org_role[])
  )
  WITH CHECK (
    public.is_platform_super_admin()
    OR public.has_org_role(id, ARRAY['organization_owner']::public.org_role[])
  );

CREATE POLICY organizations_delete ON public.organizations
  FOR DELETE TO authenticated
  USING (public.is_platform_super_admin());

-- === 2) profiles ===
CREATE POLICY profiles_select ON public.profiles
  FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR public.is_platform_super_admin()
  );

-- Direct client INSERT disabled (profiles are created by auth.users trigger);
-- Platform Super Admin retains explicit administrative insert if needed.
CREATE POLICY profiles_insert ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_platform_super_admin()
    AND is_platform_super_admin = FALSE
  );

CREATE POLICY profiles_update ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (
    id = auth.uid()
    AND is_platform_super_admin = public.is_platform_super_admin()
  );

CREATE POLICY profiles_delete ON public.profiles
  FOR DELETE TO authenticated
  USING (public.is_platform_super_admin());

-- === 3) buildings ===
CREATE POLICY buildings_select ON public.buildings
  FOR SELECT TO authenticated
  USING (
    public.is_platform_super_admin()
    OR public.is_building_member(organization_id, id)
  );

CREATE POLICY buildings_insert ON public.buildings
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
  );

CREATE POLICY buildings_update ON public.buildings
  FOR UPDATE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(organization_id, id, ARRAY['building_manager']::public.building_role[])
  )
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(organization_id, id, ARRAY['building_manager']::public.building_role[])
  );

CREATE POLICY buildings_delete ON public.buildings
  FOR DELETE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
  );

-- === 4) organization_memberships ===
CREATE POLICY org_memberships_select ON public.organization_memberships
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_platform_super_admin()
    OR public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
  );

CREATE POLICY org_memberships_insert ON public.organization_memberships
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_platform_super_admin()
    OR public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
  );

CREATE POLICY org_memberships_update ON public.organization_memberships
  FOR UPDATE TO authenticated
  USING (
    public.is_platform_super_admin()
    OR public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
  )
  WITH CHECK (
    public.is_platform_super_admin()
    OR public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
  );

CREATE POLICY org_memberships_delete ON public.organization_memberships
  FOR DELETE TO authenticated
  USING (
    public.is_platform_super_admin()
    OR public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
  );

-- === 5) building_memberships ===
CREATE POLICY building_memberships_select ON public.building_memberships
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_platform_super_admin()
    OR public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
  );

CREATE POLICY building_memberships_insert ON public.building_memberships
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR (
      public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
      AND role = ANY(ARRAY['security_guard', 'maintenance_staff', 'resident', 'student']::public.building_role[])
    )
  );

CREATE POLICY building_memberships_update ON public.building_memberships
  FOR UPDATE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR (
      public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
      AND role = ANY(ARRAY['security_guard', 'maintenance_staff', 'resident', 'student']::public.building_role[])
    )
  )
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR (
      public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
      AND role = ANY(ARRAY['security_guard', 'maintenance_staff', 'resident', 'student']::public.building_role[])
    )
  );

CREATE POLICY building_memberships_delete ON public.building_memberships
  FOR DELETE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
  );

-- === 6) units ===
CREATE POLICY units_select ON public.units
  FOR SELECT TO authenticated
  USING (public.is_building_member(organization_id, building_id));

CREATE POLICY units_insert ON public.units
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
  );

CREATE POLICY units_update ON public.units
  FOR UPDATE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
  )
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
  );

CREATE POLICY units_delete ON public.units
  FOR DELETE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
  );

-- === 7) residents ===
CREATE POLICY residents_select ON public.residents
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(
      organization_id,
      building_id,
      ARRAY['building_manager', 'finance_manager', 'security_guard']::public.building_role[]
    )
  );

CREATE POLICY residents_insert ON public.residents
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
  );

CREATE POLICY residents_update ON public.residents
  FOR UPDATE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
  )
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
  );

CREATE POLICY residents_delete ON public.residents
  FOR DELETE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
  );

-- === 8) complaints ===
CREATE POLICY complaints_select ON public.complaints
  FOR SELECT TO authenticated
  USING (
    submitted_by_user_id = auth.uid()
    OR public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(
      organization_id,
      building_id,
      ARRAY['building_manager', 'maintenance_staff']::public.building_role[]
    )
    OR (
      category = 'security'
      AND public.has_building_role(organization_id, building_id, ARRAY['security_guard']::public.building_role[])
    )
  );

CREATE POLICY complaints_insert ON public.complaints
  FOR INSERT TO authenticated
  WITH CHECK (
    submitted_by_user_id = auth.uid()
    AND public.is_building_member(organization_id, building_id)
    AND (
      public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
      OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
      OR resident_id IS NULL
      OR public.is_resident_owner(organization_id, building_id, resident_id)
    )
  );

CREATE POLICY complaints_update ON public.complaints
  FOR UPDATE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
    OR (
      submitted_by_user_id = auth.uid()
      AND public.is_building_member(organization_id, building_id)
      AND status IN ('pending', 'resolved')
    )
  )
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
    OR (
      submitted_by_user_id = auth.uid()
      AND public.is_building_member(organization_id, building_id)
      AND status IN ('pending', 'reopened')
      AND (
        resident_id IS NULL
        OR public.is_resident_owner(organization_id, building_id, resident_id)
      )
    )
  );

CREATE POLICY complaints_delete ON public.complaints
  FOR DELETE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
  );

-- === 9) complaint_attachments ===
CREATE POLICY complaint_attachments_select ON public.complaint_attachments
  FOR SELECT TO authenticated
  USING (
    uploaded_by_user_id = auth.uid()
    OR public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(
      organization_id,
      building_id,
      ARRAY['building_manager', 'maintenance_staff']::public.building_role[]
    )
  );

CREATE POLICY complaint_attachments_insert ON public.complaint_attachments
  FOR INSERT TO authenticated
  WITH CHECK (
    uploaded_by_user_id = auth.uid()
    AND public.is_building_member(organization_id, building_id)
    AND (
      public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
      OR public.has_building_role(
        organization_id,
        building_id,
        ARRAY['building_manager', 'maintenance_staff']::public.building_role[]
      )
      OR public.is_complaint_submitter(organization_id, building_id, complaint_id)
    )
  );

CREATE POLICY complaint_attachments_delete ON public.complaint_attachments
  FOR DELETE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
  );

-- === 10) maintenance_work_orders ===
CREATE POLICY work_orders_select ON public.maintenance_work_orders
  FOR SELECT TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(
      organization_id,
      building_id,
      ARRAY['building_manager', 'maintenance_staff']::public.building_role[]
    )
  );

CREATE POLICY work_orders_insert ON public.maintenance_work_orders
  FOR INSERT TO authenticated
  WITH CHECK (
    created_by_user_id = auth.uid()
    AND (
      public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
      OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
    )
  );

CREATE POLICY work_orders_update ON public.maintenance_work_orders
  FOR UPDATE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
    OR (
      public.has_building_role(organization_id, building_id, ARRAY['maintenance_staff']::public.building_role[])
      AND public.is_assigned_to_work_order(organization_id, building_id, id)
    )
  )
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
    OR (
      public.has_building_role(organization_id, building_id, ARRAY['maintenance_staff']::public.building_role[])
      AND public.is_assigned_to_work_order(organization_id, building_id, id)
    )
  );

CREATE POLICY work_orders_delete ON public.maintenance_work_orders
  FOR DELETE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
  );

-- === 11) maintenance_assignments ===
CREATE POLICY maintenance_assignments_select ON public.maintenance_assignments
  FOR SELECT TO authenticated
  USING (
    assigned_to_user_id = auth.uid()
    OR public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
  );

CREATE POLICY maintenance_assignments_insert ON public.maintenance_assignments
  FOR INSERT TO authenticated
  WITH CHECK (
    assigned_by_user_id = auth.uid()
    AND (
      public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
      OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
    )
  );

CREATE POLICY maintenance_assignments_update ON public.maintenance_assignments
  FOR UPDATE TO authenticated
  USING (
    (
      assigned_to_user_id = auth.uid()
      AND public.has_building_role(organization_id, building_id, ARRAY['maintenance_staff']::public.building_role[])
    )
    OR public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
  )
  WITH CHECK (
    (
      assigned_to_user_id = auth.uid()
      AND public.has_building_role(organization_id, building_id, ARRAY['maintenance_staff']::public.building_role[])
    )
    OR public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
  );

CREATE POLICY maintenance_assignments_delete ON public.maintenance_assignments
  FOR DELETE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
  );

-- === 12) invoices (Resident -> Building ONLY; strict resident financial privacy) ===
CREATE POLICY invoices_select ON public.invoices
  FOR SELECT TO authenticated
  USING (
    public.is_resident_owner(organization_id, building_id, resident_id)
    OR public.has_org_role(organization_id, ARRAY['organization_owner', 'finance_manager']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['finance_manager']::public.building_role[])
  );

CREATE POLICY invoices_insert ON public.invoices
  FOR INSERT TO authenticated
  WITH CHECK (
    issued_by_user_id = auth.uid()
    AND (
      public.has_org_role(organization_id, ARRAY['organization_owner', 'finance_manager']::public.org_role[])
      OR public.has_building_role(organization_id, building_id, ARRAY['finance_manager']::public.building_role[])
    )
  );

CREATE POLICY invoices_update ON public.invoices
  FOR UPDATE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner', 'finance_manager']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['finance_manager']::public.building_role[])
  )
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['organization_owner', 'finance_manager']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['finance_manager']::public.building_role[])
  );

CREATE POLICY invoices_delete ON public.invoices
  FOR DELETE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
  );

-- === 13) payments (Resident -> Building ONLY; strict privacy & confirmation gate) ===
CREATE POLICY payments_select ON public.payments
  FOR SELECT TO authenticated
  USING (
    public.is_resident_owner(organization_id, building_id, resident_id)
    OR public.has_org_role(organization_id, ARRAY['organization_owner', 'finance_manager']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['finance_manager']::public.building_role[])
  );

CREATE POLICY payments_insert ON public.payments
  FOR INSERT TO authenticated
  WITH CHECK (
    -- Finance Manager / Org Owner can record payments; residents may only initiate pending payments
    public.has_org_role(organization_id, ARRAY['organization_owner', 'finance_manager']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['finance_manager']::public.building_role[])
    OR (
      public.is_resident_owner(organization_id, building_id, resident_id)
      AND status = 'pending'
      AND confirmed_at IS NULL
      AND confirmed_by_user_id IS NULL
      AND refunded_amount_minor = 0
    )
  );

CREATE POLICY payments_update ON public.payments
  FOR UPDATE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner', 'finance_manager']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['finance_manager']::public.building_role[])
  )
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['organization_owner', 'finance_manager']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['finance_manager']::public.building_role[])
  );

CREATE POLICY payments_delete ON public.payments
  FOR DELETE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
  );

-- === 14) visitors ===
CREATE POLICY visitors_select ON public.visitors
  FOR SELECT TO authenticated
  USING (
    (host_resident_id IS NOT NULL AND public.is_resident_owner(organization_id, building_id, host_resident_id))
    OR public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(
      organization_id,
      building_id,
      ARRAY['building_manager', 'security_guard']::public.building_role[]
    )
  );

CREATE POLICY visitors_insert ON public.visitors
  FOR INSERT TO authenticated
  WITH CHECK (
    logged_by_user_id = auth.uid()
    AND (
      public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
      OR public.has_building_role(
        organization_id,
        building_id,
        ARRAY['building_manager', 'security_guard']::public.building_role[]
      )
      OR (
        public.has_building_role(
          organization_id,
          building_id,
          ARRAY['resident', 'student']::public.building_role[]
        )
        AND host_resident_id IS NOT NULL
        AND public.is_resident_owner(organization_id, building_id, host_resident_id)
        AND status = 'pre_approved'
        AND checked_in_at IS NULL
        AND checked_out_at IS NULL
      )
    )
  );

CREATE POLICY visitors_update ON public.visitors
  FOR UPDATE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(
      organization_id,
      building_id,
      ARRAY['building_manager', 'security_guard']::public.building_role[]
    )
  )
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(
      organization_id,
      building_id,
      ARRAY['building_manager', 'security_guard']::public.building_role[]
    )
  );

CREATE POLICY visitors_delete ON public.visitors
  FOR DELETE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
  );

-- === 15) subscription_plans (Platform Super Admin managed; active plans readable by authenticated) ===
CREATE POLICY subscription_plans_select ON public.subscription_plans
  FOR SELECT TO authenticated
  USING (is_active = TRUE OR public.is_platform_super_admin());

CREATE POLICY subscription_plans_insert ON public.subscription_plans
  FOR INSERT TO authenticated
  WITH CHECK (public.is_platform_super_admin());

CREATE POLICY subscription_plans_update ON public.subscription_plans
  FOR UPDATE TO authenticated
  USING (public.is_platform_super_admin())
  WITH CHECK (public.is_platform_super_admin());

CREATE POLICY subscription_plans_delete ON public.subscription_plans
  FOR DELETE TO authenticated
  USING (public.is_platform_super_admin());

-- === 16) subscriptions (Org Owner & Platform Super Admin ONLY; never Finance Manager/Staff/Residents) ===
CREATE POLICY subscriptions_select ON public.subscriptions
  FOR SELECT TO authenticated
  USING (
    public.is_platform_super_admin()
    OR public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
  );

-- Subscription creation and status transitions are strictly restricted to
-- Platform Super Admin or verified server-side payment webhooks (service_role).
-- Organization Owners use public.request_subscription_cancellation() for cancellation.
CREATE POLICY subscriptions_insert ON public.subscriptions
  FOR INSERT TO authenticated
  WITH CHECK (public.is_platform_super_admin());

CREATE POLICY subscriptions_update ON public.subscriptions
  FOR UPDATE TO authenticated
  USING (public.is_platform_super_admin())
  WITH CHECK (public.is_platform_super_admin());

CREATE POLICY subscriptions_delete ON public.subscriptions
  FOR DELETE TO authenticated
  USING (public.is_platform_super_admin());

-- === 17) subscription_invoices (Org Owner & Platform Super Admin ONLY) ===
CREATE POLICY sub_invoices_select ON public.subscription_invoices
  FOR SELECT TO authenticated
  USING (
    public.is_platform_super_admin()
    OR public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
  );

CREATE POLICY sub_invoices_insert ON public.subscription_invoices
  FOR INSERT TO authenticated
  WITH CHECK (public.is_platform_super_admin());

CREATE POLICY sub_invoices_update ON public.subscription_invoices
  FOR UPDATE TO authenticated
  USING (public.is_platform_super_admin())
  WITH CHECK (public.is_platform_super_admin());

CREATE POLICY sub_invoices_delete ON public.subscription_invoices
  FOR DELETE TO authenticated
  USING (public.is_platform_super_admin());

-- === 18) subscription_payments (Append-only SaaS payment ledger; NO client UPDATE/DELETE) ===
CREATE POLICY sub_payments_select ON public.subscription_payments
  FOR SELECT TO authenticated
  USING (
    public.is_platform_super_admin()
    OR public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
  );

CREATE POLICY sub_payments_insert ON public.subscription_payments
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_platform_super_admin()
    OR (
      public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
      AND status = 'pending'
      AND confirmed_at IS NULL
    )
  );

-- === 19) intelligence_contexts ===
CREATE POLICY intelligence_contexts_select ON public.intelligence_contexts
  FOR SELECT TO authenticated
  USING (
    actor_user_id = auth.uid()
    OR public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
  );

CREATE POLICY intelligence_contexts_insert ON public.intelligence_contexts
  FOR INSERT TO authenticated
  WITH CHECK (
    actor_user_id = auth.uid()
    AND public.is_building_member(organization_id, building_id)
  );

-- === 20) complaint_analyses ===
CREATE POLICY complaint_analyses_select ON public.complaint_analyses
  FOR SELECT TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(
      organization_id,
      building_id,
      ARRAY['building_manager', 'maintenance_staff']::public.building_role[]
    )
    OR public.is_complaint_submitter(organization_id, building_id, complaint_id)
  );

CREATE POLICY complaint_analyses_insert ON public.complaint_analyses
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_building_member(organization_id, building_id)
    AND (
      public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
      OR public.has_building_role(
        organization_id,
        building_id,
        ARRAY['building_manager', 'maintenance_staff']::public.building_role[]
      )
      OR public.is_complaint_submitter(organization_id, building_id, complaint_id)
    )
  );

-- === 21) predictive_insights ===
CREATE POLICY predictive_insights_select ON public.predictive_insights
  FOR SELECT TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
  );

CREATE POLICY predictive_insights_insert ON public.predictive_insights
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
  );

-- === 22) adaptive_decisions (Human-in-the-loop: ONLY Org Owner & Building Manager) ===
CREATE POLICY adaptive_decisions_select ON public.adaptive_decisions
  FOR SELECT TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
  );

CREATE POLICY adaptive_decisions_insert ON public.adaptive_decisions
  FOR INSERT TO authenticated
  WITH CHECK (
    status = 'pending_approval'
    AND requires_human_approval = TRUE
    AND (
      public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
      OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
    )
  );

CREATE POLICY adaptive_decisions_update ON public.adaptive_decisions
  FOR UPDATE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
  )
  WITH CHECK (
    requires_human_approval = TRUE
    AND (
      public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
      OR public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
    )
  );

CREATE POLICY adaptive_decisions_delete ON public.adaptive_decisions
  FOR DELETE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
  );

-- === 23) resolution_feedback ===
CREATE POLICY resolution_feedback_select ON public.resolution_feedback
  FOR SELECT TO authenticated
  USING (
    verified_by_user_id = auth.uid()
    OR public.is_complaint_submitter(organization_id, building_id, complaint_id)
    OR public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR public.has_building_role(
      organization_id,
      building_id,
      ARRAY['building_manager', 'maintenance_staff']::public.building_role[]
    )
  );

CREATE POLICY resolution_feedback_insert ON public.resolution_feedback
  FOR INSERT TO authenticated
  WITH CHECK (
    verified_by_user_id = auth.uid()
    AND (
      (
        public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
        AND verified_by_role = 'organization_owner'
      )
      OR (
        public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
        AND verified_by_role = 'building_manager'
      )
      OR (
        public.has_building_role(organization_id, building_id, ARRAY['maintenance_staff']::public.building_role[])
        AND verified_by_role = 'maintenance_staff'
      )
      OR (
        public.has_building_role(organization_id, building_id, ARRAY['resident']::public.building_role[])
        AND public.is_complaint_submitter(organization_id, building_id, complaint_id)
        AND is_verified = FALSE
        AND verified_by_role = 'resident'
      )
      OR (
        public.has_building_role(organization_id, building_id, ARRAY['student']::public.building_role[])
        AND public.is_complaint_submitter(organization_id, building_id, complaint_id)
        AND is_verified = FALSE
        AND verified_by_role = 'student'
      )
    )
  );

-- === 24) ai_datasets (Platform Super Admin & Org Owner for org-scoped datasets) ===
CREATE POLICY ai_datasets_select ON public.ai_datasets
  FOR SELECT TO authenticated
  USING (
    public.is_platform_super_admin()
    OR (organization_id IS NOT NULL AND public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[]))
  );

CREATE POLICY ai_datasets_insert ON public.ai_datasets
  FOR INSERT TO authenticated
  WITH CHECK (public.is_platform_super_admin());

CREATE POLICY ai_datasets_update ON public.ai_datasets
  FOR UPDATE TO authenticated
  USING (public.is_platform_super_admin())
  WITH CHECK (public.is_platform_super_admin());

CREATE POLICY ai_datasets_delete ON public.ai_datasets
  FOR DELETE TO authenticated
  USING (public.is_platform_super_admin());

-- === 25) ai_dataset_versions ===
CREATE POLICY ai_dataset_versions_select ON public.ai_dataset_versions
  FOR SELECT TO authenticated
  USING (public.is_platform_super_admin());

CREATE POLICY ai_dataset_versions_insert ON public.ai_dataset_versions
  FOR INSERT TO authenticated
  WITH CHECK (public.is_platform_super_admin());

CREATE POLICY ai_dataset_versions_update ON public.ai_dataset_versions
  FOR UPDATE TO authenticated
  USING (public.is_platform_super_admin())
  WITH CHECK (public.is_platform_super_admin());

CREATE POLICY ai_dataset_versions_delete ON public.ai_dataset_versions
  FOR DELETE TO authenticated
  USING (public.is_platform_super_admin());

-- === 26) ai_training_runs ===
CREATE POLICY ai_training_runs_select ON public.ai_training_runs
  FOR SELECT TO authenticated
  USING (public.is_platform_super_admin());

CREATE POLICY ai_training_runs_insert ON public.ai_training_runs
  FOR INSERT TO authenticated
  WITH CHECK (public.is_platform_super_admin());

CREATE POLICY ai_training_runs_update ON public.ai_training_runs
  FOR UPDATE TO authenticated
  USING (public.is_platform_super_admin())
  WITH CHECK (public.is_platform_super_admin());

CREATE POLICY ai_training_runs_delete ON public.ai_training_runs
  FOR DELETE TO authenticated
  USING (public.is_platform_super_admin());

-- === 27) ai_model_versions ===
CREATE POLICY ai_model_versions_select ON public.ai_model_versions
  FOR SELECT TO authenticated
  USING (public.is_platform_super_admin());

CREATE POLICY ai_model_versions_insert ON public.ai_model_versions
  FOR INSERT TO authenticated
  WITH CHECK (public.is_platform_super_admin());

CREATE POLICY ai_model_versions_update ON public.ai_model_versions
  FOR UPDATE TO authenticated
  USING (public.is_platform_super_admin())
  WITH CHECK (public.is_platform_super_admin());

CREATE POLICY ai_model_versions_delete ON public.ai_model_versions
  FOR DELETE TO authenticated
  USING (public.is_platform_super_admin());

-- === 28) ai_model_deployments ===
CREATE POLICY ai_model_deployments_select ON public.ai_model_deployments
  FOR SELECT TO authenticated
  USING (public.is_platform_super_admin());

CREATE POLICY ai_model_deployments_insert ON public.ai_model_deployments
  FOR INSERT TO authenticated
  WITH CHECK (public.is_platform_super_admin());

CREATE POLICY ai_model_deployments_update ON public.ai_model_deployments
  FOR UPDATE TO authenticated
  USING (public.is_platform_super_admin())
  WITH CHECK (public.is_platform_super_admin());

CREATE POLICY ai_model_deployments_delete ON public.ai_model_deployments
  FOR DELETE TO authenticated
  USING (public.is_platform_super_admin());

-- === 29) model_evaluations ===
CREATE POLICY model_evaluations_select ON public.model_evaluations
  FOR SELECT TO authenticated
  USING (
    public.is_platform_super_admin()
    OR (organization_id IS NOT NULL AND public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[]))
  );

CREATE POLICY model_evaluations_insert ON public.model_evaluations
  FOR INSERT TO authenticated
  WITH CHECK (public.is_platform_super_admin());

-- === 30) audit_logs (Append-only governance log; NO UPDATE or DELETE policies) ===
CREATE POLICY audit_logs_select ON public.audit_logs
  FOR SELECT TO authenticated
  USING (
    public.is_platform_super_admin()
    OR (organization_id IS NOT NULL AND public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[]))
    OR (
      organization_id IS NOT NULL
      AND building_id IS NOT NULL
      AND public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
    )
  );

-- Direct client audit insertion is restricted strictly to Platform Super Admin;
-- operational audit entries are written by trusted server-side triggers/RPCs (service_role).
CREATE POLICY audit_logs_insert ON public.audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    actor_user_id = auth.uid()
    AND public.is_platform_super_admin()
  );

-- -----------------------------------------------------------------------------
-- 4. TABLE-LEVEL PRIVILEGE HARDENING (Defense-in-Depth Alongside RLS)
--    - Revokes all table privileges from `anon` and default future tables.
--    - Revokes excessive privileges (TRUNCATE, REFERENCES, TRIGGER) from `authenticated`.
--    - Grants strictly minimum per-table DML privileges matching RLS policies.
--    - Preserves trusted server-side `service_role` / `postgres` access.
-- -----------------------------------------------------------------------------

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;

-- Mutable operational, membership, financial, and AI governance tables (RLS-enforced)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.organizations TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.buildings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.organization_memberships TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.building_memberships TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.units TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.residents TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.complaints TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.maintenance_work_orders TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.maintenance_assignments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.invoices TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.payments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.visitors TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.subscription_plans TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.subscriptions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.subscription_invoices TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.adaptive_decisions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ai_datasets TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ai_dataset_versions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ai_training_runs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ai_model_versions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ai_model_deployments TO authenticated;

-- Immutable file attachment records (no UPDATE)
GRANT SELECT, INSERT, DELETE ON TABLE public.complaint_attachments TO authenticated;

-- Strictly append-only payment, intelligence, evaluation, and governance tables (no UPDATE, no DELETE)
-- Note: Trusted server-side payment webhooks / service_role retain full settlement access.
GRANT SELECT, INSERT ON TABLE public.subscription_payments TO authenticated;
GRANT SELECT, INSERT ON TABLE public.intelligence_contexts TO authenticated;
GRANT SELECT, INSERT ON TABLE public.complaint_analyses TO authenticated;
GRANT SELECT, INSERT ON TABLE public.predictive_insights TO authenticated;
GRANT SELECT, INSERT ON TABLE public.resolution_feedback TO authenticated;
GRANT SELECT, INSERT ON TABLE public.model_evaluations TO authenticated;
GRANT SELECT, INSERT ON TABLE public.audit_logs TO authenticated;

COMMIT;
