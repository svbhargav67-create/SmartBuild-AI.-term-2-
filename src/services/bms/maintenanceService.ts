import type { SupabaseClient } from '@supabase/supabase-js';
import {
  formatSupabaseError,
  isValidUuid,
  normalizePagination,
  resolveBmsClient,
} from './helpers.ts';
import type {
  AssignmentStatusDb,
  ComplaintCategoryDb,
  ComplaintPriorityDb,
  MaintenanceAssignmentRecord,
  PaginatedResult,
  PaginationParams,
  ServiceResult,
  WorkOrderRecord,
  WorkOrderStatusDb,
} from './types.ts';

function mapWorkOrder(row: Record<string, unknown>): WorkOrderRecord {
  return {
    id: String(row.id),
    organizationId: String(row.organization_id),
    buildingId: String(row.building_id),
    complaintId: row.complaint_id ? String(row.complaint_id) : null,
    title: String(row.title),
    description: String(row.description),
    category: row.category as ComplaintCategoryDb,
    priority: row.priority as ComplaintPriorityDb,
    status: row.status as WorkOrderStatusDb,
    scheduledFor: row.scheduled_for ? String(row.scheduled_for) : null,
    completedAt: row.completed_at ? String(row.completed_at) : null,
    createdByUserId: String(row.created_by_user_id),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapAssignment(row: Record<string, unknown>): MaintenanceAssignmentRecord {
  return {
    id: String(row.id),
    organizationId: String(row.organization_id),
    buildingId: String(row.building_id),
    workOrderId: String(row.work_order_id),
    assignedToUserId: String(row.assigned_to_user_id),
    assignedByUserId: String(row.assigned_by_user_id),
    assignmentStatus: row.assignment_status as AssignmentStatusDb,
    notes: row.notes ? String(row.notes) : null,
    respondedAt: row.responded_at ? String(row.responded_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function listWorkOrders(
  organizationId: string,
  buildingId: string | null,
  filters?: { status?: WorkOrderStatusDb | 'all' },
  pagination?: PaginationParams,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<PaginatedResult<WorkOrderRecord>>> {
  if (!isValidUuid(organizationId)) {
    return { ok: false, error: 'Valid organization ID is required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { page, pageSize, from, to } = normalizePagination(pagination);

  let query = client
    .from('maintenance_work_orders')
    .select(
      'id, organization_id, building_id, complaint_id, title, description, category, priority, status, scheduled_for, completed_at, created_by_user_id, created_at, updated_at',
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
    const formatted = formatSupabaseError(error, 'Failed to load maintenance work orders.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  const items = (data ?? []).map((row) => mapWorkOrder(row as Record<string, unknown>));
  const total = count ?? items.length;
  return { ok: true, data: { items, total, page, pageSize, hasMore: from + items.length < total } };
}

export async function createWorkOrder(
  input: {
    organizationId: string;
    buildingId: string;
    complaintId?: string | null;
    title: string;
    description: string;
    category: ComplaintCategoryDb;
    priority: ComplaintPriorityDb;
    scheduledFor?: string | null;
    createdByUserId: string;
  },
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<WorkOrderRecord>> {
  if (
    !isValidUuid(input.organizationId) ||
    !isValidUuid(input.buildingId) ||
    !isValidUuid(input.createdByUserId)
  ) {
    return { ok: false, error: 'Valid organization, building, and creator IDs are required.' };
  }
  if (input.title.trim().length < 3 || input.description.trim().length < 3) {
    return { ok: false, error: 'Work order title and description must be at least 3 characters.' };
  }

  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { data, error } = await client
    .from('maintenance_work_orders')
    .insert({
      organization_id: input.organizationId,
      building_id: input.buildingId,
      complaint_id: input.complaintId && isValidUuid(input.complaintId) ? input.complaintId : null,
      title: input.title.trim(),
      description: input.description.trim(),
      category: input.category,
      priority: input.priority,
      status: 'open',
      scheduled_for: input.scheduledFor || null,
      created_by_user_id: input.createdByUserId,
    })
    .select(
      'id, organization_id, building_id, complaint_id, title, description, category, priority, status, scheduled_for, completed_at, created_by_user_id, created_at, updated_at'
    )
    .single();

  if (error || !data) {
    const formatted = formatSupabaseError(error, 'Failed to create work order.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return { ok: true, data: mapWorkOrder(data as Record<string, unknown>) };
}

export async function updateWorkOrder(
  organizationId: string,
  buildingId: string,
  workOrderId: string,
  patch: {
    status?: WorkOrderStatusDb;
    priority?: ComplaintPriorityDb;
  },
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<WorkOrderRecord>> {
  if (
    !isValidUuid(organizationId) ||
    !isValidUuid(buildingId) ||
    !isValidUuid(workOrderId)
  ) {
    return { ok: false, error: 'Valid organization, building, and work order IDs are required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const payload: Record<string, unknown> = {};
  if (patch.status !== undefined) {
    payload.status = patch.status;
    if (patch.status === 'completed') {
      payload.completed_at = new Date().toISOString();
    }
  }
  if (patch.priority !== undefined) {
    payload.priority = patch.priority;
  }

  const { data, error } = await client
    .from('maintenance_work_orders')
    .update(payload)
    .eq('id', workOrderId)
    .eq('organization_id', organizationId)
    .eq('building_id', buildingId)
    .select(
      'id, organization_id, building_id, complaint_id, title, description, category, priority, status, scheduled_for, completed_at, created_by_user_id, created_at, updated_at'
    )
    .single();

  if (error || !data) {
    const formatted = formatSupabaseError(error, 'Failed to update work order.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return { ok: true, data: mapWorkOrder(data as Record<string, unknown>) };
}

export async function listMaintenanceAssignments(
  organizationId: string,
  buildingId: string | null,
  workOrderId?: string,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<MaintenanceAssignmentRecord[]>> {
  if (!isValidUuid(organizationId)) {
    return { ok: false, error: 'Valid organization ID is required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  let query = client
    .from('maintenance_assignments')
    .select(
      'id, organization_id, building_id, work_order_id, assigned_to_user_id, assigned_by_user_id, assignment_status, notes, responded_at, created_at, updated_at'
    )
    .eq('organization_id', organizationId);

  if (buildingId && isValidUuid(buildingId)) {
    query = query.eq('building_id', buildingId);
  }
  if (workOrderId && isValidUuid(workOrderId)) {
    query = query.eq('work_order_id', workOrderId);
  }

  const { data, error } = await query.order('created_at', { ascending: false });

  if (error) {
    const formatted = formatSupabaseError(error, 'Failed to load maintenance assignments.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return {
    ok: true,
    data: (data ?? []).map((row) => mapAssignment(row as Record<string, unknown>)),
  };
}

export async function assignStaffToWorkOrder(
  input: {
    organizationId: string;
    buildingId: string;
    workOrderId: string;
    assignedToUserId: string;
    assignedByUserId: string;
    notes?: string;
  },
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<MaintenanceAssignmentRecord>> {
  if (
    !isValidUuid(input.organizationId) ||
    !isValidUuid(input.buildingId) ||
    !isValidUuid(input.workOrderId) ||
    !isValidUuid(input.assignedToUserId) ||
    !isValidUuid(input.assignedByUserId)
  ) {
    return { ok: false, error: 'Valid organization, building, work order, and staff user IDs are required.' };
  }

  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { data, error } = await client
    .from('maintenance_assignments')
    .insert({
      organization_id: input.organizationId,
      building_id: input.buildingId,
      work_order_id: input.workOrderId,
      assigned_to_user_id: input.assignedToUserId,
      assigned_by_user_id: input.assignedByUserId,
      assignment_status: 'pending',
      notes: input.notes?.trim() || null,
    })
    .select(
      'id, organization_id, building_id, work_order_id, assigned_to_user_id, assigned_by_user_id, assignment_status, notes, responded_at, created_at, updated_at'
    )
    .single();

  if (error || !data) {
    const formatted = formatSupabaseError(error, 'Failed to assign maintenance staff.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return { ok: true, data: mapAssignment(data as Record<string, unknown>) };
}

/**
 * Updates only assignment_status, notes, and responded_at so Maintenance Staff
 * updates comply with D2 trigger `trg_maintenance_assignments_protect_scope`.
 */
export async function respondToMaintenanceAssignment(
  organizationId: string,
  buildingId: string,
  assignmentId: string,
  status: Extract<AssignmentStatusDb, 'accepted' | 'rejected' | 'completed'>,
  notes?: string,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<MaintenanceAssignmentRecord>> {
  if (
    !isValidUuid(organizationId) ||
    !isValidUuid(buildingId) ||
    !isValidUuid(assignmentId)
  ) {
    return { ok: false, error: 'Valid organization, building, and assignment IDs are required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { data, error } = await client
    .from('maintenance_assignments')
    .update({
      assignment_status: status,
      notes: notes?.trim() || null,
      responded_at: new Date().toISOString(),
    })
    .eq('id', assignmentId)
    .eq('organization_id', organizationId)
    .eq('building_id', buildingId)
    .select(
      'id, organization_id, building_id, work_order_id, assigned_to_user_id, assigned_by_user_id, assignment_status, notes, responded_at, created_at, updated_at'
    )
    .single();

  if (error || !data) {
    const formatted = formatSupabaseError(error, 'Failed to update assignment response.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return { ok: true, data: mapAssignment(data as Record<string, unknown>) };
}
