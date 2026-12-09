import type { AuthChangeEvent, Session, SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseClient } from '../../lib/supabase.ts';
import type { AuthActionResult, SignInInput, SignUpInput } from './types.ts';

export const MIN_PASSWORD_LENGTH = 8;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmail(email: string): string | null {
  const trimmed = email.trim();
  if (!trimmed) return 'Email address is required.';
  if (!EMAIL_PATTERN.test(trimmed)) return 'Enter a valid email address.';
  return null;
}

export function validatePassword(password: string): string | null {
  if (!password) return 'Password is required.';
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`;
  }
  return null;
}

/**
 * Checks whether a Supabase JWT session is expired (with optional clock-skew buffer).
 */
export function isSessionExpired(
  session: Pick<Session, 'expires_at'> | null,
  nowEpochSeconds = Math.floor(Date.now() / 1000),
  skewSeconds = 15
): boolean {
  if (!session || typeof session.expires_at !== 'number') {
    return false;
  }
  return session.expires_at <= nowEpochSeconds + skewSeconds;
}

function resolveClient(override?: SupabaseClient | null): SupabaseClient | null {
  return override !== undefined ? override : getSupabaseClient();
}

/**
 * Registers a new user via Supabase Auth.
 *
 * SECURITY:
 * - Never sends privileged role claims or is_platform_super_admin in signup metadata.
 * - Does not directly insert into public.profiles (handled by D2 auth.users trigger
 *   to guarantee zero duplicate profiles and prevent privilege escalation).
 */
export async function signUpWithEmail(
  input: SignUpInput,
  clientOverride?: SupabaseClient | null
): Promise<AuthActionResult<{ userId: string | null }>> {
  const emailErr = validateEmail(input.email);
  if (emailErr) return { ok: false, error: emailErr };

  const passwordErr = validatePassword(input.password);
  if (passwordErr) return { ok: false, error: passwordErr };

  if (!input.fullName || input.fullName.trim().length < 2) {
    return { ok: false, error: 'Full name must be at least 2 characters long.' };
  }

  const client = resolveClient(clientOverride);
  if (!client) {
    return {
      ok: false,
      error:
        'Supabase authentication is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local.',
    };
  }

  try {
    const { data, error } = await client.auth.signUp({
      email: input.email.trim().toLowerCase(),
      password: input.password,
      options: {
        // Only non-privileged display metadata; roles are NEVER set from client signup
        data: {
          full_name: input.fullName.trim(),
          preferred_language: input.preferredLanguage,
          phone: input.phone?.trim() || undefined,
        },
      },
    });

    if (error) {
      return { ok: false, error: error.message };
    }

    return {
      ok: true,
      data: { userId: data.user?.id ?? null },
      requiresEmailConfirmation: !data.session,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to complete registration.',
    };
  }
}

export async function signInWithEmail(
  input: SignInInput,
  clientOverride?: SupabaseClient | null
): Promise<AuthActionResult<{ session: Session }>> {
  const emailErr = validateEmail(input.email);
  if (emailErr) return { ok: false, error: emailErr };

  if (!input.password) {
    return { ok: false, error: 'Password is required.' };
  }

  const client = resolveClient(clientOverride);
  if (!client) {
    return {
      ok: false,
      error:
        'Supabase authentication is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local.',
    };
  }

  try {
    const { data, error } = await client.auth.signInWithPassword({
      email: input.email.trim().toLowerCase(),
      password: input.password,
    });

    if (error || !data.session) {
      return { ok: false, error: error?.message ?? 'Invalid email or password.' };
    }

    return { ok: true, data: { session: data.session } };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to sign in.',
    };
  }
}

export async function signOutSession(
  clientOverride?: SupabaseClient | null
): Promise<AuthActionResult> {
  const client = resolveClient(clientOverride);
  if (!client) {
    return { ok: true };
  }

  try {
    const { error } = await client.auth.signOut();
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to sign out cleanly.',
    };
  }
}

export async function requestPasswordResetEmail(
  email: string,
  redirectTo?: string,
  clientOverride?: SupabaseClient | null
): Promise<AuthActionResult> {
  const emailErr = validateEmail(email);
  if (emailErr) return { ok: false, error: emailErr };

  const client = resolveClient(clientOverride);
  if (!client) {
    return {
      ok: false,
      error: 'Supabase authentication is not configured.',
    };
  }

  try {
    const resolvedRedirect =
      redirectTo ??
      (typeof window !== 'undefined' ? `${window.location.origin}/reset-password` : undefined);

    const { error } = await client.auth.resetPasswordForEmail(
      email.trim().toLowerCase(),
      resolvedRedirect ? { redirectTo: resolvedRedirect } : undefined
    );

    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to send password reset email.',
    };
  }
}

export async function updateAuthenticatedPassword(
  newPassword: string,
  clientOverride?: SupabaseClient | null
): Promise<AuthActionResult> {
  const passwordErr = validatePassword(newPassword);
  if (passwordErr) return { ok: false, error: passwordErr };

  const client = resolveClient(clientOverride);
  if (!client) {
    return { ok: false, error: 'Supabase authentication is not configured.' };
  }

  try {
    const { error } = await client.auth.updateUser({ password: newPassword });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to update password.',
    };
  }
}

/**
 * Retrieves the current persisted session and checks expiration.
 * If expired, attempts refresh via Supabase Auth; if refresh fails, reports expired.
 */
export async function restoreActiveSession(
  clientOverride?: SupabaseClient | null
): Promise<{ session: Session | null; expired: boolean; error: string | null }> {
  const client = resolveClient(clientOverride);
  if (!client) {
    return { session: null, expired: false, error: null };
  }

  try {
    const { data, error } = await client.auth.getSession();
    if (error) {
      return { session: null, expired: false, error: error.message };
    }

    const session = data.session;
    if (!session) {
      return { session: null, expired: false, error: null };
    }

    if (isSessionExpired(session)) {
      const refreshed = await client.auth.refreshSession();
      if (refreshed.error || !refreshed.data.session) {
        return {
          session: null,
          expired: true,
          error: 'Your session has expired. Please sign in again.',
        };
      }
      return { session: refreshed.data.session, expired: false, error: null };
    }

    return { session, expired: false, error: null };
  } catch (err) {
    return {
      session: null,
      expired: false,
      error: err instanceof Error ? err.message : 'Failed to restore session.',
    };
  }
}

export function subscribeToAuthStateChanges(
  handler: (event: AuthChangeEvent, session: Session | null) => void,
  clientOverride?: SupabaseClient | null
): () => void {
  const client = resolveClient(clientOverride);
  if (!client) {
    return () => undefined;
  }

  const { data } = client.auth.onAuthStateChange(handler);
  return () => {
    data.subscription.unsubscribe();
  };
}
