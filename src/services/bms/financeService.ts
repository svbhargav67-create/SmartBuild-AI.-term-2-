import type { SupabaseClient } from '@supabase/supabase-js';
import {
  formatSupabaseError,
  isValidUuid,
  normalizePagination,
  resolveBmsClient,
} from './helpers.ts';
import type {
  CurrencyFinancialSummary,
  InvoiceRecord,
  PaginatedResult,
  PaginationParams,
  PaymentMethodDb,
  PaymentRecord,
  PaymentStatusDb,
  ResidentPaymentCategoryDb,
  ServiceResult,
  SubscriptionRecord,
  SubscriptionStatusDb,
} from './types.ts';

export interface PaymentGatewayAvailability {
  configured: boolean;
  providerName: string | null;
  notice: string;
}

/**
 * Honest payment gateway status.
 * SmartBuild AI never simulates payment confirmation or marks invoices paid on the frontend.
 */
export function getPaymentGatewayAvailability(): PaymentGatewayAvailability {
  return {
    configured: false,
    providerName: null,
    notice:
      'Online payment gateway integration is not configured in this environment. Invoices cannot be marked paid from the frontend without verified backend payment confirmation.',
  };
}

function mapInvoice(row: Record<string, unknown>): InvoiceRecord {
  return {
    id: String(row.id),
    invoiceNumber: String(row.invoice_number),
    organizationId: String(row.organization_id),
    buildingId: String(row.building_id),
    residentId: String(row.resident_id),
    unitId: String(row.unit_id),
    category: row.category as ResidentPaymentCategoryDb,
    description: String(row.description),
    amountMinor: Number(row.amount_minor),
    currencyCode: String(row.currency_code).trim(),
    dueDate: String(row.due_date),
    status: row.status as PaymentStatusDb,
    issuedByUserId: String(row.issued_by_user_id),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapPayment(row: Record<string, unknown>): PaymentRecord {
  return {
    id: String(row.id),
    organizationId: String(row.organization_id),
    buildingId: String(row.building_id),
    invoiceId: String(row.invoice_id),
    residentId: String(row.resident_id),
    amountMinor: Number(row.amount_minor),
    refundedAmountMinor: Number(row.refunded_amount_minor ?? 0),
    currencyCode: String(row.currency_code).trim(),
    paymentMethod: row.payment_method as PaymentMethodDb,
    providerReference: row.provider_reference ? String(row.provider_reference) : null,
    status: row.status as PaymentStatusDb,
    confirmedByUserId: row.confirmed_by_user_id ? String(row.confirmed_by_user_id) : null,
    confirmedAt: row.confirmed_at ? String(row.confirmed_at) : null,
    createdAt: String(row.created_at),
  };
}

export async function listInvoices(
  organizationId: string,
  buildingId: string | null,
  filters?: { status?: PaymentStatusDb | 'all' },
  pagination?: PaginationParams,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<PaginatedResult<InvoiceRecord>>> {
  if (!isValidUuid(organizationId)) {
    return { ok: false, error: 'Valid organization ID is required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { page, pageSize, from, to } = normalizePagination(pagination);

  let query = client
    .from('invoices')
    .select(
      'id, invoice_number, organization_id, building_id, resident_id, unit_id, category, description, amount_minor, currency_code, due_date, status, issued_by_user_id, created_at, updated_at',
      { count: 'exact' }
    )
    .eq('organization_id', organizationId);

  if (buildingId && isValidUuid(buildingId)) {
    query = query.eq('building_id', buildingId);
  }
  if (filters?.status && filters.status !== 'all') {
    query = query.eq('status', filters.status);
  }

  const { data, error, count } = await query
    .order('due_date', { ascending: false })
    .range(from, to);

  if (error) {
    const formatted = formatSupabaseError(error, 'Failed to load invoices.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  const items = (data ?? []).map((row) => mapInvoice(row as Record<string, unknown>));
  const total = count ?? items.length;
  return { ok: true, data: { items, total, page, pageSize, hasMore: from + items.length < total } };
}

export async function listPayments(
  organizationId: string,
  buildingId: string | null,
  pagination?: PaginationParams,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<PaginatedResult<PaymentRecord>>> {
  if (!isValidUuid(organizationId)) {
    return { ok: false, error: 'Valid organization ID is required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { page, pageSize, from, to } = normalizePagination(pagination);

  let query = client
    .from('payments')
    .select(
      'id, organization_id, building_id, invoice_id, resident_id, amount_minor, refunded_amount_minor, currency_code, payment_method, provider_reference, status, confirmed_by_user_id, confirmed_at, created_at',
      { count: 'exact' }
    )
    .eq('organization_id', organizationId);

  if (buildingId && isValidUuid(buildingId)) {
    query = query.eq('building_id', buildingId);
  }

  const { data, error, count } = await query
    .order('created_at', { ascending: false })
    .range(from, to);

  if (error) {
    const formatted = formatSupabaseError(error, 'Failed to load payment history.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  const items = (data ?? []).map((row) => mapPayment(row as Record<string, unknown>));
  const total = count ?? items.length;
  return { ok: true, data: { items, total, page, pageSize, hasMore: from + items.length < total } };
}

/**
 * Pure deterministic financial summary grouped by ISO-4217 currency_code.
 * Never fabricates numbers or mixes currencies.
 */
export function computeCurrencyFinancialSummaries(
  invoices: readonly InvoiceRecord[],
  payments: readonly PaymentRecord[]
): CurrencyFinancialSummary[] {
  const byCurrency = new Map<string, CurrencyFinancialSummary>();

  const ensure = (currencyCode: string): CurrencyFinancialSummary => {
    const key = currencyCode.trim().toUpperCase();
    let entry = byCurrency.get(key);
    if (!entry) {
      entry = {
        currencyCode: key,
        totalInvoicedMinor: 0,
        outstandingMinor: 0,
        overdueMinor: 0,
        verifiedPaidMinor: 0,
        pendingVerificationMinor: 0,
        invoiceCount: 0,
        paymentCount: 0,
      };
      byCurrency.set(key, entry);
    }
    return entry;
  };

  for (const inv of invoices) {
    const entry = ensure(inv.currencyCode);
    entry.invoiceCount += 1;
    entry.totalInvoicedMinor += inv.amountMinor;
    if (inv.status === 'unpaid' || inv.status === 'pending' || inv.status === 'partially_paid' || inv.status === 'overdue') {
      entry.outstandingMinor += inv.amountMinor;
    }
    if (inv.status === 'overdue') {
      entry.overdueMinor += inv.amountMinor;
    }
  }

  for (const pay of payments) {
    const entry = ensure(pay.currencyCode);
    entry.paymentCount += 1;
    const netMinor = Math.max(0, pay.amountMinor - pay.refundedAmountMinor);
    if (pay.status === 'paid' && pay.confirmedAt) {
      entry.verifiedPaidMinor += netMinor;
    } else if (pay.status === 'pending') {
      entry.pendingVerificationMinor += netMinor;
    }
  }

  return Array.from(byCurrency.values()).sort((a, b) =>
    a.currencyCode.localeCompare(b.currencyCode)
  );
}

// ---------------------------------------------------------------------------
// Organization SaaS Subscriptions (Strictly Separated from Resident Finance)
// ---------------------------------------------------------------------------

export async function listOrganizationSubscriptions(
  organizationId: string,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<SubscriptionRecord[]>> {
  if (!isValidUuid(organizationId)) {
    return { ok: false, error: 'Valid organization ID is required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { data, error } = await client
    .from('subscriptions')
    .select(
      'id, organization_id, plan_id, status, current_period_start, current_period_end, cancel_at_period_end, created_at, subscription_plans(plan_name, plan_code, billing_cycle, price_minor, currency_code)'
    )
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: false });

  if (error) {
    const formatted = formatSupabaseError(error, 'Failed to load organization subscriptions.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  const items: SubscriptionRecord[] = (data ?? []).map((row: Record<string, unknown>) => {
    const plan = row.subscription_plans as {
      plan_name?: string;
      plan_code?: string;
      billing_cycle?: 'monthly' | 'annual';
      price_minor?: number;
      currency_code?: string;
    } | null;

    return {
      id: String(row.id),
      organizationId: String(row.organization_id),
      planId: String(row.plan_id),
      planName: plan?.plan_name,
      planCode: plan?.plan_code,
      billingCycle: plan?.billing_cycle,
      priceMinor: plan?.price_minor !== undefined ? Number(plan.price_minor) : undefined,
      currencyCode: plan?.currency_code?.trim(),
      status: row.status as SubscriptionStatusDb,
      currentPeriodStart: String(row.current_period_start),
      currentPeriodEnd: String(row.current_period_end),
      cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
      createdAt: String(row.created_at),
    };
  });

  return { ok: true, data: items };
}

export async function requestSubscriptionCancellationRpc(
  organizationId: string,
  subscriptionId: string,
  clientOverride?: SupabaseClient | null
): Promise<ServiceResult<boolean>> {
  if (!isValidUuid(organizationId) || !isValidUuid(subscriptionId)) {
    return { ok: false, error: 'Valid organization ID and subscription ID are required.' };
  }
  const client = resolveBmsClient(clientOverride);
  if (!client) return { ok: false, error: 'Supabase client is not configured.' };

  const { data, error } = await client.rpc('request_subscription_cancellation', {
    target_org_id: organizationId,
    target_subscription_id: subscriptionId,
  });

  if (error) {
    const formatted = formatSupabaseError(error, 'Failed to request subscription cancellation.');
    return { ok: false, error: formatted.message, code: formatted.code };
  }

  return { ok: true, data: Boolean(data) };
}
