import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseClient } from '../../lib/supabase.ts';
import type { RoleId } from '../../types/roles.ts';
import type {
  BuildingMembershipRecord,
  OrganizationMembershipRecord,
} from '../auth/types.ts';
import type { PaginationParams, ScopedRoleCapabilities } from './types.ts';

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export function resolveBmsClient(clientOverride?: SupabaseClient | null): SupabaseClient | null {
  return clientOverride !== undefined ? clientOverride : getSupabaseClient();
}

export function normalizePagination(params?: PaginationParams): {
  page: number;
  pageSize: number;
  from: number;
  to: number;
} {
  const page = Math.max(1, Math.floor(params?.page ?? 1));
  const pageSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Math.floor(params?.pageSize ?? DEFAULT_PAGE_SIZE))
  );
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  return { page, pageSize, from, to };
}

/**
 * Translates PostgreSQL / PostgREST errors into clear, honest UI messages
 * without leaking internal secrets or pretending an operation succeeded.
 */
export function formatSupabaseError(
  error: { message?: string; code?: string } | null | undefined,
  fallback: string
): { message: string; code?: string } {
  if (!error) return { message: fallback };
  const code = error.code;
  const raw = error.message ?? fallback;

  if (code === '42501' || /row-level security|permission denied/i.test(raw)) {
    return {
      code: code ?? '42501',
      message:
        'Access denied by PostgreSQL Row Level Security. Your account does not have permission for this action in the selected organization or building.',
    };
  }
  if (code === '23505') {
    return {
      code,
      message: 'A record with this unique identifier already exists.',
    };
  }
  if (code === '23503') {
    return {
      code,
      message: 'Referenced organization, building, unit, or resident record was not found or belongs to another scope.',
    };
  }
  return { code, message: raw };
}

/**
 * Formats integer minor units (e.g. paise / cents) using the record's own ISO-4217 currency_code.
 * Never invents a default currency if currency_code is missing.
 */
export function formatMinorCurrency(amountMinor: number, currencyCode: string): string {
  const code = currencyCode.trim().toUpperCase();
  const major = amountMinor / 100;
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(major);
  } catch {
    return `${code} ${major.toFixed(2)}`;
  }
}

export function isValidUuid(value: string | null | undefined): boolean {
  if (!value) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.trim());
}

export function isValidCurrencyCode(code: string): boolean {
  return /^[A-Z]{3}$/.test(code.trim().toUpperCase());
}

export function generateRandomHex(bytesLength = 24): string {
  const bytes = new Uint8Array(bytesLength);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(input: string): Promise<string> {
  const trimmed = input.trim();
  const data = new TextEncoder().encode(trimmed);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  throw new Error('Web Crypto SHA-256 is unavailable in this environment.');
}

export function generateComplaintCode(): string {
  const now = new Date();
  const y = now.getUTCFullYear().toString().slice(-2);
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const suffix = generateRandomHex(3).toUpperCase();
  return `CMP-${y}${m}${d}-${suffix}`;
}

export function generateVisitorPassCode(): string {
  return `VIS-${generateRandomHex(3).toUpperCase()}`;
}

/**
 * Derives UI capability flags strictly from backend-verified PostgreSQL memberships
 * scoped to the active organization and (optional) active building.
 *
 * NOTE: This is ONLY for honest UI navigation & form presentation.
 * Actual enforcement is always performed by PostgreSQL RLS policies.
 */
export function computeScopedCapabilities(params: {
  isPlatformSuperAdmin: boolean;
  organizationMemberships: readonly OrganizationMembershipRecord[];
  buildingMemberships: readonly BuildingMembershipRecord[];
  activeOrganizationId: string | null;
  activeBuildingId: string | null;
}): ScopedRoleCapabilities {
  const roleSet = new Set<RoleId>();

  if (params.isPlatformSuperAdmin) {
    roleSet.add('platform_super_admin');
  }

  for (const om of params.organizationMemberships) {
    if (!om.isActive) continue;
    if (!params.activeOrganizationId || om.organizationId === params.activeOrganizationId) {
      roleSet.add(om.role);
    }
  }

  for (const bm of params.buildingMemberships) {
    if (!bm.isActive) continue;
    const matchesOrg =
      !params.activeOrganizationId || bm.organizationId === params.activeOrganizationId;
    const matchesBuilding =
      !params.activeBuildingId || bm.buildingId === params.activeBuildingId;
    if (matchesOrg && matchesBuilding) {
      roleSet.add(bm.role);
    }
  }

  const roles = Array.from(roleSet);
  const isPlatformSuperAdmin = roleSet.has('platform_super_admin');
  const isOrgOwner = roleSet.has('organization_owner');
  const isBuildingManager = roleSet.has('building_manager');
  const isFinanceManager = roleSet.has('finance_manager');
  const isSecurityGuard = roleSet.has('security_guard');
  const isMaintenanceStaff = roleSet.has('maintenance_staff');
  const isResidentOrStudent = roleSet.has('resident') || roleSet.has('student');

  return {
    roles,
    isPlatformSuperAdmin,
    isOrgOwner,
    isBuildingManager,
    isFinanceManager,
    isSecurityGuard,
    isMaintenanceStaff,
    isResidentOrStudent,
    canManageOrganization: isOrgOwner || isPlatformSuperAdmin,
    canManageBuildings: isOrgOwner || isBuildingManager || isPlatformSuperAdmin,
    canManageComplaints: isOrgOwner || isBuildingManager,
    canManageMaintenance: isOrgOwner || isBuildingManager,
    canManageVisitors: isOrgOwner || isBuildingManager || isSecurityGuard,
    canViewBuildingFinance: isOrgOwner || isFinanceManager,
    // Strictly separated: Finance Manager NEVER inherits SmartBuild SaaS subscription billing
    canViewSubscriptions: isOrgOwner || isPlatformSuperAdmin,
  };
}
