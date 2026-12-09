-- =============================================================================
-- SmartBuild AI — Phase D3 Organization & Building Invitations Draft
-- File: supabase/migrations/202612070003_phase_d3_invitations.sql
--
-- STATUS: MIGRATION DRAFT — DO NOT EXECUTE AGAINST LIVE SUPABASE WITHOUT APPROVAL.
-- DEPENDS ON: D1 core schema & D2 RLS helpers.
--
-- SECURITY GUARANTEES:
-- 1. Invitation tokens are stored ONLY as SHA-256 hashes (never plaintext).
-- 2. Users can NEVER assign roles to themselves; roles are granted exclusively
--    via `public.accept_organization_invitation(raw_token)` after verifying
--    authenticated email match, non-expiration, and single-use status.
-- 3. platform_super_admin can NEVER be granted via invitations.
-- 4. Atomic execution via explicit BEGIN / COMMIT transaction wrapper.
-- =============================================================================

BEGIN;

CREATE TYPE public.invitation_status AS ENUM (
  'pending',
  'accepted',
  'revoked',
  'expired'
);

CREATE TABLE public.organization_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  building_id UUID,
  invited_email TEXT NOT NULL CHECK (char_length(trim(invited_email)) >= 5),
  org_role public.org_role,
  building_role public.building_role,
  token_hash TEXT NOT NULL UNIQUE,
  status public.invitation_status NOT NULL DEFAULT 'pending',
  invited_by_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  accepted_by_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_invitations_building
    FOREIGN KEY (organization_id, building_id)
    REFERENCES public.buildings(organization_id, id) ON DELETE CASCADE,
  -- Exactly one of org_role or (building_id + building_role) must be specified
  CONSTRAINT invitations_valid_role_target CHECK (
    (org_role IS NOT NULL AND building_role IS NULL AND building_id IS NULL)
    OR
    (org_role IS NULL AND building_role IS NOT NULL AND building_id IS NOT NULL)
  ),
  CONSTRAINT invitations_valid_expiry CHECK (expires_at > created_at)
);

CREATE INDEX idx_org_invitations_org_status ON public.organization_invitations(organization_id, status);
CREATE INDEX idx_org_invitations_email ON public.organization_invitations(lower(invited_email), status);

CREATE TRIGGER trg_org_invitations_updated_at
  BEFORE UPDATE ON public.organization_invitations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.organization_invitations ENABLE ROW LEVEL SECURITY;

-- Only Org Owners (or Building Managers for their building) can view invitations
CREATE POLICY org_invitations_select ON public.organization_invitations
  FOR SELECT TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    OR (
      building_id IS NOT NULL
      AND public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
    )
  );

-- Org Owners can invite any org/building role; Building Managers only operational/unit roles
CREATE POLICY org_invitations_insert ON public.organization_invitations
  FOR INSERT TO authenticated
  WITH CHECK (
    invited_by_user_id = auth.uid()
    AND status = 'pending'
    AND accepted_by_user_id IS NULL
    AND accepted_at IS NULL
    AND (
      public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
      OR (
        org_role IS NULL
        AND building_id IS NOT NULL
        AND public.has_building_role(organization_id, building_id, ARRAY['building_manager']::public.building_role[])
        AND building_role = ANY(ARRAY['security_guard', 'maintenance_staff', 'resident', 'student']::public.building_role[])
      )
    )
  );

-- Organization Owners may ONLY revoke currently pending invitations;
-- accepted, revoked, or expired invitations can never be reverted or reused.
CREATE POLICY org_invitations_update ON public.organization_invitations
  FOR UPDATE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    AND status = 'pending'
  )
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    AND status = 'revoked'
  );

-- Enforce single-use & field immutability on invitations at the trigger layer
CREATE OR REPLACE FUNCTION public.protect_invitation_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.status IN ('accepted', 'revoked', 'expired') THEN
    RAISE EXCEPTION 'Terminal invitation status (%) cannot be modified or reused.', OLD.status;
  END IF;

  IF NEW.token_hash IS DISTINCT FROM OLD.token_hash
     OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
     OR NEW.building_id IS DISTINCT FROM OLD.building_id
     OR NEW.invited_email IS DISTINCT FROM OLD.invited_email
     OR NEW.org_role IS DISTINCT FROM OLD.org_role
     OR NEW.building_role IS DISTINCT FROM OLD.building_role THEN
    RAISE EXCEPTION 'Invitation core fields and token_hash are immutable after creation.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_invitation_immutability() FROM PUBLIC;

