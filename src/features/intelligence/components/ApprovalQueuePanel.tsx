import { useState } from 'react';
import { CheckCircle2, XCircle, Clock, Lock, ShieldCheck, History } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import {
  DECISION_APPROVER_ROLES,
  type DecisionWithAudit,
  type HumanDecisionAction,
} from '@/features/intelligence/engine';
import type { AdaptiveContext } from '@/types/intelligence';

export interface ApprovalQueuePanelProps {
  context: AdaptiveContext;
  decisions: DecisionWithAudit[];
  onReviewDecision: (
    decisionId: string,
    action: HumanDecisionAction,
    reviewNotes?: string
  ) => void;
  onRecordOutcome: (
    decisionId: string,
    outcomeSummary: string,
    resolvedSuccessfully: boolean
  ) => void;
}

export function ApprovalQueuePanel({
  context,
  decisions,
  onReviewDecision,
  onRecordOutcome,
}: ApprovalQueuePanelProps) {
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [outcomeById, setOutcomeById] = useState<Record<string, string>>({});
  const [actionError, setActionError] = useState<string | null>(null);

  const isAuthorized = DECISION_APPROVER_ROLES.has(context.userRole);

  if (!isAuthorized) {
    return (
      <Card>
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-white">
              Human Approval Queue — Restricted Access
            </h3>
            <p className="mt-1 text-sm text-slate-400">
              Your active role (<span className="font-semibold text-slate-200">{context.userRole}</span>)
              is not authorized to view or approve consequential building-management decisions.
              Only <span className="text-sky-300">Building Manager</span> and{' '}
              <span className="text-sky-300">Organization Owner</span> roles may approve, reject,
              or defer recommendations.
            </p>
          </div>
        </div>
      </Card>
    );
  }

  const handleReview = (decisionId: string, action: HumanDecisionAction) => {
    setActionError(null);
    try {
      onReviewDecision(decisionId, action, notesById[decisionId]);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to review decision.');
    }
  };

  const handleOutcome = (decisionId: string, resolvedSuccessfully: boolean) => {
    setActionError(null);
    try {
      onRecordOutcome(decisionId, outcomeById[decisionId] ?? '', resolvedSuccessfully);
      setOutcomeById((prev) => ({ ...prev, [decisionId]: '' }));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to record outcome.');
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white">Human-in-the-Loop Approval Queue</h3>
            <p className="text-xs text-slate-400">
              Consequential actions require explicit human review. Every action is logged in an
              immutable decision audit trail.
            </p>
          </div>
          <Badge tone="emerald">
            <ShieldCheck className="h-3.5 w-3.5" />
            Authorized: {context.userRole}
          </Badge>
        </div>

        {actionError ? (
          <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
            {actionError}
          </div>
        ) : null}

        {decisions.length === 0 ? (
          <div className="mt-6">
            <EmptyState
              icon={<Clock className="h-6 w-6" />}
              title="No pending or historical decisions."
              description="High-urgency complaints and predictive maintenance insights generate human-gated recommendations here."
              className="py-10"
            />
          </div>
        ) : (
          <div className="mt-6 space-y-4">
            {decisions.map(({ decision, auditLog }) => (
              <div
                key={decision.decisionId}
                className="rounded-2xl border border-slate-800 bg-obsidian-950/75 p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-sky-400">
                      {decision.decisionId}
                    </span>
                    <Badge
                      tone={
                        decision.status === 'approved' || decision.status === 'executed'
                          ? 'emerald'
                          : decision.status === 'rejected'
                            ? 'neutral'
                            : 'amber'
                      }
                    >
                      {decision.status.replace('_', ' ')}
                    </Badge>
                    <Badge tone="sky">Urgency: {decision.urgency}</Badge>
                    <Badge tone="neutral">
                      Confidence: {Math.round(decision.confidence * 100)}%
                    </Badge>
                  </div>
                  <span className="text-xs text-slate-500">
                    {new Date(decision.createdAt).toLocaleString()}
                  </span>
                </div>

                <h4 className="mt-3 text-base font-bold text-white">{decision.title}</h4>
                <p className="mt-1 text-xs text-slate-300">
                  <strong>Recommended Action:</strong> {decision.recommendedAction}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  <strong>Rationale:</strong> {decision.rationale}
                </p>

                {/* Evidence */}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {decision.evidence.map((ev) => (
                    <span
                      key={ev.id}
                      className="rounded-lg border border-slate-800 bg-obsidian-900 px-2.5 py-1 text-[11px] text-slate-300"
                    >
                      {ev.summary}
                    </span>
                  ))}
                </div>

                {/* Review Actions when pending or deferred */}
                {decision.status === 'pending_approval' || decision.status === 'deferred' ? (
                  <div className="mt-4 space-y-3 border-t border-slate-800 pt-4">
                    <input
                      type="text"
                      value={notesById[decision.decisionId] ?? ''}
                      onChange={(e) =>
                        setNotesById((prev) => ({
                          ...prev,
                          [decision.decisionId]: e.target.value,
                        }))
                      }
                      placeholder="Optional reviewer notes..."
                      className="w-full rounded-xl border border-slate-700/80 bg-obsidian-900 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        onClick={() => handleReview(decision.decisionId, 'approve')}
                        leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleReview(decision.decisionId, 'defer')}
                        leftIcon={<Clock className="h-3.5 w-3.5" />}
                      >
                        Defer
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleReview(decision.decisionId, 'reject')}
                        leftIcon={<XCircle className="h-3.5 w-3.5 text-rose-400" />}
                      >
                        Reject
                      </Button>
                    </div>
                  </div>
                ) : null}

                {/* Outcome Recording when approved */}
                {decision.status === 'approved' ? (
                  <div className="mt-4 space-y-3 border-t border-slate-800 pt-4">
                    <div className="text-xs font-semibold text-emerald-300">
                      Approved by {decision.reviewedByRole} — Record Verified Execution Outcome:
                    </div>
                    <input
                      type="text"
                      value={outcomeById[decision.decisionId] ?? ''}
                      onChange={(e) =>
                        setOutcomeById((prev) => ({
                          ...prev,
                          [decision.decisionId]: e.target.value,
                        }))
                      }
                      placeholder="Describe actual resolution outcome..."
                      className="w-full rounded-xl border border-slate-700/80 bg-obsidian-900 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        onClick={() => handleOutcome(decision.decisionId, true)}
                      >
                        Mark Resolved Successfully
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleOutcome(decision.decisionId, false)}
                      >
                        Mark Unresolved / Escalated
                      </Button>
                    </div>
                  </div>
                ) : null}

                {/* Audit History */}
                <div className="mt-4 border-t border-slate-800/80 pt-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <History className="h-3.5 w-3.5" />
                    Decision Audit Trail ({auditLog.length})
                  </div>
                  <ul className="mt-2 space-y-1 text-[11px] text-slate-400">
                    {auditLog.map((entry) => (
                      <li key={entry.auditId}>
                        <span className="font-mono text-slate-500">
                          {new Date(entry.timestamp).toLocaleTimeString()}
                        </span>{' '}
                        · <span className="font-semibold text-slate-200">{entry.action}</span> by{' '}
                        {entry.actorRole}
                        {entry.notes ? ` — "${entry.notes}"` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
