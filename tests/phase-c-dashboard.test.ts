/**
 * Isolated integration tests for Phase C — Adaptive Intelligence Dashboard workflow.
 * Verifies complaint intake, empty historical data, unauthorized actions, building isolation,
 * feedback submission, and PII-safe JSONL export.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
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
} from '../src/features/intelligence/state/intelligenceStore.ts';
import { EngineAuthorizationError } from '../src/features/intelligence/engine/index.ts';

const NOW_ISO = '2026-12-07T14:00:00.000Z';

test('1. Empty context draft never auto-selects buildingType or userRole', () => {
  const draft = createEmptyContextDraft();
  assert.equal(draft.buildingType, '');
  assert.equal(draft.userRole, '');
  assert.equal(buildActiveContext(draft, NOW_ISO), null);
});

test('2. Empty historical data produces zero counts and InsufficientDataReport', () => {
  const ctx = buildActiveContext(
    {
      organizationId: 'org-1',
      organizationName: 'Horizon Org',
      buildingId: 'bld-a',
      buildingName: 'Tower A',
      buildingType: 'apartment',
      userRole: 'building_manager',
      language: 'en',
    },
    NOW_ISO
  )!;

  const state = createInitialIntelligenceState();
  const snapshot = computeBuildingDashboardSnapshot(state, ctx, NOW_ISO);

  assert.equal(snapshot.buildingComplaints.length, 0);
  assert.equal(snapshot.buildingDecisions.length, 0);
  assert.equal(snapshot.urgencyDistribution.emergency, 0);
  assert.equal(snapshot.brainReport.predictiveIntelligence.status, 'insufficient_data');
  assert.equal(snapshot.brainReport.adaptionStatus.configured, false);
});

test('3. Complaint submission flow analyzes, confirms, and generates human-gated decision', () => {
  const managerCtx = buildActiveContext(
    {
      organizationId: 'org-1',
      organizationName: 'Horizon Org',
      buildingId: 'bld-a',
      buildingName: 'Tower A',
      buildingType: 'apartment',
      userRole: 'building_manager',
      language: 'en',
    },
    NOW_ISO
  )!;

  let state = createInitialIntelligenceState();

  const preview = previewComplaintAnalysis(state, managerCtx, {
    complaintId: 'CMP-1001',
    complaintText: 'Heavy water leakage in Flat 402 bathroom, call 9876543210',
    inputModality: 'voice',
    area: 'Floor 4',
    nowIso: NOW_ISO,
  });

  assert.equal(preview.category, 'plumbing');
  assert.equal(preview.urgency, 'high');
  assert.equal(preview.inferenceSource, 'local_rule_engine');

  state = confirmAndCommitComplaint(state, managerCtx, {
    complaintText: 'Heavy water leakage in Flat 402 bathroom, call 9876543210',
    inputModality: 'voice',
    area: 'Floor 4',
    analysis: preview,
    nowIso: NOW_ISO,
  });

  const snapshot = computeBuildingDashboardSnapshot(state, managerCtx, NOW_ISO);
  assert.equal(snapshot.buildingComplaints.length, 1);
  assert.equal(snapshot.urgencyDistribution.high, 1);
  assert.equal(snapshot.buildingDecisions.length, 1);
  assert.equal(snapshot.buildingDecisions[0].decision.status, 'pending_approval');

  // Verify strict building isolation: Building B sees 0 records
  const otherBuildingCtx = buildActiveContext(
    {
      organizationId: 'org-1',
      organizationName: 'Horizon Org',
      buildingId: 'bld-b',
      buildingName: 'Tower B',
      buildingType: 'hostel',
      userRole: 'building_manager',
      language: 'en',
    },
    NOW_ISO
  )!;
  const otherSnapshot = computeBuildingDashboardSnapshot(state, otherBuildingCtx, NOW_ISO);
  assert.equal(otherSnapshot.buildingComplaints.length, 0);
  assert.equal(otherSnapshot.buildingDecisions.length, 0);
});

test('4. Unauthorized role is blocked from approving decisions; authorized manager succeeds', () => {
  const managerCtx = buildActiveContext(
    {
      organizationId: 'org-1',
      organizationName: 'Horizon Org',
      buildingId: 'bld-a',
      buildingName: 'Tower A',
      buildingType: 'apartment',
      userRole: 'building_manager',
      language: 'en',
    },
    NOW_ISO
  )!;

  const residentCtx = { ...managerCtx, userRole: 'resident' as const };

  let state = createInitialIntelligenceState();
  const preview = previewComplaintAnalysis(state, residentCtx, {
    complaintId: 'CMP-1002',
    complaintText: 'Electrical sparking in corridor switchboard',
    inputModality: 'text',
    nowIso: NOW_ISO,
  });
  state = confirmAndCommitComplaint(state, residentCtx, {
    complaintText: 'Electrical sparking in corridor switchboard',
    inputModality: 'text',
    analysis: preview,
    nowIso: NOW_ISO,
  });

  const decisionId = state.decisions[0].decision.decisionId;

  // Resident cannot approve
  assert.throws(
    () => applyDecisionReview(state, residentCtx, decisionId, 'approve', 'Resident attempt', NOW_ISO),
    (err: unknown) => err instanceof EngineAuthorizationError
  );

  // Building Manager can approve and record outcome
  state = applyDecisionReview(state, managerCtx, decisionId, 'approve', 'Dispatching electrician', NOW_ISO);
  assert.equal(state.decisions[0].decision.status, 'approved');

  state = applyDecisionOutcome(
    state,
    managerCtx,
    decisionId,
    'Circuit breaker replaced and load verified.',
    true,
    NOW_ISO
  );
  assert.equal(state.decisions[0].decision.status, 'executed');
});

test('5. Feedback submission and PII-safe JSONL export work end-to-end', () => {
  const managerCtx = buildActiveContext(
    {
      organizationId: 'org-1',
      organizationName: 'Horizon Org',
      buildingId: 'bld-a',
      buildingName: 'Tower A',
      buildingType: 'pg',
      userRole: 'building_manager',
      language: 'en',
    },
    NOW_ISO
  )!;

  let state = createInitialIntelligenceState();
  const complaintText = 'Water leakage in Room B-14, email resident@example.com or 9876543210';
  const preview = previewComplaintAnalysis(state, managerCtx, {
    complaintId: 'CMP-1003',
    complaintText,
    inputModality: 'text',
    nowIso: NOW_ISO,
  });
  state = confirmAndCommitComplaint(state, managerCtx, {
    complaintText,
    inputModality: 'text',
    analysis: preview,
    nowIso: NOW_ISO,
  });

  state = submitFeedbackForComplaint(state, managerCtx, {
    complaintId: 'CMP-1003',
    verifiedCategory: 'plumbing',
    verifiedUrgency: 'high',
    wasRecommendationHelpful: true,
    verifiedResolutionAction: 'Replaced damaged pipe joint.',
    isVerified: true,
    nowIso: NOW_ISO,
  });

  const snapshot = computeBuildingDashboardSnapshot(state, managerCtx, NOW_ISO);
  assert.equal(snapshot.brainReport.feedbackSummary.verifiedFeedbackCount, 1);
  assert.equal(snapshot.brainReport.feedbackSummary.categoryMatchRate, 1);
  assert.equal(snapshot.brainReport.feedbackSummary.learningStatus, 'no_verified_model_update');

  const exported = exportBuildingDatasetJsonl(state, managerCtx, true);
  assert.equal(exported.exportedCount, 1);
  assert.equal(exported.skippedUnverifiedCount, 0);
  assert.ok(exported.piiRedactionsCount >= 3);
  assert.ok(!exported.jsonl.includes('resident@example.com'));
  assert.ok(!exported.jsonl.includes('9876543210'));
  assert.ok(!exported.jsonl.includes('B-14'));
});
