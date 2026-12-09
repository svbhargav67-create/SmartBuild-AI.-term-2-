import type { BuildingType } from '../../../types/organization.ts';
import type { ComplaintCategory, ComplaintPriority } from '../../../types/ai.ts';
import type {
  AdaptiveContext,
  EvidenceItem,
  InsufficientDataReport,
  PredictiveInsight,
} from '../../../types/intelligence.ts';
import type { HistoricalComplaintRecord } from './complaintEngine.ts';
import {
  assertValidAdaptiveContext,
  createDeterministicId,
  filterByBuildingIsolation,
} from './validation.ts';

export const DEFAULT_MIN_PREDICTIVE_RECORDS = 5;
export const DEFAULT_RECURRING_THRESHOLD = 3;
export const DEFAULT_EQUIPMENT_REPEAT_THRESHOLD = 2;

export type BuildingRiskLevel = 'low' | 'moderate' | 'elevated' | 'high';

export interface HistoricalMaintenanceRecord {
  workOrderId: string;
  organizationId: string;
  buildingId: string;
  category: ComplaintCategory;
  priority: ComplaintPriority;
  status: string;
  title: string;
  createdAt: string;
}

export interface TrendSummary {
  totalRecords: number;
  maintenanceRecordCount?: number;
  categoryCounts: Partial<Record<ComplaintCategory, number>>;
  urgencyCounts: Partial<Record<ComplaintPriority, number>>;
  windowStart: string;
  windowEnd: string;
}

export interface PredictiveAnalysisSuccess {
  status: 'ready';
  buildingId: string;
  buildingType: BuildingType;
  riskLevel: BuildingRiskLevel;
  insights: PredictiveInsight[];
  trendSummary: TrendSummary;
  evaluatedAt: string;
}

export type PredictiveAnalysisResult = PredictiveAnalysisSuccess | InsufficientDataReport;

export interface PredictiveAnalysisOptions {
  minimumRequiredRecords?: number;
  recurringThreshold?: number;
  equipmentRepeatThreshold?: number;
  recentWindowDays?: number;
  maintenanceHistory?: readonly HistoricalMaintenanceRecord[];
  nowIso?: string;
}

function getPreventiveRecommendation(
  category: ComplaintCategory,
  buildingType: BuildingType
): string {
  const contextLabel = buildingType.replace('_', ' ');
  switch (category) {
    case 'plumbing':
      return `Schedule preventive riser, valve, and pressure-seal audit across ${contextLabel} plumbing stacks.`;
    case 'water_supply':
      return `Inspect overhead tank float valves, pump relays, and main distribution lines for ${contextLabel} supply stability.`;
    case 'electrical':
      return `Conduct preventive load balancing, breaker thermal inspection, and earthing verification for this ${contextLabel}.`;
    case 'lift_elevator':
      return `Trigger proactive OEM elevator preventive maintenance check on door sensors, cables, and control relays.`;
    case 'cleaning':
      return `Adjust housekeeping shift frequency and waste-collection cadence in high-footfall ${contextLabel} zones.`;
    case 'security':
      return `Audit CCTV uptime, perimeter gate hardware, and visitor pass verification workflows.`;
    case 'internet_wifi':
      return `Audit floor access points, router load limits, and ISP line stability across peak occupancy hours.`;
    default:
      return `Schedule a preventive general maintenance walkthrough to identify root causes of recurring ${contextLabel} issues.`;
  }
}

/**
 * Engine 3: Predictive Building Intelligence.
 *
 * Strictly filters records by organizationId and buildingId.
 * If historical data is below `minimumRequiredRecords`, returns an honest
 * `InsufficientDataReport` and NEVER fabricates predictions or history.
 */
