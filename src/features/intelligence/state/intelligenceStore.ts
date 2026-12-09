import type { BuildingType } from '../../../types/organization.ts';
import type { RoleId } from '../../../types/roles.ts';
import type {
  ComplaintCategory,
  ComplaintPriority,
  SupportedLanguageCode,
} from '../../../types/ai.ts';
import type {
  AdaptiveContext,
  ComplaintAnalysis,
  InputModality,
  ModelEvaluationRun,
  ResolutionFeedback,
} from '../../../types/intelligence.ts';
import type { DatasetExportResult, ExportableComplaintRecord } from '../../../services/adaption/types.ts';
import { exportComplaintsToAdaptionJsonl } from '../../../services/adaption/datasetExporter.ts';
import {
  analyzeComplaintLocally,
  captureResolutionFeedback,
  recordDecisionOutcome,
  reviewAdaptiveDecision,
  runAdaptiveBrain,
  type AdaptiveBrainReport,
  type DecisionWithAudit,
  type HistoricalComplaintRecord,
  type HumanDecisionAction,
} from '../engine/index.ts';

/**
 * Explicit workspace context form draft.
 * BuildingType and RoleId start empty so SmartBuild AI NEVER auto-selects them.
 */
export interface WorkspaceContextDraft {
  organizationId: string;
  organizationName: string;
  buildingId: string;
  buildingName: string;
  buildingType: BuildingType | '';
  userRole: RoleId | '';
  language: SupportedLanguageCode;
}

export interface StoredComplaintItem {
  complaintId: string;
  organizationId: string;
  buildingId: string;
  buildingType: BuildingType;
  complaintText: string;
  inputModality: InputModality;
  area?: string;
  analysis: ComplaintAnalysis;
  createdAt: string;
}

export interface IntelligenceWorkspaceState {
  complaints: StoredComplaintItem[];
  decisions: DecisionWithAudit[];
  feedbackRecords: ResolutionFeedback[];
  evaluationRuns: ModelEvaluationRun[];
}

export function createEmptyContextDraft(): WorkspaceContextDraft {
  return {
    organizationId: '',
    organizationName: '',
    buildingId: '',
    buildingName: '',
    buildingType: '',
    userRole: '',
    language: 'en',
  };
}

export function createInitialIntelligenceState(): IntelligenceWorkspaceState {
  return {
    complaints: [],
    decisions: [],
    feedbackRecords: [],
    evaluationRuns: [],
  };
}

export function buildActiveContext(
  draft: WorkspaceContextDraft,
  nowIso?: string
): AdaptiveContext | null {
  if (
    !draft.organizationId.trim() ||
    !draft.buildingId.trim() ||
    !draft.buildingName.trim() ||
    !draft.buildingType ||
    !draft.userRole
  ) {
    return null;
  }

  return {
    organizationId: draft.organizationId.trim(),
    buildingId: draft.buildingId.trim(),
    buildingName: draft.buildingName.trim(),
    buildingType: draft.buildingType,
    userRole: draft.userRole,
    language: draft.language,
    capturedAt: nowIso ?? new Date().toISOString(),
  };
}

function toHistoricalRecords(
  complaints: readonly StoredComplaintItem[]
): HistoricalComplaintRecord[] {
  return complaints.map((item) => ({
    complaintId: item.complaintId,
    organizationId: item.organizationId,
    buildingId: item.buildingId,
    buildingType: item.buildingType,
    category: item.analysis.category,
    urgency: item.analysis.urgency,
    summaryText: item.complaintText,
    area: item.area,
    createdAt: item.createdAt,
  }));
}

export interface PreviewComplaintInput {
  complaintId: string;
  complaintText: string;
  inputModality: InputModality;
  area?: string;
  nowIso?: string;
}

/**
 * Step 1 of intake: Runs Engine 2 (Intelligent Complaint Engine) for preview
 * without committing the complaint until the user explicitly confirms.
 */
export function previewComplaintAnalysis(
  state: IntelligenceWorkspaceState,
  context: AdaptiveContext,
  input: PreviewComplaintInput
): ComplaintAnalysis {
  return analyzeComplaintLocally({
    complaintId: input.complaintId,
    complaintText: input.complaintText,
    inputModality: input.inputModality,
    area: input.area,
    context,
    existingBuildingComplaints: toHistoricalRecords(state.complaints),
    nowIso: input.nowIso,
  });
}

/**
 * Step 2 of intake: Saves a confirmed complaint and delegates to Engine 1 (Adaptive Brain)
 * to generate any new human-gated decisions without duplicating existing ones.
 */
