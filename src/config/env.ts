/**
 * Typed runtime environment configuration for SmartBuild AI.
 *
 * Security rule:
 * - Never read or embed secret keys (OpenAI, payment gateway secrets, Supabase secret/service_role keys) here.
 * - If backend credentials are missing or invalid, expose an honest disconnected status instead of faking data.
 */
export interface AppEnvironment {
  appName: string;
  appEnv: string;
  supabaseUrl: string | null;
  supabasePublishableKey: string | null;
  supabaseConfigError: string | null;
  aiProxyUrl: string | null;
  adaptionProxyUrl: string | null;
  adaptionModelId: string | null;
  isSupabaseConfigured: boolean;
  isAiProxyConfigured: boolean;
  isAdaptionConfigured: boolean;
}

function readOptionalEnv(key: string): string | null {
  const metaEnv = (import.meta as { env?: Record<string, unknown> }).env;
  const raw = metaEnv?.[key];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function validateSupabaseEnv(
  url: string | null,
  publishableKey: string | null
): { valid: boolean; error: string | null } {
  if (!url && !publishableKey) {
    return {
      valid: false,
      error:
        'Missing VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local.',
    };
  }
  if (!url) {
    return {
      valid: false,
      error: 'Missing VITE_SUPABASE_URL in .env.local.',
    };
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return {
        valid: false,
        error: 'VITE_SUPABASE_URL must use https:// or http:// protocol.',
      };
    }
  } catch {
    return {
      valid: false,
      error: 'VITE_SUPABASE_URL is not a valid URL.',
    };
  }
  if (!publishableKey) {
    return {
      valid: false,
      error: 'Missing VITE_SUPABASE_PUBLISHABLE_KEY in .env.local.',
    };
  }
  if (publishableKey.startsWith('sb_secret_') || publishableKey.includes('service_role')) {
    return {
      valid: false,
      error:
        'Security violation: Supabase secret/service_role keys must never be used in frontend code.',
    };
  }
  return { valid: true, error: null };
}

const supabaseUrl = readOptionalEnv('VITE_SUPABASE_URL');
const supabasePublishableKey = readOptionalEnv('VITE_SUPABASE_PUBLISHABLE_KEY');
const supabaseValidation = validateSupabaseEnv(supabaseUrl, supabasePublishableKey);
const aiProxyUrl = readOptionalEnv('VITE_AI_PROXY_URL');
const adaptionProxyUrl = readOptionalEnv('VITE_ADAPTION_PROXY_URL');
const adaptionModelId = readOptionalEnv('VITE_ADAPTION_MODEL_ID');

export const env: AppEnvironment = {
  appName: readOptionalEnv('VITE_APP_NAME') ?? 'SmartBuild AI',
  appEnv: readOptionalEnv('VITE_APP_ENV') ?? 'development',
  supabaseUrl,
  supabasePublishableKey,
  supabaseConfigError: supabaseValidation.error,
  aiProxyUrl,
  adaptionProxyUrl,
  adaptionModelId,
  isSupabaseConfigured: supabaseValidation.valid,
  isAiProxyConfigured: Boolean(aiProxyUrl),
  isAdaptionConfigured: Boolean(adaptionProxyUrl && adaptionModelId),
};
