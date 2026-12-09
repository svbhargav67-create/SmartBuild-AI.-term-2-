import type { SupabaseClient } from '@supabase/supabase-js';
import type { BuildingType } from '../../types/organization.ts';
import type { ComplaintCategory, ComplaintPriority } from '../../types/ai.ts';
import type {
  ModelEvaluationRun,
  ResolutionFeedback,
} from '../../types/intelligence.ts';
import type { RoleId } from '../../types/roles.ts';
import type { HistoricalComplaintRecord } from '../../features/intelligence/engine/complaintEngine.ts';
import type { HistoricalMaintenanceRecord } from '../../features/intelligence/engine/predictiveEngine.ts';
import { formatSupabaseError, isValidUuid, resolveBmsClient } from './helpers.ts';
import type { ServiceResult } from './types.ts';

export interface PersistedAdaptiveDecisionRow {
  id: string;
  organizationId: string;
  buildingId: string;
  relatedComplaintId: string | null;
  relatedInsightId: string | null;
  title: string;
  recommendedAction: string;
  rationale: string;
  urgency: ComplaintPriority;
  confidence: number;
  requiresHumanApproval: boolean;
  status: 'pending_approval' | 'approved' | 'rejected' | 'deferred' | 'executed';
  inferenceSource: 'adaption_model' | 'local_rule_engine';
  modelIdentifier: string | null;
  reviewedByRole: string | null;
  reviewNotes: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface LiveBuildingIntelligenceSnapshot {
  organizationId: string;
  buildingId: string;
  historicalComplaints: HistoricalComplaintRecord[];
  maintenanceHistory: HistoricalMaintenanceRecord[];
  feedbackRecords: ResolutionFeedback[];
  savedDecisions: PersistedAdaptiveDecisionRow[];
  evaluationRuns: ModelEvaluationRun[];
  fetchedAt: string;
}

/**
 * Loads strictly organization- and building-scoped intelligence inputs from
 * live Supabase tables under PostgreSQL RLS (never bypasses RLS).
 */
export async function fetchBuildingIntelligenceInputs(
  organizationId: string,
  buildingId: string,
  buildingType: BuildingType,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<LiveBuildingIntelligenceSnapshot>> {
  if (!isValidUuid(organizationId) || !isValidUuid(buildingId)) {
    return { ok: false, error: 'Valid organization ID and building ID are required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const [complaintsRes, workOrdersRes, feedbackRes, decisionsRes, evalsRes] = await Promise.all([
    client
      .from('complaints')
      .select('id, organization_id, building_id, category, urgency, title, description, area, created_at')
      .eq('organization_id', organizationId)
      .eq('building_id', buildingId)
      .order('created_at', { ascending: false })
      .limit(200),
    client
      .from('maintenance_work_orders')
      .select('id, organization_id, building_id, category, priority, status, title, created_at')
      .eq('organization_id', organizationId)
      .eq('building_id', buildingId)
      .order('created_at', { ascending: false })
      .limit(200),
    client
      .from('resolution_feedback')
      .select(
        'id, organization_id, building_id, complaint_id, decision_id, building_type, predicted_category, verified_category, predicted_urgency, verified_urgency, category_matched, urgency_matched, was_recommendation_helpful, verified_resolution_action, resolution_notes, verified_by_role, is_verified, submitted_at'
      )
      .eq('organization_id', organizationId)
      .eq('building_id', buildingId)
      .order('submitted_at', { ascending: false })
      .limit(200),
    client
      .from('adaptive_decisions')
      .select(
        'id, organization_id, building_id, related_complaint_id, related_insight_id, title, recommended_action, rationale, urgency, confidence, requires_human_approval, status, inference_source, model_identifier, reviewed_by_role, review_notes, reviewed_at, created_at'
      )
      .eq('organization_id', organizationId)
      .eq('building_id', buildingId)
      .order('created_at', { ascending: false })
      .limit(100),
    client
      .from('model_evaluations')
      .select(
        'id, organization_id, model_identifier, model_version, dataset_version, evaluation_dataset_size, accuracy, precision_score, recall_score, f1_score, baseline_model_version, baseline_accuracy, baseline_f1_score, demonstrates_improvement, notes, evaluated_at'
      )
      .eq('organization_id', organizationId)
      .order('evaluated_at', { ascending: false })
      .limit(50),
  ]);

  // Complaints is the primary table; surface its error if blocked by RLS
  if (complaintsRes.error) {
    const formatted = formatSupabaseError(
      complaintsRes.error,
      'Failed to load building complaints for intelligence analysis.'
    );
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  const historicalComplaints: HistoricalComplaintRecord[] = (complaintsRes.data ?? []).map(
    (row: Record<string, unknown>) => ({
      complaintId: String(row.id),
      organizationId: String(row.organization_id),
      buildingId: String(row.building_id),
      buildingType,
      category: row.category as ComplaintCategory,
      urgency: row.urgency as ComplaintPriority,
      summaryText: `${String(row.title)} — ${String(row.description)}`.slice(0, 240),
      area: row.area ? String(row.area) : undefined,
      createdAt: String(row.created_at),
    })
  );

  const maintenanceHistory: HistoricalMaintenanceRecord[] = (
    workOrdersRes.error ? [] : workOrdersRes.data ?? []
  ).map((row: Record<string, unknown>) => ({
    workOrderId: String(row.id),
    organizationId: String(row.organization_id),
    buildingId: String(row.building_id),
    category: row.category as ComplaintCategory,
    priority: row.priority as ComplaintPriority,
    status: String(row.status),
    title: String(row.title),
    createdAt: String(row.created_at),
  }));

  const feedbackRecords: ResolutionFeedback[] = (
    feedbackRes.error ? [] : feedbackRes.data ?? []
  ).map((row: Record<string, unknown>) => ({
    feedbackId: String(row.id),
    complaintId: String(row.complaint_id),
    decisionId: row.decision_id ? String(row.decision_id) : undefined,
    buildingId: String(row.building_id),
    buildingType: row.building_type as BuildingType,
    predictedCategory: row.predicted_category as ComplaintCategory,
    verifiedCategory: row.verified_category as ComplaintCategory,
    predictedUrgency: row.predicted_urgency as ComplaintPriority,
    verifiedUrgency: row.verified_urgency as ComplaintPriority,
    categoryMatched: Boolean(row.category_matched),
    urgencyMatched: Boolean(row.urgency_matched),
    wasRecommendationHelpful: Boolean(row.was_recommendation_helpful),
    verifiedResolutionAction: String(row.verified_resolution_action),
    resolutionNotes: row.resolution_notes ? String(row.resolution_notes) : undefined,
    verifiedByRole: row.verified_by_role as RoleId,
    isVerified: Boolean(row.is_verified),
    submittedAt: String(row.submitted_at),
  }));

  const savedDecisions: PersistedAdaptiveDecisionRow[] = (
    decisionsRes.error ? [] : decisionsRes.data ?? []
  ).map((row: Record<string, unknown>) => ({
    id: String(row.id),
    organizationId: String(row.organization_id),
    buildingId: String(row.building_id),
    relatedComplaintId: row.related_complaint_id ? String(row.related_complaint_id) : null,
    relatedInsightId: row.related_insight_id ? String(row.related_insight_id) : null,
    title: String(row.title),
    recommendedAction: String(row.recommended_action),
    rationale: String(row.rationale),
    urgency: row.urgency as ComplaintPriority,
    confidence: Number(row.confidence),
    requiresHumanApproval: Boolean(row.requires_human_approval),
    status: row.status as PersistedAdaptiveDecisionRow['status'],
    inferenceSource: row.inference_source as 'adaption_model' | 'local_rule_engine',
    modelIdentifier: row.model_identifier ? String(row.model_identifier) : null,
    reviewedByRole: row.reviewed_by_role ? String(row.reviewed_by_role) : null,
    reviewNotes: row.review_notes ? String(row.review_notes) : null,
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    createdAt: String(row.created_at),
  }));

  const evaluationRuns: ModelEvaluationRun[] = (
    evalsRes.error ? [] : evalsRes.data ?? []
  ).map((row: Record<string, unknown>) => {
    const accuracy = Number(row.accuracy);
    const f1 = Number(row.f1_score);
    const hasBaseline = row.baseline_model_version != null;
    const baseAcc = row.baseline_accuracy != null ? Number(row.baseline_accuracy) : accuracy;
    const baseF1 = row.baseline_f1_score != null ? Number(row.baseline_f1_score) : f1;

    return {
      evaluationId: String(row.id),
      modelIdentifier: String(row.model_identifier),
      modelVersion: String(row.model_version),
      datasetVersion: String(row.dataset_version),
      evaluationDatasetSize: Number(row.evaluation_dataset_size),
      accuracy,
      precision: Number(row.precision_score),
      recall: Number(row.recall_score),
      f1Score: f1,
      baselineComparison: hasBaseline
        ? {
            baselineModelVersion: String(row.baseline_model_version),
            baselineAccuracy: baseAcc,
            baselinePrecision: Number(row.precision_score),
            baselineRecall: Number(row.recall_score),
            baselineF1Score: baseF1,
            accuracyDelta: Number((accuracy - baseAcc).toFixed(4)),
            f1Delta: Number((f1 - baseF1).toFixed(4)),
            demonstratesImprovement: Boolean(row.demonstrates_improvement),
          }
        : null,
      evaluatedAt: String(row.evaluated_at),
      notes: row.notes ? String(row.notes) : undefined,
    };
  });

  return {
    ok: true,
    data: {
      organizationId,
      buildingId,
      historicalComplaints,
      maintenanceHistory,
      feedbackRecords,
      savedDecisions,
      evaluationRuns,
      fetchedAt: new Date().toISOString(),
    },
  };
}

/**
 * Updates a persisted AdaptiveDecision review status under D2 RLS +
 * `trg_adaptive_decisions_protect_review_integrity`.
 */
export async function reviewPersistedAdaptiveDecision(
  organizationId: string,
  buildingId: string,
  decisionId: string,
  input: {
    status: 'approved' | 'rejected' | 'deferred';
    reviewedByUserId: string;
    reviewedByRole: 'organization_owner' | 'building_manager';
    reviewNotes?: string;
  },
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<PersistedAdaptiveDecisionRow>> {
  if (
    !isValidUuid(organizationId) ||
    !isValidUuid(buildingId) ||
    !isValidUuid(decisionId) ||
    !isValidUuid(input.reviewedByUserId)
  ) {
    return { ok: false, error: 'Valid organization, building, decision, and reviewer IDs are required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { data, error } = await client
    .from('adaptive_decisions')
    .update({
      status: input.status,
      reviewed_by_user_id: input.reviewedByUserId,
      reviewed_by_role: input.reviewedByRole,
      review_notes: input.reviewNotes?.trim() || null,
      reviewed_at: new Date().toISOString(),
    })
    .eq('id', decisionId)
    .eq('organization_id', organizationId)
    .eq('building_id', buildingId)
    .select(
      'id, organization_id, building_id, related_complaint_id, related_insight_id, title, recommended_action, rationale, urgency, confidence, requires_human_approval, status, inference_source, model_identifier, reviewed_by_role, review_notes, reviewed_at, created_at'
    )
    .single();

  if (error || !data) {
    const formatted = formatSupabaseError(error, 'Failed to record decision review.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return {
    ok: true,
    data: {
      id: String(data.id),
      organizationId: String(data.organization_id),
      buildingId: String(data.building_id),
      relatedComplaintId: data.related_complaint_id ? String(data.related_complaint_id) : null,
      relatedInsightId: data.related_insight_id ? String(data.related_insight_id) : null,
      title: String(data.title),
      recommendedAction: String(data.recommended_action),
      rationale: String(data.rationale),
      urgency: data.urgency as ComplaintPriority,
      confidence: Number(data.confidence),
      requiresHumanApproval: Boolean(data.requires_human_approval),
      status: data.status as PersistedAdaptiveDecisionRow['status'],
      inferenceSource: data.inference_source as 'adaption_model' | 'local_rule_engine',
      modelIdentifier: data.model_identifier ? String(data.model_identifier) : null,
      reviewedByRole: data.reviewed_by_role ? String(data.reviewed_by_role) : null,
      reviewNotes: data.review_notes ? String(data.review_notes) : null,
      reviewedAt: data.reviewed_at ? String(data.reviewed_at) : null,
      createdAt: String(data.created_at),
    },
  };
}
