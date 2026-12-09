import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env, validateSupabaseEnv } from '../config/env.ts';

export class SupabaseConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SupabaseConfigError';
  }
}

export interface SupabaseConnectionStatus {
  configured: boolean;
  initialized: boolean;
  projectUrl: string | null;
  error: string | null;
}

let cachedClient: SupabaseClient | null = null;

/**
 * Creates a real Supabase client from explicit, validated credentials.
 * Never accepts secret keys and never creates mock clients.
 */
export function createValidatedSupabaseClient(
  url: string | null,
  publishableKey: string | null
): SupabaseClient {
  const validation = validateSupabaseEnv(url, publishableKey);
  if (!validation.valid || !url || !publishableKey) {
    throw new SupabaseConfigError(
      validation.error ?? 'Invalid Supabase configuration.'
    );
  }

  return createClient(url, publishableKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
}

/**
 * Returns the centralized Supabase client singleton if VITE_SUPABASE_URL and
 * VITE_SUPABASE_PUBLISHABLE_KEY are validly configured. Returns null otherwise
 * so callers can render an honest disconnected state without mocking data.
 */
export function getSupabaseClient(): SupabaseClient | null {
  if (!env.isSupabaseConfigured || !env.supabaseUrl || !env.supabasePublishableKey) {
    return null;
  }

  if (!cachedClient) {
    cachedClient = createValidatedSupabaseClient(
      env.supabaseUrl,
      env.supabasePublishableKey
    );
  }

  return cachedClient;
}

/**
 * Returns the centralized Supabase client or throws a typed SupabaseConfigError
 * if environment variables are missing or invalid.
 */
export function requireSupabaseClient(): SupabaseClient {
  const client = getSupabaseClient();
  if (!client) {
    throw new SupabaseConfigError(
      env.supabaseConfigError ??
        'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local.'
    );
  }
  return client;
}

/**
 * Reports honest Supabase configuration and client initialization status.
 */
export function getSupabaseStatus(): SupabaseConnectionStatus {
  if (!env.isSupabaseConfigured) {
    return {
      configured: false,
      initialized: false,
      projectUrl: env.supabaseUrl,
      error: env.supabaseConfigError,
    };
  }

  try {
    const client = getSupabaseClient();
    return {
      configured: true,
      initialized: Boolean(client),
      projectUrl: env.supabaseUrl,
      error: null,
    };
  } catch (err) {
    return {
      configured: false,
      initialized: false,
      projectUrl: env.supabaseUrl,
      error: err instanceof Error ? err.message : 'Failed to initialize Supabase client.',
    };
  }
}

/**
 * Pre-initialized centralized client export (null when env vars are not configured).
 */
export const supabase: SupabaseClient | null = getSupabaseClient();
