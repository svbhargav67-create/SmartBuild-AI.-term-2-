import type { AdaptiveContext, ComplaintAnalysis, InputModality } from '../../types/intelligence.ts';
import {
  analyzeComplaintLocally,
  type ComplaintAnalysisInput,
} from '../../features/intelligence/engine/complaintEngine.ts';
import { adaptionClient, type AdaptionClient } from './adaptionClient.ts';
import { sanitizeTextForDataset } from './datasetExporter.ts';
import type { AdaptionStatus, AdaptionTaskType } from './types.ts';

/**
 * Canonical dataset concept preserved for future Adaption / AutoScientist integration.
 * No training or deployment is executed here.
 */
export const BUILDING_COMPLAINT_TARGET_DATASET = {
  datasetName: 'Building Complaint Target',
  schemaVersion: '1.0.0',
  piiScrubbingRequired: true,
  verifiedOutcomeRequired: true,
  supportedLanguages: ['en', 'kn', 'hi', 'ta', 'te'] as const,
} as const;

/**
 * Typed Backend Proxy Contract for connecting a future server-side Adaption proxy
 * (e.g. Supabase Edge Function or backend service holding API keys server-side).
 *
 * Does NOT assume an unverified Adaption vendor wire format — the backend proxy
 * translates this stable internal contract into the documented Adaption API when connected.
 */
export interface AdaptionProxyRequest<TPayload> {
  taskType: AdaptionTaskType;
  modelId: string;
  context: AdaptiveContext;
  sanitizedPayload: TPayload;
  requestedAt: string;
}

export interface AdaptionProxyResponse<TResult> {
  inferenceSource: 'adaption_model' | 'local_rule_engine';
  modelIdentifier: string | null;
  fallbackTriggered: boolean;
  fallbackReason: string | null;
  adaptionStatus: AdaptionStatus;
  result: TResult;
}

/**
 * Sanitizes outbound complaint text before sending to any external inference proxy
 * so emails, phone numbers, and flat/room PII are never transmitted.
 */
export function prepareSanitizedProxyComplaintPayload(input: {
  complaintId: string;
  complaintText: string;
  inputModality: InputModality;
  area?: string;
}): {
  complaintId: string;
  complaintText: string;
  inputModality: InputModality;
  area?: string;
  piiScrubbed: boolean;
} {
  const textRes = sanitizeTextForDataset(input.complaintText);
  const areaRes = input.area ? sanitizeTextForDataset(input.area) : null;
  return {
    complaintId: input.complaintId,
    complaintText: textRes.sanitizedText,
    inputModality: input.inputModality,
    area: areaRes?.sanitizedText,
    piiScrubbed: textRes.redactionCount > 0 || (areaRes?.redactionCount ?? 0) > 0,
  };
}

/**
 * Safe complaint analysis entrypoint with automatic fallback to local deterministic
 * rules whenever Adaption is not configured, times out, or returns an error.
 *
 * Strictly separates `adaption_model` from `local_rule_engine` outputs.
 */
export async function analyzeComplaintWithSafeFallback(
  input: ComplaintAnalysisInput,
  clientOverride?: AdaptionClient
): Promise<AdaptionProxyResponse<ComplaintAnalysis>> {
  const client = clientOverride ?? adaptionClient;
  const status = client.getStatus();

  if (!status.configured) {
    const localResult = analyzeComplaintLocally(input);
    return {
      inferenceSource: 'local_rule_engine',
      modelIdentifier: null,
      fallbackTriggered: true,
      fallbackReason: status.reason,
      adaptionStatus: status,
      result: localResult,
    };
  }

  const sanitized = prepareSanitizedProxyComplaintPayload({
    complaintId: input.complaintId,
    complaintText: input.complaintText,
    inputModality: input.inputModality,
    area: input.area,
  });

  try {
    const live = await client.invokeModel<
      typeof sanitized,
      Omit<ComplaintAnalysis, 'inferenceSource' | 'modelIdentifier'>
    >('complaint_analysis', input.context, sanitized);

    return {
      inferenceSource: 'adaption_model',
      modelIdentifier: live.modelIdentifier,
      fallbackTriggered: false,
      fallbackReason: null,
      adaptionStatus: status,
      result: {
        ...live.result,
        inferenceSource: 'adaption_model',
        modelIdentifier: live.modelIdentifier,
      },
    };
  } catch (err) {
    const localResult = analyzeComplaintLocally(input);
    return {
      inferenceSource: 'local_rule_engine',
      modelIdentifier: null,
      fallbackTriggered: true,
      fallbackReason:
        err instanceof Error
          ? `Adaption proxy unavailable (${err.message}); fell back to local deterministic analysis.`
          : 'Adaption proxy unavailable; fell back to local deterministic analysis.',
      adaptionStatus: status,
      result: localResult,
    };
  }
}