CREATE TRIGGER trg_org_invitations_protect_immutability
  BEFORE UPDATE ON public.organization_invitations
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_invitation_immutability();

-- Canonical UTF-8 SHA-256 hex token hashing helper shared by generation & verification
CREATE OR REPLACE FUNCTION public.hash_invitation_token(raw_token TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = pg_catalog, public, extensions
AS $$
  SELECT encode(extensions.digest(convert_to(trim(raw_token), 'UTF8'), 'sha256'), 'hex');
$$;

REVOKE ALL ON FUNCTION public.hash_invitation_token(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.hash_invitation_token(TEXT) TO authenticated;

-- Organization Owners may delete only non-accepted invitations,
-- preserving accepted invitation audit history.
CREATE POLICY org_invitations_delete ON public.organization_invitations
  FOR DELETE TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['organization_owner']::public.org_role[])
    AND status <> 'accepted'
  );

-- Secure atomic invitation acceptance RPC (prevents self-assigned privileges)
CREATE OR REPLACE FUNCTION public.accept_organization_invitation(raw_token TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_user_email TEXT;
  v_token_hash TEXT;
  v_inv public.organization_invitations%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to accept an invitation.';
  END IF;

  IF raw_token IS NULL OR char_length(trim(raw_token)) < 16 THEN
    RAISE EXCEPTION 'Invalid invitation token.';
  END IF;

  -- Verify email directly against confirmed auth.users record (never client-editable fields)
  SELECT lower(u.email) INTO v_user_email
  FROM auth.users AS u
  WHERE u.id = v_user_id
    AND u.email_confirmed_at IS NOT NULL;

  IF v_user_email IS NULL THEN
    RAISE EXCEPTION 'A confirmed account email is required to accept an invitation.';
  END IF;

  v_token_hash := public.hash_invitation_token(raw_token);

  SELECT * INTO v_inv
  FROM public.organization_invitations
  WHERE token_hash = v_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found or invalid.';
  END IF;

  IF v_inv.status <> 'pending' THEN
    RAISE EXCEPTION 'Invitation is no longer pending (status: %).', v_inv.status;
  END IF;

  IF v_inv.expires_at <= NOW() THEN
    RAISE EXCEPTION 'Invitation has expired.';
  END IF;

  IF lower(v_inv.invited_email) <> v_user_email THEN
    RAISE EXCEPTION 'Invitation email does not match the signed-in account.';
  END IF;

  IF v_inv.org_role IS NOT NULL THEN
    INSERT INTO public.organization_memberships (organization_id, user_id, role, is_active)
    VALUES (v_inv.organization_id, v_user_id, v_inv.org_role, TRUE)
    ON CONFLICT (organization_id, user_id, role) DO UPDATE SET is_active = TRUE;
  ELSE
    INSERT INTO public.building_memberships (organization_id, building_id, user_id, role, is_active)
    VALUES (v_inv.organization_id, v_inv.building_id, v_user_id, v_inv.building_role, TRUE)
    ON CONFLICT (organization_id, building_id, user_id, role) DO UPDATE SET is_active = TRUE;
  END IF;

  UPDATE public.organization_invitations
  SET status = 'accepted',
      accepted_by_user_id = v_user_id,
      accepted_at = NOW()
  WHERE id = v_inv.id;

  RETURN v_inv.organization_id;
END;
$$;

REVOKE ALL ON FUNCTION public.accept_organization_invitation(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_organization_invitation(TEXT) TO authenticated;

-- Table-level privilege hardening for D3 invitations table
REVOKE ALL ON TABLE public.organization_invitations FROM anon;
REVOKE ALL ON TABLE public.organization_invitations FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.organization_invitations TO authenticated;

COMMIT;
