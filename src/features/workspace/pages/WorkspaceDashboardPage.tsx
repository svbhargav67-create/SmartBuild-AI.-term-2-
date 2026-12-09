import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  MessageSquareWarning,
  Wrench,
  ShieldCheck,
  Wallet,
  Loader2,
  ArrowRight,
  CreditCard,
} from 'lucide-react';
import { WorkspaceLayout, type WorkspaceContextData } from '@/features/workspace/WorkspaceLayout';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { listComplaints } from '@/services/bms/complaintService';
import { listMaintenanceAssignments, listWorkOrders } from '@/services/bms/maintenanceService';
import { listVisitors } from '@/services/bms/visitorService';
import {
  computeCurrencyFinancialSummaries,
  listInvoices,
  listOrganizationSubscriptions,
  listPayments,
} from '@/services/bms/financeService';
import { listOrganizationMemberships } from '@/services/bms/organizationService';
import { formatMinorCurrency } from '@/services/bms/helpers';
import type {
  ComplaintRecord,
  CurrencyFinancialSummary,
  MaintenanceAssignmentRecord,
  SubscriptionRecord,
  VisitorRecord,
  WorkOrderRecord,
} from '@/services/bms/types';

function DashboardContent({ ctx }: { ctx: WorkspaceContextData }) {
  const { organizationId, buildingId, buildings, capabilities } = ctx;
  const [loading, setLoading] = useState(true);
  const [complaints, setComplaints] = useState<ComplaintRecord[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrderRecord[]>([]);
  const [assignments, setAssignments] = useState<MaintenanceAssignmentRecord[]>([]);
  const [visitors, setVisitors] = useState<VisitorRecord[]>([]);
  const [financialSummaries, setFinancialSummaries] = useState<CurrencyFinancialSummary[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [orgMemberCount, setOrgMemberCount] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!organizationId) return;
      setLoading(true);

      const tasks: Promise<void>[] = [];

      if (capabilities.canManageComplaints || capabilities.isResidentOrStudent || capabilities.isMaintenanceStaff) {
        tasks.push(
          listComplaints(organizationId, buildingId, undefined, { page: 1, pageSize: 20 }).then((r) => {
            if (active && r.ok && r.data) setComplaints(r.data.items);
          })
        );
      }

      if (capabilities.canManageMaintenance || capabilities.isMaintenanceStaff) {
        tasks.push(
          listWorkOrders(organizationId, buildingId, undefined, { page: 1, pageSize: 20 }).then((r) => {
            if (active && r.ok && r.data) setWorkOrders(r.data.items);
          }),
          listMaintenanceAssignments(organizationId, buildingId).then((r) => {
            if (active && r.ok && r.data) setAssignments(r.data);
          })
        );
      }

      if (capabilities.canManageVisitors || capabilities.isResidentOrStudent) {
        tasks.push(
          listVisitors(organizationId, buildingId, undefined, { page: 1, pageSize: 20 }).then((r) => {
            if (active && r.ok && r.data) setVisitors(r.data.items);
          })
        );
      }

      if (capabilities.canViewBuildingFinance || capabilities.isResidentOrStudent) {
        tasks.push(
          Promise.all([
            listInvoices(organizationId, buildingId, undefined, { page: 1, pageSize: 50 }),
            listPayments(organizationId, buildingId, { page: 1, pageSize: 50 }),
          ]).then(([invRes, payRes]) => {
            if (active) {
              const invs = invRes.ok && invRes.data ? invRes.data.items : [];
              const pays = payRes.ok && payRes.data ? payRes.data.items : [];
              setFinancialSummaries(computeCurrencyFinancialSummaries(invs, pays));
            }
          })
        );
      }

      if (capabilities.canViewSubscriptions) {
        tasks.push(
          listOrganizationSubscriptions(organizationId).then((r) => {
            if (active && r.ok && r.data) setSubscriptions(r.data);
          })
        );
      }

      if (capabilities.canManageOrganization) {
        tasks.push(
          listOrganizationMemberships(organizationId).then((r) => {
            if (active && r.ok && r.data) setOrgMemberCount(r.data.length);
          })
        );
      }

      await Promise.all(tasks);
      if (active) setLoading(false);
    }

    void load();
    return () => {
      active = false;
    };
  }, [organizationId, buildingId, capabilities]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-sm text-slate-400">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-sky-400" />
        Loading authorized dashboard data from Supabase...
      </div>
    );
  }

  const openComplaints = complaints.filter(
    (c) => c.status === 'pending' || c.status === 'assigned' || c.status === 'in_progress' || c.status === 'reopened'
  );
  const pendingWorkOrders = workOrders.filter(
    (w) => w.status === 'open' || w.status === 'assigned' || w.status === 'accepted' || w.status === 'in_progress'
  );
  const activeVisitors = visitors.filter((v) => v.status === 'checked_in' || v.status === 'pre_approved');

  return (
    <div className="space-y-6">
      {/* Live Metric Cards (Zero Fabricated Numbers) */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Authorized Buildings</span>
            <Building2 className="h-4 w-4 text-sky-400" />
          </div>
          <p className="mt-2 font-display text-3xl font-bold text-white">{buildings.length}</p>
          <p className="mt-1 text-xs text-slate-500">
            {orgMemberCount !== null ? `${orgMemberCount} org memberships` : 'Scoped by RLS'}
          </p>
        </Card>

        {capabilities.canManageComplaints || capabilities.isResidentOrStudent ? (
          <Card>
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Active Complaints</span>
              <MessageSquareWarning className="h-4 w-4 text-amber-400" />
            </div>
            <p className="mt-2 font-display text-3xl font-bold text-white">
              {openComplaints.length}
            </p>
            <p className="mt-1 text-xs text-slate-500">{complaints.length} total visible</p>
          </Card>
        ) : null}

        {capabilities.canManageMaintenance || capabilities.isMaintenanceStaff ? (
          <Card>
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Pending Work Orders</span>
              <Wrench className="h-4 w-4 text-orange-400" />
            </div>
            <p className="mt-2 font-display text-3xl font-bold text-white">
              {pendingWorkOrders.length}
            </p>
            <p className="mt-1 text-xs text-slate-500">{assignments.length} assignments visible</p>
          </Card>
        ) : null}

        {capabilities.canManageVisitors || capabilities.isResidentOrStudent ? (
          <Card>
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Active / Expected Visitors</span>
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
            </div>
            <p className="mt-2 font-display text-3xl font-bold text-white">
              {activeVisitors.length}
            </p>
            <p className="mt-1 text-xs text-slate-500">{visitors.length} total records</p>
          </Card>
        ) : null}
      </div>

      {/* Role-Focused Panels */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Finance Summary (Finance Manager / Org Owner / Resident own bills) */}
        {capabilities.canViewBuildingFinance || capabilities.isResidentOrStudent ? (
          <Card>
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-white">
                  {capabilities.canViewBuildingFinance
                    ? 'Building & Organization Financial Summary'
                    : 'Personal Billing Summary'}
                </h2>
                <p className="text-xs text-slate-400">
                  Real totals aggregated from authorized invoices and verified payments.
                </p>
              </div>
              <Wallet className="h-5 w-5 text-emerald-400" />
            </div>

            {financialSummaries.length === 0 ? (
              <EmptyState
                className="mt-4 py-6"
                icon={<Wallet className="h-5 w-5" />}
                title="No financial records found"
                description="Invoices and verified payment records will appear here once issued."
              />
            ) : (
              <div className="mt-4 space-y-3">
                {financialSummaries.map((s) => (
                  <div
                    key={s.currencyCode}
                    className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <Badge tone="emerald">{s.currencyCode}</Badge>
                      <span className="text-slate-400">
                        {s.invoiceCount} invoices · {s.paymentCount} payments
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <div>
                        <span className="text-slate-400">Outstanding: </span>
                        <strong className="text-amber-300">
                          {formatMinorCurrency(s.outstandingMinor, s.currencyCode)}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-400">Verified Paid: </span>
                        <strong className="text-emerald-300">
                          {formatMinorCurrency(s.verifiedPaidMinor, s.currencyCode)}
                        </strong>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-4">
              <Link to="/workspace/finance">
                <Button size="sm" variant="outline" rightIcon={<ArrowRight className="h-3.5 w-3.5" />}>
                  Open Finance Module
                </Button>
              </Link>
            </div>
          </Card>
        ) : null}

        {/* Organization Owner SaaS Subscription Status (Strictly Separated) */}
        {capabilities.canViewSubscriptions ? (
          <Card>
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-white">SmartBuild SaaS Subscription</h2>
                <p className="text-xs text-slate-400">
                  Isolated from resident-to-building finance (Org Owner / Platform Admin only).
                </p>
              </div>
              <CreditCard className="h-5 w-5 text-indigo-400" />
            </div>

            {subscriptions.length === 0 ? (
              <EmptyState
                className="mt-4 py-6"
                icon={<CreditCard className="h-5 w-5" />}
                title="No active subscription record"
                description="Organization subscription records from public.subscriptions will appear here."
              />
            ) : (
              <div className="mt-4 space-y-2">
                {subscriptions.map((sub) => (
                  <div
                    key={sub.id}
                    className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <strong className="text-white">{sub.planName ?? sub.planId}</strong>
                      <Badge tone={sub.status === 'active' ? 'emerald' : 'amber'}>
                        {sub.status}
                      </Badge>
                    </div>
                    <p className="mt-1 text-slate-400">
                      Period ends: {new Date(sub.currentPeriodEnd).toLocaleDateString()}
                      {sub.cancelAtPeriodEnd ? ' · Cancellation scheduled' : ''}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Card>
        ) : null}

        {/* Recent Complaints */}
        {capabilities.canManageComplaints || capabilities.isResidentOrStudent ? (
          <Card>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">Recent Complaints</h2>
              <Link to="/workspace/complaints" className="text-xs text-sky-400 hover:underline">
                View all
              </Link>
            </div>
            {complaints.length === 0 ? (
              <EmptyState
                className="mt-4 py-6"
                icon={<MessageSquareWarning className="h-5 w-5" />}
                title="No complaints recorded"
                description="Submitted complaints in your authorized scope will appear here."
              />
            ) : (
              <ul className="mt-4 divide-y divide-slate-800/80 text-xs">
                {complaints.slice(0, 5).map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-white">{c.title}</p>
                      <p className="text-slate-400">
                        {c.complaintCode} · {c.category}
                      </p>
                    </div>
                    <Badge tone={c.status === 'resolved' || c.status === 'closed' ? 'emerald' : 'amber'}>
                      {c.status}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ) : null}

        {/* Recent Work Orders / Assignments */}
        {capabilities.canManageMaintenance || capabilities.isMaintenanceStaff ? (
          <Card>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">Maintenance Activity</h2>
              <Link to="/workspace/maintenance" className="text-xs text-sky-400 hover:underline">
                View all
              </Link>
            </div>
            {workOrders.length === 0 ? (
              <EmptyState
                className="mt-4 py-6"
                icon={<Wrench className="h-5 w-5" />}
                title="No maintenance work orders"
                description="Authorized work orders and staff assignments will appear here."
              />
            ) : (
              <ul className="mt-4 divide-y divide-slate-800/80 text-xs">
                {workOrders.slice(0, 5).map((w) => (
                  <li key={w.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-white">{w.title}</p>
                      <p className="text-slate-400">
                        {w.category} · Priority: {w.priority}
                      </p>
                    </div>
                    <Badge tone={w.status === 'completed' ? 'emerald' : 'sky'}>{w.status}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ) : null}
      </div>
    </div>
  );
}

export function WorkspaceDashboardPage() {
  return (
    <WorkspaceLayout
      title="Role-Based Operations Dashboard"
      subtitle="Live multi-tenant building metrics scoped strictly by PostgreSQL Row Level Security."
    >
      {(ctx) => <DashboardContent ctx={ctx} />}
    </WorkspaceLayout>
  );
}
