import type { BuildingType } from '../../../types/organization.ts';
import type { ComplaintCategory, ComplaintPriority } from '../../../types/ai.ts';
import type {
  AdaptiveContext,
  ComplaintAnalysis,
  DuplicateCandidate,
  EvidenceItem,
  InputModality,
  StaffRecommendation,
} from '../../../types/intelligence.ts';
import type { AdaptionClient } from '../../../services/adaption/adaptionClient.ts';
import {
  EngineValidationError,
  assertValidAdaptiveContext,
  createDeterministicId,
  filterByBuildingIsolation,
} from './validation.ts';
import {
  MULTILINGUAL_CATEGORY_KEYWORDS,
  detectComplaintLanguage,
  summarizeComplaintDeterministically,
} from './multilingual.ts';

/**
 * Minimal historical complaint record used for duplicate detection and trend analysis.
 * Intentionally excludes private resident PII (name, email, phone).
 */
export interface HistoricalComplaintRecord {
  complaintId: string;
  organizationId: string;
  buildingId: string;
  buildingType: BuildingType;
  category: ComplaintCategory;
  urgency: ComplaintPriority;
  summaryText: string;
  area?: string;
  createdAt: string; // ISO-8601 timestamp
}

export interface ComplaintAnalysisInput {
  complaintId: string;
  complaintText: string;
  inputModality: InputModality;
  area?: string;
  context: AdaptiveContext;
  existingBuildingComplaints?: readonly HistoricalComplaintRecord[];
  nowIso?: string;
}

interface ClassificationRule {
  category: ComplaintCategory;
  label: string;
  keywords: string[];
  specialty: string;
  baseUrgency: ComplaintPriority;
  recommendedAction: string;
}

const CLASSIFICATION_RULES: ClassificationRule[] = [
  {
    category: 'lift_elevator',
    label: 'Elevators',
    keywords: ['lift', 'elevator', 'stuck in lift', 'trapped', 'elevator door', 'lift stopped'],
    specialty: 'Lift & Elevator Technician',
    baseUrgency: 'high',
    recommendedAction: 'Inspect elevator shaft and safety interlock; post out-of-service signage if fault is confirmed.',
  },
  {
    category: 'electrical',
    label: 'Electrical',
    keywords: [
      'spark',
      'sparking',
      'short circuit',
      'burning smell',
      'electric shock',
      'power cut',
      'power outage',
      'no electricity',
      'switchboard',
      'fuse',
      'breaker',
      'voltage',
      'wiring',
      'light not working',
      'fan not working',
    ],
    specialty: 'Licensed Electrician',
    baseUrgency: 'medium',
    recommendedAction: 'Isolate affected circuit breaker and dispatch electrician for wiring and load inspection.',
  },
  {
    category: 'plumbing',
    label: 'Plumbing & Water Leakage',
    keywords: [
      'water leak',
      'water leakage',
      'leaking',
      'leakage',
      'pipe burst',
      'burst pipe',
      'dripping',
      'seepage',
      'drain blocked',
      'clogged',
      'flush',
      'tap broken',
      'sink',
      'bathroom pipe',
      'plumbing',
    ],
    specialty: 'Plumber',
    baseUrgency: 'medium',
    recommendedAction: 'Inspect plumbing line and shut-off valve; repair joint or seal to stop water damage.',
  },
  {
    category: 'water_supply',
    label: 'Water Supply',
    keywords: [
      'no water',
      'water supply',
      'overhead tank',
      'tank empty',
      'low water pressure',
      'dirty water',
      'water motor',
      'borewell',
      'water shortage',
    ],
    specialty: 'Water Supply & Pump Technician',
    baseUrgency: 'high',
    recommendedAction: 'Check overhead tank levels, pump starter, and main supply valve for the affected wing.',
  },
  {
    category: 'security',
    label: 'Security',
    keywords: [
      'intruder',
      'unauthorized',
      'gate broken',
      'cctv',
      'camera not working',
      'lock broken',
      'suspicious',
      'trespassing',
      'security',
      'guard',
      'intercom',
    ],
    specialty: 'Security Supervisor',
    baseUrgency: 'high',
    recommendedAction: 'Alert gate security desk, verify perimeter access logs, and inspect affected lock or camera.',
  },
  {
    category: 'cleaning',
    label: 'Cleaning & Housekeeping',
    keywords: [
      'garbage',
      'trash',
      'dirty',
      'cleaning',
      'housekeeping',
      'foul smell',
      'corridor dirty',
      'sweeping',
      'pest',
      'cockroach',
      'sanitation',
    ],
    specialty: 'Housekeeping Team',
    baseUrgency: 'low',
    recommendedAction: 'Schedule housekeeping sanitation crew for the reported area and log completion check.',
  },
  {
    category: 'internet_wifi',
    label: 'Internet & Wi-Fi',
    keywords: ['wifi', 'wi-fi', 'internet', 'router', 'broadband', 'network down', 'no signal'],
    specialty: 'Network & IT Support',
    baseUrgency: 'medium',
    recommendedAction: 'Check floor access point and router uptime; restart or escalate to ISP if line fault persists.',
  },
];

