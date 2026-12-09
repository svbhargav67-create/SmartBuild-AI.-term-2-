/**
 * Isolated automated unit tests for Phase A (Adaption client, PII-safe JSONL exporter,
 * and model evaluation helpers). These test fixtures are NEVER displayed as customer data.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { AdaptionClient } from '../src/services/adaption/adaptionClient.ts';
import { AdaptionClientError } from '../src/services/adaption/types.ts';
import {
  exportComplaintsToAdaptionJsonl,
  sanitizeTextForDataset,
} from '../src/services/adaption/datasetExporter.ts';
import {
  hasVerifiedModelImprovement,
  type AdaptiveContext,
  type ModelEvaluationRun,
} from '../src/types/intelligence.ts';

const TEST_CONTEXT: AdaptiveContext = {
  organizationId: 'test-org-id',
  buildingId: 'test-building-id',
  buildingName: 'Test Fixture Tower',
  buildingType: 'apartment',
  userRole: 'building_manager',
  language: 'en',
  capturedAt: '2026-12-07T10:00:00.000Z',
};

test('AdaptionClient reports Not Configured when env values are missing', () => {
  const client = new AdaptionClient({ endpointUrl: null, modelId: null });
  const status = client.getStatus();
  assert.equal(status.configured, false);
  assert.equal(status.status, 'not_configured');
  assert.equal(status.label, 'Not Configured');
});

test('AdaptionClient throws NOT_CONFIGURED without calling fetch when unconfigured', async () => {
  let fetchCalled = false;
  const client = new AdaptionClient(
    { endpointUrl: null, modelId: null },
    {
      fetchImpl: (async () => {
        fetchCalled = true;
        return new Response('{}');
      }) as typeof fetch,
    }
  );

  await assert.rejects(
    () => client.invokeModel('complaint_analysis', TEST_CONTEXT, { text: 'test' }),
    (err: unknown) => err instanceof AdaptionClientError && err.code === 'NOT_CONFIGURED'
  );
  assert.equal(fetchCalled, false);
});

test('AdaptionClient handles network and HTTP errors honestly', async () => {
  const failingNetworkClient = new AdaptionClient(
    { endpointUrl: 'https://example.invalid/proxy', modelId: 'fixture-model' },
    {
      fetchImpl: (async () => {
        throw new Error('ECONNREFUSED');
      }) as typeof fetch,
    }
  );

  await assert.rejects(
    () => failingNetworkClient.invokeModel('complaint_analysis', TEST_CONTEXT, { text: 'test' }),
    (err: unknown) => err instanceof AdaptionClientError && err.code === 'NETWORK_ERROR'
  );

  const failingHttpClient = new AdaptionClient(
    { endpointUrl: 'https://example.invalid/proxy', modelId: 'fixture-model' },
    {
      fetchImpl: (async () => new Response('Server Error', { status: 503 })) as typeof fetch,
    }
  );

  await assert.rejects(
    () => failingHttpClient.invokeModel('complaint_analysis', TEST_CONTEXT, { text: 'test' }),
    (err: unknown) =>
      err instanceof AdaptionClientError && err.code === 'HTTP_ERROR' && err.httpStatus === 503
  );
});

test('AdaptionClient tags valid responses with inferenceSource = adaption_model', async () => {
  const okClient = new AdaptionClient(
    { endpointUrl: 'https://example.invalid/proxy', modelId: 'adaption-v1' },
    {
      fetchImpl: (async () =>
        new Response(JSON.stringify({ result: { category: 'plumbing' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })) as typeof fetch,
    }
  );

  const res = await okClient.invokeModel<{ text: string }, { category: string }>(
    'complaint_analysis',
    TEST_CONTEXT,
    { text: 'Pipe leaking' }
  );

  assert.equal(res.inferenceSource, 'adaption_model');
  assert.equal(res.modelIdentifier, 'adaption-v1');
  assert.equal(res.result.category, 'plumbing');
});

test('datasetExporter scrubs PII and exports verified JSONL records only', () => {
  const clean = sanitizeTextForDataset(
    'Water leak in Flat 402, call me at +91 9876543210 or test.user@example.com'
  );
  assert.equal(clean.redactionCount, 3);
  assert.ok(!clean.sanitizedText.includes('402'));
  assert.ok(!clean.sanitizedText.includes('9876543210'));
  assert.ok(!clean.sanitizedText.includes('test.user@example.com'));

  const exported = exportComplaintsToAdaptionJsonl([
    {
      complaintText: 'Water leaking near Room B-12, contact resident@example.com',
      language: 'en',
      buildingType: 'hostel',
      analysis: {
        category: 'plumbing',
        urgency: 'high',
        explanation: 'Active leak reported in residential wing.',
        recommendedAction: 'Dispatch plumber to shut off valve and inspect pipe.',
        confidence: 0.91,
      },
      feedback: {
        verifiedCategory: 'plumbing',
        verifiedUrgency: 'high',
        wasRecommendationHelpful: true,
        verifiedResolutionAction: 'Replaced damaged elbow joint.',
        resolutionNotes: 'Fixed within 2 hours.',
        isVerified: true,
        submittedAt: '2026-12-07T10:30:00.000Z',
      },
    },
    {
      complaintText: 'Unverified draft complaint',
      language: 'en',
      buildingType: 'hostel',
      analysis: {
        category: 'other',
        urgency: 'low',
        explanation: 'Draft',
        recommendedAction: 'Review',
        confidence: 0.4,
      },
      feedback: {
        verifiedCategory: 'other',
        verifiedUrgency: 'low',
        wasRecommendationHelpful: false,
        verifiedResolutionAction: 'Pending',
        isVerified: false,
        submittedAt: '2026-12-07T10:35:00.000Z',
      },
    },
  ]);

  assert.equal(exported.exportedCount, 1);
  assert.equal(exported.skippedUnverifiedCount, 1);
  assert.ok(exported.piiRedactionsCount >= 2);

  const lines = exported.jsonl.split('\n');
  assert.equal(lines.length, 1);
  const parsed = JSON.parse(lines[0]);
  assert.equal(parsed.output.category, 'plumbing');
  assert.equal(parsed.output.urgency, 'high');
  assert.ok(!parsed.input.complaintText.includes('resident@example.com'));
  assert.ok(!parsed.input.complaintText.includes('B-12'));
});

test('hasVerifiedModelImprovement requires real positive delta over baseline', () => {
  const noBaseline: ModelEvaluationRun = {
    evaluationId: 'eval-1',
    modelIdentifier: 'm1',
    modelVersion: '1.0',
    datasetVersion: 'd1',
    evaluationDatasetSize: 100,
    accuracy: 0.85,
    precision: 0.84,
    recall: 0.86,
    f1Score: 0.85,
    baselineComparison: null,
    evaluatedAt: '2026-12-07T10:00:00.000Z',
  };
  assert.equal(hasVerifiedModelImprovement(noBaseline), false);

  const improved: ModelEvaluationRun = {
    ...noBaseline,
    evaluationId: 'eval-2',
    f1Score: 0.9,
    baselineComparison: {
      baselineModelVersion: '0.9',
      baselineAccuracy: 0.85,
      baselinePrecision: 0.84,
      baselineRecall: 0.86,
      baselineF1Score: 0.85,
      accuracyDelta: 0.04,
      f1Delta: 0.05,
      demonstratesImprovement: true,
    },
  };
  assert.equal(hasVerifiedModelImprovement(improved), true);
});
