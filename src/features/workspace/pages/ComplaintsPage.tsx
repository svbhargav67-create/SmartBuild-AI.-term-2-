import { useEffect, useState } from 'react';
import {
  MessageSquareWarning,
  Sparkles,
  Loader2,
  CheckCircle2,
  Upload,
} from 'lucide-react';
import { WorkspaceLayout, type WorkspaceContextData } from '@/features/workspace/WorkspaceLayout';
import { useAuth } from '@/features/auth/AuthContext';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import {
  analyzeComplaintWithHostedAi,
  createComplaint,
  listComplaints,
  listResolutionFeedback,
  submitResolutionFeedback,
  updateComplaint,
  uploadComplaintEvidence,
  verifyResolutionFeedbackRpc,
  type ComplaintAiAnalysisResult,
} from '@/services/bms/complaintService';
import { detectComplaintLanguage } from '@/features/intelligence/engine/multilingual';
import {
  COMPLAINT_CATEGORY_LABELS,
  COMPLAINT_STATUS_LABELS,
  type ComplaintCategoryDb,
  type ComplaintPriorityDb,
  type ComplaintRecord,
  type ComplaintStatusDb,
  type ResolutionFeedbackRecord,
} from '@/services/bms/types';

const CATEGORIES = Object.keys(COMPLAINT_CATEGORY_LABELS) as ComplaintCategoryDb[];
const STATUSES = Object.keys(COMPLAINT_STATUS_LABELS) as ComplaintStatusDb[];