const EMERGENCY_KEYWORDS = [
  'trapped',
  'stuck in lift',
  'fire',
  'smoke',
  'burning smell',
  'electric shock',
  'sparking',
  'short circuit',
  'pipe burst',
  'flooding',
  'flooded',
  'gas leak',
  'intruder',
  'emergency',
  'sos',
  'collapsed',
];

const HIGH_URGENCY_KEYWORDS = [
  'water leakage',
  'water leak',
  'leaking heavily',
  'no water',
  'power outage',
  'power cut',
  'no electricity',
  'elevator stopped',
  'lift not working',
  'gate broken',
  'sewage',
  'urgent',
  'immediately',
];

const PRIORITY_RANK: Record<ComplaintPriority, number> = {
  low: 0,
  medium: 1,
  high: 2,
  emergency: 3,
};

function elevatePriority(
  current: ComplaintPriority,
  minimum: ComplaintPriority
): ComplaintPriority {
  return PRIORITY_RANK[minimum] > PRIORITY_RANK[current] ? minimum : current;
}

function tokenize(text: string): Set<string> {
  const stopWords = new Set([
    'the', 'is', 'in', 'at', 'of', 'a', 'an', 'my', 'our', 'to', 'and', 'for', 'on', 'with', 'there', 'from', 'not',
  ]);
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 2 && !stopWords.has(token));
  return new Set(tokens);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function getBuildingTypeActionNote(
  buildingType: BuildingType,
  category: ComplaintCategory
): { note: string; escalateToHigh?: boolean } {
  if (
    (buildingType === 'hostel' || buildingType === 'student_residence') &&
    (category === 'water_supply' || category === 'internet_wifi' || category === 'electrical')
  ) {
    return {
      note: `Shared high-occupancy ${buildingType.replace('_', ' ')} impact: verify whether the full floor or wing is affected.`,
      escalateToHigh: true,
    };
  }
  if (buildingType === 'pg' && (category === 'plumbing' || category === 'water_supply')) {
    return {
      note: 'PG shared utility impact: coordinate immediately with property caretaker to prevent disruption to adjacent rooms.',
      escalateToHigh: true,
    };
  }
  if (
    (buildingType === 'apartment' || buildingType === 'gated_community') &&
    (category === 'lift_elevator' || category === 'security')
  ) {
    return {
      note: `Multi-unit ${buildingType.replace('_', ' ')} priority: notify building security desk and publish resident advisory if outage exceeds 30 minutes.`,
      escalateToHigh: true,
    };
  }
  return {
    note: `Tailored for ${buildingType.replace('_', ' ')} operations.`,
  };
}

/**
 * Detects possible duplicate complaints strictly within the same organization and building.
 */
export function detectDuplicateComplaints(
  complaintText: string,
  category: ComplaintCategory,
  area: string | undefined,
  context: AdaptiveContext,
  existingComplaints: readonly HistoricalComplaintRecord[],
  nowIso: string
): DuplicateCandidate[] {
  const isolated = filterByBuildingIsolation(existingComplaints, context);
  const inputTokens = tokenize(complaintText);
  const normalizedArea = area?.trim().toLowerCase();
  const nowMs = Date.parse(nowIso);
  const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

  const candidates: DuplicateCandidate[] = [];

  for (const record of isolated) {
    const recordMs = Date.parse(record.createdAt);
    if (!Number.isNaN(recordMs) && nowMs - recordMs > SEVEN_DAYS_MS) {
      continue;
    }

    const tokenScore = jaccardSimilarity(inputTokens, tokenize(record.summaryText));
    const sameCategory = record.category === category;
    const sameArea =
      Boolean(normalizedArea) &&
      Boolean(record.area) &&
      record.area!.trim().toLowerCase() === normalizedArea;

    const combinedScore = Math.min(
      1,
      Number(
        (
          tokenScore * 0.65 +
          (sameCategory ? 0.2 : 0) +
          (sameArea ? 0.15 : 0)
        ).toFixed(2)
      )
    );

    if (sameCategory && combinedScore >= 0.45) {
      candidates.push({
        existingComplaintId: record.complaintId,
        similarityScore: combinedScore,
        matchedCategory: record.category,
        matchedArea: record.area,
        reason: sameArea
          ? `Similar ${record.category.replace('_', ' ')} complaint reported in the same area (${record.area}) within 7 days.`
          : `High text and category overlap with recent ${record.category.replace('_', ' ')} complaint within 7 days.`,
        detectedAt: nowIso,
      });
    }
  }

  return candidates.sort((a, b) => b.similarityScore - a.similarityScore);
}

