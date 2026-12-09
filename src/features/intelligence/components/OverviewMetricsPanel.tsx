import { Activity, AlertTriangle, BarChart3, CheckCircle2, Clock } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import type { ComplaintPriority } from '@/types/ai';
import type { BuildingDashboardSnapshot } from '@/features/intelligence/state/intelligenceStore';

export interface OverviewMetricsPanelProps {
  snapshot: BuildingDashboardSnapshot;
}

const URGENCY_META: Array<{ key: ComplaintPriority; label: string; barClass: string }> = [
  { key: 'emergency', label: 'Emergency', barClass: 'bg-rose-500' },
  { key: 'high', label: 'High', barClass: 'bg-amber-400' },
  { key: 'medium', label: 'Medium', barClass: 'bg-sky-400' },
  { key: 'low', label: 'Low', barClass: 'bg-slate-500' },
];

export function OverviewMetricsPanel({ snapshot }: OverviewMetricsPanelProps) {
  const totalComplaints = snapshot.buildingComplaints.length;
  const pendingDecisions = snapshot.buildingDecisions.filter(
    (d) => d.decision.status === 'pending_approval'
  ).length;
  const verifiedFeedbackCount = snapshot.brainReport.feedbackSummary.verifiedFeedbackCount;
  const predictive = snapshot.brainReport.predictiveIntelligence;

  const categoryEntries = Object.entries(snapshot.categoryDistribution).sort(
    (a, b) => (b[1] ?? 0) - (a[1] ?? 0)
  );

  return (
    <div className="space-y-6">
      {/* KPI Summary Row (strictly derived from real building records) */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Recorded Complaints</span>
            <Activity className="h-4 w-4 text-sky-400" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-white">
            {totalComplaints}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Scoped strictly to {snapshot.brainReport.context.buildingName}
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Pending Human Approvals</span>
            <Clock className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-white">
            {pendingDecisions}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            AI never auto-executes consequential actions
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Verified Feedback</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-white">
            {verifiedFeedbackCount}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Eligible for PII-safe Adaption JSONL export
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Predictive Readiness</span>
            <AlertTriangle className="h-4 w-4 text-indigo-400" />
          </div>
          <div className="mt-3 flex items-center gap-2">
            <Badge tone={predictive.status === 'ready' ? 'emerald' : 'amber'}>
              {predictive.status === 'ready' ? 'Ready' : 'Insufficient Data'}
            </Badge>
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {predictive.status === 'ready'
              ? `${predictive.insights.length} insight(s) from ${predictive.trendSummary.totalRecords} records`
              : `${predictive.currentRecordCount} / ${predictive.minimumRequiredRecords} minimum records`}
          </div>
        </Card>
      </div>

      {/* Urgency & Category Distribution Charts */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-white">Urgency Distribution</h3>
              <p className="text-xs text-slate-400">
                Computed solely from confirmed complaints in this building.
              </p>
            </div>
            <Badge tone="neutral">Live Count: {totalComplaints}</Badge>
          </div>

          {totalComplaints === 0 ? (
            <div className="mt-5">
              <EmptyState
                icon={<BarChart3 className="h-5 w-5" />}
                title="No complaints yet."
                description="Submit and confirm complaints in the Intake tab to view urgency distribution."
                className="py-8"
              />
            </div>
          ) : (
            <div className="mt-6 space-y-4">
              {URGENCY_META.map((item) => {
                const count = snapshot.urgencyDistribution[item.key];
                const pct = totalComplaints > 0 ? Math.round((count / totalComplaints) * 100) : 0;
                return (
                  <div key={item.key}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-300">{item.label}</span>
                      <span className="font-mono text-slate-400">
                        {count} ({pct}%)
                      </span>
                    </div>
                    <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-obsidian-950">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${item.barClass}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-white">Complaint Category Trends</h3>
              <p className="text-xs text-slate-400">
                Recurring category distribution across recorded incidents.
              </p>
            </div>
            <Badge tone="sky">
              {snapshot.brainReport.adaptionStatus.configured
                ? 'Adaption Model'
                : 'Local Rule Engine'}
            </Badge>
          </div>

          {categoryEntries.length === 0 ? (
            <div className="mt-5">
              <EmptyState
                icon={<Activity className="h-5 w-5" />}
                title="No category trends available."
                description="Historical complaint categories appear here once real building complaints are logged."
                className="py-8"
              />
            </div>
          ) : (
            <div className="mt-6 space-y-4">
              {categoryEntries.map(([category, count = 0]) => {
                const pct = totalComplaints > 0 ? Math.round((count / totalComplaints) * 100) : 0;
                return (
                  <div key={category}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium capitalize text-slate-300">
                        {category.replace('_', ' ')}
                      </span>
                      <span className="font-mono text-slate-400">
                        {count} ({pct}%)
                      </span>
                    </div>
                    <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-obsidian-950">
                      <div
                        className="h-full rounded-full bg-sky-500 transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