export function confirmAndCommitComplaint(
  state: IntelligenceWorkspaceState,
  context: AdaptiveContext,
  confirmed: {
    complaintText: string;
    inputModality: InputModality;
    area?: string;
    analysis: ComplaintAnalysis;
    nowIso?: string;
  }
): IntelligenceWorkspaceState {
  const createdAt = confirmed.nowIso ?? confirmed.analysis.analyzedAt;
  const newItem: StoredComplaintItem = {
    complaintId: confirmed.analysis.complaintId,
    organizationId: context.organizationId,
    buildingId: context.buildingId,
    buildingType: context.buildingType,
    complaintText: confirmed.complaintText.trim(),
    inputModality: confirmed.inputModality,
    area: confirmed.area?.trim() || undefined,
    analysis: confirmed.analysis,
    createdAt,
  };

  const nextComplaints = [newItem, ...state.complaints];

  // Delegate to Engine 1 (Adaptive AI Brain) for human-gated decision generation
  const brainReport = runAdaptiveBrain({
    context,
    activeComplaint: {
      complaintId: newItem.complaintId,
      complaintText: newItem.complaintText,
      inputModality: newItem.inputModality,
      area: newItem.area,
    },
    historicalComplaints: toHistoricalRecords(nextComplaints),
    feedbackRecords: state.feedbackRecords,
    evaluationRuns: state.evaluationRuns,
    nowIso: createdAt,
  });

  const existingDecisionKeys = new Set(
    state.decisions.map(
      (d) =>
        `${d.decision.buildingContext.buildingId}:${d.decision.relatedComplaintId ?? ''}:${d.decision.relatedInsightId ?? ''}`
    )
  );

  const newlyGeneratedDecisions = brainReport.pendingDecisions.filter((candidate) => {
    const key = `${candidate.decision.buildingContext.buildingId}:${candidate.decision.relatedComplaintId ?? ''}:${candidate.decision.relatedInsightId ?? ''}`;
    if (existingDecisionKeys.has(key)) return false;
    existingDecisionKeys.add(key);
    return true;
  });

  return {
    ...state,
    complaints: nextComplaints,
    decisions: [...newlyGeneratedDecisions, ...state.decisions],
  };
}

/**
 * Delegates human Approve / Reject / Defer to Engine 4 (Adaptive Decision Engine).
 * Throws EngineAuthorizationError or TenantIsolationError if unauthorized.
 */
export function applyDecisionReview(
  state: IntelligenceWorkspaceState,
  actorContext: AdaptiveContext,
  decisionId: string,
  action: HumanDecisionAction,
  reviewNotes?: string,
  nowIso?: string
): IntelligenceWorkspaceState {
  const target = state.decisions.find((d) => d.decision.decisionId === decisionId);
  if (!target) {
    throw new Error(`Decision "${decisionId}" not found.`);
  }

  const updated = reviewAdaptiveDecision({
    record: target,
    actorContext,
    action,
    reviewNotes,
    nowIso,
  });

  return {
    ...state,
    decisions: state.decisions.map((d) =>
      d.decision.decisionId === decisionId ? updated : d
    ),
  };
}

/**
 * Delegates verified execution outcome recording to Engine 4.
 */
export function applyDecisionOutcome(
  state: IntelligenceWorkspaceState,
  actorContext: AdaptiveContext,
  decisionId: string,
  outcomeSummary: string,
  resolvedSuccessfully: boolean,
  nowIso?: string
): IntelligenceWorkspaceState {
  const target = state.decisions.find((d) => d.decision.decisionId === decisionId);
  if (!target) {
    throw new Error(`Decision "${decisionId}" not found.`);
  }

  const updated = recordDecisionOutcome({
    record: target,
    actorContext,
    outcomeSummary,
    resolvedSuccessfully,
    nowIso,
  });

  return {
    ...state,
    decisions: state.decisions.map((d) =>
      d.decision.decisionId === decisionId ? updated : d
    ),
  };
}

export interface SubmitFeedbackInput {
  complaintId: string;
  decisionId?: string;
  verifiedCategory: ComplaintCategory;
  verifiedUrgency: ComplaintPriority;
  wasRecommendationHelpful: boolean;
  verifiedResolutionAction: string;
  resolutionNotes?: string;
  isVerified?: boolean;
  nowIso?: string;
}

/**
 * Delegates post-resolution feedback capture to Engine 5 (Feedback & Learning Engine).
 */