/**
 * Engine 2: Intelligent Complaint Engine (Local Rule-Based Analysis).
 *
 * Explicitly tags every output with `inferenceSource: 'local_rule_engine'`
 * so local deterministic analysis is NEVER presented as trained AI-model inference.
 */
export function analyzeComplaintLocally(input: ComplaintAnalysisInput): ComplaintAnalysis {
  assertValidAdaptiveContext(input.context);

  if (!input.complaintId || !input.complaintId.trim()) {
    throw new EngineValidationError('complaintId', 'complaintId is required.');
  }
  if (!input.complaintText || input.complaintText.trim().length < 3) {
    throw new EngineValidationError(
      'complaintText',
      'complaintText must be at least 3 characters long.'
    );
  }
  if (input.inputModality !== 'text' && input.inputModality !== 'voice') {
    throw new EngineValidationError('inputModality', 'inputModality must be "text" or "voice".');
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  const normalizedText = input.complaintText.trim().toLowerCase();
  const languageMetadata = detectComplaintLanguage(input.complaintText, input.context.language);

  // 1. Category matching (English + Kannada/Hindi/Tamil/Telugu deterministic keywords)
  let bestRule: ClassificationRule | null = null;
  let bestMatchedKeywords: string[] = [];

  for (const rule of CLASSIFICATION_RULES) {
    const englishMatched = rule.keywords.filter((kw) => normalizedText.includes(kw));
    const multiKeywords =
      rule.category !== 'other' ? MULTILINGUAL_CATEGORY_KEYWORDS[rule.category] ?? [] : [];
    const multiMatched = multiKeywords.filter(
      (kw) => input.complaintText.includes(kw) || normalizedText.includes(kw.toLowerCase())
    );
    const matched = Array.from(new Set([...englishMatched, ...multiMatched]));
    if (matched.length > bestMatchedKeywords.length) {
      bestMatchedKeywords = matched;
      bestRule = rule;
    }
  }

  const category: ComplaintCategory = bestRule ? bestRule.category : 'other';
  const categoryLabel = bestRule ? bestRule.label : 'General Maintenance';
  let urgency: ComplaintPriority = bestRule ? bestRule.baseUrgency : 'low';

  // 2. Urgency escalation rules
  const matchedEmergency = EMERGENCY_KEYWORDS.filter((kw) => normalizedText.includes(kw));
  const matchedHigh = HIGH_URGENCY_KEYWORDS.filter((kw) => normalizedText.includes(kw));

  if (matchedEmergency.length > 0) {
    urgency = 'emergency';
  } else if (matchedHigh.length > 0) {
    urgency = elevatePriority(urgency, 'high');
  }

  // 3. Building-type operational context adjustment
  const buildingGuidance = getBuildingTypeActionNote(input.context.buildingType, category);
  if (buildingGuidance.escalateToHigh) {
    urgency = elevatePriority(urgency, 'high');
  }

  // 4. Duplicate complaint detection (tenant & building isolated)
  const duplicateCandidates = detectDuplicateComplaints(
    input.complaintText,
    category,
    input.area,
    input.context,
    input.existingBuildingComplaints ?? [],
    nowIso
  );

  // 5. Confidence score (honest rule-based confidence bounds)
  const rawConfidence =
    bestMatchedKeywords.length === 0
      ? 0.42
      : Math.min(0.88, 0.58 + bestMatchedKeywords.length * 0.1 + (matchedEmergency.length > 0 ? 0.06 : 0));
  const confidence = Number(rawConfidence.toFixed(2));

  // 6. Structured evidence items
  const evidence: EvidenceItem[] = [
    {
      id: createDeterministicId('ev-rule', `${input.complaintId}-${category}`),
      source: 'rule_match',
      summary:
        bestMatchedKeywords.length > 0
          ? `Local rule engine matched ${categoryLabel} keywords: ${bestMatchedKeywords.join(', ')}.`
          : 'No domain-specific keyword matched; routed to General Maintenance for manual triage.',
      observedAt: nowIso,
    },
    {
      id: createDeterministicId('ev-ctx', `${input.complaintId}-${input.context.buildingType}`),
      source: 'building_context',
      summary: buildingGuidance.note,
      observedAt: nowIso,
    },
  ];

  if (matchedEmergency.length > 0 || matchedHigh.length > 0) {
    evidence.push({
      id: createDeterministicId('ev-urg', `${input.complaintId}-${urgency}`),
      source: 'rule_match',
      summary: `Urgency set to "${urgency}" due to safety/service-impact indicators: ${[
        ...matchedEmergency,
        ...matchedHigh,
      ].join(', ')}.`,
      observedAt: nowIso,
    });
  }

  if (duplicateCandidates.length > 0) {
    evidence.push({
      id: createDeterministicId('ev-dup', `${input.complaintId}-${duplicateCandidates.length}`),
      source: 'complaint_history',
      summary: `Detected ${duplicateCandidates.length} potential duplicate complaint(s) in this building within the past 7 days.`,
      referenceIds: duplicateCandidates.map((c) => c.existingComplaintId),
      observedAt: nowIso,
    });
  }

  // 7. Staff recommendation
  const staffRecommendation: StaffRecommendation = {
    recommendedSpecialty: bestRule ? bestRule.specialty : 'General Maintenance Technician',
    rationale: `Assigned specialty based on local rule classification (${categoryLabel}) and ${input.context.buildingType.replace('_', ' ')} building context.`,
    confidence,
  };

  const baseAction = bestRule
    ? bestRule.recommendedAction
    : 'Assign general maintenance staff to inspect the reported issue and confirm required specialty.';
  const recommendedAction = `${baseAction} ${buildingGuidance.note}`;

  const explanation = [
    `[Local Rule Engine — not trained AI model inference]`,
    `Classified as "${categoryLabel}" with "${urgency}" urgency for ${input.context.buildingType.replace('_', ' ')} "${input.context.buildingName}".`,
    bestMatchedKeywords.length > 0
      ? `Matched indicators: ${bestMatchedKeywords.join(', ')}.`
      : 'No specific domain keyword matched; defaulted to General Maintenance.',
    duplicateCandidates.length > 0
      ? `Flagged ${duplicateCandidates.length} possible duplicate(s) for manager review.`
      : 'No recent duplicate complaints detected in this building.',
  ].join(' ');

  const summary = summarizeComplaintDeterministically(
    input.complaintText,
    categoryLabel,
    input.area
  );

  return {
    analysisId: createDeterministicId('anl', `${input.complaintId}-${nowIso}`),
    complaintId: input.complaintId,
    inputModality: input.inputModality,
    buildingContext: input.context,
    category,
    urgency,
    confidence,
    summary,
    languageMetadata,
    explanation,
    evidence,
    duplicateCandidates,
    staffRecommendation,
    recommendedAction,
    inferenceSource: 'local_rule_engine',
    requiresResidentConfirmation: true,
    analyzedAt: nowIso,
  };
}

/**
 * Optional async wrapper that invokes a live deployed Adaption model ONLY when
 * `adaptionClient` is explicitly configured; otherwise falls back cleanly to
 * local rule-based analysis while preserving honest `inferenceSource` tagging.
 */
export async function analyzeComplaintWithOptionalAdaption(
  input: ComplaintAnalysisInput,
  client?: AdaptionClient
): Promise<ComplaintAnalysis> {
  assertValidAdaptiveContext(input.context);

  if (client && client.getStatus().configured) {
    const response = await client.invokeModel<
      { complaintId: string; complaintText: string; inputModality: InputModality; area?: string },
      Omit<ComplaintAnalysis, 'inferenceSource' | 'modelIdentifier'>
    >('complaint_analysis', input.context, {
      complaintId: input.complaintId,
      complaintText: input.complaintText,
      inputModality: input.inputModality,
      area: input.area,
    });

    return {
      ...response.result,
      inferenceSource: 'adaption_model',
      modelIdentifier: response.modelIdentifier,
    };
  }

  return analyzeComplaintLocally(input);
}
