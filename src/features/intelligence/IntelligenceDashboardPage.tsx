import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Brain,
  LayoutDashboard,
  MessageSquarePlus,
  TrendingUp,
  ShieldCheck,
  ClipboardCheck,
  FileJson,
  Database,
  Loader2,
  ArrowRight,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { useAuth } from '@/features/auth/AuthContext';
import { listBuildings } from '@/services/bms/organizationService';
import {
  fetchBuildingIntelligenceInputs,
  type LiveBuildingIntelligenceSnapshot,
} from '@/services/bms/intelligenceService';
import { runAdaptiveBrain, type AdaptiveBrainReport } from '@/features/intelligence/engine/index';
import type { BuildingDetail } from '@/services/bms/types';
import { ContextControlBar } from '@/features/intelligence/components/ContextControlBar';
import { OverviewMetricsPanel } from '@/features/intelligence/components/OverviewMetricsPanel';
import { ComplaintIntakePanel } from '@/features/intelligence/components/ComplaintIntakePanel';
import { PredictiveInsightsPanel } from '@/features/intelligence/components/PredictiveInsightsPanel';
import { ApprovalQueuePanel } from '@/features/intelligence/components/ApprovalQueuePanel';
import { ResolutionFeedbackPanel } from '@/features/intelligence/components/ResolutionFeedbackPanel';
import { DatasetExportPanel } from '@/features/intelligence/components/DatasetExportPanel';
import {
  applyDecisionOutcome,
  applyDecisionReview,
  buildActiveContext,
  computeBuildingDashboardSnapshot,
  confirmAndCommitComplaint,
  createEmptyContextDraft,
  createInitialIntelligenceState,
  exportBuildingDatasetJsonl,
  previewComplaintAnalysis,
  submitFeedbackForComplaint,
} from '@/features/intelligence/state/intelligenceStore';
import { cn } from '@/lib/cn';

type DashboardTab =
  | 'overview'
  | 'intake'
  | 'predictive'
  | 'approvals'
  | 'feedback'
  | 'export';

const TABS: Array<{ id: DashboardTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'intake', label: 'Complaint Intake', icon: MessageSquarePlus },
  { id: 'predictive', label: 'Predictive Insights', icon: TrendingUp },
  { id: 'approvals', label: 'Human Approvals', icon: ShieldCheck },
  { id: 'feedback', label: 'Resolution Feedback', icon: ClipboardCheck },
  { id: 'export', label: 'Dataset Export', icon: FileJson },
];

