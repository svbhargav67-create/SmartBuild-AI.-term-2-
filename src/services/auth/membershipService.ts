import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseClient } from '../../lib/supabase.ts';
import type { RoleId } from '../../types/roles.ts';
import type { BuildingType } from '../../types/organization.ts';
import type { SupportedLanguageCode } from '../../types/ai.ts';
import type {
  AuthActionResult,
  BuildingMembershipRecord,
  OrganizationMembershipRecord,
  OrganizationSummary,
  UserProfileRecord,
} from './types.ts';

/**
 * Computes deduplicated backend-verified roles strictly from PostgreSQL rows.
 * NEVER reads from auth.user.user_metadata or frontend selectors.
 */
export function resolveAuthorizedRoles(
  profile: Pick<UserProfileRecord, 'isPlatformSuperAdmin'> | null,
  orgMemberships: readonly OrganizationMembershipRecord[],
  buildingMemberships: readonly BuildingMembershipRecord[]
): RoleId[] {
  const roleSet = new Set<RoleId>();

  if (profile?.isPlatformSuperAdmin) {
    roleSet.add('platform_super_admin');
  }

  for (const m of orgMemberships) {
    if (m.isActive) {
      roleSet.add(m.role);
    }
  }

  for (const m of buildingMemberships) {
    if (m.isActive) {
      roleSet.add(m.role);
    }
  }

  return Array.from(roleSet);
}

/**
 * Checks whether the user possesses at least one of the required backend-verified roles.
 */
export function hasAnyAuthorizedRole(
  authorizedRoles: readonly RoleId[],
  requiredRoles?: readonly RoleId[]
): boolean {
  if (!requiredRoles || requiredRoles.length === 0) return true;
  return requiredRoles.some((required) => authorizedRoles.includes(required));
}

/**
 * Aggregates distinct organizations a user belongs to (supporting multi-org switching).
 */
export function buildOrganizationSummaries(
  orgMemberships: readonly OrganizationMembershipRecord[],
  buildingMemberships: readonly BuildingMembershipRecord[]
): OrganizationSummary[] {
  const map = new Map<string, OrganizationSummary>();

  for (const om of orgMemberships) {
    if (!om.isActive) continue;
    const existing = map.get(om.organizationId);
    if (existing) {
      if (!existing.rolesInOrganization.includes(om.role)) {
        existing.rolesInOrganization.push(om.role);
      }
    } else {
      map.set(om.organizationId, {
        organizationId: om.organizationId,
        organizationName: om.organizationName,
        organizationType: om.organizationType,
        rolesInOrganization: [om.role],
      });
    }
  }

  for (const bm of buildingMemberships) {
    if (!bm.isActive) continue;
    const existing = map.get(bm.organizationId);
    if (existing) {
      if (!existing.rolesInOrganization.includes(bm.role)) {
        existing.rolesInOrganization.push(bm.role);
      }
    } else {
      map.set(bm.organizationId, {
        organizationId: bm.organizationId,
        organizationName: bm.organizationId,
        organizationType: 'Organization',
        rolesInOrganization: [bm.role],
      });
    }
  }

  return Array.from(map.values());
}

/**
 * Loads the authenticated user's synced public.profiles row and active
 * organization/building memberships through RLS-protected Supabase queries.
 *
 * Never creates duplicate profile rows on the frontend (relies on D2 trigger).
 * If D1/D2 migrations have not yet been applied to the live database, returns
 * an honest `schemaSyncWarning` rather than fabricating roles or crashing.
 */
