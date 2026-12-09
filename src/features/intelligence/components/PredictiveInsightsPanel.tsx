import { AlertTriangle, ShieldCheck, TrendingUp, Database } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import type { PredictiveAnalysisResult } from '@/features/intelligence/engine';

export interface PredictiveInsightsPanelProps {
  result: PredictiveAnalysisResult;
}

export function PredictiveInsightsPanel({ result }: PredictiveInsightsPanelProps) {
  if (result.status === 'insufficient_data') {
    return (
      <Card>
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-white">Predictive Building Intelligence</h3>
            <p className="text-xs text-slate-400">
              Recurring complaint patterns, anomaly spikes, and preventive recommendations.
            </p>
          </div>
          <Badge tone="amber">Insufficient Historical Data</Badge>
        </div>

        <div className="mt-6">
          <EmptyState
            icon={<Database className="h-6 w-6" />}
            title={`Insufficient Historical Data (${result.currentRecordCount} / ${result.minimumRequiredRecords} records)`}
            description={result.reason}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                {result.missingDimensions.map((dim) => (
                  <Badge key={dim} tone="neutral">
                    Missing: {dim.replace(/_/g, ' ')}
                  </Badge>
                ))}
              </div>
            }
          />
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white">Predictive Building Intelligence</h3>
            <p className="text-xs text-slate-400">
              Analyzed {result.trendSummary.totalRecords} verified building-scoped complaint
              records from {new Date(result.trendSummary.windowStart).toLocaleDateString()} to{' '}
              {new Date(result.trendSummary.windowEnd).toLocaleDateString()}.
            </p>
          </div>
          <div className="flex gap-2">
            <Badge tone="emerald">Sample Size: {result.trendSummary.totalRecords}</Badge>
            <Badge tone="sky">Local Trend Engine</Badge>
          </div>
        </div>

        {result.insights.length === 0 ? (
          <div className="mt-6">
            <EmptyState
              icon={<ShieldCheck className="h-6 w-6 text-emerald-400" />}
              title="No recurring issues or abnormal spikes detected."
              description="Historical complaint counts are currently within normal thresholds for this building."
              className="py-8"
            />
          </div>
        ) : (
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {result.insights.map((insight) => (
              <div
                key={insight.insightId}
                className="rounded-2xl border border-slate-800 bg-obsidian-950/75 p-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <Badge
                    tone={insight.patternType === 'abnormal_spike' ? 'amber' : 'indigo'}
                  >
                    {insight.patternType === 'abnormal_spike' ? (
                      <AlertTriangle className="h-3.5 w-3.5" />
                    ) : (
                      <TrendingUp className="h-3.5 w-3.5" />
                    )}
                    {insight.patternType.replace('_', ' ')}
                  </Badge>
                  <span className="font-mono text-xs text-slate-400">
                    Confidence {Math.round(insight.confidence * 100)}%
                  </span>
                </div>

                <h4 className="mt-3 text-base font-bold text-white">{insight.title}</h4>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                  {insight.summary}
                </p>

                <div className="mt-4 rounded-xl border border-sky-500/20 bg-sky-500/5 p-3 text-xs text-sky-200">
                  <span className="font-semibold text-sky-300">Preventive Action: </span>
                  {insight.recommendedPreventiveAction}
                </div>

                <div className="mt-3 text-[11px] text-slate-500">
                  Evidence sample: {insight.historicalSampleSize} building records · Source:{' '}
                  {insight.inferenceSource}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
