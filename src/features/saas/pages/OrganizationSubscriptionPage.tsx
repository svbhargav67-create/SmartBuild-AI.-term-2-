import { useEffect, useState } from 'react';
import {
  CreditCard,
  Gauge,
  Loader2,
  ShieldAlert,
  ArrowUpRight,
  CheckCircle2,
} from 'lucide-react';
import { WorkspaceLayout, type WorkspaceContextData } from '@/features/workspace/WorkspaceLayout';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { formatMinorCurrency } from '@/services/bms/helpers';
import {
  getPaymentGatewayAvailability,
  requestSubscriptionCancellationRpc,
} from '@/services/bms/financeService';
import {
  buildPlanChangeRequestPreview,
  fetchOrganizationUsageSnapshot,
  listSubscriptionInvoices,
  listSubscriptionPayments,
  listSubscriptionPlans,
  listSubscriptionsDetailed,
  type OrganizationSubscriptionDetail,
  type OrganizationUsageSnapshot,
  type PlanChangeRequestPreview,
  type SubscriptionInvoiceRecord,
  type SubscriptionPaymentRecord,
  type SubscriptionPlanRecord,
} from '@/services/bms/saasService';
import { PAYMENT_STATUS_LABELS } from '@/services/bms/types';

function OrgSubscriptionContent({ ctx }: { ctx: WorkspaceContextData }) {
  const { organizationId, capabilities } = ctx;
  const gateway = getPaymentGatewayAvailability();

  const [subscriptions, setSubscriptions] = useState<OrganizationSubscriptionDetail[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlanRecord[]>([]);
  const [invoices, setInvoices] = useState<SubscriptionInvoiceRecord[]>([]);
  const [payments, setPayments] = useState<SubscriptionPaymentRecord[]>([]);
  const [usage, setUsage] = useState<OrganizationUsageSnapshot | null>(null);
  const [changePreview, setChangePreview] = useState<PlanChangeRequestPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const loadAll = async () => {
    if (!organizationId) return;
    setLoading(true);
    const [subRes, planRes, invRes, payRes] = await Promise.all([
      listSubscriptionsDetailed(organizationId),
      listSubscriptionPlans(false),
      listSubscriptionInvoices(organizationId),
      listSubscriptionPayments(organizationId),
    ]);

    const subs = subRes.ok && subRes.data ? subRes.data : [];
    setSubscriptions(subs);
    if (planRes.ok && planRes.data) setPlans(planRes.data);
    if (invRes.ok && invRes.data) setInvoices(invRes.data);
    if (payRes.ok && payRes.data) setPayments(payRes.data);

    const activeSub =
      subs.find((s) => s.status === 'active' || s.status === 'trialing') ?? subs[0] ?? null;

    const usageRes = await fetchOrganizationUsageSnapshot(organizationId, {
      maxBuildings: activeSub?.maxBuildings ?? null,
      maxUsers: activeSub?.planFeatures?.maxUsers ?? null,
      maxResidents: activeSub?.maxResidents ?? null,
      monthlyAiRequestLimit: activeSub?.monthlyAiRequestLimit ?? null,
    });
    if (usageRes.ok && usageRes.data) setUsage(usageRes.data);
    setLoading(false);
  };

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId]);

  if (!capabilities.canViewSubscriptions) {
    return (
      <Card>
        <h2 className="text-base font-bold text-white">Restricted to Organization Owners</h2>
        <p className="mt-2 text-xs text-slate-400">
          SmartBuild SaaS subscription billing is strictly separated from building finance and
          resident payments. Only Organization Owners (or Platform Super Admins) can access this
          portal.
        </p>
      </Card>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-sm text-slate-400">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-sky-400" />
        Loading organization subscription and usage metering...
      </div>
    );
  }

  const currentSub =
    subscriptions.find((s) => s.status === 'active' || s.status === 'trialing') ??
    subscriptions[0] ??
    null;
  const currentPlan = plans.find((p) => p.id === currentSub?.planId) ?? null;

  const handleRequestPlanChange = (targetPlan: SubscriptionPlanRecord) => {
    if (!currentSub || !currentPlan) return;
    const res = buildPlanChangeRequestPreview(currentSub, currentPlan, targetPlan);
    if (!res.ok || !res.data) {
      setNotice({ tone: 'err', text: res.error ?? 'Unable to prepare plan change request.' });
      return;
    }
    setChangePreview(res.data);
    setNotice(null);
  };

  const handleRequestCancellation = async () => {
    if (!currentSub) return;
    if (
      !window.confirm(
        'Schedule cancellation of this organization subscription at the end of the current billing period?'
      )
    ) {
      return;
    }
    setNotice(null);
    const res = await requestSubscriptionCancellationRpc(currentSub.organizationId, currentSub.id);
    if (!res.ok) {
      setNotice({ tone: 'err', text: res.error ?? 'Failed to schedule cancellation.' });
      return;
    }
    setNotice({ tone: 'ok', text: 'Cancellation scheduled at period end via backend RPC.' });
    await loadAll();
  };

  return (
    <div className="space-y-6">
      {/* Honest Payment Processing Banner */}
      <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        <div>
          <strong>SaaS Payment Processing:</strong> {gateway.notice} This billing portal is strictly
          separated from resident-to-building finance.
        </div>
      </div>

      {notice ? (
        <div
          className={`rounded-xl border px-4 py-3 text-xs ${
            notice.tone === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
          }`}
        >
          {notice.text}
        </div>
      ) : null}

      {/* Current Subscription Card */}
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <CreditCard className="h-5 w-5 text-indigo-400" />
              <h2 className="text-base font-bold text-white">Current Subscription</h2>
            </div>
            {currentSub ? (
              <div className="mt-3 space-y-1 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-lg font-bold text-white">
                    {currentSub.planName ?? currentSub.planId}
                  </span>
                  <Badge tone={currentSub.status === 'active' ? 'emerald' : 'amber'}>
                    {currentSub.status}
                  </Badge>
                  {currentSub.cancelAtPeriodEnd ? (
                    <Badge tone="neutral">Cancellation Scheduled</Badge>
                  ) : null}
                </div>
                {currentSub.priceMinor !== undefined && currentSub.currencyCode ? (
                  <p className="text-sky-300">
                    {formatMinorCurrency(currentSub.priceMinor, currentSub.currencyCode)} /{' '}
                    {currentSub.billingCycle ?? 'cycle'}
                  </p>
                ) : null}
                <p className="text-slate-400">
                  Start: {new Date(currentSub.currentPeriodStart).toLocaleDateString()} · Renewal /
                  Expiry: {new Date(currentSub.currentPeriodEnd).toLocaleDateString()}
                </p>
              </div>
            ) : (
              <p className="mt-2 text-xs text-slate-400">
                No active subscription record exists for this organization yet.
              </p>
            )}
          </div>

          {currentSub &&
          !currentSub.cancelAtPeriodEnd &&
          (currentSub.status === 'active' || currentSub.status === 'trialing') ? (
            <Button size="sm" variant="outline" onClick={() => void handleRequestCancellation()}>
              Request Cancellation at Period End
            </Button>
          ) : null}
        </div>
      </Card>

      {/* Real Organization Usage Metering */}
      <Card>
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-white">Organization Usage & Plan Limits</h2>
            <p className="text-xs text-slate-400">
              Live counts metered from PostgreSQL under RLS. Hard quota enforcement requires
              backend triggers (visibility-only on frontend).
            </p>
          </div>
          <Gauge className="h-5 w-5 text-sky-400" />
        </div>

        {!usage ? (
          <p className="mt-4 text-xs text-slate-500">Usage data unavailable.</p>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {usage.metrics.map((m) => (
              <div
                key={m.key}
                className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3.5 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="text-slate-300">{m.label}</span>
                  <Badge tone={m.exceeded ? 'amber' : 'sky'}>
                    {m.limit !== null ? `${m.percentage}%` : 'Metered'}
                  </Badge>
                </div>
                <p className="mt-2 font-display text-xl font-bold text-white">
                  {m.current}
                  {m.limit !== null ? (
                    <span className="text-xs font-normal text-slate-400"> / {m.limit}</span>
                  ) : null}
                </p>
                {m.limit !== null ? (
                  <>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full ${m.exceeded ? 'bg-amber-400' : 'bg-sky-400'}`}
                        style={{ width: `${Math.min(100, m.percentage ?? 0)}%` }}
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Remaining capacity: {m.remaining}
                    </p>
                  </>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Available Plans & Upgrade/Downgrade Request */}
      <Card>
        <h2 className="text-base font-bold text-white">Available Subscription Plans</h2>
        {changePreview ? (
          <div className="mt-3 rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-xs text-sky-100">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-4 w-4 text-sky-400" />
              Prepared {changePreview.changeType.toUpperCase()} Request Preview
            </div>
            <p className="mt-1 text-slate-300">{changePreview.notice}</p>
          </div>
        ) : null}

        {plans.length === 0 ? (
          <EmptyState
            className="mt-4 py-6"
            icon={<CreditCard className="h-5 w-5" />}
            title="No active subscription plans published"
            description="Plans configured by the Platform Super Admin will appear here."
          />
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {plans.map((p) => {
              const isCurrent = p.id === currentSub?.planId;
              return (
                <div
                  key={p.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-800 bg-obsidian-950/70 p-4 text-xs"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <strong className="text-sm text-white">{p.planName}</strong>
                      {isCurrent ? <Badge tone="emerald">Current</Badge> : null}
                    </div>
                    <p className="mt-1 font-semibold text-sky-300">
                      {formatMinorCurrency(p.priceMinor, p.currencyCode)} / {p.billingCycle}
                    </p>
                    {p.features.description ? (
                      <p className="mt-1 text-slate-400">{p.features.description}</p>
                    ) : null}
                    <p className="mt-2 text-slate-500">
                      Up to {p.maxBuildings} buildings · {p.maxResidents} residents ·{' '}
                      {p.monthlyAiRequestLimit} AI/mo
                    </p>
                  </div>
                  {!isCurrent && currentSub && currentPlan ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="mt-4"
                      rightIcon={<ArrowUpRight className="h-3.5 w-3.5" />}
                      onClick={() => handleRequestPlanChange(p)}
                    >
                      Request {p.priceMinor >= currentPlan.priceMinor ? 'Upgrade' : 'Downgrade'}
                    </Button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* SaaS Billing History (Invoices & Payments) */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="text-base font-bold text-white">
            Subscription Invoices ({invoices.length})
          </h2>
          {invoices.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">No subscription invoices issued yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-800/80 text-xs">
              {invoices.map((inv) => (
                <li key={inv.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <strong className="font-mono text-sky-300">{inv.invoiceNumber}</strong>
                    <p className="text-slate-400">Due {inv.dueDate}</p>
                  </div>
                  <div className="text-right">
                    <strong className="text-white">
                      {formatMinorCurrency(inv.amountMinor, inv.currencyCode)}
                    </strong>
                    <div className="mt-0.5">
                      <Badge tone={inv.status === 'paid' ? 'emerald' : 'amber'}>
                        {PAYMENT_STATUS_LABELS[inv.status]}
                      </Badge>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <h2 className="text-base font-bold text-white">
            Subscription Payment History ({payments.length})
          </h2>
          {payments.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">No subscription payments recorded yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-800/80 text-xs">
              {payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <strong className="text-white">
                      {formatMinorCurrency(p.amountMinor, p.currencyCode)}
                    </strong>
                    <p className="text-slate-400">
                      {p.providerReference ? `Ref: ${p.providerReference}` : 'Pending verification'}
                    </p>
                  </div>
                  <Badge tone={p.status === 'paid' && p.confirmedAt ? 'emerald' : 'amber'}>
                    {PAYMENT_STATUS_LABELS[p.status]}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

export function OrganizationSubscriptionPage() {
  return (
    <WorkspaceLayout
      title="Organization Subscription & SaaS Billing"
      subtitle="Manage your SmartBuild AI plan, real usage metering, and SaaS subscription invoices."
    >
      {(ctx) => <OrgSubscriptionContent ctx={ctx} />}
    </WorkspaceLayout>
  );
}
