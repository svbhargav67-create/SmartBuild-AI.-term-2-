import type { BuildingType } from '../../types/organization.ts';
import type { ComplaintCategory, ComplaintPriority, SupportedLanguageCode } from '../../types/ai.ts';
import type {
  AdaptiveContext,
  ComplaintAnalysis,
  InferenceSource,
  ModelEvaluationRun,
  PredictiveInsight,
  ResolutionFeedback,
} from '../../types/intelligence.ts';

export type AdaptionConnectionState = 'not_configured' | 'configured' | 'error';

export interface AdaptionClientConfig {
  /**
   * Secure backend proxy URL or supported deployed model endpoint.
   * Must be supplied via environment variable (VITE_ADAPTION_PROXY_URL).
   * Never invent or hardcode an endpoint URL.
   */
  endpointUrl: string | null;
  /**
   * Deployed Adaption / AutoScientist model identifier.
   * Must be supplied via environment variable (VITE_ADAPTION_MODEL_ID).
   */
  modelId: string | null;
  /** Optional request timeout in milliseconds (default: 15000). */
  timeoutMs?: number;
}

export interface AdaptionStatus {
  configured: boolean;
  status: AdaptionConnectionState;
  label: 'Not Configured' | 'Configured' | 'Connection Error';
  modelId: string | null;
  reason: string;
}

export type AdaptionTaskType =
  | 'complaint_analysis'
  | 'predictive_intelligence'
  | 'decision_recommendation';

export interface AdaptionInferenceRequest<TPayload> {
  task: AdaptionTaskType;
  modelId: string;
  context: AdaptiveContext;
  payload: TPayload;
  requestedAt: string;
}

export interface AdaptionInferenceResponse<TResult> {
  inferenceSource: Extract<InferenceSource, 'adaption_model'>;
  modelIdentifier: string;
  result: TResult;
  latencyMs: number;
  receivedAt: string;
}

export type AdaptionErrorCode =
  | 'NOT_CONFIGURED'
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'HTTP_ERROR'
  | 'INVALID_RESPONSE';

export class AdaptionClientError extends Error {
  readonly code: AdaptionErrorCode;
  readonly httpStatus?: number;

  constructor(code: AdaptionErrorCode, message: string, httpStatus?: number) {
    super(message);
    this.name = 'AdaptionClientError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

/**
 * Input record accepted by the dataset exporter.
 * Intentionally excludes resident personal fields (name, email, phone, userId, unit).
 */
export interface ExportableComplaintRecord {
  complaintText: string;
  language: SupportedLanguageCode;
  buildingType: BuildingType;
  analysis: Pick<
    ComplaintAnalysis,
    'category' | 'urgency' | 'explanation' | 'recommendedAction' | 'confidence'
  >;
  feedback: Pick<
    ResolutionFeedback,
    | 'verifiedCategory'
    | 'verifiedUrgency'
    | 'wasRecommendationHelpful'
    | 'verifiedResolutionAction'
    | 'resolutionNotes'
    | 'isVerified'
    | 'submittedAt'
  >;
}

/**
 * Single PII-free JSONL training/evaluation record formatted for Adaption
 * dataset generation, curation, expansion, and AutoScientist workflows.
 */
export interface AdaptionDatasetRecord {
  schemaVersion: '1.0';
  buildingType: BuildingType;
  language: SupportedLanguageCode;
  input: {
    complaintText: string;
  };
  output: {
    category: ComplaintCategory;
    urgency: ComplaintPriority;
    explanation: string;
    recommendedAction: string;
  };
  verifiedFeedback: {
    wasRecommendationHelpful: boolean;
    verifiedResolutionAction: string;
    resolutionNotes: string | null;
    verifiedAt: string;
  };
}

export interface DatasetExportResult {
  jsonl: string;
  records: AdaptionDatasetRecord[];
  exportedCount: number;
  skippedUnverifiedCount: number;
  piiRedactionsCount: number;
  exportedAt: string;
}

export type {
  AdaptiveContext,
  ComplaintAnalysis,
  PredictiveInsight,
  ResolutionFeedback,
  ModelEvaluationRun,
};
