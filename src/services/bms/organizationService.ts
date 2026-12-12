import type { SupabaseClient } from '@supabase/supabase-js';
import type { BuildingType } from '../../types/organization.ts';
import {
  formatSupabaseError,
  generateRandomHex,
  isValidCurrencyCode,
  isValidUuid,
  normalizePagination,
  resolveBmsClient,
  sha256Hex,
} from './helpers.ts';
import {
  VALID_BUILDING_TYPES,
  type BuildingDetail,
  type BuildingMembershipListItem,
  type BuildingRoleDb,
  type OrganizationDetail,
  type OrganizationInvitationRecord,
  type OrgMembershipListItem,
  type OrgRoleDb,
  type PaginatedResult,
  type PaginationParams,
  type ResidentRecord,
  type ServiceResult,
  type UnitRecord,
} from './types.ts';

// ---------------------------------------------------------------------------
// Organizations
// ---------------------------------------------------------------------------

export interface CreateOrganizationOnboardingInput {
  name: string;
  organizationType: string;
  currencyCode: string;
  contactEmail?: string;
  contactPhone?: string;
  address?: string;
}

/**
 * Atomically creates a brand-new organization and assigns the authenticated
 * caller as its initial `organization_owner` via the SECURITY DEFINER RPC
 * `public.create_organization_with_owner`.
 *
 * Never passes a client user ID or role, never bypasses RLS, and never
 * attaches the caller to an existing organization.
 */