export function IntelligenceDashboardPage() {
  const {
    isAuthenticated,
    organizations,
    authorizedRoles,
    activeOrganizationId,
    activeBuildingId,
    profile,
  } = useAuth();

  const [contextDraft, setContextDraft] = useState(createEmptyContextDraft);
  const [workspaceState, setWorkspaceState] = useState(createInitialIntelligenceState);
  const [activeTab, setActiveTab] = useState<DashboardTab>('overview');

  // Optional live Supabase sync state for authenticated D5 users
  const [orgBuildings, setOrgBuildings] = useState<BuildingDetail[]>([]);
  const [selectedLiveBldId, setSelectedLiveBldId] = useState<string>('');
  const [liveSyncing, setLiveSyncing] = useState(false);
  const [liveSyncError, setLiveSyncError] = useState<string | null>(null);
  const [liveSnapshot, setLiveSnapshot] = useState<LiveBuildingIntelligenceSnapshot | null>(null);
  const [liveBrainReport, setLiveBrainReport] = useState<AdaptiveBrainReport | null>(null);

  useEffect(() => {
    if (!isAuthenticated || !activeOrganizationId) {
      setOrgBuildings([]);
      return;
    }
    void listBuildings(activeOrganizationId, { page: 1, pageSize: 50 }).then((res) => {
      if (res.ok && res.data) {
        setOrgBuildings(res.data.items);
        if (activeBuildingId) {
          setSelectedLiveBldId(activeBuildingId);
        } else if (res.data.items.length === 1) {
          setSelectedLiveBldId(res.data.items[0].id);
        }
      }
    });
  }, [isAuthenticated, activeOrganizationId, activeBuildingId]);

  const handleSyncLiveBuilding = async () => {
    if (!activeOrganizationId || !selectedLiveBldId) return;
    const bld = orgBuildings.find((b) => b.id === selectedLiveBldId);
    const org = organizations.find((o) => o.organizationId === activeOrganizationId);
    const primaryRole = authorizedRoles[0];
    if (!bld || !primaryRole) {
      setLiveSyncError('Select an authorized building with a backend-verified role.');
      return;
    }

    setLiveSyncing(true);
    setLiveSyncError(null);

    const res = await fetchBuildingIntelligenceInputs(
      activeOrganizationId,
      bld.id,
      bld.buildingType
    );
    setLiveSyncing(false);

    if (!res.ok || !res.data) {
      setLiveSyncError(res.error ?? 'Failed to load live building intelligence records.');
      return;
    }

    const nextDraft = {
      organizationId: activeOrganizationId,
      organizationName: org?.organizationName ?? activeOrganizationId,
      buildingId: bld.id,
      buildingName: bld.name,
      buildingType: bld.buildingType,
      userRole: primaryRole,
      language: profile?.preferredLanguage ?? 'en',
    };
    setContextDraft(nextDraft);
    setLiveSnapshot(res.data);

    const ctx = buildActiveContext(nextDraft);
    if (ctx) {
      const report = runAdaptiveBrain({
        context: ctx,
        historicalComplaints: res.data.historicalComplaints,
        maintenanceHistory: res.data.maintenanceHistory,
        feedbackRecords: res.data.feedbackRecords,
        evaluationRuns: res.data.evaluationRuns,
      });
      setLiveBrainReport(report);
    }
  };

  const activeContext = useMemo(() => buildActiveContext(contextDraft), [contextDraft]);

  const snapshot = useMemo(() => {
    if (!activeContext) return null;
    return computeBuildingDashboardSnapshot(workspaceState, activeContext);
  }, [workspaceState, activeContext]);

  return (
    <main className="min-h-screen bg-obsidian-950 pb-24 pt-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Badge tone="sky" className="mb-3">
              <Brain className="h-3.5 w-3.5" />
              Adaptive Intelligence Workspace
            </Badge>
            <h1 className="font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Adaptive Building Intelligence Dashboard
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-slate-400">
              Powered by SmartBuild AI’s five isolated intelligence engines with human-in-the-loop
              governance and PII-safe Adaption JSONL dataset export.
            </p>
          </div>
          {isAuthenticated ? (
            <Link to="/workspace">
              <Button size="sm" variant="outline" rightIcon={<ArrowRight className="h-3.5 w-3.5" />}>
                Operations Workspace
              </Button>
            </Link>
          ) : null}
        </div>

        {/* Live Supabase Workspace Integration Bar (Authenticated Users Only) */}
        {isAuthenticated && activeOrganizationId ? (
          <Card className="mb-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Database className="h-4 w-4 text-emerald-400" />
                <div className="text-xs">
                  <strong className="text-white">Live Supabase Intelligence Sync</strong>
                  <p className="text-slate-400">
                    Load real RLS-scoped complaints, maintenance work orders, feedback, decisions,
                    and model evaluations from your authorized building.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedLiveBldId}
                  onChange={(e) => setSelectedLiveBldId(e.target.value)}
                  className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-1.5 text-xs text-white"
                >
                  <option value="">Select authorized building...</option>
                  {orgBuildings.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.buildingType.replace('_', ' ')})
                    </option>
                  ))}
                </select>
                <Button
                  size="sm"
                  disabled={liveSyncing || !selectedLiveBldId}
                  onClick={() => void handleSyncLiveBuilding()}
                  leftIcon={liveSyncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : undefined}
                >
                  {liveSyncing ? 'Syncing...' : 'Load Live Building Data'}
                </Button>
              </div>
            </div>

            {liveSyncError ? (
              <p className="mt-3 text-xs text-rose-300">{liveSyncError}</p>
            ) : null}

            {liveSnapshot && liveBrainReport ? (
              <div className="mt-4 grid gap-3 border-t border-slate-800/80 pt-4 text-xs sm:grid-cols-4">
                <div className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3">
                  <span className="text-slate-400">Live Complaints</span>
                  <p className="mt-1 text-lg font-bold text-white">
                    {liveBrainReport.isolatedHistoricalCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3">
                  <span className="text-slate-400">Maintenance Orders</span>
                  <p className="mt-1 text-lg font-bold text-white">
                    {liveBrainReport.isolatedMaintenanceCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3">
                  <span className="text-slate-400">Predictive Risk</span>
                  <p className="mt-1 text-lg font-bold text-sky-300">
                    {liveBrainReport.predictiveIntelligence.status === 'ready'
                      ? liveBrainReport.predictiveIntelligence.riskLevel.toUpperCase()
                      : 'INSUFFICIENT DATA'}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3">
                  <span className="text-slate-400">Persisted Decisions / Evals</span>
                  <p className="mt-1 text-lg font-bold text-white">
                    {liveSnapshot.savedDecisions.length} / {liveSnapshot.evaluationRuns.length}
                  </p>
                </div>
              </div>
            ) : null}
          </Card>
        ) : null}

        {/* Context & Connection Status Bar */}
        <ContextControlBar
          draft={contextDraft}
          onChange={setContextDraft}
          isContextReady={Boolean(activeContext)}
        />

        {/* Workspace Content */}
        {!activeContext || !snapshot ? (
          <div className="mt-8">
            <EmptyState
              icon={<Brain className="h-6 w-6 text-sky-400" />}
              title="No building context configured."
              description="SmartBuild AI never auto-selects a building type or role. Fill in Organization ID, Building ID, Building Name, Building Type, and Active User Role above to start."
            />
          </div>
        ) : (
          <div className="mt-8 space-y-6">
            {/* Section Navigation Tabs */}
            <div
              className="flex flex-wrap gap-2 border-b border-slate-800/80 pb-4"
              role="tablist"
              aria-label="Adaptive Intelligence Sections"
            >
              {TABS.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      'inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition-all',
                      isActive
                        ? 'border-sky-500/60 bg-sky-500/15 text-white shadow-cyan-glow'
                        : 'border-slate-800 bg-obsidian-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Active Tab Content */}
            {activeTab === 'overview' ? <OverviewMetricsPanel snapshot={snapshot} /> : null}

            {activeTab === 'intake' ? (
              <ComplaintIntakePanel
                context={activeContext}
                buildingComplaints={snapshot.buildingComplaints}
                onAnalyzeDraft={(input) =>
                  previewComplaintAnalysis(workspaceState, activeContext, input)
                }
                onConfirmComplaint={(confirmed) =>
                  setWorkspaceState((prev) =>
                    confirmAndCommitComplaint(prev, activeContext, confirmed)
                  )
                }
              />
            ) : null}

            {activeTab === 'predictive' ? (
              <PredictiveInsightsPanel result={snapshot.brainReport.predictiveIntelligence} />
            ) : null}

            {activeTab === 'approvals' ? (
              <ApprovalQueuePanel
                context={activeContext}
                decisions={snapshot.buildingDecisions}
                onReviewDecision={(decisionId, action, reviewNotes) =>
                  setWorkspaceState((prev) =>
                    applyDecisionReview(prev, activeContext, decisionId, action, reviewNotes)
                  )
                }
                onRecordOutcome={(decisionId, outcomeSummary, resolvedSuccessfully) =>
                  setWorkspaceState((prev) =>
                    applyDecisionOutcome(
                      prev,
                      activeContext,
                      decisionId,
                      outcomeSummary,
                      resolvedSuccessfully
                    )
                  )
                }
              />
            ) : null}

            {activeTab === 'feedback' ? (
              <ResolutionFeedbackPanel
                buildingComplaints={snapshot.buildingComplaints}
                buildingFeedback={snapshot.buildingFeedback}
                feedbackSummary={snapshot.brainReport.feedbackSummary}
                onSubmitFeedback={(input) =>
                  setWorkspaceState((prev) =>
                    submitFeedbackForComplaint(prev, activeContext, input)
                  )
                }
              />
            ) : null}

            {activeTab === 'export' ? (
              <DatasetExportPanel
                buildingId={activeContext.buildingId}
                onGenerateExport={(verifiedOnly) =>
                  exportBuildingDatasetJsonl(workspaceState, activeContext, verifiedOnly)
                }
              />
            ) : null}
          </div>
        )}
      </div>
    </main>
  );
}
