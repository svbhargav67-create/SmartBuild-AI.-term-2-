import { useEffect, useState } from 'react';
import { Wrench, Loader2, UserPlus, Check, X } from 'lucide-react';
import { WorkspaceLayout, type WorkspaceContextData } from '@/features/workspace/WorkspaceLayout';
import { useAuth } from '@/features/auth/AuthContext';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import {
  assignStaffToWorkOrder,
  createWorkOrder,
  listMaintenanceAssignments,
  listWorkOrders,
  respondToMaintenanceAssignment,
  updateWorkOrder,
} from '@/services/bms/maintenanceService';
import { listBuildingMemberships } from '@/services/bms/organizationService';
import {
  COMPLAINT_CATEGORY_LABELS,
  WORK_ORDER_STATUS_LABELS,
  type BuildingMembershipListItem,
  type ComplaintCategoryDb,
  type ComplaintPriorityDb,
  type MaintenanceAssignmentRecord,
  type WorkOrderRecord,
  type WorkOrderStatusDb,
} from '@/services/bms/types';

const CATEGORIES = Object.keys(COMPLAINT_CATEGORY_LABELS) as ComplaintCategoryDb[];

function MaintenanceContent({ ctx }: { ctx: WorkspaceContextData }) {
  const { user } = useAuth();
  const { organizationId, buildingId, capabilities } = ctx;

  const [workOrders, setWorkOrders] = useState<WorkOrderRecord[]>([]);
  const [assignments, setAssignments] = useState<MaintenanceAssignmentRecord[]>([]);
  const [staffMembers, setStaffMembers] = useState<BuildingMembershipListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  // Create work order form
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ComplaintCategoryDb>('plumbing');
  const [priority, setPriority] = useState<ComplaintPriorityDb>('medium');

  // Assign staff form
  const [assignWorkOrderId, setAssignWorkOrderId] = useState('');
  const [assignUserId, setAssignUserId] = useState('');
  const [assignNotes, setAssignNotes] = useState('');

  const loadAll = async () => {
    if (!organizationId) return;
    setLoading(true);
    const [woRes, asgRes] = await Promise.all([
      listWorkOrders(organizationId, buildingId),
      listMaintenanceAssignments(organizationId, buildingId),
    ]);
    if (woRes.ok && woRes.data) setWorkOrders(woRes.data.items);
    if (asgRes.ok && asgRes.data) setAssignments(asgRes.data);

    if (buildingId && capabilities.canManageMaintenance) {
      const bmRes = await listBuildingMemberships(organizationId, buildingId);
      if (bmRes.ok && bmRes.data) {
        setStaffMembers(bmRes.data.filter((m) => m.role === 'maintenance_staff' && m.isActive));
      }
    } else {
      setStaffMembers([]);
    }
    setLoading(false);
  };

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId, buildingId]);

  const handleCreateWorkOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!organizationId || !buildingId || !user?.id) return;
    setNotice(null);
    const res = await createWorkOrder({
      organizationId,
      buildingId,
      title,
      description,
      category,
      priority,
      createdByUserId: user.id,
    });
    if (!res.ok) {
      setNotice({ tone: 'err', text: res.error ?? 'Failed to create work order.' });
      return;
    }
    setTitle('');
    setDescription('');
    setNotice({ tone: 'ok', text: `Work order "${res.data?.title}" created.` });
    await loadAll();
  };

  const handleAssignStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!organizationId || !buildingId || !user?.id) return;
    setNotice(null);
    const res = await assignStaffToWorkOrder({
      organizationId,
      buildingId,
      workOrderId: assignWorkOrderId,
      assignedToUserId: assignUserId,
      assignedByUserId: user.id,
      notes: assignNotes,
    });
    if (!res.ok) {
      setNotice({ tone: 'err', text: res.error ?? 'Failed to assign maintenance staff.' });
      return;
    }
    setAssignNotes('');
    setNotice({ tone: 'ok', text: 'Maintenance technician assigned.' });
    await loadAll();
  };

  const handleUpdateWorkOrderStatus = async (wo: WorkOrderRecord, status: WorkOrderStatusDb) => {
    setNotice(null);
    const res = await updateWorkOrder(wo.organizationId, wo.buildingId, wo.id, { status });
    if (!res.ok) {
      setNotice({ tone: 'err', text: res.error ?? 'Failed to update work order.' });
      return;
    }
    setNotice({ tone: 'ok', text: `Work order updated to ${WORK_ORDER_STATUS_LABELS[status]}.` });
    await loadAll();
  };

  const handleRespondAssignment = async (
    asg: MaintenanceAssignmentRecord,
    status: 'accepted' | 'rejected' | 'completed'
  ) => {
    setNotice(null);
    const res = await respondToMaintenanceAssignment(
      asg.organizationId,
      asg.buildingId,
      asg.id,
      status
    );
    if (!res.ok) {
      setNotice({ tone: 'err', text: res.error ?? 'Failed to update assignment.' });
      return;
    }
    setNotice({ tone: 'ok', text: `Assignment marked ${status}.` });
    await loadAll();
  };

  return (
    <div className="space-y-6">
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

      {/* Manager Controls: Create Work Order & Assign Staff */}
      {capabilities.canManageMaintenance ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <h2 className="text-base font-bold text-white">Create Work Order</h2>
            <form onSubmit={handleCreateWorkOrder} className="mt-4 space-y-3">
              <input
                type="text"
                required
                placeholder="Work order title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-sm text-white"
              />
              <textarea
                required
                rows={2}
                placeholder="Scope of work and instructions..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-sm text-white"
              />
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ComplaintCategoryDb)}
                  className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {COMPLAINT_CATEGORY_LABELS[c]}
                    </option>
                  ))}
                </select>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as ComplaintPriorityDb)}
                  className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
                >
                  <option value="low">Low Priority</option>
                  <option value="medium">Medium Priority</option>
                  <option value="high">High Priority</option>
                  <option value="emergency">Emergency</option>
                </select>
              </div>
              <Button type="submit" size="sm" disabled={!buildingId}>
                Create Work Order
              </Button>
            </form>
          </Card>

          <Card>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">Assign Maintenance Staff</h2>
              <UserPlus className="h-5 w-5 text-sky-400" />
            </div>
            <form onSubmit={handleAssignStaff} className="mt-4 space-y-3">
              <select
                required
                value={assignWorkOrderId}
                onChange={(e) => setAssignWorkOrderId(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
              >
                <option value="">Select work order...</option>
                {workOrders.map((wo) => (
                  <option key={wo.id} value={wo.id}>
                    {wo.title} ({wo.status})
                  </option>
                ))}
              </select>
              <select
                required
                value={assignUserId}
                onChange={(e) => setAssignUserId(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
              >
                <option value="">Select building maintenance staff...</option>
                {staffMembers.map((m) => (
                  <option key={m.id} value={m.userId}>
                    Staff {m.userId.slice(0, 8)}…
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Assignment notes (optional)"
                value={assignNotes}
                onChange={(e) => setAssignNotes(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
              />
              <Button type="submit" size="sm" disabled={!buildingId}>
                Assign Technician
              </Button>
            </form>
          </Card>
        </div>
      ) : null}

      {/* Work Orders List */}
      <Card>
        <h2 className="text-base font-bold text-white">Work Orders ({workOrders.length})</h2>
        {loading ? (
          <div className="flex items-center justify-center py-10 text-xs text-slate-400">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-sky-400" />
            Loading work orders...
          </div>
        ) : workOrders.length === 0 ? (
          <EmptyState
            className="mt-4 py-8"
            icon={<Wrench className="h-5 w-5" />}
            title="No work orders found"
            description="Work orders in your authorized scope will appear here."
          />
        ) : (
          <div className="mt-4 space-y-3">
            {workOrders.map((wo) => (
              <div
                key={wo.id}
                className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-4 text-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="neutral">{COMPLAINT_CATEGORY_LABELS[wo.category]}</Badge>
                      <Badge tone={wo.priority === 'emergency' || wo.priority === 'high' ? 'amber' : 'sky'}>
                        {wo.priority}
                      </Badge>
                      <Badge tone={wo.status === 'completed' ? 'emerald' : 'sky'}>
                        {WORK_ORDER_STATUS_LABELS[wo.status]}
                      </Badge>
                    </div>
                    <h3 className="mt-2 text-sm font-semibold text-white">{wo.title}</h3>
                    <p className="mt-1 text-slate-400">{wo.description}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(['in_progress', 'completed'] as WorkOrderStatusDb[]).map((st) =>
                      st !== wo.status ? (
                        <button
                          key={st}
                          type="button"
                          onClick={() => void handleUpdateWorkOrderStatus(wo, st)}
                          className="rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] text-slate-200 hover:border-sky-500 hover:bg-sky-500/10"
                        >
                          Mark {WORK_ORDER_STATUS_LABELS[st]}
                        </button>
                      ) : null
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Assignments History & Technician Response */}
      <Card>
        <h2 className="text-base font-bold text-white">Staff Assignments ({assignments.length})</h2>
        {assignments.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500">No assignments recorded for this scope.</p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-800/80 text-xs">
            {assignments.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <span className="font-mono text-[11px] text-slate-300">
                    WO {a.workOrderId.slice(0, 8)}… · Assignee {a.assignedToUserId.slice(0, 8)}…
                  </span>
                  {a.notes ? <p className="mt-0.5 text-slate-400">{a.notes}</p> : null}
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={a.assignmentStatus === 'completed' ? 'emerald' : 'amber'}>
                    {a.assignmentStatus}
                  </Badge>
                  {a.assignedToUserId === user?.id && a.assignmentStatus === 'pending' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleRespondAssignment(a, 'accepted')}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 px-2 py-1 text-[11px] text-emerald-300 hover:bg-emerald-500/10"
                      >
                        <Check className="h-3 w-3" /> Accept
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRespondAssignment(a, 'rejected')}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/10"
                      >
                        <X className="h-3 w-3" /> Reject
                      </button>
                    </>
                  ) : null}
                  {a.assignedToUserId === user?.id && a.assignmentStatus === 'accepted' ? (
                    <button
                      type="button"
                      onClick={() => void handleRespondAssignment(a, 'completed')}
                      className="rounded-lg border border-sky-500/40 px-2 py-1 text-[11px] text-sky-300 hover:bg-sky-500/10"
                    >
                      Mark Completed
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

export function MaintenancePage() {
  return (
    <WorkspaceLayout
      title="Maintenance Management"
      subtitle="Create work orders, assign building maintenance staff, and track field progress under RLS."
    >
      {(ctx) => <MaintenanceContent ctx={ctx} />}
    </WorkspaceLayout>
  );
}
