import { useEffect, useState } from 'react';
import { ShieldCheck, Loader2, LogIn, LogOut, Ban } from 'lucide-react';
import { WorkspaceLayout, type WorkspaceContextData } from '@/features/workspace/WorkspaceLayout';
import { useAuth } from '@/features/auth/AuthContext';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { createVisitor, listVisitors, updateVisitorStatus } from '@/services/bms/visitorService';
import { listResidents } from '@/services/bms/organizationService';
import {
  VISITOR_STATUS_LABELS,
  type ResidentRecord,
  type VisitorRecord,
  type VisitorStatusDb,
} from '@/services/bms/types';

function VisitorsContent({ ctx }: { ctx: WorkspaceContextData }) {
  const { user } = useAuth();
  const { organizationId, buildingId, capabilities } = ctx;

  const [visitors, setVisitors] = useState<VisitorRecord[]>([]);
  const [myResidentRecord, setMyResidentRecord] = useState<ResidentRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const [visitorName, setVisitorName] = useState('');
  const [visitorPhone, setVisitorPhone] = useState('');
  const [purpose, setPurpose] = useState('');
  const [initialStatus, setInitialStatus] = useState<VisitorStatusDb>('checked_in');

  const loadAll = async () => {
    if (!organizationId) return;
    setLoading(true);
    const vRes = await listVisitors(organizationId, buildingId);
    if (vRes.ok && vRes.data) setVisitors(vRes.data.items);

    if (buildingId && capabilities.isResidentOrStudent && user?.id) {
      const rRes = await listResidents(organizationId, buildingId, { page: 1, pageSize: 20 });
      if (rRes.ok && rRes.data) {
        const own = rRes.data.items.find((r) => r.userId === user.id && r.isActive) ?? null;
        setMyResidentRecord(own);
      }
    } else {
      setMyResidentRecord(null);
    }
    setLoading(false);
  };

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId, buildingId]);

  const handleRegisterVisitor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!organizationId || !buildingId || !user?.id) return;
    setNotice(null);

    const isResidentOnly = !capabilities.canManageVisitors && capabilities.isResidentOrStudent;
    const res = await createVisitor({
      organizationId,
      buildingId,
      unitId: isResidentOnly ? myResidentRecord?.unitId ?? null : null,
      hostResidentId: isResidentOnly ? myResidentRecord?.id ?? null : null,
      visitorName,
      visitorPhone,
      purpose,
      status: isResidentOnly ? 'pre_approved' : initialStatus,
      loggedByUserId: user.id,
      isResidentSelfRegistration: isResidentOnly,
    });

    if (!res.ok || !res.data) {
      setNotice({ tone: 'err', text: res.error ?? 'Failed to register visitor.' });
      return;
    }

    setVisitorName('');
    setVisitorPhone('');
    setPurpose('');
    setNotice({
      tone: 'ok',
      text: `Visitor "${res.data.visitorName}" registered (Pass: ${res.data.passCode}).`,
    });
    await loadAll();
  };

  const handleStatusUpdate = async (v: VisitorRecord, nextStatus: VisitorStatusDb) => {
    setNotice(null);
    const res = await updateVisitorStatus(v.organizationId, v.buildingId, v.id, nextStatus);
    if (!res.ok) {
      setNotice({ tone: 'err', text: res.error ?? 'Failed to update visitor status.' });
      return;
    }
    setNotice({
      tone: 'ok',
      text: `Visitor ${v.visitorName} marked ${VISITOR_STATUS_LABELS[nextStatus]}.`,
    });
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

      {/* Register / Pre-Approve Visitor */}
      <Card>
        <h2 className="text-base font-bold text-white">
          {capabilities.canManageVisitors ? 'Gate Visitor Registration' : 'Pre-Approve Expected Visitor'}
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          {capabilities.canManageVisitors
            ? 'Security Guards and Building Managers can log entries, check-ins, and check-outs.'
            : 'Residents and Students can pre-approve visitors for their own unit (enforced by PostgreSQL RLS).'}
        </p>

        <form onSubmit={handleRegisterVisitor} className="mt-4 grid gap-3 sm:grid-cols-4">
          <input
            type="text"
            required
            placeholder="Visitor full name"
            value={visitorName}
            onChange={(e) => setVisitorName(e.target.value)}
            className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
          />
          <input
            type="text"
            placeholder="Phone (optional)"
            value={visitorPhone}
            onChange={(e) => setVisitorPhone(e.target.value)}
            className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
          />
          <input
            type="text"
            required
            placeholder="Purpose of visit"
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
            className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
          />
          {capabilities.canManageVisitors ? (
            <select
              value={initialStatus}
              onChange={(e) => setInitialStatus(e.target.value as VisitorStatusDb)}
              className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
            >
              <option value="checked_in">Check In Immediately</option>
              <option value="pre_approved">Pre-Approved (Expected)</option>
            </select>
          ) : (
            <div className="flex items-center text-xs text-slate-400">Status: Pre-Approved</div>
          )}
          <div className="sm:col-span-4">
            <Button type="submit" size="sm" disabled={!buildingId}>
              {capabilities.canManageVisitors ? 'Log Visitor' : 'Create Pre-Approved Pass'}
            </Button>
          </div>
        </form>
      </Card>

      {/* Visitor Log */}
      <Card>
        <h2 className="text-base font-bold text-white">Visitor History & Gate Log ({visitors.length})</h2>
        {loading ? (
          <div className="flex items-center justify-center py-10 text-xs text-slate-400">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-sky-400" />
            Loading visitor records...
          </div>
        ) : visitors.length === 0 ? (
          <EmptyState
            className="mt-4 py-8"
            icon={<ShieldCheck className="h-5 w-5" />}
            title="No visitor records found"
            description="Pre-approved passes and gate entry/exit records will appear here."
          />
        ) : (
          <div className="mt-4 space-y-3">
            {visitors.map((v) => (
              <div
                key={v.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-obsidian-950/70 p-4 text-xs"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <strong className="text-sm text-white">{v.visitorName}</strong>
                    <span className="font-mono text-[11px] text-sky-400">{v.passCode}</span>
                    <Badge
                      tone={
                        v.status === 'checked_in'
                          ? 'emerald'
                          : v.status === 'pre_approved'
                            ? 'sky'
                            : v.status === 'denied'
                              ? 'amber'
                              : 'neutral'
                      }
                    >
                      {VISITOR_STATUS_LABELS[v.status]}
                    </Badge>
                  </div>
                  <p className="mt-1 text-slate-400">
                    Purpose: {v.purpose} {v.visitorPhone ? `· Phone: ${v.visitorPhone}` : ''}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Logged {new Date(v.createdAt).toLocaleString()}
                  </p>
                </div>

                {capabilities.canManageVisitors ? (
                  <div className="flex flex-wrap gap-1.5">
                    {v.status === 'pre_approved' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleStatusUpdate(v, 'checked_in')}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 px-2.5 py-1 text-[11px] text-emerald-300 hover:bg-emerald-500/10"
                        >
                          <LogIn className="h-3 w-3" /> Check In
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleStatusUpdate(v, 'denied')}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 px-2.5 py-1 text-[11px] text-rose-300 hover:bg-rose-500/10"
                        >
                          <Ban className="h-3 w-3" /> Deny
                        </button>
                      </>
                    ) : null}
                    {v.status === 'checked_in' ? (
                      <button
                        type="button"
                        onClick={() => void handleStatusUpdate(v, 'checked_out')}
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 px-2.5 py-1 text-[11px] text-sky-300 hover:bg-sky-500/10"
                      >
                        <LogOut className="h-3 w-3" /> Check Out
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

export function VisitorsPage() {
  return (
    <WorkspaceLayout
      title="Visitor & Gate Security"
      subtitle="Manage pre-approved resident passes and security guard check-in/check-out records."
    >
      {(ctx) => <VisitorsContent ctx={ctx} />}
    </WorkspaceLayout>
  );
}