export function submitFeedbackForComplaint(
  state: IntelligenceWorkspaceState,
  actorContext: AdaptiveContext,
  input: SubmitFeedbackInput
): IntelligenceWorkspaceState {
  const complaint = state.complaints.find(
    (c) =>
      c.complaintId === input.complaintId &&
      c.organizationId === actorContext.organizationId &&
      c.buildingId === actorContext.buildingId
  );

  if (!complaint) {
    throw new Error(
      `Complaint "${input.complaintId}" not found in the active organization and building.`
    );
  }

  const feedback = captureResolutionFeedback({
    analysis: complaint.analysis,
    actorContext,
    decisionId: input.decisionId,
    verifiedCategory: input.verifiedCategory,
    verifiedUrgency: input.verifiedUrgency,
    wasRecommendationHelpful: input.wasRecommendationHelpful,
    verifiedResolutionAction: input.verifiedResolutionAction,
    resolutionNotes: input.resolutionNotes,
    isVerified: input.isVerified ?? true,
    nowIso: input.nowIso,
  });

  return {
    ...state,
    feedbackRecords: [feedback, ...state.feedbackRecords],
  };
}

export interface BuildingDashboardSnapshot {
  brainReport: AdaptiveBrainReport;
  buildingComplaints: StoredComplaintItem[];
  buildingDecisions: DecisionWithAudit[];
  buildingFeedback: ResolutionFeedback[];
  urgencyDistribution: Record<ComplaintPriority, number>;
  categoryDistribution: Partial<Record<ComplaintCategory, number>>;
}

/**
 * Computes strictly building-isolated dashboard metrics and intelligence by
 * delegating directly to Engine 1 (Adaptive AI Brain).
 */
export function computeBuildingDashboardSnapshot(
  state: IntelligenceWorkspaceState,
  context: AdaptiveContext,
  nowIso?: string
): BuildingDashboardSnapshot {
  const buildingComplaints = state.complaints.filter(
    (c) =>
      c.organizationId === context.organizationId &&
      c.buildingId === context.buildingId
  );

  const buildingDecisions = state.decisions.filter(
    (d) =>
      d.decision.buildingContext.organizationId === context.organizationId &&
      d.decision.buildingContext.buildingId === context.buildingId
  );

  const buildingFeedback = state.feedbackRecords.filter(
    (f) => f.buildingId === context.buildingId
  );

  const brainReport = runAdaptiveBrain({
    context,
    historicalComplaints: toHistoricalRecords(buildingComplaints),
    feedbackRecords: buildingFeedback,
    evaluationRuns: state.evaluationRuns,
    nowIso,
  });

  const urgencyDistribution: Record<ComplaintPriority, number> = {
    low: 0,
    medium: 0,
    high: 0,
    emergency: 0,
  };
  const categoryDistribution: Partial<Record<ComplaintCategory, number>> = {};

  for (const item of buildingComplaints) {
    urgencyDistribution[item.analysis.urgency] += 1;
    categoryDistribution[item.analysis.category] =
      (categoryDistribution[item.analysis.category] ?? 0) + 1;
  }

  return {
    brainReport,
    buildingComplaints,
    buildingDecisions,
    buildingFeedback,
    urgencyDistribution,
    categoryDistribution,
  };
}

/**
 * Exports building-isolated complaints paired with their resolution feedback
 * using Phase A's PII-scrubbing JSONL dataset exporter.
 */
export function exportBuildingDatasetJsonl(
  state: IntelligenceWorkspaceState,
  context: AdaptiveContext,
  verifiedOnly = true
): DatasetExportResult {
  const buildingComplaints = state.complaints.filter(
    (c) =>
      c.organizationId === context.organizationId &&
      c.buildingId === context.buildingId
  );

  const exportable: ExportableComplaintRecord[] = [];

  for (const feedback of state.feedbackRecords) {
    if (feedback.buildingId !== context.buildingId) continue;
    const complaint = buildingComplaints.find(
      (c) => c.complaintId === feedback.complaintId
    );
    if (!complaint) continue;

    exportable.push({
      complaintText: complaint.complaintText,
      language: complaint.analysis.buildingContext.language,
      buildingType: complaint.buildingType,
      analysis: {
        category: complaint.analysis.category,
        urgency: complaint.analysis.urgency,
        explanation: complaint.analysis.explanation,
        recommendedAction: complaint.analysis.recommendedAction,
        confidence: complaint.analysis.confidence,
      },
      feedback: {
        verifiedCategory: feedback.verifiedCategory,
        verifiedUrgency: feedback.verifiedUrgency,
        wasRecommendationHelpful: feedback.wasRecommendationHelpful,
        verifiedResolutionAction: feedback.verifiedResolutionAction,
        resolutionNotes: feedback.resolutionNotes,
        isVerified: feedback.isVerified,
        submittedAt: feedback.submittedAt,
      },
    });
  }

  return exportComplaintsToAdaptionJsonl(exportable, { verifiedOnly });
}