export async function fetchUserAuthorizationState(
  userId: string,
  clientOverride?: SupabaseClient | null
): Promise<{
  profile: UserProfileRecord | null;
  organizationMemberships: OrganizationMembershipRecord[];
  buildingMemberships: BuildingMembershipRecord[];
  authorizedRoles: RoleId[];
  organizations: OrganizationSummary[];
  schemaSyncWarning: string | null;
}> {
  const client = clientOverride !== undefined ? clientOverride : getSupabaseClient();
  if (!client) {
    return {
      profile: null,
      organizationMemberships: [],
      buildingMemberships: [],
      authorizedRoles: [],
      organizations: [],
      schemaSyncWarning: 'Supabase client is not configured.',
    };
  }

  try {
    const [profileRes, orgRes, buildingRes] = await Promise.all([
      client
        .from('profiles')
        .select('id, full_name, email, phone, preferred_language, is_platform_super_admin, created_at')
        .eq('id', userId)
        .maybeSingle(),
      client
        .from('organization_memberships')
        .select('id, organization_id, role, is_active, organizations(name, organization_type)')
        .eq('user_id', userId)
        .eq('is_active', true),
      client
        .from('building_memberships')
        .select('id, organization_id, building_id, role, is_active, buildings(name, building_type)')
        .eq('user_id', userId)
        .eq('is_active', true),
    ]);

    const firstError = profileRes.error ?? orgRes.error ?? buildingRes.error;
    if (firstError) {
      return {
        profile: null,
        organizationMemberships: [],
        buildingMemberships: [],
        authorizedRoles: [],
        organizations: [],
        schemaSyncWarning: `Database authorization tables unavailable (${firstError.message}). Ensure Phase D1 & D2 migrations are applied to Supabase.`,
      };
    }

    const profile: UserProfileRecord | null = profileRes.data
      ? {
          id: String(profileRes.data.id),
          fullName: String(profileRes.data.full_name),
          email: String(profileRes.data.email),
          phone: profileRes.data.phone ? String(profileRes.data.phone) : null,
          preferredLanguage: (profileRes.data.preferred_language ?? 'en') as SupportedLanguageCode,
          isPlatformSuperAdmin: Boolean(profileRes.data.is_platform_super_admin),
          createdAt: String(profileRes.data.created_at),
        }
      : null;

    const organizationMemberships: OrganizationMembershipRecord[] = (orgRes.data ?? []).map(
      (row: Record<string, unknown>) => {
        const orgRel = row.organizations as { name?: string; organization_type?: string } | null;
        return {
          id: String(row.id),
          organizationId: String(row.organization_id),
          organizationName: orgRel?.name ?? String(row.organization_id),
          organizationType: orgRel?.organization_type ?? 'Organization',
          role: row.role as OrganizationMembershipRecord['role'],
          isActive: Boolean(row.is_active),
        };
      }
    );

    const buildingMemberships: BuildingMembershipRecord[] = (buildingRes.data ?? []).map(
      (row: Record<string, unknown>) => {
        const bldRel = row.buildings as { name?: string; building_type?: BuildingType } | null;
        return {
          id: String(row.id),
          organizationId: String(row.organization_id),
          buildingId: String(row.building_id),
          buildingName: bldRel?.name ?? String(row.building_id),
          buildingType: bldRel?.building_type ?? 'apartment',
          role: row.role as BuildingMembershipRecord['role'],
          isActive: Boolean(row.is_active),
        };
      }
    );

    const authorizedRoles = resolveAuthorizedRoles(
      profile,
      organizationMemberships,
      buildingMemberships
    );
    const organizations = buildOrganizationSummaries(
      organizationMemberships,
      buildingMemberships
    );

    return {
      profile,
      organizationMemberships,
      buildingMemberships,
      authorizedRoles,
      organizations,
      schemaSyncWarning: profile
        ? null
        : 'Authenticated session active, but no synced public.profiles row was returned yet.',
    };
  } catch (err) {
    return {
      profile: null,
      organizationMemberships: [],
      buildingMemberships: [],
      authorizedRoles: [],
      organizations: [],
      schemaSyncWarning:
        err instanceof Error ? err.message : 'Unable to load backend authorization state.',
    };
  }
}

/**
 * Accepts an organization or building invitation through the backend RPC
 * `public.accept_organization_invitation(raw_token)`.
 * Users can never grant roles to themselves directly.
 */
export async function acceptOrganizationInvitation(
  rawToken: string,
  clientOverride?: SupabaseClient | null
): Promise<AuthActionResult<{ organizationId: string }>> {
  const trimmed = rawToken.trim();
  if (trimmed.length < 16) {
    return { ok: false, error: 'Invitation token is invalid or too short.' };
  }

  const client = clientOverride !== undefined ? clientOverride : getSupabaseClient();
  if (!client) {
    return { ok: false, error: 'Supabase client is not configured.' };
  }

  try {
    const { data, error } = await client.rpc('accept_organization_invitation', {
      raw_token: trimmed,
    });

    if (error || !data) {
      return {
        ok: false,
        error: error?.message ?? 'Unable to accept invitation.',
      };
    }

    return { ok: true, data: { organizationId: String(data) } };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to accept invitation.',
    };
  }
}
