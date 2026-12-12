import { env } from './env.ts';

/**
 * Canonical Supabase Edge Function name used by `analyzeComplaintWithHostedAi()`
 * in `src/services/bms/complaintService.ts`.
 */
export const ADAPTION_EDGE_FUNCTION_NAME = 'adaption-complaint-analyze';

export type AiProxyStatusMode =
  | 'supabase_edge_function'
  | 'custom_proxy'
  | 'not_configured'
  | 'unavailable';

export type AiProxyConnectivityState = 'unverified' | 'connected' | 'unavailable';

export type AiProxyStatusTone = 'emerald' | 'sky' | 'amber' | 'neutral';

export interface AiProxyStatusInfo {
  configured: boolean;
  mode: AiProxyStatusMode;
  statusText: string;
  tone: AiProxyStatusTone;
  detail: string;
}

export interface AiProxyStatusOptions {
  adaptionProxyUrl?: string | null;
  isSupabaseConfigured?: boolean;
  connectivityCheck?: AiProxyConnectivityState;
}

/**
 * Resolves an honest AI Proxy status matching the actual production request path
 * in `analyzeComplaintWithHostedAi()`:
 *
 * 1. Explicit custom proxy (`VITE_ADAPTION_PROXY_URL`) -> 'Custom Proxy'
 * 2. Production default (`VITE_SUPABASE_URL` + publishable key) -> 'Supabase Edge Function'
 * 3. Neither configured -> 'Not Configured'
 *
 * Security & honesty rule:
 * - Never report 'Connected' based solely on environment variables.
 * - 'Connected' is returned only when an actual connectivity check succeeded.
 * - 'Unavailable' is returned when an actual connectivity check failed.
 * - Public pages must not send unauthenticated probes to the JWT-protected Edge Function.
 */
export function resolveAiProxyStatus(options?: AiProxyStatusOptions): AiProxyStatusInfo {
  const explicitProxyUrl =
    options && 'adaptionProxyUrl' in options
      ? options.adaptionProxyUrl?.trim() || null
      : env.adaptionProxyUrl;
  const supabaseConfigured =
    options && 'isSupabaseConfigured' in options
      ? Boolean(options.isSupabaseConfigured)
      : env.isSupabaseConfigured;
  const connectivity = options?.connectivityCheck ?? 'unverified';
  const hasConfiguredRoute = Boolean(explicitProxyUrl || supabaseConfigured);

  if (connectivity === 'unavailable') {
    return {
      configured: hasConfiguredRoute,
      mode: 'unavailable',
      statusText: 'Unavailable',
      tone: 'amber',
      detail:
        'Live AI proxy connectivity check failed; local deterministic fallback remains available.',
    };
  }

  if (connectivity === 'connected' && hasConfiguredRoute) {
    return {
      configured: true,
      mode: explicitProxyUrl ? 'custom_proxy' : 'supabase_edge_function',
      statusText: 'Connected',
      tone: 'emerald',
      detail: explicitProxyUrl
        ? `Verified live connectivity to custom AI proxy (${explicitProxyUrl}).`
        : `Verified live connectivity to Supabase Edge Function (${ADAPTION_EDGE_FUNCTION_NAME}).`,
    };
  }

  if (explicitProxyUrl) {
    return {
      configured: true,
      mode: 'custom_proxy',
      statusText: 'Custom Proxy',
      tone: 'sky',
      detail: `Configured to route authenticated AI requests via custom proxy (${explicitProxyUrl}). Connectivity is verified during authenticated inference.`,
    };
  }

  if (supabaseConfigured) {
    return {
      configured: true,
      mode: 'supabase_edge_function',
      statusText: 'Supabase Edge Function',
      tone: 'sky',
      detail: `Configured to route authenticated AI requests via Supabase Edge Function (${ADAPTION_EDGE_FUNCTION_NAME}). Connectivity is verified during authenticated inference.`,
    };
  }

  return {
    configured: false,
    mode: 'not_configured',
    statusText: 'Not Configured',
    tone: 'neutral',
    detail:
      'Neither Supabase Edge Function configuration nor an explicit AI proxy URL (VITE_ADAPTION_PROXY_URL) is configured.',
  };
}
