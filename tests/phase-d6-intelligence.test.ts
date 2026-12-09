/**
 * Phase D6 — Advanced Intelligence Engine & Supabase/Adaption Integration Tests
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';

import type { AdaptiveContext } from '../src/types/intelligence.ts';
import {
  analyzeComplaintLocally,
  buildDecisionFromComplaintAnalysis,
  detectComplaintLanguage,
  runAdaptiveBrain,
  runPredictiveBuildingIntelligence,
  type HistoricalComplaintRecord,
  type HistoricalMaintenanceRecord,
} from '../src/features/intelligence/engine/index.ts';
import {
  BUILDING_COMPLAINT_TARGET_DATASET,
  analyzeComplaintWithSafeFallback,
  prepareSanitizedProxyComplaintPayload,
} from '../src/services/adaption/proxyContract.ts';
import { AdaptionClient } from '../src/services/adaption/adaptionClient.ts';
import {
  fetchBuildingIntelligenceInputs,
  reviewPersistedAdaptiveDecision,
} from '../src/services/bms/intelligenceService.ts';

const NOW_ISO = '2026-12-07T18:00:00.000Z';
const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';
const BLD_A = '33333333-3333-4333-8333-333333333333';
const BLD_B = '44444444-4444-4444-8444-444444444444';
const USER_1 = '55555555-5555-4555-8555-555555555555';
const DEC_1 = '66666666-6666-4666-8666-666666666666';

function makeContext(overrides?: Partial<AdaptiveContext>): AdaptiveContext {
  return {
    organizationId: ORG_A,
    buildingId: BLD_A,
    buildingName: 'Skyline Residency',
    buildingType: 'apartment',
    userRole: 'building_manager',
    language: 'en',
    capturedAt: NOW_ISO,
    ...overrides,
  };
}

test('D6-1: Multilingual script detection preserves original text and reports honest fallback', () => {
  const kn = detectComplaintLanguage('3ನೇ ಮಹಡಿಯಲ್ಲಿ ನೀರು ಸೋರಿಕೆ ಆಗುತ್ತಿದೆ', 'kn');
  assert.equal(kn.detectedLanguage, 'kn');
  assert.equal(kn.scriptMatched, 'kannada');
  assert.equal(kn.translationAvailable, false);
  assert.equal(kn.originalTextPreserved, '3ನೇ ಮಹಡಿಯಲ್ಲಿ ನೀರು ಸೋರಿಕೆ ಆಗುತ್ತಿದೆ');
  assert.match(kn.fallbackNotice, /No external translation provider/i);

  const hi = detectComplaintLanguage('तीसरी मंजिल पर बिजली की लाइट खराब है', 'hi');
  assert.equal(hi.detectedLanguage, 'hi');
  assert.equal(hi.scriptMatched, 'devanagari');

  const ta = detectComplaintLanguage('தண்ணீர் இல்லை மற்றும் மோட்டார் வேலை செய்யவில்லை', 'ta');
  assert.equal(ta.detectedLanguage, 'ta');
  assert.equal(ta.scriptMatched, 'tamil');

  const te = detectComplaintLanguage('లిఫ్ట్ పని చేయడం లేదు', 'te');
  assert.equal(te.detectedLanguage, 'te');
  assert.equal(te.scriptMatched, 'telugu');
});

test('D6-2: Complaint engine classifies Kannada/Hindi/Tamil/Telugu text locally and produces deterministic summary', () => {
  const knAnalysis = analyzeComplaintLocally({
    complaintId: 'cmp-kn-1',
    complaintText: 'ನೀರು ಸೋರಿಕೆ ಪೈಪ್ ಒಡೆದಿದೆ',
    inputModality: 'text',
    area: 'Floor 2',
    context: makeContext({ language: 'kn' }),
    nowIso: NOW_ISO,
  });
  assert.equal(knAnalysis.category, 'plumbing');
  assert.equal(knAnalysis.inferenceSource, 'local_rule_engine');
  assert.equal(knAnalysis.languageMetadata?.detectedLanguage, 'kn');
  assert.ok(knAnalysis.summary && knAnalysis.summary.includes('Floor 2'));

  const teAnalysis = analyzeComplaintLocally({
    complaintId: 'cmp-te-1',
    complaintText: 'లిఫ్ట్ ఆగిపోయింది',
    inputModality: 'text',
    context: makeContext({ language: 'te' }),
    nowIso: NOW_ISO,
  });
  assert.equal(teAnalysis.category, 'lift_elevator');
  assert.equal(teAnalysis.languageMetadata?.detectedLanguage, 'te');
});

test('D6-3: Predictive engine & Adaptive Brain isolate maintenance history and detect repeated equipment patterns', () => {
  const ctx = makeContext();
  const complaints: HistoricalComplaintRecord[] = Array.from({ length: 5 }, (_, i) => ({
    complaintId: `c-${i}`,
    organizationId: ORG_A,
    buildingId: BLD_A,
    buildingType: 'apartment',
    category: i < 3 ? 'lift_elevator' : 'plumbing',
    urgency: i === 0 ? 'emergency' : 'medium',
    summaryText: `Issue ${i}`,
    createdAt: `2026-12-0${i + 1}T10:00:00.000Z`,
  }));

  const maintenanceHistory: HistoricalMaintenanceRecord[] = [
    {
      workOrderId: 'wo-1',
      organizationId: ORG_A,
      buildingId: BLD_A,
      category: 'lift_elevator',
      priority: 'high',
      status: 'completed',
      title: 'Lift door relay repair',
      createdAt: '2026-12-02T10:00:00.000Z',
    },
    {
      workOrderId: 'wo-2',
      organizationId: ORG_A,
      buildingId: BLD_A,
      category: 'lift_elevator',
      priority: 'high',
      status: 'open',
      title: 'Lift controller fault again',
      createdAt: '2026-12-05T10:00:00.000Z',
    },
    // Foreign building & foreign org work orders — MUST be isolated out
    {
      workOrderId: 'wo-foreign-bld',
      organizationId: ORG_A,
      buildingId: BLD_B,
      category: 'electrical',
      priority: 'emergency',
      status: 'open',
      title: 'Foreign building panel fault',
      createdAt: '2026-12-05T10:00:00.000Z',
    },
    {
      workOrderId: 'wo-foreign-org',
      organizationId: ORG_B,
      buildingId: BLD_A,
      category: 'electrical',
      priority: 'emergency',
      status: 'open',
      title: 'Foreign org fault',
      createdAt: '2026-12-05T10:00:00.000Z',
    },
  ];

  const brain = runAdaptiveBrain({
    context: ctx,
    historicalComplaints: complaints,
    maintenanceHistory,
    nowIso: NOW_ISO,
  });

  assert.equal(brain.isolatedMaintenanceCount, 2);
  assert.equal(brain.predictiveIntelligence.status, 'ready');
  if (brain.predictiveIntelligence.status === 'ready') {
    assert.equal(brain.predictiveIntelligence.trendSummary.maintenanceRecordCount, 2);
    assert.ok(
      brain.predictiveIntelligence.insights.some(
        (i) => i.patternType === 'preventive_maintenance' && i.affectedCategory === 'lift_elevator'
      )
    );
    assert.ok(['elevated', 'high'].includes(brain.predictiveIntelligence.riskLevel));
  }

  // Configurable minimumRequiredRecords threshold gates insufficient data honestly
  const gated = runPredictiveBuildingIntelligence(ctx, complaints, {
    minimumRequiredRecords: 10,
    nowIso: NOW_ISO,
  });
  assert.equal(gated.status, 'insufficient_data');
});

test('D6-4: AdaptiveDecision always includes explicit limitations and mandatory human approval', () => {
  const analysis = analyzeComplaintLocally({
    complaintId: 'cmp-lim-1',
    complaintText: 'Electrical sparking in basement distribution board',
    inputModality: 'text',
    context: makeContext(),
    nowIso: NOW_ISO,
  });
  const dec = buildDecisionFromComplaintAnalysis(analysis, NOW_ISO);
  assert.equal(dec.decision.requiresHumanApproval, true);
  assert.equal(dec.decision.status, 'pending_approval');
  assert.ok(dec.decision.limitations && dec.decision.limitations.length > 10);
  assert.match(dec.decision.limitations, /local deterministic rules|human approval/i);
});

test('D6-5: Adaption proxy contract scrubs PII and falls back cleanly when unconfigured or unavailable', async () => {
  assert.equal(BUILDING_COMPLAINT_TARGET_DATASET.datasetName, 'Building Complaint Target');
  assert.equal(BUILDING_COMPLAINT_TARGET_DATASET.piiScrubbingRequired, true);

  const sanitized = prepareSanitizedProxyComplaintPayload({
    complaintId: 'cmp-pii-1',
    complaintText: 'Contact rahul@example.com or +91 9876543210 about Flat A-402 water leak',
    inputModality: 'text',
    area: 'Flat A-402',
  });
  assert.equal(sanitized.piiScrubbed, true);
  assert.doesNotMatch(sanitized.complaintText, /rahul@example\.com/);
  assert.doesNotMatch(sanitized.complaintText, /9876543210/);

  // 1. Unconfigured client falls back to local deterministic analysis
  const unconfigured = new AdaptionClient({ endpointUrl: null, modelId: null });
  const res1 = await analyzeComplaintWithSafeFallback(
    {
      complaintId: 'cmp-fb-1',
      complaintText: 'Water pipe leaking in corridor',
      inputModality: 'text',
      context: makeContext(),
      nowIso: NOW_ISO,
    },
    unconfigured
  );
  assert.equal(res1.inferenceSource, 'local_rule_engine');
  assert.equal(res1.fallbackTriggered, true);
  assert.equal(res1.result.category, 'plumbing');

  // 2. Configured client with failing proxy falls back safely instead of crashing
  const failingClient = new AdaptionClient(
    { endpointUrl: 'https://proxy.invalid.local', modelId: 'bct-v1' },
    {
      fetchImpl: async () => {
        throw new Error('ECONNREFUSED');
      },
    }
  );
  const res2 = await analyzeComplaintWithSafeFallback(
    {
      complaintId: 'cmp-fb-2',
      complaintText: 'Elevator stuck on 4th floor',
      inputModality: 'text',
      context: makeContext(),
      nowIso: NOW_ISO,
    },
    failingClient
  );
  assert.equal(res2.inferenceSource, 'local_rule_engine');
  assert.equal(res2.fallbackTriggered, true);
  assert.match(res2.fallbackReason ?? '', /fell back to local deterministic analysis/i);
  assert.equal(res2.result.category, 'lift_elevator');
});

test('D6-6: Supabase intelligenceService enforces org/building scoping and handles 42501 RLS errors', async () => {
  const capturedScopes: Array<{ table: string; org?: unknown; bld?: unknown }> = [];
  const mockClient = {
    from(table: string) {
      const scope: { table: string; org?: unknown; bld?: unknown } = { table };
      capturedScopes.push(scope);
      const chain: Record<string, unknown> = {
        select() {
          return chain;
        },
        update() {
          return chain;
        },
        eq(col: string, val: unknown) {
          if (col === 'organization_id') scope.org = val;
          if (col === 'building_id') scope.bld = val;
          return chain;
        },
        order() {
          return chain;
        },
        limit() {
          return Promise.resolve({ data: [], error: null });
        },
        single() {
          return Promise.resolve({
            data: null,
            error: { code: '42501', message: 'permission denied by RLS' },
          });
        },
      };
      return chain;
    },
  } as unknown as SupabaseClient;

  const snap = await fetchBuildingIntelligenceInputs(ORG_A, BLD_A, 'apartment', mockClient);
  assert.equal(snap.ok, true);
  assert.equal(capturedScopes.length, 5);
  assert.ok(capturedScopes.every((s) => s.org === ORG_A));

  // Unauthorized review surfaces clean 42501 RLS error
  const denied = await reviewPersistedAdaptiveDecision(
    ORG_A,
    BLD_A,
    DEC_1,
    {
      status: 'approved',
      reviewedByUserId: USER_1,
      reviewedByRole: 'building_manager',
    },
    mockClient
  );
  assert.equal(denied.ok, false);
  assert.equal(denied.code, '42501');
  assert.match(denied.error ?? '', /Row Level Security/i);
});

test('D6-7: Static security audit confirms zero secret keys in new D6 files', () => {
  const files = [
    'src/features/intelligence/engine/multilingual.ts',
    'src/services/bms/intelligenceService.ts',
    'src/services/adaption/proxyContract.ts',
    'src/features/intelligence/IntelligenceDashboardPage.tsx',
  ];
  for (const rel of files) {
    const content = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.doesNotMatch(content, /service_role/i, `Forbidden service_role in ${rel}`);
    assert.doesNotMatch(content, /sb_secret_/i, `Forbidden sb_secret_ in ${rel}`);
  }
});
