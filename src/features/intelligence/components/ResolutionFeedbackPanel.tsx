import { useState } from 'react';
import { CheckCircle2, ClipboardCheck, LineChart } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import type { ComplaintCategory, ComplaintPriority } from '@/types/ai';
import type { ResolutionFeedback } from '@/types/intelligence';
import type { FeedbackEvaluationSummary } from '@/features/intelligence/engine';
import type {
  StoredComplaintItem,
  SubmitFeedbackInput,
} from '@/features/intelligence/state/intelligenceStore';

const CATEGORIES: ComplaintCategory[] = [
  'plumbing',
  'electrical',
  'lift_elevator',
  'cleaning',
  'water_supply',
  'internet_wifi',
  'security',
  'other',
];

const PRIORITIES: ComplaintPriority[] = ['low', 'medium', 'high', 'emergency'];

export interface ResolutionFeedbackPanelProps {
  buildingComplaints: StoredComplaintItem[];
  buildingFeedback: ResolutionFeedback[];
  feedbackSummary: FeedbackEvaluationSummary;
  onSubmitFeedback: (input: SubmitFeedbackInput) => void;
}

export function ResolutionFeedbackPanel({
  buildingComplaints,
  buildingFeedback,
  feedbackSummary,
  onSubmitFeedback,
}: ResolutionFeedbackPanelProps) {
  const [selectedComplaintId, setSelectedComplaintId] = useState('');
  const [verifiedCategory, setVerifiedCategory] = useState<ComplaintCategory>('plumbing');
  const [verifiedUrgency, setVerifiedUrgency] = useState<ComplaintPriority>('medium');
  const [helpful, setHelpful] = useState(true);
  const [resolutionAction, setResolutionAction] = useState('');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSelectComplaint = (complaintId: string) => {
    setSelectedComplaintId(complaintId);
    const found = buildingComplaints.find((c) => c.complaintId === complaintId);
    if (found) {
      setVerifiedCategory(found.analysis.category);
      setVerifiedUrgency(found.analysis.urgency);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (!selectedComplaintId) {
      setError('Select a confirmed complaint before submitting resolution feedback.');
      return;
    }

    try {
      onSubmitFeedback({
        complaintId: selectedComplaintId,
        verifiedCategory,
        verifiedUrgency,
        wasRecommendationHelpful: helpful,
        verifiedResolutionAction: resolutionAction,
        resolutionNotes: resolutionNotes.trim() || undefined,
        isVerified: true,
      });
      setResolutionAction('');
      setResolutionNotes('');
      setSuccessMsg('Verified resolution feedback recorded.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save resolution feedback.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Feedback Form */}
        <Card className="lg:col-span-6">
          <h3 className="text-base font-bold text-white">Capture Verified Resolution Feedback</h3>
          <p className="mt-1 text-xs text-slate-400">
            Compare predicted category/urgency against actual verified resolution outcomes.
          </p>

          {buildingComplaints.length === 0 ? (
            <div className="mt-5">
              <EmptyState
                icon={<ClipboardCheck className="h-5 w-5" />}
                title="No confirmed complaints available."
                description="Confirm at least one complaint in the Intake tab before submitting verified resolution feedback."
                className="py-8"
              />
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Complaint *
                </label>
                <select
                  value={selectedComplaintId}
                  onChange={(e) => handleSelectComplaint(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
                >
                  <option value="">Select complaint...</option>
                  {buildingComplaints.map((c) => (
                    <option key={c.complaintId} value={c.complaintId}>
                      {c.complaintId} — {c.complaintText.slice(0, 55)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Verified Category *
                  </label>
                  <select
                    value={verifiedCategory}
                    onChange={(e) => setVerifiedCategory(e.target.value as ComplaintCategory)}
                    className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat.replace('_', ' ')}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300">
                    Verified Urgency *
                  </label>
                  <select
                    value={verifiedUrgency}
                    onChange={(e) => setVerifiedUrgency(e.target.value as ComplaintPriority)}
                    className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3 py-2 text-sm text-white focus:border-sky-500 focus:outline-none"
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Verified Resolution Action *
                </label>
                <input
                  type="text"
                  value={resolutionAction}
                  onChange={(e) => setResolutionAction(e.target.value)}
                  placeholder="e.g. Replaced leaking elbow joint and tested water pressure"
                  className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Resolution Notes (optional)
                </label>
                <input
                  type="text"
                  value={resolutionNotes}
                  onChange={(e) => setResolutionNotes(e.target.value)}
                  placeholder="Any follow-up notes..."
                  className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-2.5 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={helpful}
                  onChange={(e) => setHelpful(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-700 bg-obsidian-950 accent-sky-500"
                />
                <span>The recommended action / staff routing was helpful</span>
              </label>

              {error ? (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  {error}
                </div>
              ) : null}

              {successMsg ? (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                  {successMsg}
                </div>
              ) : null}

              <Button type="submit" leftIcon={<CheckCircle2 className="h-4 w-4" />}>
                Save Verified Feedback
              </Button>
            </form>
          )}
        </Card>

        {/* Honest Model Evaluation & Feedback Metrics */}
        <Card className="lg:col-span-6">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold text-white">
              Feedback Comparison & Model Evaluation
            </h3>
            <Badge
              tone={
                feedbackSummary.learningStatus === 'verified_model_improvement'
                  ? 'emerald'
                  : 'amber'
              }
            >
              {feedbackSummary.learningStatus.replace(/_/g, ' ')}
            </Badge>
          </div>

          <p className="mt-3 rounded-xl border border-slate-800 bg-obsidian-950/70 p-3.5 text-xs leading-relaxed text-slate-300">
            {feedbackSummary.learningStatusNote}
          </p>

          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-800 bg-obsidian-950/60 p-3.5">
              <div className="text-[11px] text-slate-400">Category Match</div>
              <div className="mt-1 font-display text-xl font-bold text-white">
                {feedbackSummary.categoryMatchRate !== null
                  ? `${Math.round(feedbackSummary.categoryMatchRate * 100)}%`
                  : '—'}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-obsidian-950/60 p-3.5">
              <div className="text-[11px] text-slate-400">Urgency Match</div>
              <div className="mt-1 font-display text-xl font-bold text-white">
                {feedbackSummary.urgencyMatchRate !== null
                  ? `${Math.round(feedbackSummary.urgencyMatchRate * 100)}%`
                  : '—'}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-obsidian-950/60 p-3.5">
              <div className="text-[11px] text-slate-400">Helpful Rate</div>
              <div className="mt-1 font-display text-xl font-bold text-white">
                {feedbackSummary.recommendationHelpfulRate !== null
                  ? `${Math.round(feedbackSummary.recommendationHelpfulRate * 100)}%`
                  : '—'}
              </div>
            </div>
          </div>

          <div className="mt-6">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Adaption / AutoScientist Evaluation Runs ({feedbackSummary.evaluationRunCount})
            </h4>
            {feedbackSummary.evaluationRunCount === 0 ? (
              <div className="mt-3">
                <EmptyState
                  icon={<LineChart className="h-5 w-5" />}
                  title="No model evaluation runs recorded."
                  description="Accuracy, precision, recall, F1 score, and baseline deltas will appear here only after a real Adaption / AutoScientist model evaluation is recorded."
                  className="py-6"
                />
              </div>
            ) : null}
          </div>
        </Card>
      </div>

      {/* Feedback History */}
      {buildingFeedback.length > 0 ? (
        <Card>
          <h3 className="text-base font-bold text-white">
            Recorded Resolution Feedback ({buildingFeedback.length})
          </h3>
          <div className="mt-4 divide-y divide-slate-800/80">
            {buildingFeedback.map((fb) => (
              <div
                key={fb.feedbackId}
                className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono text-sky-400">{fb.complaintId}</span>
                    <Badge tone={fb.categoryMatched ? 'emerald' : 'amber'}>
                      Category: {fb.predictedCategory} → {fb.verifiedCategory}
                    </Badge>
                    <Badge tone={fb.urgencyMatched ? 'emerald' : 'amber'}>
                      Urgency: {fb.predictedUrgency} → {fb.verifiedUrgency}
                    </Badge>
                    <Badge tone={fb.wasRecommendationHelpful ? 'sky' : 'neutral'}>
                      {fb.wasRecommendationHelpful ? 'Helpful' : 'Not Helpful'}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-slate-300">{fb.verifiedResolutionAction}</p>
                </div>
                <span className="text-xs text-slate-500">
                  Verified by {fb.verifiedByRole}
                </span>
              </div>
            ))}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