function ComplaintsContent({ ctx }: { ctx: WorkspaceContextData }) {
  const { user, profile } = useAuth();
  const { organizationId, buildingId, activeBuilding, capabilities } = ctx;

  const [complaints, setComplaints] = useState<ComplaintRecord[]>([]);
  const [feedbackList, setFeedbackList] = useState<ResolutionFeedbackRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState<ComplaintStatusDb | 'all'>('all');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  // New complaint form
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [area, setArea] = useState('');
  const [category, setCategory] = useState<ComplaintCategoryDb>('plumbing');
  const [urgency, setUrgency] = useState<ComplaintPriorityDb>('medium');
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
  const [aiAnalysis, setAiAnalysis] = useState<ComplaintAiAnalysisResult | null>(null);
  const [analyzingAi, setAnalyzingAi] = useState(false);
  const [complaintAiMap, setComplaintAiMap] = useState<Record<string, ComplaintAiAnalysisResult>>({});
  const [analyzingCardId, setAnalyzingCardId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Resolution feedback form
  const [feedbackComplaintId, setFeedbackComplaintId] = useState('');
  const [feedbackAction, setFeedbackAction] = useState('');
  const [feedbackNotes, setFeedbackNotes] = useState('');
  const [feedbackHelpful, setFeedbackHelpful] = useState(true);

  const loadData = async () => {
    if (!organizationId) return;
    setLoading(true);
    const res = await listComplaints(organizationId, buildingId, { status: statusFilter });
    if (res.ok && res.data) {
      setComplaints(res.data.items);
    } else {
      setNotice({ tone: 'err', text: res.error ?? 'Failed to load complaints.' });
    }
    if (buildingId) {
      const fbRes = await listResolutionFeedback(organizationId, buildingId);
      if (fbRes.ok && fbRes.data) setFeedbackList(fbRes.data);
    } else {
      setFeedbackList([]);
    }
    setLoading(false);
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId, buildingId, statusFilter]);

  const handleRunAiAnalysis = async () => {
    if (title.trim().length < 3 && description.trim().length < 3) return;
    setAnalyzingAi(true);
    const detectedLang = detectComplaintLanguage(
      `${title} ${description}`,
      profile?.preferredLanguage ?? 'en'
    ).detectedLanguage;
    const result = await analyzeComplaintWithHostedAi({
      title,
      description,
      area,
      buildingType: activeBuilding?.buildingType ?? 'apartment',
      language: detectedLang,
      organizationId: organizationId ?? undefined,
      buildingId: buildingId ?? undefined,
      buildingName: activeBuilding?.name,
    });
    setAnalyzingAi(false);
    setAiAnalysis(result);
    setCategory(result.category);
    setUrgency(result.urgency);
  };

  const handleAnalyzeExistingComplaint = async (c: ComplaintRecord) => {
    setAnalyzingCardId(c.id);
    const detectedLang = detectComplaintLanguage(
      `${c.title} ${c.description}`,
      c.language
    ).detectedLanguage;
    const result = await analyzeComplaintWithHostedAi({
      title: c.title,
      description: c.description,
      area: c.area ?? undefined,
      buildingType: activeBuilding?.buildingType ?? 'apartment',
      language: detectedLang,
      organizationId: c.organizationId,
      buildingId: c.buildingId,
      buildingName: activeBuilding?.name,
    });
    setAnalyzingCardId(null);
    setComplaintAiMap((prev) => ({ ...prev, [c.id]: result }));
  };

  const handleSubmitComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!organizationId || !buildingId || !user?.id) {
      setNotice({ tone: 'err', text: 'Select a specific building before submitting a complaint.' });
      return;
    }
    setSubmitting(true);
    setNotice(null);

    const detectedLang = detectComplaintLanguage(
      `${title} ${description}`,
      profile?.preferredLanguage ?? 'en'
    ).detectedLanguage;

    const activeAi =
      aiAnalysis ??
      (await analyzeComplaintWithHostedAi({
        title,
        description,
        area,
        buildingType: activeBuilding?.buildingType ?? 'apartment',
        language: detectedLang,
        organizationId,
        buildingId,
        buildingName: activeBuilding?.name,
      }));

    const res = await createComplaint({
      organizationId,
      buildingId,
      submittedByUserId: user.id,
      language: detectedLang,
      title,
      description,
      area,
      category: aiAnalysis ? category : activeAi.category,
      urgency: aiAnalysis ? urgency : activeAi.urgency,
    });

    if (!res.ok || !res.data) {
      setSubmitting(false);
      setNotice({ tone: 'err', text: res.error ?? 'Failed to submit complaint.' });
      return;
    }

    setComplaintAiMap((prev) => ({ ...prev, [res.data!.id]: activeAi }));

    let uploadNote = '';
    if (evidenceFile) {
      const up = await uploadComplaintEvidence({
        organizationId,
        buildingId,
        complaintId: res.data.id,
        uploadedByUserId: user.id,
        attachmentKind: 'intake_photo',
        file: evidenceFile,
      });
      uploadNote = up.ok
        ? ' Evidence uploaded.'
        : ` Complaint saved, but evidence upload was skipped: ${up.error}`;
    }

    setSubmitting(false);
    setTitle('');
    setDescription('');
    setArea('');
    setEvidenceFile(null);
    setAiAnalysis(null);
    setNotice({
      tone: 'ok',
      text: `Complaint ${res.data.complaintCode} submitted (${activeAi.inferenceLabel}).${uploadNote}`,
    });
    await loadData();
  };

  const handleStatusChange = async (c: ComplaintRecord, nextStatus: ComplaintStatusDb) => {
    setNotice(null);
    const res = await updateComplaint(c.organizationId, c.buildingId, c.id, { status: nextStatus });
    if (!res.ok) {
      setNotice({ tone: 'err', text: res.error ?? 'Failed to update complaint status.' });
      return;
    }
    setNotice({ tone: 'ok', text: `Complaint ${c.complaintCode} marked ${nextStatus}.` });
    await loadData();
  };

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!organizationId || !buildingId || !user?.id || !feedbackComplaintId) return;
    const target = complaints.find((c) => c.id === feedbackComplaintId);
    if (!target) return;

    const actorRole = capabilities.isOrgOwner
      ? 'organization_owner'
      : capabilities.isBuildingManager
        ? 'building_manager'
        : capabilities.isMaintenanceStaff
          ? 'maintenance_staff'
          : capabilities.roles.includes('student')
            ? 'student'
            : 'resident';

    const res = await submitResolutionFeedback({
      organizationId,
      buildingId,
      complaintId: target.id,
      buildingType: activeBuilding?.buildingType ?? 'apartment',
      predictedCategory: target.category,
      verifiedCategory: target.category,
      predictedUrgency: target.urgency,
      verifiedUrgency: target.urgency,
      wasRecommendationHelpful: feedbackHelpful,
      verifiedResolutionAction: feedbackAction,
      resolutionNotes: feedbackNotes,
      verifiedByUserId: user.id,
      verifiedByRole: actorRole,
    });

    if (!res.ok) {
      setNotice({ tone: 'err', text: res.error ?? 'Failed to submit resolution feedback.' });
      return;
    }
    setFeedbackComplaintId('');
    setFeedbackAction('');
    setFeedbackNotes('');
    setNotice({
      tone: 'ok',
      text:
        actorRole === 'resident' || actorRole === 'student'
          ? 'Feedback submitted (pending staff verification per RLS policy).'
          : 'Verified resolution feedback recorded.',
    });
    await loadData();
  };

  const handleVerifyFeedback = async (fb: ResolutionFeedbackRecord) => {
    const res = await verifyResolutionFeedbackRpc(fb.organizationId, fb.buildingId, fb.id);
    if (!res.ok) {
      setNotice({ tone: 'err', text: res.error ?? 'Failed to verify feedback.' });
      return;
    }
    setNotice({ tone: 'ok', text: 'Resolution feedback verified via backend RPC.' });
    await loadData();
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

      {/* Submit Complaint */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-white">Submit Building Complaint</h2>
            <p className="text-xs text-slate-400">
              Powered by Adaption hosted Gemma AI via secure backend proxy, with automatic local
              deterministic fallback when offline.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={analyzingAi}
            onClick={() => void handleRunAiAnalysis()}
            leftIcon={
              analyzingAi ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-sky-400" />
              )
            }
          >
            {analyzingAi ? 'Analyzing with AI...' : 'Analyze with SmartBuild AI'}
          </Button>
        </div>

        <form onSubmit={handleSubmitComplaint} className="mt-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs text-slate-300">Issue Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Water leakage near 3rd floor corridor"
                className="mt-1 w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300">Location / Area (Optional)</label>
              <input
                type="text"
                value={area}
                onChange={(e) => setArea(e.target.value)}
                placeholder="e.g. Block B, Floor 3"
                className="mt-1 w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-sm text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300">Detailed Description</label>
            <textarea
              required
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the issue clearly..."
              className="mt-1 w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-sm text-white"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs text-slate-300">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ComplaintCategoryDb)}
                className="mt-1 w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-sm text-white"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {COMPLAINT_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-300">Urgency</label>
              <select
                value={urgency}
                onChange={(e) => setUrgency(e.target.value as ComplaintPriorityDb)}
                className="mt-1 w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-sm text-white"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="emergency">Emergency</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-300">Evidence Photo (Optional, ≤10MB)</label>
              <label className="mt-1 flex cursor-pointer items-center gap-2 rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-slate-300 hover:border-sky-500">
                <Upload className="h-3.5 w-3.5 text-sky-400" />
                <span className="truncate">{evidenceFile ? evidenceFile.name : 'Choose image...'}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => setEvidenceFile(e.target.files?.[0] ?? null)}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {aiAnalysis ? (
            <div
              className={`rounded-xl border p-4 text-xs ${
                aiAnalysis.inferenceSource === 'adaption_model'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-100'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-100'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-white">{aiAnalysis.inferenceLabel}</strong>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="sky">Category: {COMPLAINT_CATEGORY_LABELS[aiAnalysis.category]}</Badge>
                  <span className="sr-only"> · </span>
                  <Badge tone={aiAnalysis.priority === 'CRITICAL' || aiAnalysis.priority === 'HIGH' ? 'amber' : 'emerald'}>
                    Priority: {aiAnalysis.priority} ({aiAnalysis.urgency})
                  </Badge>
                  <span className="sr-only"> · </span>
                  <Badge tone={aiAnalysis.escalationRequired ? 'amber' : 'neutral'}>
                    {aiAnalysis.escalationRequired ? 'Escalation Required' : 'Standard Handling'}
                  </Badge>
                </div>
              </div>
              <p className="mt-2 font-medium text-white">Summary: {aiAnalysis.summary}</p>
              <p className="mt-1 text-slate-300">{aiAnalysis.explanation}</p>
              {aiAnalysis.escalationRequired && aiAnalysis.escalationReason ? (
                <p className="mt-1 text-amber-200">
                  <strong>Escalation:</strong> {aiAnalysis.escalationReason}
                </p>
              ) : null}
              <div className="mt-2">
                <strong className="text-slate-200">Recommended Corrective Actions:</strong>
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-300">
                  {aiAnalysis.recommendedActions.map((act, i) => (
                    <li key={i}>{act}</li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}

          <Button type="submit" size="sm" disabled={submitting || !buildingId}>
            {submitting ? 'Submitting...' : 'Submit Complaint'}
          </Button>
        </form>
      </Card>

      {/* Complaints List */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-white">Authorized Complaints ({complaints.length})</h2>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as ComplaintStatusDb | 'all')}
            className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-1.5 text-xs text-white"
          >
            <option value="all">All Statuses</option>
            {STATUSES.map((st) => (
              <option key={st} value={st}>
                {COMPLAINT_STATUS_LABELS[st]}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-10 text-xs text-slate-400">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-sky-400" />
            Loading complaints...
          </div>
        ) : complaints.length === 0 ? (
          <EmptyState
            className="mt-4 py-8"
            icon={<MessageSquareWarning className="h-5 w-5" />}
            title="No complaints match this scope"
            description="Submit a complaint above or change the status/building filter."
          />
        ) : (
          <div className="mt-4 space-y-3">
            {complaints.map((c) => (
              <div
                key={c.id}
                className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-4 text-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] text-sky-400">{c.complaintCode}</span>
                      <Badge tone="neutral">{COMPLAINT_CATEGORY_LABELS[c.category]}</Badge>
                      <Badge tone={c.urgency === 'emergency' || c.urgency === 'high' ? 'amber' : 'sky'}>
                        {c.urgency}
                      </Badge>
                      <Badge tone={c.status === 'resolved' || c.status === 'closed' ? 'emerald' : 'amber'}>
                        {COMPLAINT_STATUS_LABELS[c.status]}
                      </Badge>
                    </div>
                    <h3 className="mt-2 text-sm font-semibold text-white">{c.title}</h3>
                    <p className="mt-1 text-slate-400">{c.description}</p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {c.area ? `Area: ${c.area} · ` : ''}
                      Logged {new Date(c.createdAt).toLocaleString()}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={analyzingCardId === c.id}
                      onClick={() => void handleAnalyzeExistingComplaint(c)}
                      className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 px-2 py-1 text-[11px] text-sky-300 hover:bg-sky-500/10 disabled:opacity-50"
                    >
                      {analyzingCardId === c.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Sparkles className="h-3 w-3" />
                      )}
                      AI Analyze
                    </button>
                    {capabilities.canManageComplaints
                      ? (['assigned', 'in_progress', 'resolved', 'closed'] as ComplaintStatusDb[]).map(
                          (st) =>
                            st !== c.status ? (
                              <button
                                key={st}
                                type="button"
                                onClick={() => void handleStatusChange(c, st)}
                                className="rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-200 hover:border-sky-500 hover:bg-sky-500/10"
                              >
                                Mark {COMPLAINT_STATUS_LABELS[st]}
                              </button>
                            ) : null
                        )
                      : null}
                  </div>
                </div>

                {complaintAiMap[c.id] ? (
                  <div className="mt-3 rounded-lg border border-slate-700/80 bg-obsidian-900/90 p-3 text-[11px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge
                        tone={
                          complaintAiMap[c.id].inferenceSource === 'adaption_model'
                            ? 'emerald'
                            : 'amber'
                        }
                      >
                        {complaintAiMap[c.id].inferenceLabel}
                      </Badge>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="sky">Priority: {complaintAiMap[c.id].priority}</Badge>
                        {complaintAiMap[c.id].escalationRequired ? (
                          <>
                            <span className="sr-only"> · </span>
                            <Badge tone="amber">Escalation Required</Badge>
                          </>
                        ) : null}
                      </div>
                    </div>
                    <p className="mt-1.5 text-slate-200">
                      <strong>Summary:</strong> {complaintAiMap[c.id].summary}
                    </p>
                    {complaintAiMap[c.id].explanation ? (
                      <p className="mt-1 text-slate-300">{complaintAiMap[c.id].explanation}</p>
                    ) : null}
                    {complaintAiMap[c.id].escalationRequired &&
                    complaintAiMap[c.id].escalationReason ? (
                      <p className="mt-1 text-amber-200">
                        <strong>Escalation:</strong> {complaintAiMap[c.id].escalationReason}
                      </p>
                    ) : null}
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-400">
                      {complaintAiMap[c.id].recommendedActions.map((act, idx) => (
                        <li key={idx}>{act}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Resolution Feedback */}
      {buildingId ? (
        <Card>
          <h2 className="text-base font-bold text-white">Resolution Feedback & Verification</h2>
          <form onSubmit={handleSubmitFeedback} className="mt-4 grid gap-3 sm:grid-cols-3">
            <select
              required
              value={feedbackComplaintId}
              onChange={(e) => setFeedbackComplaintId(e.target.value)}
              className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
            >
              <option value="">Select complaint...</option>
              {complaints.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.complaintCode} — {c.title}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              placeholder="Resolution action taken"
              value={feedbackAction}
              onChange={(e) => setFeedbackAction(e.target.value)}
              className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
            />
            <input
              type="text"
              placeholder="Notes (optional)"
              value={feedbackNotes}
              onChange={(e) => setFeedbackNotes(e.target.value)}
              className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
            />
            <div className="flex items-center gap-3 sm:col-span-3">
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={feedbackHelpful}
                  onChange={(e) => setFeedbackHelpful(e.target.checked)}
                />
                Resolution recommendation was helpful
              </label>
              <Button type="submit" size="sm">
                Submit Feedback
              </Button>
            </div>
          </form>

          {feedbackList.length > 0 ? (
            <ul className="mt-4 divide-y divide-slate-800/80 text-xs">
              {feedbackList.map((fb) => (
                <li key={fb.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div>
                    <strong className="text-white">{fb.verifiedResolutionAction}</strong>
                    <p className="text-slate-400">
                      Role: {fb.verifiedByRole} · {new Date(fb.submittedAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={fb.isVerified ? 'emerald' : 'amber'}>
                      {fb.isVerified ? 'Verified' : 'Pending Verification'}
                    </Badge>
                    {!fb.isVerified &&
                    (capabilities.canManageComplaints || capabilities.isMaintenanceStaff) ? (
                      <button
                        type="button"
                        onClick={() => void handleVerifyFeedback(fb)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 px-2 py-1 text-[11px] text-emerald-300 hover:bg-emerald-500/10"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        Verify
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}

export function ComplaintsPage() {
  return (
    <WorkspaceLayout
      title="Complaint Management"
      subtitle="Submit issues, run honest local triage, track status updates, and record verified resolution feedback."
    >
      {(ctx) => <ComplaintsContent ctx={ctx} />}
    </WorkspaceLayout>
  );
}
