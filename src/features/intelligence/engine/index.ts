export {
  EngineValidationError,
  EngineAuthorizationError,
  TenantIsolationError,
  assertValidAdaptiveContext,
  assertSameBuildingScope,
  filterByBuildingIsolation,
} from './validation.ts';

export {
  analyzeComplaintLocally,
  analyzeComplaintWithOptionalAdaption,
  detectDuplicateComplaints,
  type HistoricalComplaintRecord,
  type ComplaintAnalysisInput,
} from './complaintEngine.ts';

export {
  runPredictiveBuildingIntelligence,
  DEFAULT_MIN_PREDICTIVE_RECORDS,
  DEFAULT_RECURRING_THRESHOLD,
  DEFAULT_EQUIPMENT_REPEAT_THRESHOLD,
  type BuildingRiskLevel,
  type HistoricalMaintenanceRecord,
  type TrendSummary,
  type PredictiveAnalysisSuccess,
  type PredictiveAnalysisResult,
  type PredictiveAnalysisOptions,
} from './predictiveEngine.ts';

export {
  MULTILINGUAL_CATEGORY_KEYWORDS,
  detectComplaintLanguage,
  summarizeComplaintDeterministically,
  type LanguageDetectionResult,
} from './multilingual.ts';

export {
  DECISION_APPROVER_ROLES,
  createAdaptiveDecision,
  buildDecisionFromComplaintAnalysis,
  buildDecisionFromPredictiveInsight,
  reviewAdaptiveDecision,
  recordDecisionOutcome,
  type HumanDecisionAction,
  type DecisionAuditEntry,
  type CreateDecisionInput,
  type DecisionWithAudit,
  type ReviewDecisionInput,
  type RecordOutcomeInput,
} from './decisionEngine.ts';

export {
  captureResolutionFeedback,
  evaluateFeedbackAndLearning,
  type CaptureFeedbackInput,
  type LearningStatus,
  type FeedbackEvaluationSummary,
} from './feedbackEngine.ts';

export {
  runAdaptiveBrain,
  type AdaptiveBrainInput,
  type AdaptiveBrainReport,
} from './adaptiveBrain.ts';
