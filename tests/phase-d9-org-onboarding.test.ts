/**
 * Phase D9 — Secure Organization Onboarding RPC & Frontend Integration Tests
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';

import { createOrganizationWithOwner } from '../src/services/bms/organizationService.ts';

const migrationSql = fs.readFileSync(
  path.resolve('supabase/migrations/202612100001_phase_d9_org_onboarding_rpc.sql'),
  'utf8'
);

const NEW_ORG_ID = '99999999-9999-4999-8999-999999999999';

test('D9-1: Migration SQL enforces SECURITY DEFINER, SET search_path = "", confirmed email, profile check, and least-privilege grants', () => {
  assert.match(migrationSql, /\bBEGIN\s*;/i);
  assert.match(migrationSql, /\bCOMMIT\s*;/i);
  assert.match(migrationSql, /SECURITY\s+DEFINER/i);
  assert.match(migrationSql, /SET\s+search_path\s*=\s*''/i);

  // Uses auth.uid() exclusively; never accepts p_user_id or p_role parameters
  assert.match(migrationSql, /v_user_id\s+UUID\s*:=\s*auth\.uid\(\)/i);
  assert.doesNotMatch(migrationSql, /\bp_user_id\b/i);
  assert.doesNotMatch(migrationSql, /\bp_role\b/i);
  assert.doesNotMatch(migrationSql, /\bp_organization_id\b/i);

  // Verifies confirmed email and synced profile
  assert.match(migrationSql, /FROM\s+auth\.users\s+AS\s+u[\s\S]*?u\.email_confirmed_at\s+IS\s+NOT\s+NULL/i);
  assert.match(migrationSql, /FROM\s+public\.profiles\s+AS\s+p/i);

  // Generates new org ID server-side and atomically writes org + membership + audit_logs
  assert.match(migrationSql, /v_org_id\s*:=\s*pg_catalog\.gen_random_uuid\(\)/i);
  assert.match(migrationSql, /INSERT\s+INTO\s+public\.organizations/i);
  assert.match(migrationSql, /INSERT\s+INTO\s+public\.organization_memberships[\s\S]*?'organization_owner'::public\.org_role/i);
  assert.match(migrationSql, /INSERT\s+INTO\s+public\.audit_logs/i);

  // D4-compliant least-privilege grants (PUBLIC + anon revoked, authenticated granted)
  assert.match(migrationSql, /REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.create_organization_with_owner[\s\S]*?FROM\s+PUBLIC/i);
  assert.match(migrationSql, /REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.create_organization_with_owner[\s\S]*?FROM\s+anon/i);
  assert.match(migrationSql, /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.create_organization_with_owner[\s\S]*?TO\s+authenticated/i);

  // Never weakens or modifies existing RLS policies
  assert.doesNotMatch(migrationSql, /\b(ALTER\s+POLICY|DROP\s+POLICY|CREATE\s+POLICY|DISABLE\s+ROW\s+LEVEL\s+SECURITY)\b/i);
});

test('D9-2: createOrganizationWithOwner calls secure RPC and never passes user_id or role', async () => {
  let calledRpc = '';
  let calledArgs: Record<string, unknown> = {};

  const mockClient = {
    rpc(name: string, args: Record<string, unknown>) {
      calledRpc = name;
      calledArgs = args;
      return Promise.resolve({ data: NEW_ORG_ID, error: null });
    },
  } as unknown as SupabaseClient;

  const res = await createOrganizationWithOwner(
    {
      name: '  Apex Residency Group  ',
      organizationType: 'Property Management',
      currencyCode: 'inr',
      contactEmail: 'owner@apex.example',
      contactPhone: '+91-9876543210',
      address: 'Bengaluru',
    },
    mockClient
  );

  assert.equal(res.ok, true);
  assert.equal(res.data?.organizationId, NEW_ORG_ID);
  assert.equal(calledRpc, 'create_organization_with_owner');
  assert.equal(calledArgs.p_name, 'Apex Residency Group');
  assert.equal(calledArgs.p_currency_code, 'INR');
  assert.equal('user_id' in calledArgs, false);
  assert.equal('role' in calledArgs, false);
  assert.equal('organization_id' in calledArgs, false);
});

test('D9-3: createOrganizationWithOwner validates invalid inputs and surfaces unconfirmed/missing-profile errors', async () => {
  const errClient = (code: string, message: string) =>
    ({
      rpc() {
        return Promise.resolve({ data: null, error: { code, message } });
      },
    }) as unknown as SupabaseClient;

  // Invalid inputs rejected client-side
  const badName = await createOrganizationWithOwner(
    { name: 'A', organizationType: 'Housing', currencyCode: 'INR' },
    errClient('22023', 'bad')
  );
  assert.equal(badName.ok, false);

  const badCurrency = await createOrganizationWithOwner(
    { name: 'Valid Org', organizationType: 'Housing', currencyCode: 'RUPEE' },
    errClient('22023', 'bad')
  );
  assert.equal(badCurrency.ok, false);

  const badEmail = await createOrganizationWithOwner(
    { name: 'Valid Org', organizationType: 'Housing', currencyCode: 'INR', contactEmail: 'not-an-email' },
    errClient('22023', 'bad')
  );
  assert.equal(badEmail.ok, false);

  // Unconfirmed email (42501) surfaced cleanly
  const unconfirmed = await createOrganizationWithOwner(
    { name: 'Valid Org', organizationType: 'Housing', currencyCode: 'INR' },
    errClient('42501', 'A confirmed account email is required to register an organization.')
  );
  assert.equal(unconfirmed.ok, false);
  assert.equal(unconfirmed.code, '42501');

  // Missing profile (P0001) surfaced cleanly
  const noProfile = await createOrganizationWithOwner(
    { name: 'Valid Org', organizationType: 'Housing', currencyCode: 'INR' },
    errClient('P0001', 'User profile not found.')
  );
  assert.equal(noProfile.ok, false);
  assert.match(noProfile.error ?? '', /User profile not found/i);
});

test('D9-4: Frontend onboarding routes authenticated users to /account and unauthenticated users to /register', () => {
  const heroSrc = fs.readFileSync(path.resolve('src/features/landing/sections/HeroSection.tsx'), 'utf8');
  const ctaSrc = fs.readFileSync(path.resolve('src/features/landing/sections/CtaSection.tsx'), 'utf8');
  const footerSrc = fs.readFileSync(path.resolve('src/components/layout/PublicFooter.tsx'), 'utf8');
  const registerSrc = fs.readFileSync(path.resolve('src/features/auth/pages/RegisterPage.tsx'), 'utf8');
  const accountSrc = fs.readFileSync(path.resolve('src/features/auth/pages/AccountWorkspacePage.tsx'), 'utf8');
  const authCtxSrc = fs.readFileSync(path.resolve('src/features/auth/AuthContext.tsx'), 'utf8');

  assert.match(heroSrc, /isAuthenticated\s*\?\s*'\/account'\s*:\s*'\/register'/);
  assert.match(ctaSrc, /isAuthenticated\s*\?\s*'\/account'\s*:\s*'\/register'/);
  assert.match(footerSrc, /isAuthenticated\s*\?\s*'\/account'\s*:\s*'\/register'/);
  assert.match(registerSrc, /if\s*\(\s*!isLoading\s*&&\s*isAuthenticated\s*\)\s*\{[\s\S]*?<Navigate\s+to="\/account"\s+replace\s*\/>/);
  assert.ok(accountSrc.includes('Register New Organization'));
  assert.ok(accountSrc.includes('createOrganization('));
  assert.ok(authCtxSrc.includes('createOrganizationWithOwner'));
});

test('D9-5: Vercel SPA rewrite config and React Router routes have zero duplicates and preserve auth guards', () => {
  const vercelRaw = fs.readFileSync(path.resolve('vercel.json'), 'utf8');
  const vercelConfig = JSON.parse(vercelRaw) as {
    rewrites?: Array<{ source?: string; destination?: string }>;
  };

  assert.ok(Array.isArray(vercelConfig.rewrites) && vercelConfig.rewrites.length >= 1);
  assert.equal(
    vercelConfig.rewrites.some(
      (rule) => rule.source === '/(.*)' && rule.destination === '/index.html'
    ),
    true,
    'vercel.json must rewrite /(.*) to /index.html for BrowserRouter SPA routes'
  );

  const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  const routePaths = Array.from(appSrc.matchAll(/<Route\s+path="([^"]+)"/g)).map((m) => m[1]);
  const uniqueRoutePaths = new Set(routePaths);
  assert.equal(routePaths.length, uniqueRoutePaths.size, 'App.tsx must not contain duplicate route paths');

  for (const requiredRoute of [
    '/',
    '/login',
    '/register',
    '/forgot-password',
    '/reset-password',
    '/account',
    '/workspace',
    '/workspace/organization',
    '/workspace/complaints',
    '/workspace/maintenance',
    '/workspace/visitors',
    '/workspace/finance',
    '/workspace/subscription',
    '/intelligence',
    '/platform',
    '*',
  ]) {
    assert.ok(uniqueRoutePaths.has(requiredRoute), `Missing required route: ${requiredRoute}`);
  }

  // Protected routes remain guarded by ProtectedRoute
  assert.match(appSrc, /path="\/account"[\s\S]*?<ProtectedRoute>/);
  assert.match(appSrc, /path="\/workspace"[\s\S]*?<ProtectedRoute>/);
  assert.match(appSrc, /path="\/platform"[\s\S]*?<ProtectedRoute\s+allowedRoles=\{\['platform_super_admin'\]\}>/);
});
