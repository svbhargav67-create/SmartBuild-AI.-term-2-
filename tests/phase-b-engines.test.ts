/**
 * Isolated automated unit tests for Phase B — Core Adaptive Intelligence Engine.
 * Covers all 5 engines, tenant/building isolation, RBAC guards, and honest data gating.
 * These test fixtures are NEVER displayed as real customer data.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EngineAuthorizationError,
  EngineValidationError,
  TenantIsolationError,
  analyzeComplaintLocally,
  buildDecisionFromComplaintAnalysis,
  captureResolutionFeedback,
  evaluateFeedbackAndLearning,
  recordDecisionOutcome,
  reviewAdaptiveDecision,
  runAdaptiveBrain,
  runPredictiveBuildingIntelligence,
  type HistoricalComplaintRecord,
} from '../src/features/intelligence/engine/index.ts';
import type { AdaptiveContext, ModelEvaluationRun } from '../src/types/intelligence.ts';

const NOW_ISO = '2026-12-07T12:00:00.000Z';

function makeContext(overrides?: Partial<AdaptiveContext>): AdaptiveContext {
  return {
    organizationId: 'org-alpha',
    buildingId: 'bld-101',
    buildingName: 'Horizon Apartments',
    buildingType: 'apartment',
    userRole: 'building_manager',
    language: 'en',
    capturedAt: NOW_ISO,
    ...overrides,
  };
}

test('1. Normal complaint classification returns honest local_rule_engine analysis', () => {
  const ctx = makeContext({ userRole: 'resident' });
  const analysis = analyzeComplaintLocally({
    complaintId: 'cmp-normal-1',
    complaintText: 'Corridor near staircase has garbage and needs cleaning.',
    inputModality: 'text',
    area: 'Floor 2 Corridor',
    context: ctx,
    nowIso: NOW_ISO,
  });

  assert.equal(analysis.category, 'cleaning');
  assert.equal(analysis.urgency, 'low');
  assert.equal(analysis.inferenceSource, 'local_rule_engine');
  assert.equal(analysis.requiresResidentConfirmation, true);
  assert.ok(analysis.explanation.includes('Local Rule Engine'));
  assert.equal(analysis.staffRecommendation?.recommendedSpecialty, 'Housekeeping Team');
  assert.ok(analysis.evidence.length >= 2);
});

test('2. Critical / emergency complaint escalates urgency and generates safety evidence', () => {
  const ctx = makeContext({ userRole: 'resident' });
  const analysis = analyzeComplaintLocally({
    complaintId: 'cmp-crit-1',
    complaintText: 'Two residents are trapped inside lift B and elevator stopped working!',
    inputModality: 'voice',
    area: 'Lift B',
    context: ctx,
    nowIso: NOW_ISO,
  });

  assert.equal(analysis.category, 'lift_elevator');
  assert.equal(analysis.urgency, 'emergency');
  assert.equal(analysis.inputModality, 'voice');
  assert.equal(analysis.staffRecommendation?.recommendedSpecialty, 'Lift & Elevator Technician');
  assert.ok(analysis.confidence > 0.7);
});

test('3. Duplicate complaint detection enforces strict org & building isolation', () => {
  const ctx = makeContext({ organizationId: 'org-alpha', buildingId: 'bld-101' });
  const history: HistoricalComplaintRecord[] = [
    {
      complaintId: 'cmp-prev-same-bld',
      organizationId: 'org-alpha',
      buildingId: 'bld-101',
      buildingType: 'apartment',
      category: 'plumbing',
      urgency: 'high',
      summaryText: 'Heavy water leakage from bathroom ceiling pipe',
      area: 'Wing A',
      createdAt: '2026-12-06T09:00:00.000Z',
    },
    {
      // Identical text, DIFFERENT organization — MUST NEVER match!
      complaintId: 'cmp-prev-other-org',
      organizationId: 'org-beta',
      buildingId: 'bld-101',
      buildingType: 'apartment',
      category: 'plumbing',
      urgency: 'high',
      summaryText: 'Heavy water leakage from bathroom ceiling pipe',
      area: 'Wing A',
      createdAt: '2026-12-06T09:00:00.000Z',
    },
  ];

  const analysis = analyzeComplaintLocally({
    complaintId: 'cmp-dup-new',
    complaintText: 'Water leakage dripping from bathroom ceiling pipe in Wing A',
    inputModality: 'text',
    area: 'Wing A',
    context: ctx,
    existingBuildingComplaints: history,
    nowIso: NOW_ISO,
  });

  assert.equal(analysis.category, 'plumbing');
  assert.equal(analysis.duplicateCandidates.length, 1);
  assert.equal(analysis.duplicateCandidates[0].existingComplaintId, 'cmp-prev-same-bld');
});

test('4. Predictive engine returns InsufficientDataReport when building history is below threshold', () => {
  const ctx = makeContext({ organizationId: 'org-alpha', buildingId: 'bld-empty' });
  const otherBuildingRecords: HistoricalComplaintRecord[] = Array.from({ length: 8 }, (_, idx) => ({
    complaintId: `cmp-other-${idx}`,
    organizationId: 'org-alpha',
    buildingId: 'bld-other',
    buildingType: 'apartment',
    category: 'electrical',
    urgency: 'medium',
    summaryText: 'Switchboard tripping',
    createdAt: '2026-12-05T10:00:00.000Z',
  }));

  const result = runPredictiveBuildingIntelligence(ctx, otherBuildingRecords, {
    nowIso: NOW_ISO,
  });

  assert.equal(result.status, 'insufficient_data');
  if (result.status === 'insufficient_data') {
    assert.equal(result.currentRecordCount, 0);
    assert.equal(result.minimumRequiredRecords, 5);
    assert.ok(result.missingDimensions.includes('historical_complaint_volume'));
  }
});

test('5. Predictive engine detects recurring issues and abnormal spikes on sufficient isolated history', () => {
  const ctx = makeContext({ buildingType: 'hostel', buildingName: 'North Campus Hostel' });
  const records: HistoricalComplaintRecord[] = [
    {
      complaintId: 'h-1',
      organizationId: ctx.organizationId,
      buildingId: ctx.buildingId,
      buildingType: 'hostel',
      category: 'water_supply',
      urgency: 'high',
      summaryText: 'No water on floor 3',
      area: 'Floor 3',
      createdAt: '2026-11-20T08:00:00.000Z',
    },
    {
      complaintId: 'h-2',
      organizationId: ctx.organizationId,
      buildingId: ctx.buildingId,
      buildingType: 'hostel',
      category: 'water_supply',
      urgency: 'high',
      summaryText: 'Overhead tank empty on floor 3',
      area: 'Floor 3',
      createdAt: '2026-12-03T08:00:00.000Z',
    },
    {
      complaintId: 'h-3',
      organizationId: ctx.organizationId,
      buildingId: ctx.buildingId,
      buildingType: 'hostel',
      category: 'water_supply',
      urgency: 'high',
      summaryText: 'No water pressure in washroom',
      area: 'Floor 3',
      createdAt: '2026-12-05T08:00:00.000Z',
    },
    {
      complaintId: 'h-4',
      organizationId: ctx.organizationId,
      buildingId: ctx.buildingId,
      buildingType: 'hostel',
      category: 'water_supply',
      urgency: 'high',
      summaryText: 'Water motor tripped again',
      area: 'Floor 3',
      createdAt: '2026-12-06T08:00:00.000Z',
    },
    {
      complaintId: 'h-5',
      organizationId: ctx.organizationId,
      buildingId: ctx.buildingId,
      buildingType: 'hostel',
      category: 'cleaning',
      urgency: 'low',
      summaryText: 'Garbage bin overflow',
      createdAt: '2026-12-06T12:00:00.000Z',
    },
  ];

  const result = runPredictiveBuildingIntelligence(ctx, records, { nowIso: NOW_ISO });
  assert.equal(result.status, 'ready');
  if (result.status === 'ready') {
    assert.equal(result.trendSummary.totalRecords, 5);
    assert.ok(result.insights.some((i) => i.patternType === 'recurring_issue'));
    assert.ok(result.insights.some((i) => i.patternType === 'abnormal_spike'));
    assert.ok(result.insights.every((i) => i.inferenceSource === 'local_rule_engine'));
  }
});

test('6. Building-type differences produce distinct operational guidance and urgency', () => {
  const hostelAnalysis = analyzeComplaintLocally({
    complaintId: 'cmp-bt-hostel',
    complaintText: 'Wi-Fi router is down on the floor',
    inputModality: 'text',
    context: makeContext({ buildingType: 'hostel', buildingName: 'Oak Hostel' }),
    nowIso: NOW_ISO,
  });

  const apartmentAnalysis = analyzeComplaintLocally({
    complaintId: 'cmp-bt-apt',
    complaintText: 'Wi-Fi router is down on the floor',
    inputModality: 'text',
    context: makeContext({ buildingType: 'apartment', buildingName: 'Oak Apartments' }),
    nowIso: NOW_ISO,
  });

  assert.equal(hostelAnalysis.category, 'internet_wifi');
  assert.equal(apartmentAnalysis.category, 'internet_wifi');
  // High-occupancy hostel Wi-Fi outage escalates to high; apartment stays medium
  assert.equal(hostelAnalysis.urgency, 'high');
  assert.equal(apartmentAnalysis.urgency, 'medium');
  assert.notEqual(hostelAnalysis.recommendedAction, apartmentAnalysis.recommendedAction);
});

test('7. Decision Engine blocks unauthorized roles & cross-building reviews, enforces human approval', () => {
  const managerCtx = makeContext({ userRole: 'building_manager' });
  const analysis = analyzeComplaintLocally({
    complaintId: 'cmp-dec-1',
    complaintText: 'Electrical sparking in main panel',
    inputModality: 'text',
    context: managerCtx,
    nowIso: NOW_ISO,
  });

  const pending = buildDecisionFromComplaintAnalysis(analysis, NOW_ISO);
  assert.equal(pending.decision.requiresHumanApproval, true);
  assert.equal(pending.decision.status, 'pending_approval');

  // Unauthorized roles must be blocked (including both resident and student)
  for (const unauthorizedRole of ['resident', 'student', 'security_guard', 'maintenance_staff', 'finance_manager'] as const) {
    assert.throws(
      () =>
        reviewAdaptiveDecision({
          record: pending,
          actorContext: makeContext({ userRole: unauthorizedRole }),
          action: 'approve',
          nowIso: NOW_ISO,
        }),
      (err: unknown) => err instanceof EngineAuthorizationError
    );
  }

  // Cross-building manager must be blocked
  assert.throws(
    () =>
      reviewAdaptiveDecision({
        record: pending,
        actorContext: makeContext({ buildingId: 'bld-999', userRole: 'building_manager' }),
        action: 'approve',
        nowIso: NOW_ISO,
      }),
    (err: unknown) => err instanceof TenantIsolationError
  );

  // Cannot record outcome before approval
  assert.throws(
    () =>
      recordDecisionOutcome({
        record: pending,
        actorContext: managerCtx,
        outcomeSummary: 'Tried executing without approval',
        resolvedSuccessfully: true,
        nowIso: NOW_ISO,
      }),
    (err: unknown) => err instanceof EngineValidationError
  );

  // Authorized manager approves, then records outcome
  const approved = reviewAdaptiveDecision({
    record: pending,
    actorContext: managerCtx,
    action: 'approve',
    reviewNotes: 'Dispatched licensed electrician immediately.',
    nowIso: '2026-12-07T12:05:00.000Z',
  });
  assert.equal(approved.decision.status, 'approved');
  assert.equal(approved.auditLog.length, 2);

  const executed = recordDecisionOutcome({
    record: approved,
    actorContext: managerCtx,
    outcomeSummary: 'Replaced burnt breaker and tested circuit safely.',
    resolvedSuccessfully: true,
    nowIso: '2026-12-07T13:00:00.000Z',
  });
  assert.equal(executed.decision.status, 'executed');
  assert.equal(executed.decision.outcome?.resolvedSuccessfully, true);
  assert.equal(executed.auditLog.length, 3);
});

test('8. Feedback Engine compares predicted vs verified outcomes and never falsely claims model learning', () => {
  const ctx = makeContext({ userRole: 'building_manager' });
  const analysis = analyzeComplaintLocally({
    complaintId: 'cmp-fb-1',
    complaintText: 'Water leakage under kitchen sink',
    inputModality: 'text',
    context: ctx,
    nowIso: NOW_ISO,
  });

  const fbMatched = captureResolutionFeedback({
    analysis,
    actorContext: ctx,
    verifiedCategory: 'plumbing',
    verifiedUrgency: analysis.urgency,
    wasRecommendationHelpful: true,
    verifiedResolutionAction: 'Tightened P-trap and replaced gasket.',
    nowIso: NOW_ISO,
  });
  assert.equal(fbMatched.categoryMatched, true);
  assert.equal(fbMatched.urgencyMatched, true);

  const fbCorrected = captureResolutionFeedback({
    analysis,
    actorContext: ctx,
    verifiedCategory: 'water_supply',
    verifiedUrgency: 'medium',
    wasRecommendationHelpful: false,
    verifiedResolutionAction: 'Adjusted pressure regulator valve.',
    nowIso: NOW_ISO,
  });
  assert.equal(fbCorrected.categoryMatched, false);

  // Without a real ModelEvaluationRun, must NOT claim model learning
  const summaryNoEval = evaluateFeedbackAndLearning(ctx, [fbMatched, fbCorrected], [], NOW_ISO);
  assert.equal(summaryNoEval.verifiedFeedbackCount, 2);
  assert.equal(summaryNoEval.categoryMatchRate, 0.5);
  assert.equal(summaryNoEval.recommendationHelpfulRate, 0.5);
  assert.equal(summaryNoEval.learningStatus, 'no_verified_model_update');

  // With a verified positive ModelEvaluationRun, reflects genuine improvement
  const verifiedRun: ModelEvaluationRun = {
    evaluationId: 'eval-real-1',
    modelIdentifier: 'adaption-smartbuild-v2',
    modelVersion: '2.0.0',
    datasetVersion: 'ds-2026-12',
    evaluationDatasetSize: 250,
    accuracy: 0.91,
    precision: 0.9,
    recall: 0.92,
    f1Score: 0.91,
    baselineComparison: {
      baselineModelVersion: '1.0.0',
      baselineAccuracy: 0.84,
      baselinePrecision: 0.83,
      baselineRecall: 0.85,
      baselineF1Score: 0.84,
      accuracyDelta: 0.07,
      f1Delta: 0.07,
      demonstratesImprovement: true,
    },
    evaluatedAt: NOW_ISO,
  };

  const summaryWithEval = evaluateFeedbackAndLearning(
    ctx,
    [fbMatched, fbCorrected],
    [verifiedRun],
    NOW_ISO
  );
  assert.equal(summaryWithEval.learningStatus, 'verified_model_improvement');
});

test('9. Invalid or missing inputs throw EngineValidationError', () => {
  assert.throws(
    () =>
      analyzeComplaintLocally({
        complaintId: 'cmp-bad-1',
        complaintText: '  ',
        inputModality: 'text',
        context: makeContext(),
      }),
    (err: unknown) => err instanceof EngineValidationError && err.field === 'complaintText'
  );

  assert.throws(
    () =>
      analyzeComplaintLocally({
        complaintId: 'cmp-bad-2',
        complaintText: 'Valid complaint text',
        inputModality: 'text',
        context: makeContext({ organizationId: '' }),
      }),
    (err: unknown) => err instanceof EngineValidationError && err.field === 'organizationId'
  );
});

test('10. Adaptive AI Brain orchestrates all 5 engines with honest Not Configured Adaption status', () => {
  const ctx = makeContext({ userRole: 'building_manager', buildingType: 'pg' });
  const report = runAdaptiveBrain({
    context: ctx,
    activeComplaint: {
      complaintId: 'cmp-brain-1',
      complaintText: 'Water leakage in shared bathroom pipe',
      inputModality: 'text',
      area: 'Floor 1',
    },
    historicalComplaints: [],
    nowIso: NOW_ISO,
  });

  assert.equal(report.adaptionStatus.configured, false);
  assert.equal(report.adaptionStatus.label, 'Not Configured');
  assert.equal(report.isolatedHistoricalCount, 0);
  assert.equal(report.complaintAnalysis?.category, 'plumbing');
  assert.equal(report.predictiveIntelligence.status, 'insufficient_data');
  assert.equal(report.pendingDecisions.length, 1);
  assert.equal(report.pendingDecisions[0].decision.requiresHumanApproval, true);
  assert.equal(report.feedbackSummary.learningStatus, 'no_verified_model_update');
});
