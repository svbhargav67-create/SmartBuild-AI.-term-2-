import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  CreditCard,
  Layers,
  Loader2,
  ShieldAlert,
  TrendingUp,
  ArrowLeft,
} from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { formatMinorCurrency } from '@/services/bms/helpers';
import { getPaymentGatewayAvailability } from '@/services/bms/financeService';
import {
  VALID_SUBSCRIPTION_STATUSES,
  computePlatformAnalytics,
  createSubscriptionPlan,
  listAllOrganizationsForPlatform,
  listSubscriptionInvoices,
  listSubscriptionPayments,
  listSubscriptionPlans,
  listSubscriptionsDetailed,
  toggleSubscriptionPlanActive,
  updateSubscriptionAsPlatformAdmin,
  type BillingCycleDb,
  type OrganizationSubscriptionDetail,
  type SubscriptionInvoiceRecord,
  type SubscriptionPaymentRecord,
  type SubscriptionPlanRecord,
} from '@/services/bms/saasService';
import {
  PAYMENT_STATUS_LABELS,
  type OrganizationDetail,
  type SubscriptionStatusDb,
} from '@/services/bms/types';

export function PlatformAdminPage() {
  const gateway = getPaymentGatewayAvailability();

  const [organizations, setOrganizations] = useState<OrganizationDetail[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlanRecord[]>([]);
  const [subscriptions, setSubscriptions] = useState<OrganizationSubscriptionDetail[]>([]);
  const [invoices, setInvoices] = useState<SubscriptionInvoiceRecord[]>([]);
  const [payments, setPayments] = useState<SubscriptionPaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  // Configurable plan form (zero hardcoded commercial pricing)
  const [planCode, setPlanCode] = useState('');
  const [planName, setPlanName] = useState('');
  const [description, setDescription] = useState('');
  const [billingCycle, setBillingCycle] = useState<BillingCycleDb>('monthly');
  const [priceMajor, setPriceMajor] = useState('0');
  const [currencyCode, setCurrencyCode] = useState('INR');
  const [maxBuildings, setMaxBuildings] = useState(1);
  const [maxResidents, setMaxResidents] = useState(50);
  const [maxUsers, setMaxUsers] = useState(10);
  const [aiLimit, setAiLimit] = useState(500);
  const [entitlementsText, setEntitlementsText] = useState('');

  const loadAll = async () => {
    setLoading(true);
    const [orgRes, planRes, subRes, invRes, payRes] = await Promise.all([
      listAllOrganizationsForPlatform(),
      listSubscriptionPlans(true),
      listSubscriptionsDetailed(null),
      listSubscriptionInvoices(null),
      listSubscriptionPayments(null),
    ]);

    if (orgRes.ok && orgRes.data) setOrganizations(orgRes.data);
    if (planRes.ok && planRes.data) setPlans(planRes.data);
    if (subRes.ok && subRes.data) setSubscriptions(subRes.data);
    if (invRes.ok && invRes.data) setInvoices(invRes.data);
    if (payRes.ok && payRes.data) setPayments(payRes.data);

    const firstErr = orgRes.error ?? planRes.error ?? subRes.error;
    if (firstErr) setNotice({ tone: 'err', text: firstErr });
    setLoading(false);
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const analytics = useMemo(
    () => computePlatformAnalytics(organizations, subscriptions, payments),
    [organizations, subscriptions, payments]
  );

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const priceMinor = Math.round(Number(priceMajor) * 100);
    const entitlements = entitlementsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const res = await createSubscriptionPlan({
      planCode,
      planName,
      description,
      billingCycle,
      priceMinor,
      currencyCode,
      maxBuildings,
      maxResidents,
      maxUsers,
      monthlyAiRequestLimit: aiLimit,
      entitlements,
      isActive: true,
    });

    if (!res.ok) {
      setNotice({ tone: 'err', text: res.error ?? 'Failed to create subscription plan.' });
      return;
    }

    setPlanCode('');
    setPlanName('');
    setDescription('');
    setEntitlementsText('');
    setNotice({ tone: 'ok', text: `Plan "${res.data?.planName}" created.` });
    await loadAll();
  };

  const handleTogglePlan = async (plan: SubscriptionPlanRecord) => {
    const res = await toggleSubscriptionPlanActive(plan.id, !plan.isActive);
    if (!res.ok) {
      setNotice({ tone: 'err', text: res.error ?? 'Failed to toggle plan status.' });
      return;
    }
    setNotice({
      tone: 'ok',
      text: `Plan "${plan.planName}" marked ${!plan.isActive ? 'active' : 'inactive'}.`,
    });
    await loadAll();
  };

  const handleUpdateSubStatus = async (
    sub: OrganizationSubscriptionDetail,
    nextStatus: SubscriptionStatusDb
  ) => {
    if (
      !window.confirm(
        `Change subscription status for "${sub.organizationName ?? sub.organizationId}" to "${nextStatus}"?`
      )
    ) {
      return;
    }
    setNotice(null);
    const res = await updateSubscriptionAsPlatformAdmin(sub.id, { status: nextStatus });
    if (!res.ok) {
      setNotice({ tone: 'err', text: res.error ?? 'Failed to update subscription status.' });
      return;
    }
    setNotice({ tone: 'ok', text: `Subscription status updated to ${nextStatus}.` });
    await loadAll();
  };

  return (
    <main className="mx-auto max-w-7xl px-4 pb-24 pt-24 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Badge tone="indigo">Platform Super Admin</Badge>
          <h1 className="mt-2 font-display text-3xl font-bold text-white">
            SmartBuild AI SaaS Platform Control
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Manage tenant organizations, configurable subscription plans, verified SaaS revenue, and
            subscription lifecycle strictly under PostgreSQL RLS.
          </p>
        </div>
        <Link to="/workspace">
          <Button size="sm" variant="outline" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
            Operations Workspace
          </Button>
        </Link>
      </div>

      {/* Honest Payment Gateway Notice */}
      <div className="mt-5 flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        <div>
          <strong>SaaS Payment Processing Status:</strong> {gateway.notice} Revenue figures below
          reflect strictly verified <code>subscription_payments</code> (<code>status = paid</code>{' '}
          with <code>confirmed_at</code>).
        </div>
      </div>

      {notice ? (
        <div
          className={`mt-4 rounded-xl border px-4 py-3 text-xs ${
            notice.tone === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
          }`}
        >
          {notice.text}
        </div>
      ) : null}

      {loading ? (
        <div className="flex items-center justify-center py-20 text-sm text-slate-400">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-sky-400" />
          Loading platform-wide SaaS metrics from Supabase...
        </div>
      ) : (
        <div className="mt-6 space-y-6">
          {/* Platform KPI Grid (Real Data Only) */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Total Organizations</span>
                <Building2 className="h-4 w-4 text-sky-400" />
              </div>
              <p className="mt-2 font-display text-3xl font-bold text-white">
                {analytics.totalOrganizations}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {analytics.activeOrganizations} active tenants
              </p>
            </Card>

            <Card>
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Active / Trialing Subscriptions</span>
                <CreditCard className="h-4 w-4 text-emerald-400" />
              </div>
              <p className="mt-2 font-display text-3xl font-bold text-white">
                {analytics.activeSubscriptions}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {analytics.trialingSubscriptions} trialing · {analytics.pastDueSubscriptions} past due
              </p>
            </Card>

            <Card>
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Expired / Cancelled</span>
                <Layers className="h-4 w-4 text-amber-400" />
              </div>
              <p className="mt-2 font-display text-3xl font-bold text-white">
                {analytics.expiredSubscriptions + analytics.cancelledSubscriptions}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {analytics.pendingCancellationRequests} cancellation requests
              </p>
            </Card>

            <Card>
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Verified SaaS Revenue</span>
                <TrendingUp className="h-4 w-4 text-indigo-400" />
              </div>
              {analytics.revenueByCurrency.length === 0 ? (
                <>
                  <p className="mt-2 font-display text-2xl font-bold text-slate-400">—</p>
                  <p className="mt-1 text-xs text-slate-500">No verified payments recorded</p>
                </>
              ) : (
                <div className="mt-2 space-y-1 text-xs">
                  {analytics.revenueByCurrency.map((r) => (
                    <div key={r.currencyCode} className="font-semibold text-emerald-300">
                      {formatMinorCurrency(r.verifiedRevenueMinor, r.currencyCode)}{' '}
                      <span className="font-normal text-slate-500">
                        ({r.verifiedPaymentCount} verified)
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* Plan Distribution & Org Growth */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <h2 className="text-base font-bold text-white">Plan Distribution</h2>
              {analytics.planDistribution.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500">No organization subscriptions assigned yet.</p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-800/80 text-xs">
                  {analytics.planDistribution.map((p) => (
                    <li key={p.planName} className="flex items-center justify-between py-2">
                      <span className="text-slate-200">{p.planName}</span>
                      <Badge tone="sky">{p.count} org(s)</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card>
              <h2 className="text-base font-bold text-white">Organization Growth (By Month)</h2>
              {analytics.organizationsByMonth.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500">No organizations onboarded yet.</p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-800/80 text-xs">
                  {analytics.organizationsByMonth.map((m) => (
                    <li key={m.month} className="flex items-center justify-between py-2">
                      <span className="font-mono text-slate-300">{m.month}</span>
                      <Badge tone="emerald">+{m.count} org(s)</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          {/* Configurable Subscription Plan Manager */}
          <Card>
            <h2 className="text-base font-bold text-white">
              Subscription Plan Configuration ({plans.length})
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Configure commercial plans dynamically in <code>public.subscription_plans</code>.
              Description, max users, and entitlements are stored in the <code>features</code> JSONB
              column.
            </p>

            <form onSubmit={handleCreatePlan} className="mt-4 grid gap-3 sm:grid-cols-4">
              <input
                type="text"
                required
                placeholder="Plan code (e.g. growth_monthly)"
                value={planCode}
                onChange={(e) => setPlanCode(e.target.value)}
                className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                required
                placeholder="Plan name"
                value={planName}
                onChange={(e) => setPlanName(e.target.value)}
                className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
              />
              <select
                value={billingCycle}
                onChange={(e) => setBillingCycle(e.target.value as BillingCycleDb)}
                className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
              >
                <option value="monthly">Monthly</option>
                <option value="annual">Annual</option>
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  placeholder="Price"
                  value={priceMajor}
                  onChange={(e) => setPriceMajor(e.target.value)}
                  className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
                />
                <input
                  type="text"
                  maxLength={3}
                  required
                  placeholder="INR"
                  value={currencyCode}
                  onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())}
                  className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
                />
              </div>

              <input
                type="number"
                min={1}
                placeholder="Max buildings"
                value={maxBuildings}
                onChange={(e) => setMaxBuildings(Number(e.target.value))}
                className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
              />
              <input
                type="number"
                min={1}
                placeholder="Max residents"
                value={maxResidents}
                onChange={(e) => setMaxResidents(Number(e.target.value))}
                className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
              />
              <input
                type="number"
                min={1}
                placeholder="Max users (JSONB)"
                value={maxUsers}
                onChange={(e) => setMaxUsers(Number(e.target.value))}
                className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
              />
              <input
                type="number"
                min={0}
                placeholder="Monthly AI limit"
                value={aiLimit}
                onChange={(e) => setAiLimit(Number(e.target.value))}
                className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
              />

              <input
                type="text"
                placeholder="Plan description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="sm:col-span-2 rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                placeholder="Entitlements (comma-separated)"
                value={entitlementsText}
                onChange={(e) => setEntitlementsText(e.target.value)}
                className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
              />
              <Button type="submit" size="sm">
                Create Plan
              </Button>
            </form>

            {plans.length === 0 ? (
              <EmptyState
                className="mt-4 py-6"
                icon={<Layers className="h-5 w-5" />}
                title="No subscription plans configured"
                description="Create your first configurable plan above."
              />
            ) : (
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {plans.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-4 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <strong className="text-sm text-white">{p.planName}</strong>
                      <Badge tone={p.isActive ? 'emerald' : 'neutral'}>
                        {p.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-sky-400">
                      {p.planCode} · {formatMinorCurrency(p.priceMinor, p.currencyCode)} /{' '}
                      {p.billingCycle}
                    </p>
                    {p.features.description ? (
                      <p className="mt-1 text-slate-400">{p.features.description}</p>
                    ) : null}
                    <p className="mt-2 text-slate-500">
                      Limits: {p.maxBuildings} bld · {p.maxResidents} residents ·{' '}
                      {p.monthlyAiRequestLimit} AI/mo
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleTogglePlan(p)}
                      className="mt-3 rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
                    >
                      {p.isActive ? 'Deactivate' : 'Activate'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Organization Subscriptions Lifecycle */}
          <Card>
            <h2 className="text-base font-bold text-white">
              Organization Subscriptions ({subscriptions.length})
            </h2>
            {subscriptions.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">No organization subscriptions recorded.</p>
            ) : (
              <div className="mt-4 space-y-3">
                {subscriptions.map((sub) => (
                  <div
                    key={sub.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-obsidian-950/70 p-4 text-xs"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-sm text-white">
                          {sub.organizationName ?? sub.organizationId}
                        </strong>
                        <Badge tone={sub.status === 'active' ? 'emerald' : 'amber'}>
                          {sub.status}
                        </Badge>
                        {sub.cancelAtPeriodEnd ? (
                          <Badge tone="neutral">Cancel Requested</Badge>
                        ) : null}
                      </div>
                      <p className="mt-1 text-slate-400">
                        Plan: {sub.planName ?? sub.planId} · Period:{' '}
                        {new Date(sub.currentPeriodStart).toLocaleDateString()} –{' '}
                        {new Date(sub.currentPeriodEnd).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {VALID_SUBSCRIPTION_STATUSES.filter((st) => st !== sub.status).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => void handleUpdateSubStatus(sub, st)}
                          className="rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-200 hover:border-sky-500 hover:bg-sky-500/10"
                        >
                          Set {st}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Subscription Invoices & Payments */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <h2 className="text-base font-bold text-white">
                SaaS Subscription Invoices ({invoices.length})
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
                SaaS Subscription Payments ({payments.length})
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
                          {p.providerReference ? `Ref: ${p.providerReference}` : 'No provider ref'}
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
      )}
    </main>
  );
}
