import { env } from '../../config/env.ts';
import {
  AdaptionClientError,
  type AdaptionClientConfig,
  type AdaptionInferenceRequest,
  type AdaptionInferenceResponse,
  type AdaptionStatus,
  type AdaptionTaskType,
} from './types.ts';
import type { AdaptiveContext } from '../../types/intelligence.ts';

const DEFAULT_TIMEOUT_MS = 15_000;

export interface AdaptionClientDependencies {
  fetchImpl?: typeof fetch;
}

/**
 * Clean, security-first client for connecting SmartBuild AI to a deployed
 * Adaption / AutoScientist model via a user-configured secure backend proxy
 * or supported endpoint.
 *
 * Guarantees:
 * - Never embeds or accepts API keys in frontend code (secrets stay server-side).
 * - Never invents endpoint URLs or model IDs.
 * - Reports `Not Configured` honestly when environment configuration is absent.
 * - Reports network/HTTP/timeout failures honestly without fabricating predictions.
 * - Always tags live responses with `inferenceSource: 'adaption_model'` so callers
 *   keep model inference strictly separate from local rule-based processing.
 */
export class AdaptionClient {
  private readonly endpointUrl: string | null;
  private readonly modelId: string | null;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(config: AdaptionClientConfig, deps?: AdaptionClientDependencies) {
    this.endpointUrl = config.endpointUrl?.trim() ? config.endpointUrl.trim().replace(/\/+$/, '') : null;
    this.modelId = config.modelId?.trim() ? config.modelId.trim() : null;
    this.timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchImpl = deps?.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  getStatus(): AdaptionStatus {
    if (!this.endpointUrl && !this.modelId) {
      return {
        configured: false,
        status: 'not_configured',
        label: 'Not Configured',
        modelId: null,
        reason:
          'Set VITE_ADAPTION_PROXY_URL and VITE_ADAPTION_MODEL_ID in .env.local to connect a deployed Adaption model.',
      };
    }

    if (!this.endpointUrl) {
      return {
        configured: false,
        status: 'not_configured',
        label: 'Not Configured',
        modelId: this.modelId,
        reason: 'Missing VITE_ADAPTION_PROXY_URL for the Adaption backend proxy or endpoint.',
      };
    }

    if (!this.modelId) {
      return {
        configured: false,
        status: 'not_configured',
        label: 'Not Configured',
        modelId: null,
        reason: 'Missing VITE_ADAPTION_MODEL_ID for the deployed Adaption model.',
      };
    }

    return {
      configured: true,
      status: 'configured',
      label: 'Configured',
      modelId: this.modelId,
      reason: 'Adaption endpoint and model identifier are configured via environment variables.',
    };
  }

  async invokeModel<TPayload, TResult>(
    task: AdaptionTaskType,
    context: AdaptiveContext,
    payload: TPayload
  ): Promise<AdaptionInferenceResponse<TResult>> {
    const status = this.getStatus();
    if (!status.configured || !this.endpointUrl || !this.modelId) {
      throw new AdaptionClientError('NOT_CONFIGURED', status.reason);
    }

    const requestBody: AdaptionInferenceRequest<TPayload> = {
      task,
      modelId: this.modelId,
      context,
      payload,
      requestedAt: new Date().toISOString(),
    };

    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), this.timeoutMs);
    const startedAt = Date.now();

    try {
      const response = await this.fetchImpl(this.endpointUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new AdaptionClientError(
          'HTTP_ERROR',
          `Adaption model request failed with HTTP status ${response.status}.`,
          response.status
        );
      }

      let parsed: unknown;
      try {
        parsed = await response.json();
      } catch {
        throw new AdaptionClientError(
          'INVALID_RESPONSE',
          'Adaption endpoint returned a non-JSON response.'
        );
      }

      if (!parsed || typeof parsed !== 'object' || !('result' in parsed)) {
        throw new AdaptionClientError(
          'INVALID_RESPONSE',
          'Adaption endpoint response did not match the expected { result } contract.'
        );
      }

      const typedParsed = parsed as { result: TResult; modelIdentifier?: string };

      return {
        inferenceSource: 'adaption_model',
        modelIdentifier: typedParsed.modelIdentifier ?? this.modelId,
        result: typedParsed.result,
        latencyMs: Date.now() - startedAt,
        receivedAt: new Date().toISOString(),
      };
    } catch (error) {
      if (error instanceof AdaptionClientError) {
        throw error;
      }
      if (error instanceof Error && error.name === 'AbortError') {
        throw new AdaptionClientError(
          'TIMEOUT',
          `Adaption model request timed out after ${this.timeoutMs}ms.`
        );
      }
      throw new AdaptionClientError(
        'NETWORK_ERROR',
        error instanceof Error
          ? `Unable to reach Adaption endpoint: ${error.message}`
          : 'Unable to reach Adaption endpoint due to a network error.'
      );
    } finally {
      clearTimeout(timeoutHandle);
    }
  }
}

/**
 * Default singleton client wired strictly from runtime environment variables.
 */
export const adaptionClient = new AdaptionClient({
  endpointUrl: env.adaptionProxyUrl,
  modelId: env.adaptionModelId,
});
