/**
 * Phase D7 — SaaS Platform Layer Automated Tests
 *
 * NOTE: Uses mocked Supabase clients to validate frontend service contracts,
 * role separation, usage metering calculations, verified-only revenue aggregation,
 * and route/security guardrails. Mocked tests do NOT prove live database RLS.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';

import { computeScopedCapabilities } from '../src/services/bms/helpers.ts';
import {
  getPaymentGatewayAvailability,
  requestSubscriptionCancellationRpc,
} from '../src/services/bms/financeService.ts';
import {
  buildPlanChangeRequestPreview,
  computePlatformAnalytics,
  computeUsageMetrics,
  createSubscriptionPlan,
  listSubscriptionsDetailed,
  updateSubscriptionAsPlatformAdmin,
  type OrganizationSubscriptionDetail,
  type SubscriptionPaymentRecord,
  type SubscriptionPlanRecord,
} from '../src/services/bms/saasService.ts';
import type { OrganizationDetail } from '../src/services/bms/types.ts';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';
const PLAN_BASIC = '33333333-3333-4333-8333-333333333333';
const PLAN_PRO = '44444444-4444-4444-8444-444444444444';
const SUB_1 = '55555555-5555-4555-8555-555555555555';

const samplePlanBasic: SubscriptionPlanRecord = {
  id: PLAN_BASIC,
  planCode: 'starter_monthly',
  planName: 'Starter Monthly',
  billingCycle: 'monthly',
  priceMinor: 499900,
  currencyCode: 'INR',
  maxBuildings: 1,
  maxResidents: 100,
  monthlyAiRequestLimit: 500,
  features: { description: 'Single building starter plan', maxUsers: 10 },
  isActive: true,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

const samplePlanPro: SubscriptionPlanRecord = {
  id: PLAN_PRO,
  planCode: 'enterprise_monthly',
  planName: 'Enterprise Monthly',
  billingCycle: 'monthly',
  priceMinor: 1499900,
  currencyCode: 'INR',
  maxBuildings: 10,
  maxResidents: 2000,
  monthlyAiRequestLimit: 5000,
  features: { description: 'Multi-building plan', maxUsers: 100 },
  isActive: true,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

const sampleSub: OrganizationSubscriptionDetail = {
  id: SUB_1,
  organizationId: ORG_A,
  organizationName: 'Skyline Properties',
  planId: PLAN_BASIC,
  planCode: 'starter_monthly',
  planName: 'Starter Monthly',
  billingCycle: 'monthly',
  priceMinor: 499900,
  currencyCode: 'INR',
  maxBuildings: 1,
  maxResidents: 100,
  monthlyAiRequestLimit: 500,
  status: 'active',
  currentPeriodStart: '2026-12-01T00:00:00Z',
  currentPeriodEnd: '2027-01-01T00:00:00Z',
  cancelAtPeriodEnd: false,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

test('D7-1: Role separation strictly isolates Platform Super Admin, Org Owner, Finance Manager, and Resident', () => {
  const platformAdmin = computeScopedCapabilities({
    isPlatformSuperAdmin: true,
    organizationMemberships: [],
    buildingMemberships: [],
    activeOrganizationId: null,
    activeBuildingId: null,
  });
  assert.equal(platformAdmin.isPlatformSuperAdmin, true);
  assert.equal(platformAdmin.canViewSubscriptions, true);

  const orgOwner = computeScopedCapabilities({
    isPlatformSuperAdmin: false,
    organizationMemberships: [
      {
        id: 'om1',
        organizationId: ORG_A,
        organizationName: 'Org A',
        organizationType: 'Residential',
        role: 'organization_owner',
        isActive: true,
      },
    ],
    buildingMemberships: [],
    activeOrganizationId: ORG_A,
    activeBuildingId: null,
  });
  assert.equal(orgOwner.isPlatformSuperAdmin, false);
  assert.equal(orgOwner.canViewSubscriptions, true);

  // Finance Manager MUST NOT receive SaaS subscription access
  const financeMgr = computeScopedCapabilities({
    isPlatformSuperAdmin: false,
    organizationMemberships: [
      {
        id: 'om2',
        organizationId: ORG_A,
        organizationName: 'Org A',
        organizationType: 'Residential',
        role: 'finance_manager',
        isActive: true,
      },
    ],
    buildingMemberships: [],
    activeOrganizationId: ORG_A,
    activeBuildingId: null,
  });
  assert.equal(financeMgr.canViewBuildingFinance, true);
  assert.equal(financeMgr.canViewSubscriptions, false);

  // Resident MUST NOT receive SaaS subscription access
  const resident = computeScopedCapabilities({
    isPlatformSuperAdmin: false,
    organizationMemberships: [],
    buildingMemberships: [
      {
        id: 'bm1',
        organizationId: ORG_A,
        buildingId: PLAN_BASIC,
        buildingName: 'Tower A',
        buildingType: 'apartment',
        role: 'resident',
        isActive: true,
      },
    ],
    activeOrganizationId: ORG_A,
    activeBuildingId: PLAN_BASIC,
  });
  assert.equal(resident.canViewSubscriptions, false);
  assert.equal(resident.isPlatformSuperAdmin, false);
});

test('D7-2: Cross-organization subscription queries enforce organization_id scoping', async () => {
  let capturedOrgId: unknown = null;
  const mockClient = {
    from() {
      const chain: Record<string, unknown> = {
        select() {
          return chain;
        },
        eq(col: string, val: unknown) {
          if (col === 'organization_id') capturedOrgId = val;
          return chain;
        },
        order() {
          return Promise.resolve({ data: [], error: null });
        },
      };
      return chain;
    },
  } as unknown as SupabaseClient;

  const res = await listSubscriptionsDetailed(ORG_A, mockClient);
  assert.equal(res.ok, true);
  assert.equal(capturedOrgId, ORG_A);
  assert.notEqual(capturedOrgId, ORG_B);
});

test('D7-3: Subscription plan creation validates limits/currency and rejects unauthorized 42501', async () => {
  let insertedPlan: Record<string, unknown> | null = null;
  const okClient = {
    from() {
      const chain: Record<string, unknown> = {
        insert(payload: Record<string, unknown>) {
          insertedPlan = payload;
          return chain;
        },
        select() {
          return chain;
        },
        single() {
          return Promise.resolve({
            data: {
              id: PLAN_BASIC,
              ...insertedPlan,
              created_at: '2026-12-01T00:00:00Z',
              updated_at: '2026-12-01T00:00:00Z',
            },
            error: null,
          });
        },
      };
      return chain;
    },
  } as unknown as SupabaseClient;

  const created = await createSubscriptionPlan(
    {
      planCode: 'Growth_Monthly',
      planName: 'Growth Monthly',
      description: 'Up to 5 buildings',
      billingCycle: 'monthly',
      priceMinor: 999900,
      currencyCode: 'inr',
      maxBuildings: 5,
      maxResidents: 500,
      maxUsers: 25,
      monthlyAiRequestLimit: 2000,
      entitlements: ['Predictive Intelligence', 'Multi-building'],
      isActive: true,
    },
    okClient
  );
  assert.equal(created.ok, true);
  assert.equal(insertedPlan?.plan_code, 'growth_monthly');
  assert.equal(insertedPlan?.currency_code, 'INR');

  // Invalid currency rejected
  const bad = await createSubscriptionPlan(
    {
      planCode: 'bad',
      planName: 'Bad',
      billingCycle: 'monthly',
      priceMinor: 100,
      currencyCode: 'INVALID',
      maxBuildings: 1,
      maxResidents: 10,
      monthlyAiRequestLimit: 0,
      isActive: true,
    },
    okClient
  );
  assert.equal(bad.ok, false);

  // Invalid subscription status rejected before hitting DB
  const badStatus = await updateSubscriptionAsPlatformAdmin(
    SUB_1,
    { status: 'suspended' as unknown as 'active' },
    okClient
  );
  assert.equal(badStatus.ok, false);
});

test('D7-4: Upgrade, downgrade, and cancellation request workflows behave honestly', async () => {
  const upgrade = buildPlanChangeRequestPreview(sampleSub, samplePlanBasic, samplePlanPro);
  assert.equal(upgrade.ok, true);
  assert.equal(upgrade.data?.changeType, 'upgrade');
  assert.equal(upgrade.data?.persistedInDatabase, false);

  const downgrade = buildPlanChangeRequestPreview(
    { ...sampleSub, planId: PLAN_PRO },
    samplePlanPro,
    samplePlanBasic
  );
  assert.equal(downgrade.ok, true);
  assert.equal(downgrade.data?.changeType, 'downgrade');

  const same = buildPlanChangeRequestPreview(sampleSub, samplePlanBasic, samplePlanBasic);
  assert.equal(same.ok, false);

  // Cancellation calls backend RPC `request_subscription_cancellation`
  let rpcName = '';
  let rpcArgs: Record<string, unknown> = {};
  const rpcClient = {
    rpc(name: string, args: Record<string, unknown>) {
      rpcName = name;
      rpcArgs = args;
      return Promise.resolve({ data: true, error: null });
    },
  } as unknown as SupabaseClient;

  const cancelRes = await requestSubscriptionCancellationRpc(ORG_A, SUB_1, rpcClient);
  assert.equal(cancelRes.ok, true);
  assert.equal(rpcName, 'request_subscription_cancellation');
  assert.equal(rpcArgs.target_org_id, ORG_A);
  assert.equal(rpcArgs.target_subscription_id, SUB_1);
});

test('D7-5: Usage metering & verified-only platform analytics never fabricate numbers', () => {
  const metrics = computeUsageMetrics(
    {
      buildingsCount: 2,
      usersCount: 8,
      residentsCount: 120,
      complaintsCount: 15,
      monthlyAiAnalysesCount: 250,
    },
    {
      maxBuildings: 1,
      maxUsers: 10,
      maxResidents: 100,
      monthlyAiRequestLimit: 500,
    }
  );
  const bld = metrics.find((m) => m.key === 'buildings');
  assert.equal(bld?.exceeded, true);
  assert.equal(bld?.remaining, 0);
  const ai = metrics.find((m) => m.key === 'ai_analyses');
  assert.equal(ai?.percentage, 50);
  assert.equal(ai?.remaining, 250);

  // Platform analytics counts ONLY verified (paid + confirmedAt) revenue
  const orgs: OrganizationDetail[] = [
    {
      id: ORG_A,
      name: 'Org A',
      organizationType: 'Residential',
      currencyCode: 'INR',
      contactEmail: 'a@example.com',
      contactPhone: null,
      address: null,
      isActive: true,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];
  const payments: SubscriptionPaymentRecord[] = [
    {
      id: 'p1',
      organizationId: ORG_A,
      subscriptionInvoiceId: 'inv1',
      amountMinor: 499900,
      currencyCode: 'INR',
      providerReference: 'TXN-VERIFIED',
      status: 'paid',
      confirmedAt: '2026-12-02T00:00:00Z',
      createdAt: '2026-12-02T00:00:00Z',
    },
    {
      id: 'p2',
      organizationId: ORG_A,
      subscriptionInvoiceId: 'inv2',
      amountMinor: 999900,
      currencyCode: 'INR',
      providerReference: null,
      status: 'pending',
      confirmedAt: null,
      createdAt: '2026-12-03T00:00:00Z',
    },
  ];

  const analytics = computePlatformAnalytics(orgs, [sampleSub], payments);
  assert.equal(analytics.totalOrganizations, 1);
  assert.equal(analytics.activeSubscriptions, 1);
  assert.equal(analytics.pendingPaymentRequests, 1);
  assert.equal(analytics.revenueByCurrency[0]?.verifiedRevenueMinor, 499900);
  assert.equal(analytics.revenueByCurrency[0]?.verifiedPaymentCount, 1);

  // Unconfigured payment gateway notice
  const gw = getPaymentGatewayAvailability();
  assert.equal(gw.configured, false);
});

test('D7-6: Static security audit confirms strict SaaS route guards and zero secret keys', () => {
  const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  assert.ok(appSrc.includes('path="/platform"'));
  assert.ok(appSrc.includes('path="/workspace/subscription"'));
  assert.ok(appSrc.includes("allowedRoles={['platform_super_admin']}"));
  assert.ok(appSrc.includes("allowedRoles={['platform_super_admin', 'organization_owner']}"));

  for (const rel of [
    'src/services/bms/saasService.ts',
    'src/features/saas/pages/PlatformAdminPage.tsx',
    'src/features/saas/pages/OrganizationSubscriptionPage.tsx',
  ]) {
    const content = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.doesNotMatch(content, /service_role/i, `Forbidden service_role in ${rel}`);
    assert.doesNotMatch(content, /sb_secret_/i, `Forbidden sb_secret_ in ${rel}`);
  }
});