export async function createOrganizationWithOwner(
  input: CreateOrganizationOnboardingInput,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<{ organizationId: string }>> {
  const name = input.name.trim();
  const organizationType = input.organizationType.trim();
  const currencyCode = input.currencyCode.trim().toUpperCase();
  const contactEmail = input.contactEmail?.trim() || null;
  const contactPhone = input.contactPhone?.trim() || null;
  const address = input.address?.trim() || null;

  if (name.length < 2) {
    return { ok: false, error: 'Organization name must be at least 2 characters.' };
  }
  if (organizationType.length < 2) {
    return { ok: false, error: 'Organization type must be at least 2 characters.' };
  }
  if (!isValidCurrencyCode(currencyCode)) {
    return {
      ok: false,
      error: 'Currency code must be a valid 3-letter ISO-4217 code (e.g., INR, USD).',
    };
  }
  if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
    return { ok: false, error: 'Please provide a valid contact email address.' };
  }

  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { data, error } = await client.rpc('create_organization_with_owner', {
    p_name: name,
    p_organization_type: organizationType,
    p_currency_code: currencyCode,
    p_contact_email: contactEmail,
    p_contact_phone: contactPhone,
    p_address: address,
  });

  if (error || !data) {
    const formatted = formatSupabaseError(error, 'Failed to register organization.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return { ok: true, data: { organizationId: String(data) } };
}

export async function fetchOrganizationDetail(
  organizationId: string,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<OrganizationDetail>> {
  if (!isValidUuid(organizationId)) {
    return { ok: false, error: 'Valid organization ID is required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { data, error } = await client
    .from('organizations')
    .select(
      'id, name, organization_type, currency_code, contact_email, contact_phone, address, is_active, created_at, updated_at'
    )
    .eq('id', organizationId)
    .maybeSingle();

  if (error) {
    const formatted = formatSupabaseError(error, 'Failed to load organization details.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }
  if (!data) {
    return { ok: false, error: 'Organization not found or not accessible.' };
  }

  return {
    ok: true,
    data: {
      id: String(data.id),
      name: String(data.name),
      organizationType: String(data.organization_type),
      currencyCode: String(data.currency_code).trim(),
      contactEmail: String(data.contact_email),
      contactPhone: data.contact_phone ? String(data.contact_phone) : null,
      address: data.address ? String(data.address) : null,
      isActive: Boolean(data.is_active),
      createdAt: String(data.created_at),
      updatedAt: String(data.updated_at),
    },
  };
}

export async function updateOrganizationProfile(
  organizationId: string,
  patch: {
    name?: string;
    organizationType?: string;
    contactEmail?: string;
    contactPhone?: string | null;
    address?: string | null;
  },
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<OrganizationDetail>> {
  if (!isValidUuid(organizationId)) {
    return { ok: false, error: 'Valid organization ID is required.' };
  }
  if (patch.name !== undefined && patch.name.trim().length < 2) {
    return { ok: false, error: 'Organization name must be at least 2 characters.' };
  }
  if (patch.organizationType !== undefined && patch.organizationType.trim().length < 2) {
    return { ok: false, error: 'Organization type must be at least 2 characters.' };
  }
  if (patch.contactEmail !== undefined && !patch.contactEmail.includes('@')) {
    return { ok: false, error: 'Please provide a valid contact email.' };
  }

  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const updatePayload: Record<string, unknown> = {};
  if (patch.name !== undefined) updatePayload.name = patch.name.trim();
  if (patch.organizationType !== undefined)
    updatePayload.organization_type = patch.organizationType.trim();
  if (patch.contactEmail !== undefined) updatePayload.contact_email = patch.contactEmail.trim();
  if (patch.contactPhone !== undefined)
    updatePayload.contact_phone = patch.contactPhone?.trim() || null;
  if (patch.address !== undefined) updatePayload.address = patch.address?.trim() || null;

  const { data, error } = await client
    .from('organizations')
    .update(updatePayload)
    .eq('id', organizationId)
    .select(
      'id, name, organization_type, currency_code, contact_email, contact_phone, address, is_active, created_at, updated_at'
    )
    .single();

  if (error || !data) {
    const formatted = formatSupabaseError(error, 'Failed to update organization settings.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return {
    ok: true,
    data: {
      id: String(data.id),
      name: String(data.name),
      organizationType: String(data.organization_type),
      currencyCode: String(data.currency_code).trim(),
      contactEmail: String(data.contact_email),
      contactPhone: data.contact_phone ? String(data.contact_phone) : null,
      address: data.address ? String(data.address) : null,
      isActive: Boolean(data.is_active),
      createdAt: String(data.created_at),
      updatedAt: String(data.updated_at),
    },
  };
}

// ---------------------------------------------------------------------------
// Buildings
// ---------------------------------------------------------------------------

function mapBuildingRow(row: Record<string, unknown>): BuildingDetail {
  return {
    id: String(row.id),
    organizationId: String(row.organization_id),
    name: String(row.name),
    buildingType: row.building_type as BuildingType,
    floorsCount: Number(row.floors_count),
    unitsCount: Number(row.units_count),
    totalCapacity: Number(row.total_capacity),
    address: String(row.address),
    contactEmail: row.contact_email ? String(row.contact_email) : null,
    contactPhone: row.contact_phone ? String(row.contact_phone) : null,
    currencyCode: String(row.currency_code).trim(),
    isActive: Boolean(row.is_active),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function listBuildings(
  organizationId: string,
  pagination?: PaginationParams,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<PaginatedResult<BuildingDetail>>> {
  if (!isValidUuid(organizationId)) {
    return { ok: false, error: 'Valid organization ID is required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { page, pageSize, from, to } = normalizePagination(pagination);

  const { data, error, count } = await client
    .from('buildings')
    .select(
      'id, organization_id, name, building_type, floors_count, units_count, total_capacity, address, contact_email, contact_phone, currency_code, is_active, created_at, updated_at',
      { count: 'exact' }
    )
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: false })
    .range(from, to);

  if (error) {
    const formatted = formatSupabaseError(error, 'Failed to load buildings.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  const items = (data ?? []).map((row) => mapBuildingRow(row as Record<string, unknown>));
  const total = count ?? items.length;
  return {
    ok: true,
    data: { items, total, page, pageSize, hasMore: from + items.length < total },
  };
}

export interface CreateBuildingInput {
  organizationId: string;
  name: string;
  buildingType: BuildingType;
  floorsCount: number;
  unitsCount: number;
  totalCapacity: number;
  address: string;
  currencyCode: string;
  contactEmail?: string;
  contactPhone?: string;
}

export const BUILDINGS_ACTIVE_NAME_UNIQUE_INDEX = 'idx_buildings_org_active_name_unique';

function isDuplicateActiveBuildingNameError(
  error:
    | { code?: string; message?: string; details?: string | null; hint?: string | null }
    | null
    | undefined
): boolean {
  if (!error || error.code !== '23505') return false;
  const combined = `${error.message ?? ''} ${error.details ?? ''} ${error.hint ?? ''}`;
  return combined.includes(BUILDINGS_ACTIVE_NAME_UNIQUE_INDEX);
}

export async function createBuilding(
  input: CreateBuildingInput,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<BuildingDetail>> {
  const trimmedName = input.name.trim();
  if (!isValidUuid(input.organizationId)) {
    return { ok: false, error: 'Valid organization ID is required.' };
  }
  if (trimmedName.length < 2) {
    return { ok: false, error: 'Building name must be at least 2 characters.' };
  }
  if (!VALID_BUILDING_TYPES.includes(input.buildingType)) {
    return {
      ok: false,
      error: `Building type "${input.buildingType}" is not supported by the current database schema.`,
    };
  }
  if (input.floorsCount < 1 || input.unitsCount < 1 || input.totalCapacity < 1) {
    return { ok: false, error: 'Floors, units, and total capacity must each be at least 1.' };
  }
  if (input.address.trim().length < 3) {
    return { ok: false, error: 'Building address is required.' };
  }
  if (!isValidCurrencyCode(input.currencyCode)) {
    return { ok: false, error: 'Currency code must be a valid 3-letter ISO-4217 code (e.g., INR, USD).' };
  }

  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { data, error } = await client
    .from('buildings')
    .insert({
      organization_id: input.organizationId,
      name: trimmedName,
      building_type: input.buildingType,
      floors_count: Math.floor(input.floorsCount),
      units_count: Math.floor(input.unitsCount),
      total_capacity: Math.floor(input.totalCapacity),
      address: input.address.trim(),
      currency_code: input.currencyCode.trim().toUpperCase(),
      contact_email: input.contactEmail?.trim() || null,
      contact_phone: input.contactPhone?.trim() || null,
    })
    .select(
      'id, organization_id, name, building_type, floors_count, units_count, total_capacity, address, contact_email, contact_phone, currency_code, is_active, created_at, updated_at'
    )
    .single();

  if (error || !data) {
    if (isDuplicateActiveBuildingNameError(error)) {
      return {
        ok: false,
        code: '23505',
        error: `An active building named '${trimmedName}' already exists in this organization.`,
      };
    }
    const formatted = formatSupabaseError(error, 'Failed to create building.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return { ok: true, data: mapBuildingRow(data as Record<string, unknown>) };
}

// ---------------------------------------------------------------------------
// Units & Rooms
// ---------------------------------------------------------------------------

export async function listUnits(
  organizationId: string,
  buildingId: string,
  pagination?: PaginationParams,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<PaginatedResult<UnitRecord>>> {
  if (!isValidUuid(organizationId) || !isValidUuid(buildingId)) {
    return { ok: false, error: 'Valid organization ID and building ID are required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { page, pageSize, from, to } = normalizePagination(pagination);

  const { data, error, count } = await client
    .from('units')
    .select('id, organization_id, building_id, unit_code, floor_number, capacity, is_occupied, created_at', {
      count: 'exact',
    })
    .eq('organization_id', organizationId)
    .eq('building_id', buildingId)
    .order('floor_number', { ascending: true })
    .order('unit_code', { ascending: true })
    .range(from, to);

  if (error) {
    const formatted = formatSupabaseError(error, 'Failed to load units.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  const items: UnitRecord[] = (data ?? []).map((row: Record<string, unknown>) => ({
    id: String(row.id),
    organizationId: String(row.organization_id),
    buildingId: String(row.building_id),
    unitCode: String(row.unit_code),
    floorNumber: Number(row.floor_number),
    capacity: Number(row.capacity),
    isOccupied: Boolean(row.is_occupied),
    createdAt: String(row.created_at),
  }));
  const total = count ?? items.length;
  return { ok: true, data: { items, total, page, pageSize, hasMore: from + items.length < total } };
}

export async function createUnit(
  input: {
    organizationId: string;
    buildingId: string;
    unitCode: string;
    floorNumber: number;
    capacity: number;
  },
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<UnitRecord>> {
  if (!isValidUuid(input.organizationId) || !isValidUuid(input.buildingId)) {
    return { ok: false, error: 'Valid organization ID and building ID are required.' };
  }
  if (input.unitCode.trim().length < 1) {
    return { ok: false, error: 'Unit/room code is required.' };
  }
  if (input.capacity < 1) {
    return { ok: false, error: 'Unit capacity must be at least 1.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { data, error } = await client
    .from('units')
    .insert({
      organization_id: input.organizationId,
      building_id: input.buildingId,
      unit_code: input.unitCode.trim(),
      floor_number: Math.floor(input.floorNumber),
      capacity: Math.floor(input.capacity),
      is_occupied: false,
    })
    .select('id, organization_id, building_id, unit_code, floor_number, capacity, is_occupied, created_at')
    .single();

  if (error || !data) {
    const formatted = formatSupabaseError(error, 'Failed to create unit.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return {
    ok: true,
    data: {
      id: String(data.id),
      organizationId: String(data.organization_id),
      buildingId: String(data.building_id),
      unitCode: String(data.unit_code),
      floorNumber: Number(data.floor_number),
      capacity: Number(data.capacity),
      isOccupied: Boolean(data.is_occupied),
      createdAt: String(data.created_at),
    },
  };
}

export async function updateUnitOccupancy(
  organizationId: string,
  buildingId: string,
  unitId: string,
  isOccupied: boolean,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<UnitRecord>> {
  if (!isValidUuid(organizationId) || !isValidUuid(buildingId) || !isValidUuid(unitId)) {
    return { ok: false, error: 'Valid organization, building, and unit IDs are required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { data, error } = await client
    .from('units')
    .update({ is_occupied: isOccupied })
    .eq('id', unitId)
    .eq('organization_id', organizationId)
    .eq('building_id', buildingId)
    .select('id, organization_id, building_id, unit_code, floor_number, capacity, is_occupied, created_at')
    .single();

  if (error || !data) {
    const formatted = formatSupabaseError(error, 'Failed to update unit occupancy.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return {
    ok: true,
    data: {
      id: String(data.id),
      organizationId: String(data.organization_id),
      buildingId: String(data.building_id),
      unitCode: String(data.unit_code),
      floorNumber: Number(data.floor_number),
      capacity: Number(data.capacity),
      isOccupied: Boolean(data.is_occupied),
      createdAt: String(data.created_at),
    },
  };
}

// ---------------------------------------------------------------------------
// Residents & Students
// ---------------------------------------------------------------------------

export async function listResidents(
  organizationId: string,
  buildingId: string,
  pagination?: PaginationParams,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<PaginatedResult<ResidentRecord>>> {
  if (!isValidUuid(organizationId) || !isValidUuid(buildingId)) {
    return { ok: false, error: 'Valid organization ID and building ID are required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { page, pageSize, from, to } = normalizePagination(pagination);

  const { data, error, count } = await client
    .from('residents')
    .select(
      'id, organization_id, building_id, unit_id, user_id, resident_type, move_in_date, move_out_date, is_active, created_at',
      { count: 'exact' }
    )
    .eq('organization_id', organizationId)
    .eq('building_id', buildingId)
    .order('created_at', { ascending: false })
    .range(from, to);

  if (error) {
    const formatted = formatSupabaseError(error, 'Failed to load residents.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  const items: ResidentRecord[] = (data ?? []).map((row: Record<string, unknown>) => ({
    id: String(row.id),
    organizationId: String(row.organization_id),
    buildingId: String(row.building_id),
    unitId: String(row.unit_id),
    userId: String(row.user_id),
    residentType: row.resident_type as 'resident' | 'student',
    moveInDate: String(row.move_in_date),
    moveOutDate: row.move_out_date ? String(row.move_out_date) : null,
    isActive: Boolean(row.is_active),
    createdAt: String(row.created_at),
  }));
  const total = count ?? items.length;
  return { ok: true, data: { items, total, page, pageSize, hasMore: from + items.length < total } };
}

// ---------------------------------------------------------------------------
// Memberships (Staff & Org Roles)
// ---------------------------------------------------------------------------

export async function listOrganizationMemberships(
  organizationId: string,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<OrgMembershipListItem[]>> {
  if (!isValidUuid(organizationId)) {
    return { ok: false, error: 'Valid organization ID is required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { data, error } = await client
    .from('organization_memberships')
    .select('id, organization_id, user_id, role, is_active, created_at')
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: false });

  if (error) {
    const formatted = formatSupabaseError(error, 'Failed to load organization memberships.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  const items: OrgMembershipListItem[] = (data ?? []).map((row: Record<string, unknown>) => ({
    id: String(row.id),
    organizationId: String(row.organization_id),
    userId: String(row.user_id),
    role: row.role as OrgRoleDb,
    isActive: Boolean(row.is_active),
    createdAt: String(row.created_at),
  }));

  return { ok: true, data: items };
}

export async function listBuildingMemberships(
  organizationId: string,
  buildingId: string,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<BuildingMembershipListItem[]>> {
  if (!isValidUuid(organizationId) || !isValidUuid(buildingId)) {
    return { ok: false, error: 'Valid organization ID and building ID are required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { data, error } = await client
    .from('building_memberships')
    .select('id, organization_id, building_id, user_id, role, is_active, created_at')
    .eq('organization_id', organizationId)
    .eq('building_id', buildingId)
    .order('created_at', { ascending: false });

  if (error) {
    const formatted = formatSupabaseError(error, 'Failed to load building memberships.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  const items: BuildingMembershipListItem[] = (data ?? []).map((row: Record<string, unknown>) => ({
    id: String(row.id),
    organizationId: String(row.organization_id),
    buildingId: String(row.building_id),
    userId: String(row.user_id),
    role: row.role as BuildingRoleDb,
    isActive: Boolean(row.is_active),
    createdAt: String(row.created_at),
  }));

  return { ok: true, data: items };
}

// ---------------------------------------------------------------------------
// Organization Invitations (D3)
// ---------------------------------------------------------------------------

export async function listOrganizationInvitations(
  organizationId: string,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<OrganizationInvitationRecord[]>> {
  if (!isValidUuid(organizationId)) {
    return { ok: false, error: 'Valid organization ID is required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { data, error } = await client
    .from('organization_invitations')
    .select(
      'id, organization_id, building_id, invited_email, org_role, building_role, status, invited_by_user_id, accepted_by_user_id, expires_at, accepted_at, created_at'
    )
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: false });

  if (error) {
    const formatted = formatSupabaseError(error, 'Failed to load invitations.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  const items: OrganizationInvitationRecord[] = (data ?? []).map(
    (row: Record<string, unknown>) => ({
      id: String(row.id),
      organizationId: String(row.organization_id),
      buildingId: row.building_id ? String(row.building_id) : null,
      invitedEmail: String(row.invited_email),
      orgRole: (row.org_role as OrgRoleDb | null) ?? null,
      buildingRole: (row.building_role as BuildingRoleDb | null) ?? null,
      status: row.status as OrganizationInvitationRecord['status'],
      invitedByUserId: String(row.invited_by_user_id),
      acceptedByUserId: row.accepted_by_user_id ? String(row.accepted_by_user_id) : null,
      expiresAt: String(row.expires_at),
      acceptedAt: row.accepted_at ? String(row.accepted_at) : null,
      createdAt: String(row.created_at),
    })
  );

  return { ok: true, data: items };
}

export async function createOrganizationInvitation(
  input: {
    organizationId: string;
    invitedByUserId: string;
    invitedEmail: string;
    scope: 'organization' | 'building';
    orgRole?: OrgRoleDb;
    buildingId?: string;
    buildingRole?: BuildingRoleDb;
    expiresInDays?: number;
  },
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<{ invitation: OrganizationInvitationRecord; rawToken: string }>> {
  if (!isValidUuid(input.organizationId) || !isValidUuid(input.invitedByUserId)) {
    return { ok: false, error: 'Valid organization ID and inviter user ID are required.' };
  }
  const email = input.invitedEmail.trim().toLowerCase();
  if (!email.includes('@') || email.length < 5) {
    return { ok: false, error: 'Please provide a valid email address to invite.' };
  }

  // Enforce D3 scope constraint before hitting PostgreSQL
  if (input.scope === 'organization') {
    if (!input.orgRole) {
      return { ok: false, error: 'Select an organization role for an organization-level invitation.' };
    }
  } else {
    if (!input.buildingId || !isValidUuid(input.buildingId) || !input.buildingRole) {
      return { ok: false, error: 'Select both a building and a building role for a building-level invitation.' };
    }
  }

  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const rawToken = generateRandomHex(24);
  let tokenHash: string;
  try {
    tokenHash = await sha256Hex(rawToken);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to hash invitation token.',
    };
  }

  const days = Math.min(30, Math.max(1, Math.floor(input.expiresInDays ?? 7)));
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

  const { data, error } = await client
    .from('organization_invitations')
    .insert({
      organization_id: input.organizationId,
      building_id: input.scope === 'building' ? input.buildingId : null,
      invited_email: email,
      org_role: input.scope === 'organization' ? input.orgRole : null,
      building_role: input.scope === 'building' ? input.buildingRole : null,
      token_hash: tokenHash,
      status: 'pending',
      invited_by_user_id: input.invitedByUserId,
      accepted_by_user_id: null,
      accepted_at: null,
      expires_at: expiresAt,
    })
    .select(
      'id, organization_id, building_id, invited_email, org_role, building_role, status, invited_by_user_id, accepted_by_user_id, expires_at, accepted_at, created_at'
    )
    .single();

  if (error || !data) {
    const formatted = formatSupabaseError(error, 'Failed to create invitation.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return {
    ok: true,
    data: {
      rawToken,
      invitation: {
        id: String(data.id),
        organizationId: String(data.organization_id),
        buildingId: data.building_id ? String(data.building_id) : null,
        invitedEmail: String(data.invited_email),
        orgRole: (data.org_role as OrgRoleDb | null) ?? null,
        buildingRole: (data.building_role as BuildingRoleDb | null) ?? null,
        status: data.status as OrganizationInvitationRecord['status'],
        invitedByUserId: String(data.invited_by_user_id),
        acceptedByUserId: data.accepted_by_user_id ? String(data.accepted_by_user_id) : null,
        expiresAt: String(data.expires_at),
        acceptedAt: data.accepted_at ? String(data.accepted_at) : null,
        createdAt: String(data.created_at),
      },
    },
  };
}

export async function revokeOrganizationInvitation(
  organizationId: string,
  invitationId: string,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<void>> {
  if (!isValidUuid(organizationId) || !isValidUuid(invitationId)) {
    return { ok: false, error: 'Valid organization ID and invitation ID are required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { error } = await client
    .from('organization_invitations')
    .update({ status: 'revoked' })
    .eq('id', invitationId)
    .eq('organization_id', organizationId);

  if (error) {
    const formatted = formatSupabaseError(error, 'Failed to revoke invitation.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }
  return { ok: true };
}
