import type {
  AdaptionDatasetRecord,
  DatasetExportResult,
  ExportableComplaintRecord,
} from './types.ts';

export interface PiiSanitizationResult {
  sanitizedText: string;
  redactionCount: number;
}

const PII_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
  // Email addresses
  {
    pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    replacement: '[REDACTED_EMAIL]',
  },
  // Phone numbers (international or local 10-digit formats)
  {
    pattern: /(?:\+?\d{1,3}[\s-]?)?(?:\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}|\b\d{10}\b)/g,
    replacement: '[REDACTED_PHONE]',
  },
  // Residential unit / flat / room / apartment identifiers (e.g. "Flat 402", "Room B-12", "Apt #305")
  {
    pattern: /\b(?:flat|room|unit|apt|apartment|door|bed)\s*(?:no\.?|number|#)?\s*[A-Za-z]?-?\d+[A-Za-z]?\b/gi,
    replacement: '[REDACTED_UNIT]',
  },
];

/**
 * Removes obvious personal and unit-identifying information from free text
 * before exporting datasets for Adaption / AutoScientist training.
 */
export function sanitizeTextForDataset(rawText: string): PiiSanitizationResult {
  let sanitizedText = rawText.trim();
  let redactionCount = 0;

  for (const { pattern, replacement } of PII_PATTERNS) {
    const matches = sanitizedText.match(pattern);
    if (matches && matches.length > 0) {
      redactionCount += matches.length;
      sanitizedText = sanitizedText.replace(pattern, replacement);
    }
  }

  return { sanitizedText, redactionCount };
}

export interface ExportDatasetOptions {
  /** When true (default), only records with `feedback.isVerified === true` are exported. */
  verifiedOnly?: boolean;
}

/**
 * Converts verified complaint and resolution feedback records into PII-free JSONL
 * suitable for Adaption dataset generation, quality improvement, expansion, and
 * AutoScientist training/evaluation.
 */
export function exportComplaintsToAdaptionJsonl(
  inputs: ExportableComplaintRecord[],
  options?: ExportDatasetOptions
): DatasetExportResult {
  const verifiedOnly = options?.verifiedOnly ?? true;
  const records: AdaptionDatasetRecord[] = [];
  let skippedUnverifiedCount = 0;
  let piiRedactionsCount = 0;

  for (const item of inputs) {
    if (verifiedOnly && !item.feedback.isVerified) {
      skippedUnverifiedCount += 1;
      continue;
    }

    const complaintClean = sanitizeTextForDataset(item.complaintText);
    const explanationClean = sanitizeTextForDataset(item.analysis.explanation);
    const recommendedActionClean = sanitizeTextForDataset(item.analysis.recommendedAction);
    const resolutionActionClean = sanitizeTextForDataset(item.feedback.verifiedResolutionAction);
    const resolutionNotesClean = item.feedback.resolutionNotes
      ? sanitizeTextForDataset(item.feedback.resolutionNotes)
      : null;

    piiRedactionsCount +=
      complaintClean.redactionCount +
      explanationClean.redactionCount +
      recommendedActionClean.redactionCount +
      resolutionActionClean.redactionCount +
      (resolutionNotesClean?.redactionCount ?? 0);

    records.push({
      schemaVersion: '1.0',
      buildingType: item.buildingType,
      language: item.language,
      input: {
        complaintText: complaintClean.sanitizedText,
      },
      output: {
        category: item.feedback.verifiedCategory,
        urgency: item.feedback.verifiedUrgency,
        explanation: explanationClean.sanitizedText,
        recommendedAction: recommendedActionClean.sanitizedText,
      },
      verifiedFeedback: {
        wasRecommendationHelpful: item.feedback.wasRecommendationHelpful,
        verifiedResolutionAction: resolutionActionClean.sanitizedText,
        resolutionNotes: resolutionNotesClean ? resolutionNotesClean.sanitizedText : null,
        verifiedAt: item.feedback.submittedAt,
      },
    });
  }

  const jsonl = records.map((record) => JSON.stringify(record)).join('\n');

  return {
    jsonl,
    records,
    exportedCount: records.length,
    skippedUnverifiedCount,
    piiRedactionsCount,
    exportedAt: new Date().toISOString(),
  };
}

/**
 * Helper to package exported JSONL into a downloadable Blob in browser contexts.
 */
export function createAdaptionJsonlBlob(jsonl: string): Blob {
  return new Blob([jsonl], { type: 'application/x-ndjson;charset=utf-8' });
}
