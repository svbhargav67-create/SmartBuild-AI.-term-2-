import { useEffect, useState } from 'react';
import { Wallet, ShieldAlert, Loader2, CreditCard } from 'lucide-react';
import { WorkspaceLayout, type WorkspaceContextData } from '@/features/workspace/WorkspaceLayout';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import {
  computeCurrencyFinancialSummaries,
  getPaymentGatewayAvailability,
  listInvoices,
  listOrganizationSubscriptions,
  listPayments,
  requestSubscriptionCancellationRpc,
} from '@/services/bms/financeService';
import { formatMinorCurrency } from '@/services/bms/helpers';
import {
  PAYMENT_STATUS_LABELS,
  type CurrencyFinancialSummary,
  type InvoiceRecord,
  type PaymentRecord,
  type SubscriptionRecord,
} from '@/services/bms/types';

function FinanceContent({ ctx }: { ctx: WorkspaceContextData }) {
  const { organizationId, buildingId, capabilities } = ctx;
  const gateway = getPaymentGatewayAvailability();

  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [summaries, setSummaries] = useState<CurrencyFinancialSummary[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const loadAll = async () => {
    if (!organizationId) return;
    setLoading(true);
    const [invRes, payRes] = await Promise.all([
      listInvoices(organizationId, buildingId, undefined, { page: 1, pageSize: 50 }),
      listPayments(organizationId, buildingId, { page: 1, pageSize: 50 }),
    ]);

    const invs = invRes.ok && invRes.data ? invRes.data.items : [];
    const pays = payRes.ok && payRes.data ? payRes.data.items : [];
    setInvoices(invs);
    setPayments(pays);
    setSummaries(computeCurrencyFinancialSummaries(invs, pays));

    if (capabilities.canViewSubscriptions) {
      const subRes = await listOrganizationSubscriptions(organizationId);
      if (subRes.ok && subRes.data) setSubscriptions(subRes.data);
    } else {
      setSubscriptions([]);
    }
    setLoading(false);
  };

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId, buildingId]);

  const handleRequestCancelSub = async (sub: SubscriptionRecord) => {
    if (!window.confirm('Schedule subscription cancellation at the end of the current period?')) {
      return;
    }
    setNotice(null);
    const res = await requestSubscriptionCancellationRpc(sub.organizationId, sub.id);
    if (!res.ok) {
      setNotice({ tone: 'err', text: res.error ?? 'Failed to schedule cancellation.' });
      return;
    }
    setNotice({ tone: 'ok', text: 'Subscription cancellation scheduled at period end.' });
    await loadAll();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-sm text-slate-400">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-sky-400" />
        Loading authorized financial records...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Honest Payment Gateway Status Banner */}
      <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        <div>
          <strong>Payment Gateway Status:</strong> {gateway.notice}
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

      {/* Currency-Grouped Financial Summaries */}
      {summaries.length > 0 ? (
        <div className="grid gap-4 md:grid-cols-2">
          {summaries.map((s) => (
            <Card key={s.currencyCode}>
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-white">
                  Financial Summary ({s.currencyCode})
                </h2>
                <Badge tone="emerald">{s.invoiceCount} invoices</Badge>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3">
                  <p className="text-slate-400">Total Invoiced</p>
                  <p className="mt-1 text-base font-bold text-white">
                    {formatMinorCurrency(s.totalInvoicedMinor, s.currencyCode)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3">
                  <p className="text-slate-400">Outstanding</p>
                  <p className="mt-1 text-base font-bold text-amber-300">
                    {formatMinorCurrency(s.outstandingMinor, s.currencyCode)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3">
                  <p className="text-slate-400">Verified Paid</p>
                  <p className="mt-1 text-base font-bold text-emerald-300">
                    {formatMinorCurrency(s.verifiedPaidMinor, s.currencyCode)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3">
                  <p className="text-slate-400">Overdue</p>
                  <p className="mt-1 text-base font-bold text-rose-300">
                    {formatMinorCurrency(s.overdueMinor, s.currencyCode)}
                  </p>
                </div>
              </div>
            </Card>
          ))}
        </div>
      ) : null}

      {/* Invoices Table */}
      <Card>
        <h2 className="text-base font-bold text-white">Invoices ({invoices.length})</h2>
        {invoices.length === 0 ? (
          <EmptyState
            className="mt-4 py-8"
            icon={<Wallet className="h-5 w-5" />}
            title="No invoices found in your authorized scope"
            description="Residents see only their own unit invoices; Finance Managers see authorized building invoices."
          />
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-2 pr-3">Invoice #</th>
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 pr-3">Description</th>
                  <th className="py-2 pr-3">Amount</th>
                  <th className="py-2 pr-3">Due Date</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="py-2.5 pr-3 font-mono text-sky-300">{inv.invoiceNumber}</td>
                    <td className="py-2.5 pr-3 text-slate-300">{inv.category.replace('_', ' ')}</td>
                    <td className="py-2.5 pr-3 text-slate-300">{inv.description}</td>
                    <td className="py-2.5 pr-3 font-semibold text-white">
                      {formatMinorCurrency(inv.amountMinor, inv.currencyCode)}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-400">{inv.dueDate}</td>
                    <td className="py-2.5">
                      <Badge
                        tone={
                          inv.status === 'paid'
                            ? 'emerald'
                            : inv.status === 'overdue'
                              ? 'amber'
                              : 'neutral'
                        }
                      >
                        {PAYMENT_STATUS_LABELS[inv.status]}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Verified Payment History */}
      <Card>
        <h2 className="text-base font-bold text-white">Payment Records ({payments.length})</h2>
        {payments.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500">No payment records available in this scope.</p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-800/80 text-xs">
            {payments.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div>
                  <strong className="text-white">
                    {formatMinorCurrency(p.amountMinor, p.currencyCode)}
                  </strong>{' '}
                  <span className="text-slate-400">
                    · Method: {p.paymentMethod.replace('_', ' ')}
                    {p.providerReference ? ` · Ref: ${p.providerReference}` : ''}
                  </span>
                </div>
                <Badge tone={p.status === 'paid' && p.confirmedAt ? 'emerald' : 'amber'}>
                  {PAYMENT_STATUS_LABELS[p.status]}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Organization Owner SaaS Subscriptions (Strictly Isolated) */}
      {capabilities.canViewSubscriptions ? (
        <Card>
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-white">SmartBuild SaaS Subscriptions</h2>
              <p className="text-xs text-slate-400">
                Visible strictly to Organization Owners and Platform Super Admins.
              </p>
            </div>
            <CreditCard className="h-5 w-5 text-indigo-400" />
          </div>

          {subscriptions.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">No organization subscription records found.</p>
          ) : (
            <div className="mt-4 space-y-3">
              {subscriptions.map((sub) => (
                <div
                  key={sub.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-obsidian-950/70 p-4 text-xs"
                >
                  <div>
                    <strong className="text-sm text-white">{sub.planName ?? sub.planId}</strong>
                    <p className="mt-1 text-slate-400">
                      Status: {sub.status} · Current period ends{' '}
                      {new Date(sub.currentPeriodEnd).toLocaleDateString()}
                    </p>
                  </div>
                  {!sub.cancelAtPeriodEnd && sub.status === 'active' ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleRequestCancelSub(sub)}
                    >
                      Request Cancellation at Period End
                    </Button>
                  ) : (
                    <Badge tone="neutral">
                      {sub.cancelAtPeriodEnd ? 'Cancellation Scheduled' : sub.status}
                    </Badge>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      ) : null}
    </div>
  );
}

export function FinancePage() {
  return (
    <WorkspaceLayout
      title="Finance & Payment Visibility"
      subtitle="View authorized invoices, verified payments, and real multi-currency summaries without simulated payments."
    >
      {(ctx) => <FinanceContent ctx={ctx} />}
    </WorkspaceLayout>
  );
}
