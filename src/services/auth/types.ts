import type { Session, User } from '@supabase/supabase-js';
import type { RoleId } from '../../types/roles.ts';
import type { SupportedLanguageCode } from '../../types/ai.ts';
import type { BuildingType } from '../../types/organization.ts';

export interface UserProfileRecord {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  preferredLanguage: SupportedLanguageCode;
  isPlatformSuperAdmin: boolean;
  createdAt: string;
}

export interface OrganizationMembershipRecord {
  id: string;
  organizationId: string;
  organizationName: string;
  organizationType: string;
  role: Extract<RoleId, 'organization_owner' | 'building_manager' | 'finance_manager'>;
  isActive: boolean;
}

export interface BuildingMembershipRecord {
  id: string;
  organizationId: string;
  buildingId: string;
  buildingName: string;
  buildingType: BuildingType;
  role: Extract<
    RoleId,
    | 'building_manager'
    | 'finance_manager'
    | 'security_guard'
    | 'maintenance_staff'
    | 'resident'
    | 'student'
  >;
  isActive: boolean;
}

export interface OrganizationSummary {
  organizationId: string;
  organizationName: string;
  organizationType: string;
  rolesInOrganization: RoleId[];
}

export interface AuthSessionSnapshot {
  session: Session | null;
  user: User | null;
  profile: UserProfileRecord | null;
  organizationMemberships: OrganizationMembershipRecord[];
  buildingMemberships: BuildingMembershipRecord[];
  /**
   * Backend-verified authorized roles derived strictly from public.profiles,
   * public.organization_memberships, and public.building_memberships.
   * NEVER derived from user_metadata or client role selectors.
   */
  authorizedRoles: RoleId[];
  organizations: OrganizationSummary[];
  schemaSyncWarning: string | null;
}

export interface SignUpInput {
  email: string;
  password: string;
  fullName: string;
  preferredLanguage: SupportedLanguageCode;
  phone?: string;
}

export interface SignInInput {
  email: string;
  password: string;
}

export interface AuthActionResult<T = void> {
  ok: boolean;
  data?: T;
  error?: string;
  requiresEmailConfirmation?: boolean;
}
