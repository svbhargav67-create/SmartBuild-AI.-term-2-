import type {
  AdaptiveContext,
  ComplaintAnalysis,
  InputModality,
  ModelEvaluationRun,
  ResolutionFeedback,
} from '../../../types/intelligence.ts';
import type { AdaptionStatus } from '../../../services/adaption/types.ts';
import { adaptionClient, type AdaptionClient } from '../../../services/adaption/adaptionClient.ts';
import {
  analyzeComplaintLocally,
  type HistoricalComplaintRecord,
} from './complaintEngine.ts';
import {
  runPredictiveBuildingIntelligence,
  type HistoricalMaintenanceRecord,
  type PredictiveAnalysisOptions,
  type PredictiveAnalysisResult,
} from './predictiveEngine.ts';
import {
  DECISION_APPROVER_ROLES,
  buildDecisionFromComplaintAnalysis,
  buildDecisionFromPredictiveInsight,
  type DecisionWithAudit,
} from './decisionEngine.ts';
import {
  evaluateFeedbackAndLearning,
  type FeedbackEvaluationSummary,
} from './feedbackEngine.ts';
import { assertValidAdaptiveContext, filterByBuildingIsolation } from './validation.ts';

export interface AdaptiveBrainInput {
  context: AdaptiveContext;
  activeComplaint?: {
    complaintId: string;
    complaintText: string;
    inputModality: InputModality;
    area?: string;
  };
  historicalComplaints: readonly HistoricalComplaintRecord[];
  maintenanceHistory?: readonly HistoricalMaintenanceRecord[];
  predictiveOptions?: Omit<PredictiveAnalysisOptions, 'maintenanceHistory' | 'nowIso'>;
  feedbackRecords?: readonly ResolutionFeedback[];
  evaluationRuns?: readonly ModelEvaluationRun[];
  adaptionClientOverride?: AdaptionClient;
  nowIso?: string;
}

export interface AdaptiveBrainReport {
  context: AdaptiveContext;
  adaptionStatus: AdaptionStatus;
  isolatedHistoricalCount: number;
  isolatedMaintenanceCount: number;
  complaintAnalysis: ComplaintAnalysis | null;
  predictiveIntelligence: PredictiveAnalysisResult;
  pendingDecisions: DecisionWithAudit[];
  feedbackSummary: FeedbackEvaluationSummary;
  roleCapabilityNote: string;
  generatedAt: string;
}

/**
 * Engine 1: Adaptive AI Brain.
 *
 * Orchestrates context-aware, explainable intelligence across:
 * - Organization & Building isolation
 * - Building type & User role awareness
 * - Complaint analysis (Engine 2)
 * - Predictive intelligence with honest InsufficientDataReport gating (Engine 3)
 * - Human-in-the-loop decision recommendations (Engine 4)
 * - Verified feedback & evaluation status (Engine 5)
 *
 * Never invents Adaption endpoints, never fabricates historical records,
 * and never auto-executes consequential actions.
 */
export function runAdaptiveBrain(input: AdaptiveBrainInput): AdaptiveBrainReport {
  assertValidAdaptiveContext(input.context);

  const nowIso = input.nowIso ?? new Date().toISOString();
  const client = input.adaptionClientOverride ?? adaptionClient;
  const adaptionStatus = client.getStatus();

  // Strictly isolate historical complaints and maintenance work orders to active org & building
  const isolatedHistory = filterByBuildingIsolation(
    input.historicalComplaints,
    input.context
  );
  const isolatedMaintenance = filterByBuildingIsolation(
    input.maintenanceHistory ?? [],
    input.context
  );

  // Engine 2: Intelligent Complaint Engine (if an active complaint was provided)
  const complaintAnalysis = input.activeComplaint
    ? analyzeComplaintLocally({
        complaintId: input.activeComplaint.complaintId,
        complaintText: input.activeComplaint.complaintText,
        inputModality: input.activeComplaint.inputModality,
        area: input.activeComplaint.area,
        context: input.context,
        existingBuildingComplaints: isolatedHistory,
        nowIso,
      })
    : null;

  // Engine 3: Predictive Building Intelligence (returns InsufficientDataReport if < threshold)
  const predictiveIntelligence = runPredictiveBuildingIntelligence(
    input.context,
    isolatedHistory,
    {
      ...input.predictiveOptions,
      maintenanceHistory: isolatedMaintenance,
      nowIso,
    }
  );

  // Engine 4: Adaptive Decision Engine (human approval always required)
  const pendingDecisions: DecisionWithAudit[] = [];
  const canReviewDecisions = DECISION_APPROVER_ROLES.has(input.context.userRole);

  if (
    complaintAnalysis &&
    (complaintAnalysis.urgency === 'high' || complaintAnalysis.urgency === 'emergency')
  ) {
    pendingDecisions.push(buildDecisionFromComplaintAnalysis(complaintAnalysis, nowIso));
  }

  if (predictiveIntelligence.status === 'ready') {
    for (const insight of predictiveIntelligence.insights) {
      pendingDecisions.push(buildDecisionFromPredictiveInsight(insight, nowIso));
    }
  }

  // Engine 5: Feedback & Learning Evaluation Summary
  const feedbackSummary = evaluateFeedbackAndLearning(
    input.context,
    input.feedbackRecords ?? [],
    input.evaluationRuns ?? [],
    nowIso
  );

  const roleCapabilityNote = canReviewDecisions
    ? `Role "${input.context.userRole}" is authorized to review and approve/reject pending building-management decisions.`
    : `Role "${input.context.userRole}" has read/intake scope only; consequential decisions require approval from a Building Manager or Organization Owner.`;

  return {
    context: input.context,
    adaptionStatus,
    isolatedHistoricalCount: isolatedHistory.length,
    isolatedMaintenanceCount: isolatedMaintenance.length,
    complaintAnalysis,
    predictiveIntelligence,
    pendingDecisions,
    feedbackSummary,
    roleCapabilityNote,
    generatedAt: nowIso,
  };
}
