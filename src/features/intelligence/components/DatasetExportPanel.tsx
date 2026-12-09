import { useState } from 'react';
import { Download, FileJson, ShieldCheck } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { createAdaptionJsonlBlob } from '@/services/adaption/datasetExporter';
import type { DatasetExportResult } from '@/services/adaption/types';

export interface DatasetExportPanelProps {
  buildingId: string;
  onGenerateExport: (verifiedOnly: boolean) => DatasetExportResult;
}

export function DatasetExportPanel({
  buildingId,
  onGenerateExport,
}: DatasetExportPanelProps) {
  const [verifiedOnly, setVerifiedOnly] = useState(true);
  const [exportResult, setExportResult] = useState<DatasetExportResult | null>(null);

  const handleGenerate = () => {
    const result = onGenerateExport(verifiedOnly);
    setExportResult(result);
  };

  const handleDownload = () => {
    if (!exportResult || exportResult.exportedCount === 0) return;
    const blob = createAdaptionJsonlBlob(exportResult.jsonl);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `smartbuild-adaption-${buildingId}-${Date.now()}.jsonl`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="text-base font-bold text-white">
            Adaption / AutoScientist JSONL Dataset Export
          </h3>
          <p className="mt-1 text-xs text-slate-400">
            Exports building-isolated complaints paired with verified resolution feedback in
            PII-scrubbed JSONL format for Adaption dataset curation, expansion, and AutoScientist
            training.
          </p>
        </div>
        <Badge tone="emerald">
          <ShieldCheck className="h-3.5 w-3.5" />
          PII Scrubbing Active
        </Badge>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-obsidian-950/70 p-4">
        <label className="flex items-center gap-2.5 text-xs text-slate-300">
          <input
            type="checkbox"
            checked={verifiedOnly}
            onChange={(e) => setVerifiedOnly(e.target.checked)}
            className="h-4 w-4 rounded border-slate-700 bg-obsidian-950 accent-sky-500"
          />
          <span>Export verified resolution feedback records only (recommended default)</span>
        </label>

        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={handleGenerate}
            leftIcon={<FileJson className="h-4 w-4" />}
          >
            Generate JSONL Preview
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={handleDownload}
            disabled={!exportResult || exportResult.exportedCount === 0}
            leftIcon={<Download className="h-4 w-4" />}
          >
            Download .jsonl
          </Button>
        </div>
      </div>

      {!exportResult ? (
        <div className="mt-6">
          <EmptyState
            icon={<FileJson className="h-6 w-6" />}
            title="No export generated yet."
            description="Submit verified resolution feedback for confirmed complaints, then click Generate JSONL Preview to inspect sanitized training records and PII redaction counts."
            className="py-8"
          />
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-800 bg-obsidian-950/60 p-3.5">
              <div className="text-[11px] text-slate-400">Exported Records</div>
              <div className="mt-1 font-display text-2xl font-bold text-white">
                {exportResult.exportedCount}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-obsidian-950/60 p-3.5">
              <div className="text-[11px] text-slate-400">Skipped Unverified</div>
              <div className="mt-1 font-display text-2xl font-bold text-slate-300">
                {exportResult.skippedUnverifiedCount}
              </div>
            </div>
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3.5">
              <div className="text-[11px] text-emerald-300">PII Redactions Applied</div>
              <div className="mt-1 font-display text-2xl font-bold text-emerald-400">
                {exportResult.piiRedactionsCount}
              </div>
            </div>
          </div>

          {exportResult.exportedCount === 0 ? (
            <EmptyState
              icon={<FileJson className="h-5 w-5" />}
              title="0 exportable records found for this building."
              description="Only complaints that have verified resolution feedback are included in the Adaption JSONL export."
              className="py-8"
            />
          ) : (
            <div>
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Sanitized JSONL Output Preview
              </div>
              <pre className="max-h-72 overflow-auto rounded-xl border border-slate-800 bg-obsidian-950 p-4 font-mono text-xs text-sky-200">
                {exportResult.jsonl}
              </pre>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
