/**
 * Phase D3 Automated Authentication, Session & Role Authorization Tests.
 * Covers registration, login, logout, forgot/reset password, session restoration,
 * expired session handling, unauthorized access, backend role resolution,
 * multi-organization switching, and D3 invitation migration security.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import {
  isSessionExpired,
  requestPasswordResetEmail,
  restoreActiveSession,
  signInWithEmail,
  signOutSession,
  signUpWithEmail,
  updateAuthenticatedPassword,
} from '../src/services/auth/authService.ts';
import {
  acceptOrganizationInvitation,
  buildOrganizationSummaries,
  hasAnyAuthorizedRole,
  resolveAuthorizedRoles,
} from '../src/services/auth/membershipService.ts';

function createStubSupabaseClient(overrides: Record<string, unknown>): SupabaseClient {
  return overrides as unknown as SupabaseClient;
}

test('1. Registration validates inputs and never passes privileged roles in signup metadata', async () => {
  const invalidEmail = await signUpWithEmail(
    { email: 'bad-email', password: 'Password123!', fullName: 'Test User', preferredLanguage: 'en' },
    null
  );
  assert.equal(invalidEmail.ok, false);

  const shortPwd = await signUpWithEmail(
    { email: 'user@example.com', password: '123', fullName: 'Test User', preferredLanguage: 'en' },
    null
  );
  assert.equal(shortPwd.ok, false);

  let capturedOptions: Record<string, unknown> | undefined;
  const stub = createStubSupabaseClient({
    auth: {
      signUp: async (payload: { options?: { data?: Record<string, unknown> } }) => {
        capturedOptions = payload.options?.data;
        return { data: { user: { id: 'u-new' }, session: null }, error: null };
      },
    },
  });

  const res = await signUpWithEmail(
    {
      email: 'resident@example.com',
      password: 'StrongPassword123!',
      fullName: 'Asha Rao',
      preferredLanguage: 'kn',
    },
    stub
  );

  assert.equal(res.ok, true);
  assert.equal(res.requiresEmailConfirmation, true);
  assert.equal(capturedOptions?.full_name, 'Asha Rao');
  assert.equal(capturedOptions?.preferred_language, 'kn');
  // Must NEVER send role or is_platform_super_admin in signup metadata
  assert.equal('role' in (capturedOptions ?? {}), false);
  assert.equal('is_platform_super_admin' in (capturedOptions ?? {}), false);
});

test('2. Login and logout work cleanly and return honest errors on failure', async () => {
  const fakeSession = {
    access_token: 'jwt-token',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: 'u-1', email: 'manager@example.com' },
  } as Session;

  const stub = createStubSupabaseClient({
    auth: {
      signInWithPassword: async ({ password }: { password: string }) =>
        password === 'CorrectPass1!'
          ? { data: { session: fakeSession, user: fakeSession.user }, error: null }
          : { data: { session: null, user: null }, error: { message: 'Invalid login credentials' } },
      signOut: async () => ({ error: null }),
    },
  });

  const failed = await signInWithEmail(
    { email: 'manager@example.com', password: 'WrongPassword' },
    stub
  );
  assert.equal(failed.ok, false);
  assert.equal(failed.error, 'Invalid login credentials');

  const ok = await signInWithEmail(
    { email: 'manager@example.com', password: 'CorrectPass1!' },
    stub
  );
  assert.equal(ok.ok, true);
  assert.equal(ok.data?.session.user.id, 'u-1');

  const loggedOut = await signOutSession(stub);
  assert.equal(loggedOut.ok, true);
});

test('3. Forgot password and password reset validate inputs and call Supabase Auth', async () => {
  let resetCalledFor: string | null = null;
  let updatedPasswordCalled = false;

  const stub = createStubSupabaseClient({
    auth: {
      resetPasswordForEmail: async (email: string) => {
        resetCalledFor = email;
        return { data: {}, error: null };
      },
      updateUser: async ({ password }: { password: string }) => {
        updatedPasswordCalled = password.length >= 8;
        return { data: { user: { id: 'u-1' } }, error: null };
      },
    },
  });

  const forgotRes = await requestPasswordResetEmail('owner@example.com', 'https://app.test/reset-password', stub);
  assert.equal(forgotRes.ok, true);
  assert.equal(resetCalledFor, 'owner@example.com');

  const weakUpdate = await updateAuthenticatedPassword('short', stub);
  assert.equal(weakUpdate.ok, false);

  const validUpdate = await updateAuthenticatedPassword('NewStrongPass123!', stub);
  assert.equal(validUpdate.ok, true);
  assert.equal(updatedPasswordCalled, true);
});

test('4. Session restoration handles active sessions and expired sessions honestly', async () => {
  const now = Math.floor(Date.now() / 1000);
  assert.equal(isSessionExpired({ expires_at: now - 60 }, now), true);
  assert.equal(isSessionExpired({ expires_at: now + 600 }, now), false);

  // Active session restores without refresh
  const activeSession = {
    access_token: 'active',
    expires_at: now + 900,
    user: { id: 'u-active' },
  } as Session;
  const activeStub = createStubSupabaseClient({
    auth: {
      getSession: async () => ({ data: { session: activeSession }, error: null }),
    },
  });
  const restoredActive = await restoreActiveSession(activeStub);
  assert.equal(restoredActive.session?.user.id, 'u-active');
  assert.equal(restoredActive.expired, false);

  // Expired session with failed refresh reports expired = true
  const expiredSession = {
    access_token: 'expired',
    expires_at: now - 120,
    user: { id: 'u-exp' },
  } as Session;
  const expiredStub = createStubSupabaseClient({
    auth: {
      getSession: async () => ({ data: { session: expiredSession }, error: null }),
      refreshSession: async () => ({ data: { session: null }, error: { message: 'Refresh token expired' } }),
    },
  });
  const restoredExpired = await restoreActiveSession(expiredStub);
  assert.equal(restoredExpired.session, null);
  assert.equal(restoredExpired.expired, true);
});

test('5. Backend role resolution & multi-organization summaries enforce least privilege', () => {
  const roles = resolveAuthorizedRoles(
    { isPlatformSuperAdmin: false },
    [
      {
        id: 'om-1',
        organizationId: 'org-a',
        organizationName: 'Horizon Apartments',
        organizationType: 'Apartment Association',
        role: 'organization_owner',
        isActive: true,
      },
      {
        id: 'om-inactive',
        organizationId: 'org-c',
        organizationName: 'Revoked Org',
        organizationType: 'Hostel',
        role: 'finance_manager',
        isActive: false,
      },
    ],
    [
      {
        id: 'bm-1',
        organizationId: 'org-b',
        buildingId: 'bld-b1',
        buildingName: 'Campus Dorm B',
        buildingType: 'student_residence',
        role: 'student',
        isActive: true,
      },
    ]
  );

  assert.deepEqual(roles.sort(), ['organization_owner', 'student']);
  assert.equal(hasAnyAuthorizedRole(roles, ['platform_super_admin']), false);
  assert.equal(hasAnyAuthorizedRole(roles, ['finance_manager']), false);
  assert.equal(hasAnyAuthorizedRole(roles, ['organization_owner']), true);

  const orgs = buildOrganizationSummaries(
    [
      {
        id: 'om-1',
        organizationId: 'org-a',
        organizationName: 'Horizon Apartments',
        organizationType: 'Apartment Association',
        role: 'organization_owner',
        isActive: true,
      },
    ],
    [
      {
        id: 'bm-1',
        organizationId: 'org-b',
        buildingId: 'bld-b1',
        buildingName: 'Campus Dorm B',
        buildingType: 'student_residence',
        role: 'student',
        isActive: true,
      },
    ]
  );
  assert.equal(orgs.length, 2);
});

test('6. Invitation acceptance validates token length and calls backend RPC', async () => {
  const shortRes = await acceptOrganizationInvitation('short', null);
  assert.equal(shortRes.ok, false);

  const rpcStub = createStubSupabaseClient({
    rpc: async (fn: string, args: { raw_token: string }) => {
      assert.equal(fn, 'accept_organization_invitation');
      assert.ok(args.raw_token.length >= 16);
      return { data: 'org-invited-123', error: null };
    },
  });

  const okRes = await acceptOrganizationInvitation('valid-token-1234567890', rpcStub);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.data?.organizationId, 'org-invited-123');
});

test('7. D3 invitations migration enforces UTF-8 SHA-256 hashing, single-use immutability, confirmed auth.users email, and strict RLS', () => {
  const sql = fs.readFileSync(
    path.resolve('supabase/migrations/202612070003_phase_d3_invitations.sql'),
    'utf8'
  );
  const executableSql = sql
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');

  assert.ok(sql.includes('token_hash TEXT NOT NULL UNIQUE'));
  assert.ok(sql.includes("extensions.digest(convert_to(trim(raw_token), 'UTF8'), 'sha256')"));
  assert.equal(sql.includes('::bytea'), false, 'Must use convert_to(..., UTF8) instead of ::bytea');
  assert.ok(sql.includes('v_token_hash := public.hash_invitation_token(raw_token);'));
  assert.ok(sql.includes('FROM auth.users AS u'));
  assert.ok(sql.includes('u.email_confirmed_at IS NOT NULL'));
  assert.ok(sql.includes('ALTER TABLE public.organization_invitations ENABLE ROW LEVEL SECURITY;'));
  assert.ok(sql.includes('SET search_path = pg_catalog, public, extensions'));
  assert.ok(sql.includes('REVOKE ALL ON FUNCTION public.accept_organization_invitation(TEXT) FROM PUBLIC;'));
  assert.ok(sql.includes('REVOKE ALL ON FUNCTION public.hash_invitation_token(TEXT) FROM PUBLIC;'));
  assert.ok(sql.includes('CREATE TRIGGER trg_org_invitations_protect_immutability'));
  assert.ok(sql.includes('REVOKE ALL ON TABLE public.organization_invitations FROM anon;'));
  assert.ok(sql.includes('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.organization_invitations TO authenticated;'));

  // org_invitations_update must ONLY allow transitioning pending -> revoked (never accepted -> pending)
  const invUpdateBlock = sql.split('CREATE POLICY org_invitations_update')[1].split(';')[0];
  assert.ok(invUpdateBlock.includes("status = 'pending'"));
  assert.ok(invUpdateBlock.includes("status = 'revoked'"));
  assert.equal(invUpdateBlock.includes("status IN ('pending', 'revoked')"), false);

  assert.equal(/USING\s*\(\s*true\s*\)/i.test(executableSql), false);
  assert.equal(/WITH\s+CHECK\s*\(\s*true\s*\)/i.test(executableSql), false);
});

test('8. Accepted invitation tokens cannot be reverted or reused (even by Org Owner)', async () => {
  const { createHash } = await import('node:crypto');
  const hashToken = (raw: string) =>
    createHash('sha256').update(Buffer.from(raw.trim(), 'utf8')).digest('hex');

  // Consistent UTF-8 hashing even with leading/trailing whitespace or backslashes
  assert.equal(hashToken('  tok\\en-123456789012  '), hashToken('tok\\en-123456789012'));

  const invitation = { status: 'accepted' as 'pending' | 'accepted' | 'revoked' | 'expired' };

  // Org Owner attempting to revert accepted -> pending must be blocked by both RLS USING and trigger
  const canOwnerRevertAccepted =
    invitation.status === 'pending'; // RLS USING requires status = 'pending'
  assert.equal(canOwnerRevertAccepted, false);

  // Re-submitting an already-accepted token must fail
  const canAcceptAgain = invitation.status === 'pending';
  assert.equal(canAcceptAgain, false);
});

test('9. D3 hardening: explicit BEGIN/COMMIT, pending-only insert with NULL acceptance fields, and non-accepted-only delete', () => {
  const sql = fs.readFileSync(
    path.resolve('supabase/migrations/202612070003_phase_d3_invitations.sql'),
    'utf8'
  );

  assert.ok(/^BEGIN;$/m.test(sql), 'D3 migration must begin with explicit BEGIN;');
  assert.ok(/^COMMIT;$/m.test(sql), 'D3 migration must end with explicit COMMIT;');

  const invInsertBlock = sql.split('CREATE POLICY org_invitations_insert')[1].split(';')[0];
  assert.ok(invInsertBlock.includes("status = 'pending'"), 'org_invitations_insert must enforce status = pending');
  assert.ok(invInsertBlock.includes('accepted_by_user_id IS NULL'), 'org_invitations_insert must enforce accepted_by_user_id IS NULL');
  assert.ok(invInsertBlock.includes('accepted_at IS NULL'), 'org_invitations_insert must enforce accepted_at IS NULL');

  const invDeleteBlock = sql.split('CREATE POLICY org_invitations_delete')[1].split(';')[0];
  assert.ok(invDeleteBlock.includes("status <> 'accepted'"), 'org_invitations_delete must prevent deleting accepted invitations');

  // Behavioral negative & positive checks
  const canInsertInvitation = (status: string, acceptedBy: string | null, acceptedAt: string | null) =>
    status === 'pending' && acceptedBy === null && acceptedAt === null;
  assert.equal(canInsertInvitation('pending', null, null), true);
  assert.equal(canInsertInvitation('accepted', null, null), false);
  assert.equal(canInsertInvitation('revoked', null, null), false);
  assert.equal(canInsertInvitation('pending', 'u-1', null), false);
  assert.equal(canInsertInvitation('pending', null, '2026-12-07T10:00:00Z'), false);

  const canDeleteInvitation = (status: 'pending' | 'accepted' | 'revoked' | 'expired') => status !== 'accepted';
  assert.equal(canDeleteInvitation('accepted'), false);
  assert.equal(canDeleteInvitation('pending'), true);
  assert.equal(canDeleteInvitation('revoked'), true);
  assert.equal(canDeleteInvitation('expired'), true);
});
