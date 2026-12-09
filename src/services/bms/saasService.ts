import type { SupabaseClient } from '@supabase/supabase-js';
import {
  formatSupabaseError,
  isValidCurrencyCode,
  isValidUuid,
  resolveBmsClient,
} from './helpers.ts';
import type {
  OrganizationDetail,
  PaymentStatusDb,
  ServiceResult,
  SubscriptionStatusDb,
} from './types.ts';

// ---------------------------------------------------------------------------
// SaaS Domain Types (Strictly Matched to D1 Schema)
// ---------------------------------------------------------------------------

export type BillingCycleDb = 'monthly' | 'annual';

export const VALID_SUBSCRIPTION_STATUSES: readonly SubscriptionStatusDb[] = [
  'trialing',
  'active',
  'past_due',
  'cancelled',
  'expired',
];

export interface SubscriptionPlanFeatures {
  description?: string;
  maxUsers?: number;
  entitlements?: string[];
  [key: string]: unknown;
}

export interface SubscriptionPlanRecord {
  id: string;
  planCode: string;
  planName: string;
  billingCycle: BillingCycleDb;
  priceMinor: number;
  currencyCode: string;
  maxBuildings: number;
  maxResidents: number;
  monthlyAiRequestLimit: number;
  features: SubscriptionPlanFeatures;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationSubscriptionDetail {
  id: string;
  organizationId: string;
  organizationName?: string;
  planId: string;
  planCode?: string;
  planName?: string;
  billingCycle?: BillingCycleDb;
  priceMinor?: number;
  currencyCode?: string;
  maxBuildings?: number;
  maxResidents?: number;
  monthlyAiRequestLimit?: number;
  planFeatures?: SubscriptionPlanFeatures;
  status: SubscriptionStatusDb;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionInvoiceRecord {
  id: string;
  organizationId: string;
  subscriptionId: string;
  invoiceNumber: string;
  amountMinor: number;
  currencyCode: string;
  dueDate: string;
  status: PaymentStatusDb;
  createdAt: string;
}

export interface SubscriptionPaymentRecord {
  id: string;
  organizationId: string;
  subscriptionInvoiceId: string;
  amountMinor: number;
  currencyCode: string;
  providerReference: string | null;
  status: PaymentStatusDb;
  confirmedAt: string | null;
  createdAt: string;
}

export interface UsageMetricItem {
  key: 'buildings' | 'users' | 'residents' | 'complaints' | 'ai_analyses';
  label: string;
  current: number;
  limit: number | null; // null when plan does not specify a numeric cap
  remaining: number | null;
  percentage: number | null;
  exceeded: boolean;
}

export interface OrganizationUsageSnapshot {
  organizationId: string;
  buildingsCount: number;
  usersCount: number;
  residentsCount: number;
  complaintsCount: number;
  monthlyAiAnalysesCount: number;
  metrics: UsageMetricItem[];
  capturedAt: string;
}

export interface PlatformRevenueByCurrency {
  currencyCode: string;
  verifiedRevenueMinor: number;
  verifiedPaymentCount: number;
  pendingPaymentCount: number;
}

export interface PlatformAnalyticsSummary {
  totalOrganizations: number;
  activeOrganizations: number;
  activeSubscriptions: number;
  trialingSubscriptions: number;
  pastDueSubscriptions: number;
  expiredSubscriptions: number;
  cancelledSubscriptions: number;
  pendingCancellationRequests: number;
  pendingPaymentRequests: number;
  revenueByCurrency: PlatformRevenueByCurrency[];
  planDistribution: Array<{ planName: string; count: number }>;
  organizationsByMonth: Array<{ month: string; count: number }>;
}

export interface PlanChangeRequestPreview {
  organizationId: string;
  currentSubscriptionId: string;
  currentPlanId: string;
  targetPlanId: string;
  changeType: 'upgrade' | 'downgrade' | 'cycle_switch';
  requestedAt: string;
  persistedInDatabase: false;
  notice: string;
}

// ---------------------------------------------------------------------------
// Pure Deterministic Calculators (Zero Fabricated Metrics)
// ---------------------------------------------------------------------------

export function computeUsageMetrics(
  counts: {
    buildingsCount: number;
    usersCount: number;
    residentsCount: number;
    complaintsCount: number;
    monthlyAiAnalysesCount: number;
  },
  limits?: {
    maxBuildings?: number | null;
    maxUsers?: number | null;
    maxResidents?: number | null;
    monthlyAiRequestLimit?: number | null;
  }
): UsageMetricItem[] {
  const build = (
    key: UsageMetricItem['key'],
    label: string,
    current: number,
    limit: number | null | undefined
  ): UsageMetricItem => {
    const safeCurrent = Math.max(0, Math.floor(current));
    if (limit === undefined || limit === null) {
      return {
        key,
        label,
        current: safeCurrent,
        limit: null,
        remaining: null,
        percentage: null,
        exceeded: false,
      };
    }
    const safeLimit = Math.max(0, Math.floor(limit));
    const remaining = Math.max(0, safeLimit - safeCurrent);
    const percentage =
      safeLimit > 0 ? Number(Math.min(100, (safeCurrent / safeLimit) * 100).toFixed(1)) : safeCurrent > 0 ? 100 : 0;
    return {
      key,
      label,
      current: safeCurrent,
      limit: safeLimit,
      remaining,
      percentage,
      exceeded: safeCurrent > safeLimit,
    };
  };

  return [
    build('buildings', 'Buildings', counts.buildingsCount, limits?.maxBuildings),
    build('users', 'Active Members / Users', counts.usersCount, limits?.maxUsers),
    build('residents', 'Active Residents & Students', counts.residentsCount, limits?.maxResidents),
    build('ai_analyses', 'Monthly AI Analyses', counts.monthlyAiAnalysesCount, limits?.monthlyAiRequestLimit),
    build('complaints', 'Total Complaints Logged', counts.complaintsCount, null),
  ];
}

export function computePlatformAnalytics(
  organizations: readonly OrganizationDetail[],
  subscriptions: readonly OrganizationSubscriptionDetail[],
  payments: readonly SubscriptionPaymentRecord[]
): PlatformAnalyticsSummary {
  const activeOrganizations = organizations.filter((o) => o.isActive).length;

  let activeSubscriptions = 0;
  let trialingSubscriptions = 0;
  let pastDueSubscriptions = 0;
  let expiredSubscriptions = 0;
  let cancelledSubscriptions = 0;
  let pendingCancellationRequests = 0;

  const planCounts = new Map<string, number>();
  for (const s of subscriptions) {
    if (s.status === 'active') activeSubscriptions += 1;
    else if (s.status === 'trialing') trialingSubscriptions += 1;
    else if (s.status === 'past_due') pastDueSubscriptions += 1;
    else if (s.status === 'expired') expiredSubscriptions += 1;
    else if (s.status === 'cancelled') cancelledSubscriptions += 1;

    if (s.cancelAtPeriodEnd && (s.status === 'active' || s.status === 'trialing')) {
      pendingCancellationRequests += 1;
    }

    const label = s.planName ?? s.planCode ?? s.planId;
    planCounts.set(label, (planCounts.get(label) ?? 0) + 1);
  }

  const revenueMap = new Map<string, PlatformRevenueByCurrency>();
  let pendingPaymentRequests = 0;
  for (const p of payments) {
    const code = p.currencyCode.trim().toUpperCase();
    let bucket = revenueMap.get(code);
    if (!bucket) {
      bucket = {
        currencyCode: code,
        verifiedRevenueMinor: 0,
        verifiedPaymentCount: 0,
        pendingPaymentCount: 0,
      };
      revenueMap.set(code, bucket);
    }
    if (p.status === 'paid' && p.confirmedAt) {
      bucket.verifiedRevenueMinor += p.amountMinor;
      bucket.verifiedPaymentCount += 1;
    } else if (p.status === 'pending') {
      bucket.pendingPaymentCount += 1;
      pendingPaymentRequests += 1;
    }
  }

  const monthMap = new Map<string, number>();
  for (const org of organizations) {
    const month = org.createdAt.slice(0, 7); // YYYY-MM
    if (/^\d{4}-\d{2}$/.test(month)) {
      monthMap.set(month, (monthMap.get(month) ?? 0) + 1);
    }
  }

  return {
    totalOrganizations: organizations.length,
    activeOrganizations,
    activeSubscriptions,
    trialingSubscriptions,
    pastDueSubscriptions,
    expiredSubscriptions,
    cancelledSubscriptions,
    pendingCancellationRequests,
    pendingPaymentRequests,
    revenueByCurrency: Array.from(revenueMap.values()).sort((a, b) =>
      a.currencyCode.localeCompare(b.currencyCode)
    ),
    planDistribution: Array.from(planCounts.entries())
      .map(([planName, count]) => ({ planName, count }))
      .sort((a, b) => b.count - a.count),
    organizationsByMonth: Array.from(monthMap.entries())
      .map(([month, count]) => ({ month, count }))
      .sort((a, b) => a.month.localeCompare(b.month)),
  };
}

/**
 * Classifies and prepares an honest plan upgrade/downgrade request preview.
 * Does NOT fabricate a database write because D1 does not yet include a
 * `subscription_change_requests` table.
 */
export function buildPlanChangeRequestPreview(
  currentSub: OrganizationSubscriptionDetail,
  currentPlan: SubscriptionPlanRecord,
  targetPlan: SubscriptionPlanRecord
): ServiceResult<PlanChangeRequestPreview> {
  if (currentPlan.id === targetPlan.id) {
    return { ok: false, error: 'Target plan is already your current active plan.' };
  }
  if (!targetPlan.isActive) {
    return { ok: false, error: 'Cannot request a switch to an inactive plan.' };
  }

  const changeType: PlanChangeRequestPreview['changeType'] =
    targetPlan.priceMinor > currentPlan.priceMinor ||
    targetPlan.maxBuildings > currentPlan.maxBuildings
      ? 'upgrade'
      : targetPlan.priceMinor < currentPlan.priceMinor ||
          targetPlan.maxBuildings < currentPlan.maxBuildings
        ? 'downgrade'
        : 'cycle_switch';

  return {
    ok: true,
    data: {
      organizationId: currentSub.organizationId,
      currentSubscriptionId: currentSub.id,
      currentPlanId: currentPlan.id,
      targetPlanId: targetPlan.id,
      changeType,
      requestedAt: new Date().toISOString(),
      persistedInDatabase: false,
      notice:
        'Plan change request prepared. Persisting self-service upgrade/downgrade requests requires an approved `subscription_change_requests` database migration; a Platform Super Admin can apply plan updates directly under current D2 RLS.',
    },
  };
}

// ---------------------------------------------------------------------------
// Subscription Plans (Platform Super Admin CRUD + Authenticated Active List)
// ---------------------------------------------------------------------------

function mapPlan(row: Record<string, unknown>): SubscriptionPlanRecord {
  const rawFeatures = (row.features as SubscriptionPlanFeatures | null) ?? {};
  return {
    id: String(row.id),
    planCode: String(row.plan_code),
    planName: String(row.plan_name),
    billingCycle: row.billing_cycle as BillingCycleDb,
    priceMinor: Number(row.price_minor),
    currencyCode: String(row.currency_code).trim(),
    maxBuildings: Number(row.max_buildings),
    maxResidents: Number(row.max_residents),
    monthlyAiRequestLimit: Number(row.monthly_ai_request_limit),
    features: rawFeatures,
    isActive: Boolean(row.is_active),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function listSubscriptionPlans(
  includeInactive = false,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<SubscriptionPlanRecord[]>> {
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  let query = client
    .from('subscription_plans')
    .select(
      'id, plan_code, plan_name, billing_cycle, price_minor, currency_code, max_buildings, max_residents, monthly_ai_request_limit, features, is_active, created_at, updated_at'
    );

  if (!includeInactive) {
    query = query.eq('is_active', true);
  }

  const { data, error } = await query.order('price_minor', { ascending: true });
  if (error) {
    const formatted = formatSupabaseError(error, 'Failed to load subscription plans.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return { ok: true, data: (data ?? []).map((r) => mapPlan(r as Record<string, unknown>)) };
}

export interface UpsertSubscriptionPlanInput {
  planCode: string;
  planName: string;
  description?: string;
  billingCycle: BillingCycleDb;
  priceMinor: number;
  currencyCode: string;
  maxBuildings: number;
  maxResidents: number;
  maxUsers?: number;
  monthlyAiRequestLimit: number;
  entitlements?: string[];
  isActive: boolean;
}

export async function createSubscriptionPlan(
  input: UpsertSubscriptionPlanInput,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<SubscriptionPlanRecord>> {
  if (input.planCode.trim().length < 2) {
    return { ok: false, error: 'Plan code must be at least 2 characters.' };
  }
  if (input.planName.trim().length < 2) {
    return { ok: false, error: 'Plan name must be at least 2 characters.' };
  }
  if (input.priceMinor < 0 || !Number.isFinite(input.priceMinor)) {
    return { ok: false, error: 'Price must be zero or positive.' };
  }
  if (!isValidCurrencyCode(input.currencyCode)) {
    return { ok: false, error: 'Currency code must be a valid 3-letter ISO-4217 code.' };
  }
  if (input.maxBuildings < 1 || input.maxResidents < 1 || input.monthlyAiRequestLimit < 0) {
    return {
      ok: false,
      error: 'Max buildings and max residents must be >= 1; AI allowance must be >= 0.',
    };
  }

  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const features: SubscriptionPlanFeatures = {
    ...(input.description?.trim() ? { description: input.description.trim() } : {}),
    ...(input.maxUsers && input.maxUsers >= 1 ? { maxUsers: Math.floor(input.maxUsers) } : {}),
    ...(input.entitlements && input.entitlements.length > 0
      ? { entitlements: input.entitlements.map((e) => e.trim()).filter(Boolean) }
      : {}),
  };

  const { data, error } = await client
    .from('subscription_plans')
    .insert({
      plan_code: input.planCode.trim().toLowerCase(),
      plan_name: input.planName.trim(),
      billing_cycle: input.billingCycle,
      price_minor: Math.floor(input.priceMinor),
      currency_code: input.currencyCode.trim().toUpperCase(),
      max_buildings: Math.floor(input.maxBuildings),
      max_residents: Math.floor(input.maxResidents),
      monthly_ai_request_limit: Math.floor(input.monthlyAiRequestLimit),
      features,
      is_active: input.isActive,
    })
    .select(
      'id, plan_code, plan_name, billing_cycle, price_minor, currency_code, max_buildings, max_residents, monthly_ai_request_limit, features, is_active, created_at, updated_at'
    )
    .single();

  if (error || !data) {
    const formatted = formatSupabaseError(error, 'Failed to create subscription plan.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return { ok: true, data: mapPlan(data as Record<string, unknown>) };
}

export async function toggleSubscriptionPlanActive(
  planId: string,
  isActive: boolean,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<SubscriptionPlanRecord>> {
  if (!isValidUuid(planId)) return { ok: false, error: 'Valid plan ID is required.' };
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { data, error } = await client
    .from('subscription_plans')
    .update({ is_active: isActive })
    .eq('id', planId)
    .select(
      'id, plan_code, plan_name, billing_cycle, price_minor, currency_code, max_buildings, max_residents, monthly_ai_request_limit, features, is_active, created_at, updated_at'
    )
    .single();

  if (error || !data) {
    const formatted = formatSupabaseError(error, 'Failed to update subscription plan status.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }
  return { ok: true, data: mapPlan(data as Record<string, unknown>) };
}

// ---------------------------------------------------------------------------
// Subscriptions, Invoices & Payments (Platform Admin & Org Owner Scoped)
// ---------------------------------------------------------------------------

function mapSubscription(row: Record<string, unknown>): OrganizationSubscriptionDetail {
  const plan = row.subscription_plans as Record<string, unknown> | null;
  const org = row.organizations as { name?: string } | null;
  return {
    id: String(row.id),
    organizationId: String(row.organization_id),
    organizationName: org?.name,
    planId: String(row.plan_id),
    planCode: plan?.plan_code ? String(plan.plan_code) : undefined,
    planName: plan?.plan_name ? String(plan.plan_name) : undefined,
    billingCycle: plan?.billing_cycle as BillingCycleDb | undefined,
    priceMinor: plan?.price_minor !== undefined ? Number(plan.price_minor) : undefined,
    currencyCode: plan?.currency_code ? String(plan.currency_code).trim() : undefined,
    maxBuildings: plan?.max_buildings !== undefined ? Number(plan.max_buildings) : undefined,
    maxResidents: plan?.max_residents !== undefined ? Number(plan.max_residents) : undefined,
    monthlyAiRequestLimit:
      plan?.monthly_ai_request_limit !== undefined
        ? Number(plan.monthly_ai_request_limit)
        : undefined,
    planFeatures: (plan?.features as SubscriptionPlanFeatures | undefined) ?? undefined,
    status: row.status as SubscriptionStatusDb,
    currentPeriodStart: String(row.current_period_start),
    currentPeriodEnd: String(row.current_period_end),
    cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function listAllOrganizationsForPlatform(
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<OrganizationDetail[]>> {
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { data, error } = await client
    .from('organizations')
    .select(
      'id, name, organization_type, currency_code, contact_email, contact_phone, address, is_active, created_at, updated_at'
    )
    .order('created_at', { ascending: false });

  if (error) {
    const formatted = formatSupabaseError(error, 'Failed to load platform organizations.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return {
    ok: true,
    data: (data ?? []).map((row: Record<string, unknown>) => ({
      id: String(row.id),
      name: String(row.name),
      organizationType: String(row.organization_type),
      currencyCode: String(row.currency_code).trim(),
      contactEmail: String(row.contact_email),
      contactPhone: row.contact_phone ? String(row.contact_phone) : null,
      address: row.address ? String(row.address) : null,
      isActive: Boolean(row.is_active),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    })),
  };
}

export async function listSubscriptionsDetailed(
  organizationId: string | null,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<OrganizationSubscriptionDetail[]>> {
  if (organizationId !== null && !isValidUuid(organizationId)) {
    return { ok: false, error: 'Valid organization ID is required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  let query = client
    .from('subscriptions')
    .select(
      'id, organization_id, plan_id, status, current_period_start, current_period_end, cancel_at_period_end, created_at, updated_at, organizations(name), subscription_plans(plan_code, plan_name, billing_cycle, price_minor, currency_code, max_buildings, max_residents, monthly_ai_request_limit, features)'
    );

  if (organizationId) {
    query = query.eq('organization_id', organizationId);
  }

  const { data, error } = await query.order('created_at', { ascending: false });
  if (error) {
    const formatted = formatSupabaseError(error, 'Failed to load subscriptions.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return {
    ok: true,
    data: (data ?? []).map((r) => mapSubscription(r as Record<string, unknown>)),
  };
}

export async function updateSubscriptionAsPlatformAdmin(
  subscriptionId: string,
  patch: {
    status?: SubscriptionStatusDb;
    planId?: string;
    cancelAtPeriodEnd?: boolean;
  },
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<OrganizationSubscriptionDetail>> {
  if (!isValidUuid(subscriptionId)) {
    return { ok: false, error: 'Valid subscription ID is required.' };
  }
  if (patch.status && !VALID_SUBSCRIPTION_STATUSES.includes(patch.status)) {
    return { ok: false, error: `Unsupported subscription status "${patch.status}".` };
  }
  if (patch.planId && !isValidUuid(patch.planId)) {
    return { ok: false, error: 'Valid target plan ID is required.' };
  }

  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const payload: Record<string, unknown> = {};
  if (patch.status !== undefined) payload.status = patch.status;
  if (patch.planId !== undefined) payload.plan_id = patch.planId;
  if (patch.cancelAtPeriodEnd !== undefined) payload.cancel_at_period_end = patch.cancelAtPeriodEnd;

  const { data, error } = await client
    .from('subscriptions')
    .update(payload)
    .eq('id', subscriptionId)
    .select(
      'id, organization_id, plan_id, status, current_period_start, current_period_end, cancel_at_period_end, created_at, updated_at, organizations(name), subscription_plans(plan_code, plan_name, billing_cycle, price_minor, currency_code, max_buildings, max_residents, monthly_ai_request_limit, features)'
    )
    .single();

  if (error || !data) {
    const formatted = formatSupabaseError(error, 'Failed to update subscription.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return { ok: true, data: mapSubscription(data as Record<string, unknown>) };
}

export async function listSubscriptionInvoices(
  organizationId: string | null,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<SubscriptionInvoiceRecord[]>> {
  if (organizationId !== null && !isValidUuid(organizationId)) {
    return { ok: false, error: 'Valid organization ID is required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  let query = client
    .from('subscription_invoices')
    .select(
      'id, organization_id, subscription_id, invoice_number, amount_minor, currency_code, due_date, status, created_at'
    );

  if (organizationId) {
    query = query.eq('organization_id', organizationId);
  }

  const { data, error } = await query.order('due_date', { ascending: false });
  if (error) {
    const formatted = formatSupabaseError(error, 'Failed to load subscription invoices.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return {
    ok: true,
    data: (data ?? []).map((row: Record<string, unknown>) => ({
      id: String(row.id),
      organizationId: String(row.organization_id),
      subscriptionId: String(row.subscription_id),
      invoiceNumber: String(row.invoice_number),
      amountMinor: Number(row.amount_minor),
      currencyCode: String(row.currency_code).trim(),
      dueDate: String(row.due_date),
      status: row.status as PaymentStatusDb,
      createdAt: String(row.created_at),
    })),
  };
}

export async function listSubscriptionPayments(
  organizationId: string | null,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<SubscriptionPaymentRecord[]>> {
  if (organizationId !== null && !isValidUuid(organizationId)) {
    return { ok: false, error: 'Valid organization ID is required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  let query = client
    .from('subscription_payments')
    .select(
      'id, organization_id, subscription_invoice_id, amount_minor, currency_code, provider_reference, status, confirmed_at, created_at'
    );

  if (organizationId) {
    query = query.eq('organization_id', organizationId);
  }

  const { data, error } = await query.order('created_at', { ascending: false });
  if (error) {
    const formatted = formatSupabaseError(error, 'Failed to load subscription payments.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return {
    ok: true,
    data: (data ?? []).map((row: Record<string, unknown>) => ({
      id: String(row.id),
      organizationId: String(row.organization_id),
      subscriptionInvoiceId: String(row.subscription_invoice_id),
      amountMinor: Number(row.amount_minor),
      currencyCode: String(row.currency_code).trim(),
      providerReference: row.provider_reference ? String(row.provider_reference) : null,
      status: row.status as PaymentStatusDb,
      confirmedAt: row.confirmed_at ? String(row.confirmed_at) : null,
      createdAt: String(row.created_at),
    })),
  };
}

/**
 * Fetches real organization usage counts under PostgreSQL RLS (never fabricates numbers).
 */
export async function fetchOrganizationUsageSnapshot(
  organizationId: string,
  limits?: {
    maxBuildings?: number | null;
    maxUsers?: number | null;
    maxResidents?: number | null;
    monthlyAiRequestLimit?: number | null;
  },
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<OrganizationUsageSnapshot>> {
  if (!isValidUuid(organizationId)) {
    return { ok: false, error: 'Valid organization ID is required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const monthStartIso = new Date(
    Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)
  ).toISOString();

  const [bRes, omRes, bmRes, rRes, cRes, aiRes] = await Promise.all([
    client
      .from('buildings')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', organizationId)
      .eq('is_active', true),
    client
      .from('organization_memberships')
      .select('user_id')
      .eq('organization_id', organizationId)
      .eq('is_active', true),
    client
      .from('building_memberships')
      .select('user_id')
      .eq('organization_id', organizationId)
      .eq('is_active', true),
    client
      .from('residents')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', organizationId)
      .eq('is_active', true),
    client
      .from('complaints')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', organizationId),
    client
      .from('complaint_analyses')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', organizationId)
      .gte('analyzed_at', monthStartIso),
  ]);

  if (bRes.error) {
    const formatted = formatSupabaseError(bRes.error, 'Failed to meter organization usage.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  const distinctUsers = new Set<string>();
  for (const row of omRes.data ?? []) {
    if ((row as Record<string, unknown>).user_id) {
      distinctUsers.add(String((row as Record<string, unknown>).user_id));
    }
  }
  for (const row of bmRes.data ?? []) {
    if ((row as Record<string, unknown>).user_id) {
      distinctUsers.add(String((row as Record<string, unknown>).user_id));
    }
  }

  const counts = {
    buildingsCount: bRes.count ?? 0,
    usersCount: distinctUsers.size,
    residentsCount: rRes.count ?? 0,
    complaintsCount: cRes.count ?? 0,
    monthlyAiAnalysesCount: aiRes.count ?? 0,
  };

  return {
    ok: true,
    data: {
      organizationId,
      ...counts,
      metrics: computeUsageMetrics(counts, limits),
      capturedAt: new Date().toISOString(),
    },
  };
}
