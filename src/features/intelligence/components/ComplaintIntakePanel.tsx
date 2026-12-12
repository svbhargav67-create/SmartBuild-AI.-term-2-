import { useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Sparkles,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Users,
  FileText,
  Loader2,
} from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { SUPPORTED_AI_LANGUAGES } from '@/types/ai';
import type { AdaptiveContext, ComplaintAnalysis, InputModality } from '@/types/intelligence';
import type { StoredComplaintItem } from '@/features/intelligence/state/intelligenceStore';
import {
  analyzeComplaintWithHostedAi,
  type ComplaintAiAnalysisResult,
} from '@/services/bms/complaintService';
import { detectComplaintLanguage } from '@/features/intelligence/engine/multilingual';

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export interface ComplaintIntakePanelProps {
  context: AdaptiveContext;
  buildingComplaints: StoredComplaintItem[];
  onAnalyzeDraft: (input: {
    complaintId: string;
    complaintText: string;
    inputModality: InputModality;
    area?: string;
  }) => ComplaintAnalysis;
  onConfirmComplaint: (confirmed: {
    complaintText: string;
    inputModality: InputModality;
    area?: string;
    analysis: ComplaintAnalysis;
  }) => void;
}

export function ComplaintIntakePanel({
  context,
  buildingComplaints,
  onAnalyzeDraft,
  onConfirmComplaint,
}: ComplaintIntakePanelProps) {
  const [complaintText, setComplaintText] = useState('');
  const [area, setArea] = useState('');
  const [modality, setModality] = useState<InputModality>('text');
  const [isListening, setIsListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [preview, setPreview] = useState<ComplaintAnalysis | null>(null);
  const [hostedMeta, setHostedMeta] = useState<ComplaintAiAnalysisResult | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

  const speechSupported = Boolean(getSpeechRecognitionCtor());
  const activeLanguage =
    SUPPORTED_AI_LANGUAGES.find((l) => l.code === context.language) ?? SUPPORTED_AI_LANGUAGES[0];

  const handleToggleVoice = () => {
    setVoiceError(null);
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceError('Browser Web Speech API is not supported on this device/browser.');
      return;
    }

    try {
      const recognition = new Ctor();
      recognition.lang = activeLanguage.speechLocale;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript ?? '';
        if (transcript) {
          setComplaintText((prev) => (prev ? `${prev} ${transcript}` : transcript));
          setModality('voice');
        }
      };
      recognition.onerror = (event) => {
        setVoiceError(`Voice capture error: ${event.error}`);
        setIsListening(false);
      };
      recognition.onend = () => {
        setIsListening(false);
      };
      recognitionRef.current = recognition;
      setIsListening(true);
      recognition.start();
    } catch {
      setVoiceError('Unable to initialize microphone speech recognition.');
      setIsListening(false);
    }
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setHostedMeta(null);

    try {
      const complaintId = `CMP-${Date.now().toString(36).toUpperCase()}`;
      const localAnalysis = onAnalyzeDraft({
        complaintId,
        complaintText,
        inputModality: modality,
        area: area.trim() || undefined,
      });

      setAnalyzing(true);
      const detectedLanguage = detectComplaintLanguage(
        complaintText,
        context.language
      ).detectedLanguage;
      const hosted = await analyzeComplaintWithHostedAi({
        title: complaintText.trim().slice(0, 80),
        description: complaintText.trim(),
        area: area.trim() || undefined,
        buildingType: context.buildingType,
        language: detectedLanguage,
        organizationId: context.organizationId,
        buildingId: context.buildingId,
        buildingName: context.buildingName,
      });
      setAnalyzing(false);
      setHostedMeta(hosted);

      if (hosted.inferenceSource === 'adaption_model') {
        setPreview({
          ...localAnalysis,
          category: hosted.category,
          urgency: hosted.urgency,
          summary: hosted.summary,
          explanation: hosted.explanation,
          recommendedAction: hosted.recommendedActions.join(' '),
          inferenceSource: 'adaption_model',
          modelIdentifier: hosted.modelIdentifier ?? undefined,
        });
      } else {
        setPreview(localAnalysis);
      }
    } catch (err) {
      setAnalyzing(false);
      setFormError(err instanceof Error ? err.message : 'Unable to analyze complaint.');
    }
  };

  const handleConfirm = () => {
    if (!preview) return;
    onConfirmComplaint({
      complaintText,
      inputModality: modality,
      area: area.trim() || undefined,
      analysis: preview,
    });
    setPreview(null);
    setHostedMeta(null);
    setComplaintText('');
    setArea('');
    setModality('text');
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Intake Form */}
        <Card className="lg:col-span-6">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-white">Intelligent Complaint Intake</h3>
              <p className="text-xs text-slate-400">
                Submit via text or multilingual voice ({activeLanguage.label} ·{' '}
                {activeLanguage.nativeLabel}). Complaints require confirmation before saving.
              </p>
            </div>
            <Badge tone="sky">{modality === 'voice' ? 'Voice Input' : 'Text Input'}</Badge>
          </div>

          <form onSubmit={(e) => void handleAnalyze(e)} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Complaint Description *
              </label>
              <textarea
                rows={4}
                value={complaintText}
                onChange={(e) => {
                  setComplaintText(e.target.value);
                  if (modality === 'voice' && e.target.value.length === 0) setModality('text');
                }}
                placeholder="Describe the issue (e.g., water leakage in bathroom pipe, lift stopped, electrical sparking)..."
                className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 p-3 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300">
                Building Zone / Area (optional — avoid personal contact info)
              </label>
              <input
                type="text"
                value={area}
                onChange={(e) => setArea(e.target.value)}
                placeholder="e.g. Floor 3 Corridor, Lift B, North Wing"
                className="mt-1.5 w-full rounded-xl border border-slate-700/80 bg-obsidian-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>

            {voiceError ? (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                {voiceError}
              </div>
            ) : null}

            {formError ? (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {formError}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                type="submit"
                disabled={analyzing}
                leftIcon={
                  analyzing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )
                }
              >
                {analyzing ? 'Analyzing with AI...' : 'Analyze Complaint'}
              </Button>
              <Button
                type="button"
                variant={isListening ? 'secondary' : 'outline'}
                onClick={handleToggleVoice}
                disabled={!speechSupported}
                leftIcon={
                  isListening ? (
                    <MicOff className="h-4 w-4 text-rose-400" />
                  ) : (
                    <Mic className="h-4 w-4 text-sky-400" />
                  )
                }
              >
                {!speechSupported
                  ? 'Voice Unsupported'
                  : isListening
                    ? 'Stop Listening'
                    : `Voice (${activeLanguage.code.toUpperCase()})`}
              </Button>
            </div>
          </form>
        </Card>

        {/* Explainable Analysis Preview & Confirmation Gate */}
        <Card className="lg:col-span-6">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-white">Analysis Preview & Confirmation</h3>
            {preview ? (
              <Badge tone={preview.inferenceSource === 'adaption_model' ? 'emerald' : 'amber'}>
                {preview.inferenceSource === 'adaption_model'
                  ? `Hosted AI (${preview.modelIdentifier ?? 'gemma-4-26b-a4b-it'})`
                  : 'Local Rule Engine (Fallback)'}
              </Badge>
            ) : null}
          </div>

          {!preview ? (
            <div className="mt-5">
              <EmptyState
                icon={<Sparkles className="h-5 w-5" />}
                title="No analysis preview yet."
                description="Enter a complaint and click Analyze Complaint to inspect classification, urgency, duplicate checks, staff recommendation, and evidence before confirming."
                className="py-10"
              />
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              <div className="flex flex-wrap gap-2">
                <Badge tone="sky">Category: {preview.category.replace('_', ' ')}</Badge>
                <Badge
                  tone={
                    preview.urgency === 'emergency' || preview.urgency === 'high'
                      ? 'amber'
                      : 'neutral'
                  }
                >
                  Urgency: {preview.urgency.toUpperCase()}
                </Badge>
                {hostedMeta ? (
                  <>
                    <Badge tone={hostedMeta.priority === 'CRITICAL' || hostedMeta.priority === 'HIGH' ? 'amber' : 'sky'}>
                      Priority: {hostedMeta.priority}
                    </Badge>
                    {hostedMeta.escalationRequired ? (
                      <>
                        <span className="sr-only"> · </span>
                        <Badge tone="amber">Escalation Required</Badge>
                      </>
                    ) : null}
                  </>
                ) : null}
                <Badge tone="emerald">
                  Confidence: {Math.round(preview.confidence * 100)}%
                </Badge>
              </div>

              {hostedMeta?.fallbackTriggered && hostedMeta.fallbackReason ? (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                  <strong>Local Fallback Active:</strong> {hostedMeta.fallbackReason}
                </div>
              ) : null}

              {preview.summary ? (
                <div className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3.5 text-xs leading-relaxed text-slate-200">
                  <div className="font-semibold text-white">Summary</div>
                  <p className="mt-1">{preview.summary}</p>
                </div>
              ) : null}

              <div className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3.5 text-xs leading-relaxed text-slate-300">
                <div className="font-semibold text-white">Explanation</div>
                <p className="mt-1">{preview.explanation}</p>
              </div>

              {preview.staffRecommendation ? (
                <div className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-obsidian-950/70 p-3.5 text-xs">
                  <Users className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
                  <div>
                    <div className="font-semibold text-white">
                      Recommended Staff: {preview.staffRecommendation.recommendedSpecialty}
                    </div>
                    <p className="mt-0.5 text-slate-400">
                      {preview.recommendedAction}
                    </p>
                  </div>
                </div>
              ) : null}

              {preview.duplicateCandidates.length > 0 ? (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="h-4 w-4 text-amber-400" />
                    Possible Duplicate Complaint(s) Detected
                  </div>
                  <ul className="mt-1.5 space-y-1">
                    {preview.duplicateCandidates.map((dup) => (
                      <li key={dup.existingComplaintId}>
                        <span className="font-mono">{dup.existingComplaintId}</span> (
                        {Math.round(dup.similarityScore * 100)}% match) — {dup.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Evidence ({preview.evidence.length})
                </div>
                <ul className="mt-1.5 space-y-1.5">
                  {preview.evidence.map((ev) => (
                    <li
                      key={ev.id}
                      className="rounded-lg border border-slate-800/80 bg-obsidian-950/50 px-3 py-2 text-xs text-slate-300"
                    >
                      {ev.summary}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="flex flex-wrap gap-3 border-t border-slate-800 pt-4">
                <Button
                  onClick={handleConfirm}
                  leftIcon={<CheckCircle2 className="h-4 w-4" />}
                >
                  Confirm & Save Complaint
                </Button>
                <Button
                  variant="outline"
                  onClick={() => setPreview(null)}
                  leftIcon={<XCircle className="h-4 w-4" />}
                >
                  Discard
                </Button>
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* Confirmed Building Complaints List */}
      <Card>
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-white">
              Confirmed Building Complaints ({buildingComplaints.length})
            </h3>
            <p className="text-xs text-slate-400">
              Strictly isolated to {context.organizationId} / {context.buildingId}.
            </p>
          </div>
        </div>

        {buildingComplaints.length === 0 ? (
          <div className="mt-5">
            <EmptyState
              icon={<FileText className="h-5 w-5" />}
              title="No complaints yet."
              description="Confirmed complaints for this building will appear here with unique IDs and explainable analysis."
              className="py-8"
            />
          </div>
        ) : (
          <div className="mt-4 divide-y divide-slate-800/80">
            {buildingComplaints.map((item) => (
              <div
                key={item.complaintId}
                className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-sky-400">
                      {item.complaintId}
                    </span>
                    <Badge tone="neutral">{item.analysis.category.replace('_', ' ')}</Badge>
                    <Badge
                      tone={
                        item.analysis.urgency === 'emergency' ||
                        item.analysis.urgency === 'high'
                          ? 'amber'
                          : 'sky'
                      }
                    >
                      {item.analysis.urgency}
                    </Badge>
                    {item.area ? (
                      <span className="text-xs text-slate-500">Area: {item.area}</span>
                    ) : null}
                  </div>
                  <p className="mt-1.5 text-sm text-slate-200">{item.complaintText}</p>
                </div>
                <div className="shrink-0 text-xs text-slate-500">
                  {new Date(item.createdAt).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