export function runPredictiveBuildingIntelligence(
  context: AdaptiveContext,
  historicalComplaints: readonly HistoricalComplaintRecord[],
  options?: PredictiveAnalysisOptions
): PredictiveAnalysisResult {
  assertValidAdaptiveContext(context);

  const minimumRequiredRecords =
    options?.minimumRequiredRecords ?? DEFAULT_MIN_PREDICTIVE_RECORDS;
  const recurringThreshold = options?.recurringThreshold ?? DEFAULT_RECURRING_THRESHOLD;
  const recentWindowDays = options?.recentWindowDays ?? 7;
  const nowIso = options?.nowIso ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso);

  // Enforce strict organization & building isolation
  const scopedRecords = filterByBuildingIsolation(historicalComplaints, context).filter(
    (record) => !Number.isNaN(Date.parse(record.createdAt))
  );

  if (scopedRecords.length < minimumRequiredRecords) {
    const missingDimensions: string[] = ['historical_complaint_volume'];
    if (scopedRecords.length === 0) {
      missingDimensions.push('category_baseline', 'temporal_trend_window');
    }

    return {
      status: 'insufficient_data',
      buildingId: context.buildingId,
      buildingType: context.buildingType,
      reason: `Insufficient historical data for "${context.buildingName}": found ${scopedRecords.length} building-scoped complaint record(s), but at least ${minimumRequiredRecords} verified records are required before generating predictive insights.`,
      currentRecordCount: scopedRecords.length,
      minimumRequiredRecords,
      missingDimensions,
      evaluatedAt: nowIso,
    };
  }

  const sorted = [...scopedRecords].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
  );
  const windowStart = sorted[0].createdAt;
  const windowEnd = sorted[sorted.length - 1].createdAt;

  const categoryCounts: Partial<Record<ComplaintCategory, number>> = {};
  const urgencyCounts: Partial<Record<ComplaintPriority, number>> = {};
  const recordsByCategory = new Map<ComplaintCategory, HistoricalComplaintRecord[]>();

  for (const record of sorted) {
    categoryCounts[record.category] = (categoryCounts[record.category] ?? 0) + 1;
    urgencyCounts[record.urgency] = (urgencyCounts[record.urgency] ?? 0) + 1;
    const list = recordsByCategory.get(record.category) ?? [];
    list.push(record);
    recordsByCategory.set(record.category, list);
  }

  const insights: PredictiveInsight[] = [];
  const recentCutoffMs = nowMs - recentWindowDays * 24 * 60 * 60 * 1000;

  for (const [category, records] of recordsByCategory.entries()) {
    // 1. Recurring complaint detection
    if (records.length >= recurringThreshold) {
      const areaCounts = new Map<string, number>();
      for (const r of records) {
        if (r.area?.trim()) {
          const key = r.area.trim();
          areaCounts.set(key, (areaCounts.get(key) ?? 0) + 1);
        }
      }

      let topArea: string | undefined;
      let topAreaCount = 0;
      for (const [areaName, count] of areaCounts.entries()) {
        if (count > topAreaCount) {
          topArea = areaName;
          topAreaCount = count;
        }
      }

      const confidence = Number(
        Math.min(0.86, 0.55 + (records.length / scopedRecords.length) * 0.35).toFixed(2)
      );

      const evidence: EvidenceItem[] = [
        {
          id: createDeterministicId('ev-rec', `${context.buildingId}-${category}-${records.length}`),
          source: 'complaint_history',
          summary: `${records.length} of ${scopedRecords.length} recorded complaints in this building belong to "${category.replace('_', ' ')}".`,
          referenceIds: records.map((r) => r.complaintId),
          observedAt: nowIso,
        },
      ];

      insights.push({
        insightId: createDeterministicId('ins-rec', `${context.buildingId}-${category}`),
        buildingContext: context,
        patternType: 'recurring_issue',
        affectedCategory: category,
        affectedArea: topAreaCount >= 2 ? topArea : undefined,
        title: `Recurring ${category.replace('_', ' ')} complaints detected`,
        summary: topArea && topAreaCount >= 2
          ? `Local trend analysis identified ${records.length} recurring ${category.replace('_', ' ')} complaints, concentrated around ${topArea} (${topAreaCount} reports).`
          : `Local trend analysis identified ${records.length} recurring ${category.replace('_', ' ')} complaints across ${context.buildingName}.`,
        recommendedPreventiveAction: getPreventiveRecommendation(category, context.buildingType),
        confidence,
        evidence,
        historicalSampleSize: scopedRecords.length,
        windowStart,
        windowEnd,
        inferenceSource: 'local_rule_engine',
        generatedAt: nowIso,
      });
    }

    // 2. Abnormal complaint spike detection (recent window vs prior baseline)
    const recentRecords = records.filter((r) => Date.parse(r.createdAt) >= recentCutoffMs);
    const priorRecords = records.filter((r) => Date.parse(r.createdAt) < recentCutoffMs);

    if (recentRecords.length >= 3 && recentRecords.length >= Math.max(2, priorRecords.length * 2)) {
      const evidence: EvidenceItem[] = [
        {
          id: createDeterministicId('ev-spk', `${context.buildingId}-${category}-${recentRecords.length}`),
          source: 'complaint_history',
          summary: `${recentRecords.length} "${category.replace('_', ' ')}" complaints occurred in the last ${recentWindowDays} days compared to ${priorRecords.length} prior record(s).`,
          referenceIds: recentRecords.map((r) => r.complaintId),
          observedAt: nowIso,
        },
      ];

      insights.push({
        insightId: createDeterministicId('ins-spk', `${context.buildingId}-${category}`),
        buildingContext: context,
        patternType: 'abnormal_spike',
        affectedCategory: category,
        title: `Abnormal spike in ${category.replace('_', ' ')} complaints`,
        summary: `Recent ${recentWindowDays}-day volume (${recentRecords.length} incidents) is at least 2x the prior recorded baseline (${priorRecords.length} incidents).`,
        recommendedPreventiveAction: `Perform immediate root-cause inspection for ${category.replace('_', ' ')} before resident impact escalates.`,
        confidence: 0.78,
        evidence,
        historicalSampleSize: scopedRecords.length,
        windowStart,
        windowEnd,
        inferenceSource: 'local_rule_engine',
        generatedAt: nowIso,
      });
    }
  }

  // 3. Repeated equipment / maintenance work-order pattern detection (strictly org & building isolated)
  const scopedMaintenance = filterByBuildingIsolation(
    options?.maintenanceHistory ?? [],
    context
  ).filter((m) => !Number.isNaN(Date.parse(m.createdAt)));

  const equipmentThreshold =
    options?.equipmentRepeatThreshold ?? DEFAULT_EQUIPMENT_REPEAT_THRESHOLD;
  const maintenanceByCategory = new Map<ComplaintCategory, HistoricalMaintenanceRecord[]>();
  for (const m of scopedMaintenance) {
    const list = maintenanceByCategory.get(m.category) ?? [];
    list.push(m);
    maintenanceByCategory.set(m.category, list);
  }

  for (const [category, workOrders] of maintenanceByCategory.entries()) {
    if (workOrders.length >= equipmentThreshold) {
      const evidence: EvidenceItem[] = [
        {
          id: createDeterministicId('ev-mnt', `${context.buildingId}-${category}-${workOrders.length}`),
          source: 'complaint_history',
          summary: `${workOrders.length} maintenance work order(s) recorded for "${category.replace('_', ' ')}" in this building.`,
          referenceIds: workOrders.map((w) => w.workOrderId),
          observedAt: nowIso,
        },
      ];

      insights.push({
        insightId: createDeterministicId('ins-mnt', `${context.buildingId}-${category}`),
        buildingContext: context,
        patternType: 'preventive_maintenance',
        affectedCategory: category,
        title: `Repeated ${category.replace('_', ' ')} maintenance pattern`,
        summary: `Maintenance history shows ${workOrders.length} work order(s) for ${category.replace('_', ' ')} in ${context.buildingName}, indicating a preventive maintenance candidate.`,
        recommendedPreventiveAction: getPreventiveRecommendation(category, context.buildingType),
        confidence: Number(Math.min(0.84, 0.58 + workOrders.length * 0.08).toFixed(2)),
        evidence,
        historicalSampleSize: scopedRecords.length + scopedMaintenance.length,
        windowStart,
        windowEnd,
        inferenceSource: 'local_rule_engine',
        generatedAt: nowIso,
      });
    }
  }

  // Compute deterministic risk indicator from real counts
  const emergencyCount = urgencyCounts.emergency ?? 0;
  const spikeCount = insights.filter((i) => i.patternType === 'abnormal_spike').length;
  const riskLevel: BuildingRiskLevel =
    emergencyCount >= 2 || spikeCount >= 2
      ? 'high'
      : emergencyCount >= 1 || spikeCount >= 1 || insights.length >= 2
        ? 'elevated'
        : insights.length === 1
          ? 'moderate'
          : 'low';

  return {
    status: 'ready',
    buildingId: context.buildingId,
    buildingType: context.buildingType,
    riskLevel,
    insights,
    trendSummary: {
      totalRecords: scopedRecords.length,
      maintenanceRecordCount: scopedMaintenance.length,
      categoryCounts,
      urgencyCounts,
      windowStart,
      windowEnd,
    },
    evaluatedAt: nowIso,
  };
}
