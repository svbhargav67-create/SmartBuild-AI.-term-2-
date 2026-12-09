import type { RoleId } from '../../../types/roles.ts';
import type { ComplaintCategory, ComplaintPriority } from '../../../types/ai.ts';
import {
  hasVerifiedModelImprovement,
  type AdaptiveContext,
  type ComplaintAnalysis,
  type ModelEvaluationRun,
  type ResolutionFeedback,
} from '../../../types/intelligence.ts';
import {
  EngineAuthorizationError,
  EngineValidationError,
  VALID_CATEGORIES,
  VALID_PRIORITIES,
  assertSameBuildingScope,
  assertValidAdaptiveContext,
  createDeterministicId,
} from './validation.ts';

const FEEDBACK_VERIFIER_ROLES: ReadonlySet<RoleId> = new Set([
  'organization_owner',
  'building_manager',
  'maintenance_staff',
  'resident',
  'student',
]);

export interface CaptureFeedbackInput {
  analysis: ComplaintAnalysis;
  actorContext: AdaptiveContext;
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
 * Captures structured post-resolution feedback comparing predicted category/urgency
 * against verified ground truth, scoped strictly to the same organization and building.
 */
export function captureResolutionFeedback(input: CaptureFeedbackInput): ResolutionFeedback {
  assertValidAdaptiveContext(input.actorContext);
  assertSameBuildingScope(input.actorContext, input.analysis.buildingContext);

  if (!FEEDBACK_VERIFIER_ROLES.has(input.actorContext.userRole)) {
    throw new EngineAuthorizationError(
      input.actorContext.userRole,
      'capture_feedback',
      `Role "${input.actorContext.userRole}" is not authorized to submit resolution feedback.`
    );
  }
  if (!VALID_CATEGORIES.has(input.verifiedCategory)) {
    throw new EngineValidationError('verifiedCategory', 'Invalid verifiedCategory.');
  }
  if (!VALID_PRIORITIES.has(input.verifiedUrgency)) {
    throw new EngineValidationError('verifiedUrgency', 'Invalid verifiedUrgency.');
  }
  if (!input.verifiedResolutionAction || !input.verifiedResolutionAction.trim()) {
    throw new EngineValidationError(
      'verifiedResolutionAction',
      'verifiedResolutionAction is required.'
    );
  }

  const nowIso = input.nowIso ?? new Date().toISOString();

  return {
    feedbackId: createDeterministicId(
      'fbk',
      `${input.analysis.complaintId}-${input.actorContext.buildingId}-${nowIso}`
    ),
    complaintId: input.analysis.complaintId,
    decisionId: input.decisionId,
    buildingId: input.actorContext.buildingId,
    buildingType: input.actorContext.buildingType,
    predictedCategory: input.analysis.category,
    verifiedCategory: input.verifiedCategory,
    predictedUrgency: input.analysis.urgency,
    verifiedUrgency: input.verifiedUrgency,
    categoryMatched: input.analysis.category === input.verifiedCategory,
    urgencyMatched: input.analysis.urgency === input.verifiedUrgency,
    wasRecommendationHelpful: input.wasRecommendationHelpful,
    verifiedResolutionAction: input.verifiedResolutionAction.trim(),
    resolutionNotes: input.resolutionNotes?.trim() || undefined,
    verifiedByRole: input.actorContext.userRole,
    isVerified: input.isVerified ?? true,
    submittedAt: nowIso,
  };
}

export type LearningStatus =
  | 'no_verified_model_update'
  | 'evaluated_no_improvement'
  | 'verified_model_improvement';

export interface FeedbackEvaluationSummary {
  buildingId: string;
  totalFeedbackCount: number;
  verifiedFeedbackCount: number;
  categoryMatchRate: number | null; // null when verifiedFeedbackCount === 0
  urgencyMatchRate: number | null;
  recommendationHelpfulRate: number | null;
  evaluationRunCount: number;
  latestEvaluationRun: ModelEvaluationRun | null;
  learningStatus: LearningStatus;
  learningStatusNote: string;
  computedAt: string;
}

/**
 * Computes honest outcome evaluation metrics strictly from recorded feedback
 * and verified ModelEvaluationRun history.
 *
 * CRITICAL HONESTY RULE:
 * Never claims model learning has occurred unless a real deployed ModelEvaluationRun
 * demonstrates measurable improvement over its recorded baseline.
 */
export function evaluateFeedbackAndLearning(
  context: AdaptiveContext,
  feedbackRecords: readonly ResolutionFeedback[],
  evaluationRuns: readonly ModelEvaluationRun[],
  nowIso?: string
): FeedbackEvaluationSummary {
  assertValidAdaptiveContext(context);

  const computedAt = nowIso ?? new Date().toISOString();

  // Strictly isolate feedback to the active building
  const buildingFeedback = feedbackRecords.filter(
    (item) => item.buildingId === context.buildingId
  );
  const verified = buildingFeedback.filter((item) => item.isVerified);

  const verifiedCount = verified.length;
  const categoryMatches = verified.filter((f) => f.categoryMatched).length;
  const urgencyMatches = verified.filter((f) => f.urgencyMatched).length;
  const helpfulCount = verified.filter((f) => f.wasRecommendationHelpful).length;

  const sortedRuns = [...evaluationRuns].sort(
    (a, b) => Date.parse(b.evaluatedAt) - Date.parse(a.evaluatedAt)
  );
  const latestRun = sortedRuns.length > 0 ? sortedRuns[0] : null;

  let learningStatus: LearningStatus = 'no_verified_model_update';
  let learningStatusNote =
    'No deployed model evaluation run has been recorded yet. Collecting verified feedback does not automatically retrain or update a deployed model.';

  if (latestRun) {
    if (hasVerifiedModelImprovement(latestRun)) {
      learningStatus = 'verified_model_improvement';
      learningStatusNote = `Model "${latestRun.modelIdentifier}" (${latestRun.modelVersion}) demonstrated verified improvement over baseline "${latestRun.baselineComparison?.baselineModelVersion}" on ${latestRun.evaluationDatasetSize} evaluation samples.`;
    } else {
      learningStatus = 'evaluated_no_improvement';
      learningStatusNote = `Model "${latestRun.modelIdentifier}" (${latestRun.modelVersion}) was evaluated on ${latestRun.evaluationDatasetSize} samples without a verified positive delta over baseline.`;
    }
  }

  return {
    buildingId: context.buildingId,
    totalFeedbackCount: buildingFeedback.length,
    verifiedFeedbackCount: verifiedCount,
    categoryMatchRate:
      verifiedCount > 0 ? Number((categoryMatches / verifiedCount).toFixed(3)) : null,
    urgencyMatchRate:
      verifiedCount > 0 ? Number((urgencyMatches / verifiedCount).toFixed(3)) : null,
    recommendationHelpfulRate:
      verifiedCount > 0 ? Number((helpfulCount / verifiedCount).toFixed(3)) : null,
    evaluationRunCount: sortedRuns.length,
    latestEvaluationRun: latestRun,
    learningStatus,
    learningStatusNote,
    computedAt,
  };
}
