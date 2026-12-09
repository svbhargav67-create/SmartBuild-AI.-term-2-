import type { SupabaseClient } from '@supabase/supabase-js';
import type { BuildingType } from '../../types/organization.ts';
import type { SupportedLanguageCode } from '../../types/ai.ts';
import { analyzeComplaintLocally } from '../../features/intelligence/engine/complaintEngine.ts';
import { adaptionClient } from '../adaption/adaptionClient.ts';
import {
  formatSupabaseError,
  generateComplaintCode,
  isValidUuid,
  normalizePagination,
  resolveBmsClient,
} from './helpers.ts';
import type {
  AttachmentKindDb,
  ComplaintAttachmentRecord,
  ComplaintCategoryDb,
  ComplaintPriorityDb,
  ComplaintRecord,
  ComplaintStatusDb,
  PaginatedResult,
  PaginationParams,
  ResolutionFeedbackRecord,
  ServiceResult,
} from './types.ts';

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'audio/mpeg',
  'audio/webm',
  'audio/wav',
]);

function mapComplaintRow(row: Record<string, unknown>): ComplaintRecord {
  return {
    id: String(row.id),
    complaintCode: String(row.complaint_code),
    organizationId: String(row.organization_id),
    buildingId: String(row.building_id),
    unitId: row.unit_id ? String(row.unit_id) : null,
    residentId: row.resident_id ? String(row.resident_id) : null,
    submittedByUserId: String(row.submitted_by_user_id),
    inputModality: (row.input_modality as 'text' | 'voice') ?? 'text',
    language: (row.language as SupportedLanguageCode) ?? 'en',
    title: String(row.title),
    description: String(row.description),
    area: row.area ? String(row.area) : null,
    category: row.category as ComplaintCategoryDb,
    urgency: row.urgency as ComplaintPriorityDb,
    status: row.status as ComplaintStatusDb,
    residentConfirmed: Boolean(row.resident_confirmed),
    resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
    closedAt: row.closed_at ? String(row.closed_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export interface ComplaintTriagePreview {
  suggestedCategory: ComplaintCategoryDb;
  suggestedUrgency: ComplaintPriorityDb;
  confidence: number;
  explanation: string;
  recommendedAction: string;
  inferenceSource: 'adaption_model' | 'local_rule_engine';
  inferenceLabel: string;
}

/**
 * Runs deterministic local complaint analysis using the existing complaintEngine.
 * Honestly labels the inference source as local deterministic analysis whenever
 * the Adaption API endpoint is not configured.
 */
export function runHonestComplaintTriage(params: {
  title: string;
  description: string;
  buildingType: BuildingType;
  language: SupportedLanguageCode;
  area?: string;
  organizationId?: string;
  buildingId?: string;
  buildingName?: string;
}): ComplaintTriagePreview {
  const adaptionStatus = adaptionClient.getStatus();
  const combinedText = [params.title.trim(), params.description.trim()].filter(Boolean).join('. ');

  const analysis = analyzeComplaintLocally({
    complaintId: 'preview',
    complaintText: combinedText || 'General building issue',
    inputModality: 'text',
    area: params.area,
    context: {
      organizationId: params.organizationId ?? 'preview-org',
      buildingId: params.buildingId ?? 'preview-bld',
      buildingName: params.buildingName ?? 'Selected Building',
      buildingType: params.buildingType,
      userRole: 'resident',
      language: params.language,
      capturedAt: new Date().toISOString(),
    },
  });

  const validCategory: ComplaintCategoryDb = (
    [
      'plumbing',
      'electrical',
      'lift_elevator',
      'cleaning',
      'water_supply',
      'internet_wifi',
      'security',
      'other',
    ] as const
  ).includes(analysis.category as ComplaintCategoryDb)
    ? (analysis.category as ComplaintCategoryDb)
    : 'other';

  return {
    suggestedCategory: validCategory,
    suggestedUrgency: analysis.urgency as ComplaintPriorityDb,
    confidence: analysis.confidence,
    explanation: analysis.explanation,
    recommendedAction: analysis.recommendedAction,
    inferenceSource: 'local_rule_engine',
    inferenceLabel: adaptionStatus.configured
      ? 'Local deterministic pre-triage (Adaption endpoint configured for backend pipeline)'
      : 'Local deterministic analysis (Adaption AI endpoint not configured)',
  };
}

export async function listComplaints(
  organizationId: string,
  buildingId: string | null,
  filters?: { status?: ComplaintStatusDb | 'all'; category?: ComplaintCategoryDb | 'all' },
  pagination?: PaginationParams,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<PaginatedResult<ComplaintRecord>>> {
  if (!isValidUuid(organizationId)) {
    return { ok: false, error: 'Valid organization ID is required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { page, pageSize, from, to } = normalizePagination(pagination);

  let query = client
    .from('complaints')
    .select(
      'id, complaint_code, organization_id, building_id, unit_id, resident_id, submitted_by_user_id, input_modality, language, title, description, area, category, urgency, status, resident_confirmed, resolved_at, closed_at, created_at, updated_at',
      { count: 'exact' }
    )
    .eq('organization_id', organizationId);

  if (buildingId && isValidUuid(buildingId)) {
    query = query.eq('building_id', buildingId);
  }
  if (filters?.status && filters.status !== 'all') {
    query = query.eq('status', filters.status);
  }
  if (filters?.category && filters.category !== 'all') {
    query = query.eq('category', filters.category);
  }

  const { data, error, count } = await query
    .order('created_at', { ascending: false })
    .range(from, to);

  if (error) {
    const formatted = formatSupabaseError(error, 'Failed to load complaints.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  const items = (data ?? []).map((row) => mapComplaintRow(row as Record<string, unknown>));
  const total = count ?? items.length;
  return { ok: true, data: { items, total, page, pageSize, hasMore: from + items.length < total } };
}

export interface CreateComplaintInput {
  organizationId: string;
  buildingId: string;
  submittedByUserId: string;
  unitId?: string | null;
  residentId?: string | null;
  language: SupportedLanguageCode;
  title: string;
  description: string;
  area?: string | null;
  category: ComplaintCategoryDb;
  urgency: ComplaintPriorityDb;
}

export async function createComplaint(
  input: CreateComplaintInput,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<ComplaintRecord>> {
  if (
    !isValidUuid(input.organizationId) ||
    !isValidUuid(input.buildingId) ||
    !isValidUuid(input.submittedByUserId)
  ) {
    return { ok: false, error: 'Valid organization, building, and submitter IDs are required.' };
  }
  if (input.title.trim().length < 3) {
    return { ok: false, error: 'Complaint title must be at least 3 characters.' };
  }
  if (input.description.trim().length < 3) {
    return { ok: false, error: 'Complaint description must be at least 3 characters.' };
  }

  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { data, error } = await client
    .from('complaints')
    .insert({
      complaint_code: generateComplaintCode(),
      organization_id: input.organizationId,
      building_id: input.buildingId,
      unit_id: input.unitId && isValidUuid(input.unitId) ? input.unitId : null,
      resident_id: input.residentId && isValidUuid(input.residentId) ? input.residentId : null,
      submitted_by_user_id: input.submittedByUserId,
      input_modality: 'text',
      language: input.language,
      title: input.title.trim(),
      description: input.description.trim(),
      area: input.area?.trim() || null,
      category: input.category,
      urgency: input.urgency,
      status: 'pending',
      resident_confirmed: false,
    })
    .select(
      'id, complaint_code, organization_id, building_id, unit_id, resident_id, submitted_by_user_id, input_modality, language, title, description, area, category, urgency, status, resident_confirmed, resolved_at, closed_at, created_at, updated_at'
    )
    .single();

  if (error || !data) {
    const formatted = formatSupabaseError(error, 'Failed to submit complaint.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return { ok: true, data: mapComplaintRow(data as Record<string, unknown>) };
}

export async function updateComplaint(
  organizationId: string,
  buildingId: string,
  complaintId: string,
  patch: {
    status?: ComplaintStatusDb;
    urgency?: ComplaintPriorityDb;
    residentConfirmed?: boolean;
  },
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<ComplaintRecord>> {
  if (
    !isValidUuid(organizationId) ||
    !isValidUuid(buildingId) ||
    !isValidUuid(complaintId)
  ) {
    return { ok: false, error: 'Valid organization, building, and complaint IDs are required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const payload: Record<string, unknown> = {};
  if (patch.status !== undefined) {
    payload.status = patch.status;
    if (patch.status === 'resolved') payload.resolved_at = new Date().toISOString();
    if (patch.status === 'closed') payload.closed_at = new Date().toISOString();
  }
  if (patch.urgency !== undefined) payload.urgency = patch.urgency;
  if (patch.residentConfirmed !== undefined)
    payload.resident_confirmed = patch.residentConfirmed;

  const { data, error } = await client
    .from('complaints')
    .update(payload)
    .eq('id', complaintId)
    .eq('organization_id', organizationId)
    .eq('building_id', buildingId)
    .select(
      'id, complaint_code, organization_id, building_id, unit_id, resident_id, submitted_by_user_id, input_modality, language, title, description, area, category, urgency, status, resident_confirmed, resolved_at, closed_at, created_at, updated_at'
    )
    .single();

  if (error || !data) {
    const formatted = formatSupabaseError(error, 'Failed to update complaint.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return { ok: true, data: mapComplaintRow(data as Record<string, unknown>) };
}

// ---------------------------------------------------------------------------
// Complaint Attachments (Validated Upload + Metadata Record)
// ---------------------------------------------------------------------------

export function validateAttachmentFile(file: {
  type: string;
  size: number;
  name: string;
}): { valid: boolean; error?: string } {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return {
      valid: false,
      error: 'Unsupported file type. Allowed formats: JPEG, PNG, WebP, MP3, WebM, WAV.',
    };
  }
  if (file.size <= 0 || file.size > MAX_ATTACHMENT_BYTES) {
    return {
      valid: false,
      error: 'File size must be between 1 byte and 10 MB.',
    };
  }
  return { valid: true };
}

export async function uploadComplaintEvidence(
  input: {
    organizationId: string;
    buildingId: string;
    complaintId: string;
    uploadedByUserId: string;
    attachmentKind: AttachmentKindDb;
    file: File;
  },
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<ComplaintAttachmentRecord>> {
  const validation = validateAttachmentFile(input.file);
  if (!validation.valid) {
    return { ok: false, error: validation.error };
  }
  if (
    !isValidUuid(input.organizationId) ||
    !isValidUuid(input.buildingId) ||
    !isValidUuid(input.complaintId) ||
    !isValidUuid(input.uploadedByUserId)
  ) {
    return { ok: false, error: 'Valid scope IDs are required for evidence upload.' };
  }

  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const bucket = 'complaint-attachments';
  const safeName = input.file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `${input.organizationId}/${input.buildingId}/${input.complaintId}/${Date.now()}_${safeName}`;

  const uploadRes = await client.storage.from(bucket).upload(storagePath, input.file, {
    contentType: input.file.type,
    upsert: false,
  });

  if (uploadRes.error) {
    return {
      ok: false,
      error: `Storage upload unavailable (${uploadRes.error.message}). Ensure the "${bucket}" bucket is configured in Supabase Storage.`,
    };
  }

  const { data, error } = await client
    .from('complaint_attachments')
    .insert({
      organization_id: input.organizationId,
      building_id: input.buildingId,
      complaint_id: input.complaintId,
      uploaded_by_user_id: input.uploadedByUserId,
      attachment_kind: input.attachmentKind,
      storage_bucket: bucket,
      storage_path: storagePath,
      mime_type: input.file.type,
      file_size_bytes: input.file.size,
    })
    .select(
      'id, organization_id, building_id, complaint_id, uploaded_by_user_id, attachment_kind, storage_bucket, storage_path, mime_type, file_size_bytes, created_at'
    )
    .single();

  if (error || !data) {
    const formatted = formatSupabaseError(error, 'Failed to record attachment metadata.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return {
    ok: true,
    data: {
      id: String(data.id),
      organizationId: String(data.organization_id),
      buildingId: String(data.building_id),
      complaintId: String(data.complaint_id),
      uploadedByUserId: String(data.uploaded_by_user_id),
      attachmentKind: data.attachment_kind as AttachmentKindDb,
      storageBucket: String(data.storage_bucket),
      storagePath: String(data.storage_path),
      mimeType: String(data.mime_type),
      fileSizeBytes: Number(data.file_size_bytes),
      createdAt: String(data.created_at),
    },
  };
}

// ---------------------------------------------------------------------------
// Resolution Feedback (Enforces D2 RLS + verify_resolution_feedback RPC)
// ---------------------------------------------------------------------------

export async function listResolutionFeedback(
  organizationId: string,
  buildingId: string,
  complaintId?: string,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<ResolutionFeedbackRecord[]>> {
  if (!isValidUuid(organizationId) || !isValidUuid(buildingId)) {
    return { ok: false, error: 'Valid organization and building IDs are required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  let query = client
    .from('resolution_feedback')
    .select(
      'id, organization_id, building_id, complaint_id, building_type, predicted_category, verified_category, predicted_urgency, verified_urgency, was_recommendation_helpful, verified_resolution_action, resolution_notes, verified_by_user_id, verified_by_role, is_verified, submitted_at'
    )
    .eq('organization_id', organizationId)
    .eq('building_id', buildingId);

  if (complaintId && isValidUuid(complaintId)) {
    query = query.eq('complaint_id', complaintId);
  }

  const { data, error } = await query.order('submitted_at', { ascending: false });
  if (error) {
    const formatted = formatSupabaseError(error, 'Failed to load resolution feedback.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  const items: ResolutionFeedbackRecord[] = (data ?? []).map((row: Record<string, unknown>) => ({
    id: String(row.id),
    organizationId: String(row.organization_id),
    buildingId: String(row.building_id),
    complaintId: String(row.complaint_id),
    buildingType: row.building_type as BuildingType,
    predictedCategory: row.predicted_category as ComplaintCategoryDb,
    verifiedCategory: row.verified_category as ComplaintCategoryDb,
    predictedUrgency: row.predicted_urgency as ComplaintPriorityDb,
    verifiedUrgency: row.verified_urgency as ComplaintPriorityDb,
    wasRecommendationHelpful: Boolean(row.was_recommendation_helpful),
    verifiedResolutionAction: String(row.verified_resolution_action),
    resolutionNotes: row.resolution_notes ? String(row.resolution_notes) : null,
    verifiedByUserId: String(row.verified_by_user_id),
    verifiedByRole: String(row.verified_by_role),
    isVerified: Boolean(row.is_verified),
    submittedAt: String(row.submitted_at),
  }));

  return { ok: true, data: items };
}

export async function submitResolutionFeedback(
  input: {
    organizationId: string;
    buildingId: string;
    complaintId: string;
    buildingType: BuildingType;
    predictedCategory: ComplaintCategoryDb;
    verifiedCategory: ComplaintCategoryDb;
    predictedUrgency: ComplaintPriorityDb;
    verifiedUrgency: ComplaintPriorityDb;
    wasRecommendationHelpful: boolean;
    verifiedResolutionAction: string;
    resolutionNotes?: string;
    verifiedByUserId: string;
    verifiedByRole: 'resident' | 'student' | 'maintenance_staff' | 'building_manager' | 'organization_owner';
  },
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<ResolutionFeedbackRecord>> {
  if (
    !isValidUuid(input.organizationId) ||
    !isValidUuid(input.buildingId) ||
    !isValidUuid(input.complaintId) ||
    !isValidUuid(input.verifiedByUserId)
  ) {
    return { ok: false, error: 'Valid scope IDs are required.' };
  }
  if (input.verifiedResolutionAction.trim().length < 3) {
    return { ok: false, error: 'Please describe the resolution action taken.' };
  }

  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  // Matches D2 RLS rule: resident/student feedback MUST be inserted with is_verified = FALSE
  const isVerified =
    input.verifiedByRole !== 'resident' && input.verifiedByRole !== 'student';

  const { data, error } = await client
    .from('resolution_feedback')
    .insert({
      organization_id: input.organizationId,
      building_id: input.buildingId,
      complaint_id: input.complaintId,
      building_type: input.buildingType,
      predicted_category: input.predictedCategory,
      verified_category: input.verifiedCategory,
      predicted_urgency: input.predictedUrgency,
      verified_urgency: input.verifiedUrgency,
      was_recommendation_helpful: input.wasRecommendationHelpful,
      verified_resolution_action: input.verifiedResolutionAction.trim(),
      resolution_notes: input.resolutionNotes?.trim() || null,
      verified_by_user_id: input.verifiedByUserId,
      verified_by_role: input.verifiedByRole,
      is_verified: isVerified,
    })
    .select(
      'id, organization_id, building_id, complaint_id, building_type, predicted_category, verified_category, predicted_urgency, verified_urgency, was_recommendation_helpful, verified_resolution_action, resolution_notes, verified_by_user_id, verified_by_role, is_verified, submitted_at'
    )
    .single();

  if (error || !data) {
    const formatted = formatSupabaseError(error, 'Failed to submit resolution feedback.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return {
    ok: true,
    data: {
      id: String(data.id),
      organizationId: String(data.organization_id),
      buildingId: String(data.building_id),
      complaintId: String(data.complaint_id),
      buildingType: data.building_type as BuildingType,
      predictedCategory: data.predicted_category as ComplaintCategoryDb,
      verifiedCategory: data.verified_category as ComplaintCategoryDb,
      predictedUrgency: data.predicted_urgency as ComplaintPriorityDb,
      verifiedUrgency: data.verified_urgency as ComplaintPriorityDb,
      wasRecommendationHelpful: Boolean(data.was_recommendation_helpful),
      verifiedResolutionAction: String(data.verified_resolution_action),
      resolutionNotes: data.resolution_notes ? String(data.resolution_notes) : null,
      verifiedByUserId: String(data.verified_by_user_id),
      verifiedByRole: String(data.verified_by_role),
      isVerified: Boolean(data.is_verified),
      submittedAt: String(data.submitted_at),
    },
  };
}

export async function verifyResolutionFeedbackRpc(
  organizationId: string,
  buildingId: string,
  feedbackId: string,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<boolean>> {
  if (
    !isValidUuid(organizationId) ||
    !isValidUuid(buildingId) ||
    !isValidUuid(feedbackId)
  ) {
    return { ok: false, error: 'Valid organization, building, and feedback IDs are required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { data, error } = await client.rpc('verify_resolution_feedback', {
    target_org_id: organizationId,
    target_building_id: buildingId,
    target_feedback_id: feedbackId,
  });

  if (error) {
    const formatted = formatSupabaseError(error, 'Failed to verify resolution feedback.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return { ok: true, data: Boolean(data) };
}
