import type { SupabaseClient } from '@supabase/supabase-js';
import {
  formatSupabaseError,
  generateVisitorPassCode,
  isValidUuid,
  normalizePagination,
  resolveBmsClient,
} from './helpers.ts';
import type {
  PaginatedResult,
  PaginationParams,
  ServiceResult,
  VisitorRecord,
  VisitorStatusDb,
} from './types.ts';

function mapVisitor(row: Record<string, unknown>): VisitorRecord {
  return {
    id: String(row.id),
    organizationId: String(row.organization_id),
    buildingId: String(row.building_id),
    unitId: row.unit_id ? String(row.unit_id) : null,
    hostResidentId: row.host_resident_id ? String(row.host_resident_id) : null,
    visitorName: String(row.visitor_name),
    visitorPhone: row.visitor_phone ? String(row.visitor_phone) : null,
    purpose: String(row.purpose),
    passCode: String(row.pass_code),
    status: row.status as VisitorStatusDb,
    loggedByUserId: String(row.logged_by_user_id),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function listVisitors(
  organizationId: string,
  buildingId: string | null,
  filters?: { status?: VisitorStatusDb | 'all' },
  pagination?: PaginationParams,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<PaginatedResult<VisitorRecord>>> {
  if (!isValidUuid(organizationId)) {
    return { ok: false, error: 'Valid organization ID is required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { page, pageSize, from, to } = normalizePagination(pagination);

  let query = client
    .from('visitors')
    .select(
      'id, organization_id, building_id, unit_id, host_resident_id, visitor_name, visitor_phone, purpose, pass_code, status, logged_by_user_id, created_at, updated_at',
      { count: 'exact' }
    )
    .eq('organization_id', organizationId);

  if (buildingId && isValidUuid(buildingId)) {
    query = query.eq('building_id', buildingId);
  }
  if (filters?.status && filters.status !== 'all') {
    query = query.eq('status', filters.status);
  }

  const { data, error, count } = await query
    .order('created_at', { ascending: false })
    .range(from, to);

  if (error) {
    const formatted = formatSupabaseError(error, 'Failed to load visitor records.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  const items = (data ?? []).map((row) => mapVisitor(row as Record<string, unknown>));
  const total = count ?? items.length;
  return { ok: true, data: { items, total, page, pageSize, hasMore: from + items.length < total } };
}

export async function createVisitor(
  input: {
    organizationId: string;
    buildingId: string;
    unitId?: string | null;
    hostResidentId?: string | null;
    visitorName: string;
    visitorPhone?: string;
    purpose: string;
    status: VisitorStatusDb;
    loggedByUserId: string;
    isResidentSelfRegistration?: boolean;
  },
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<VisitorRecord>> {
  if (
    !isValidUuid(input.organizationId) ||
    !isValidUuid(input.buildingId) ||
    !isValidUuid(input.loggedByUserId)
  ) {
    return { ok: false, error: 'Valid organization, building, and actor user IDs are required.' };
  }
  if (input.visitorName.trim().length < 2) {
    return { ok: false, error: 'Visitor name must be at least 2 characters.' };
  }
  if (input.purpose.trim().length < 2) {
    return { ok: false, error: 'Visit purpose is required.' };
  }

  // Matches D2 visitors_insert RLS: residents/students can ONLY create pre_approved visitors
  const effectiveStatus: VisitorStatusDb = input.isResidentSelfRegistration
    ? 'pre_approved'
    : input.status;

  if (input.isResidentSelfRegistration && !isValidUuid(input.hostResidentId)) {
    return {
      ok: false,
      error: 'A linked resident profile is required to pre-approve a visitor.',
    };
  }

  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { data, error } = await client
    .from('visitors')
    .insert({
      organization_id: input.organizationId,
      building_id: input.buildingId,
      unit_id: input.unitId && isValidUuid(input.unitId) ? input.unitId : null,
      host_resident_id:
        input.hostResidentId && isValidUuid(input.hostResidentId) ? input.hostResidentId : null,
      visitor_name: input.visitorName.trim(),
      visitor_phone: input.visitorPhone?.trim() || null,
      purpose: input.purpose.trim(),
      pass_code: generateVisitorPassCode(),
      status: effectiveStatus,
      logged_by_user_id: input.loggedByUserId,
    })
    .select(
      'id, organization_id, building_id, unit_id, host_resident_id, visitor_name, visitor_phone, purpose, pass_code, status, logged_by_user_id, created_at, updated_at'
    )
    .single();

  if (error || !data) {
    const formatted = formatSupabaseError(error, 'Failed to register visitor.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return { ok: true, data: mapVisitor(data as Record<string, unknown>) };
}

export async function updateVisitorStatus(
  organizationId: string,
  buildingId: string,
  visitorId: string,
  status: VisitorStatusDb,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<VisitorRecord>> {
  if (
    !isValidUuid(organizationId) ||
    !isValidUuid(buildingId) ||
    !isValidUuid(visitorId)
  ) {
    return { ok: false, error: 'Valid organization, building, and visitor IDs are required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { data, error } = await client
    .from('visitors')
    .update({ status })
    .eq('id', visitorId)
    .eq('organization_id', organizationId)
    .eq('building_id', buildingId)
    .select(
      'id, organization_id, building_id, unit_id, host_resident_id, visitor_name, visitor_phone, purpose, pass_code, status, logged_by_user_id, created_at, updated_at'
    )
    .single();

  if (error || !data) {
    const formatted = formatSupabaseError(error, 'Failed to update visitor status.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return { ok: true, data: mapVisitor(data as Record<string, unknown>) };
}
