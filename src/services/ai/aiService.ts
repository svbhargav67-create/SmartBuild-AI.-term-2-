import { env } from '@/config/env';
import type { AiComplaintDraft, AiRequestContext } from '@/types/ai';

export interface AiServiceStatus {
  connected: boolean;
  reason: string;
}

/**
 * Modular AI integration client.
 *
 * Security & Honesty Rules:
 * - Calls only a server-side proxy (`VITE_AI_PROXY_URL`); never embeds provider API keys.
 * - Never fabricates building FAQs, payment records, or complaint IDs when disconnected.
 */
export function getAiServiceStatus(): AiServiceStatus {
  if (!env.isAiProxyConfigured) {
    return {
      connected: false,
      reason: 'AI proxy endpoint (VITE_AI_PROXY_URL) is not configured.',
    };
  }

  return {
    connected: true,
    reason: 'AI proxy endpoint configured.',
  };
}

export async function requestComplaintClassification(
  utterance: string,
  context: AiRequestContext
): Promise<AiComplaintDraft> {
  if (!env.aiProxyUrl) {
    throw new Error(
      'AI service is not configured. Set VITE_AI_PROXY_URL to connect an OpenAI-compatible server proxy.'
    );
  }

  const response = await fetch(`${env.aiProxyUrl}/classify-complaint`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ utterance, context }),
  });

  if (!response.ok) {
    throw new Error(`AI proxy request failed with status ${response.status}.`);
  }

  return (await response.json()) as AiComplaintDraft;
}
