/**
 * SmartBuild AI — Hosted Adaption Gemma (`gemma-4-26b-a4b-it`) Integration Tests
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  DEFAULT_ADAPTION_ENDPOINT,
  DEFAULT_ADAPTION_MODEL,
  MAX_BODY_BYTES,
  MAX_TITLE_LENGTH,
  analyzeWithAdaptionApi,
  buildAdaptionPrompt,
  createProxyServer,
  detectComplaintLanguageFromText,
  extractResponsesApiText,
  parseAndValidateAiClassification,
  scrubPiiText,
  verifySupabaseJwt,
} from '../server/adaption-proxy.mjs';
import {
  PRODUCTION_ALLOWED_ORIGIN,
  buildEdgeComplaintPrompt,
  createEdgeHandler,
  detectEdgeComplaintLanguage,
} from '../supabase/functions/adaption-complaint-analyze/index.ts';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ADAPTION_EDGE_FUNCTION_NAME,
  analyzeComplaintWithHostedAi,
  resolveAiProxyStatus,
} from '../src/services/bms/complaintService.ts';
import { detectComplaintLanguage } from '../src/features/intelligence/engine/multilingual.ts';
import type { SupportedLanguageCode } from '../src/types/ai.ts';

test('AI-1: PII scrubber removes email, phone, and flat/unit numbers before external AI call', () => {
  const res = scrubPiiText(
    'Resident john.doe@example.com (+91 9876543210) reported pipe burst in Flat A-101'
  );
  assert.equal(res.redactionCount >= 3, true);
  assert.doesNotMatch(res.sanitizedText, /john\.doe@example\.com/);
  assert.doesNotMatch(res.sanitizedText, /9876543210/);
  assert.doesNotMatch(res.sanitizedText, /Flat A-101/i);
});

test('AI-2: Responses API extractor & strict JSON validator normalize Gemma output cleanly', () => {
  const sampleResponsesPayload = {
    output: [
      {
        type: 'message',
        content: [
          {
            type: 'output_text',
            text: '```json\n{"category":"plumbing","priority":"CRITICAL","urgency":"emergency","summary":"Burst main pipe flooding corridor.","recommendedActions":["Shut off riser valve","Dispatch emergency plumber"],"escalationRequired":true,"escalationReason":"Active water flooding risk","explanation":"Burst water pipe requires immediate intervention."}\n```',
          },
        ],
      },
    ],
  };

  const extracted = extractResponsesApiText(sampleResponsesPayload);
  assert.ok(extracted);

  const parsed = parseAndValidateAiClassification(extracted, DEFAULT_ADAPTION_MODEL);
  assert.equal(parsed.category, 'plumbing');
  assert.equal(parsed.priority, 'CRITICAL');
  assert.equal(parsed.urgency, 'emergency');
  assert.equal(parsed.escalationRequired, true);
  assert.equal(parsed.recommendedActions.length, 2);
  assert.equal(parsed.inferenceSource, 'adaption_model');
  assert.equal(parsed.modelIdentifier, 'gemma-4-26b-a4b-it');
});

test('AI-3: analyzeWithAdaptionApi targets Adaption hosted Gemma endpoint with Bearer auth', async () => {
  let capturedUrl = '';
  let capturedAuth = '';
  let capturedBody: Record<string, unknown> = {};

  const mockFetch = (async (url: string, init?: RequestInit) => {
    capturedUrl = String(url);
    capturedAuth = String((init?.headers as Record<string, string>)?.Authorization ?? '');
    capturedBody = JSON.parse(String(init?.body ?? '{}'));
    return new Response(
      JSON.stringify({
        output_text: JSON.stringify({
          category: 'electrical',
          priority: 'HIGH',
          urgency: 'high',
          summary: 'Sparking distribution breaker on Floor 2.',
          recommendedActions: ['Isolate Floor 2 breaker', 'Dispatch licensed electrician'],
          escalationRequired: true,
          escalationReason: 'Electrical fire hazard',
          explanation: 'Sparking electrical equipment is high safety risk.',
        }),
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as unknown as typeof fetch;

  const result = await analyzeWithAdaptionApi(
    {
      title: 'Sparking panel',
      description: 'Email me at test@example.com — sparks near Flat B-202',
      buildingType: 'apartment',
      language: 'en',
    },
    { apiKey: 'test-server-only-token', fetchImpl: mockFetch }
  );

  assert.equal(capturedUrl, DEFAULT_ADAPTION_ENDPOINT);
  assert.equal(capturedAuth, 'Bearer test-server-only-token');
  assert.equal(capturedBody.model, 'gemma-4-26b-a4b-it');
  assert.doesNotMatch(String(capturedBody.input), /test@example\.com/);
  assert.equal(result.category, 'electrical');
  assert.equal(result.priority, 'HIGH');
  assert.equal(result.piiScrubbed, true);
});

test('AI-4: End-to-end HTTP proxy + frontend analyzeComplaintWithHostedAi + deterministic fallback', async () => {
  const mockUpstreamFetch = (async () =>
    new Response(
      JSON.stringify({
        output_text: JSON.stringify({
          category: 'lift_elevator',
          priority: 'HIGH',
          urgency: 'high',
          summary: 'Lift B door sensor stuck on Floor 2.',
          recommendedActions: ['Take Lift B out of service', 'Call OEM elevator technician'],
          escalationRequired: true,
          escalationReason: 'Passenger safety concern',
          explanation: 'Malfunctioning elevator door sensor.',
        }),
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as unknown as typeof fetch;

  const server = createProxyServer({
    apiKey: 'test-proxy-key',
    fetchImpl: mockUpstreamFetch,
    verifyJwt: async (token: string) =>
      token === 'valid-test-supabase-jwt-token-12345'
        ? { valid: true, userId: 'test-user-1' }
        : { valid: false, statusCode: 401, code: 'INVALID_TOKEN', error: 'Invalid JWT.' },
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. Health check never leaks API key
    const healthResp = await fetch(`${baseUrl}/api/health`);
    const healthJson = (await healthResp.json()) as Record<string, unknown>;
    assert.equal(healthResp.status, 200);
    assert.equal(healthJson.model, 'gemma-4-26b-a4b-it');
    assert.equal(healthJson.configured, true);
    assert.doesNotMatch(JSON.stringify(healthJson), /test-proxy-key/);

    // 2. Missing JWT rejected with 401
    const noJwtResp = await fetch(`${baseUrl}/api/complaints/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Lift stuck', description: 'Stopped at floor 2' }),
    });
    assert.equal(noJwtResp.status, 401);

    // 3. Invalid JWT rejected with 401
    const badJwtResp = await fetch(`${baseUrl}/api/complaints/analyze`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer invalid-jwt-token-0000000000000000',
      },
      body: JSON.stringify({ title: 'Lift stuck', description: 'Stopped at floor 2' }),
    });
    assert.equal(badJwtResp.status, 401);

    // 4. Frontend service passes valid JWT and gets live adaption_model response
    const aiRes = await analyzeComplaintWithHostedAi(
      {
        title: 'Lift B stuck',
        description: 'Door sensor fails to close on Floor 2',
        buildingType: 'apartment',
        language: 'en',
      },
      {
        proxyUrl: `${baseUrl}/api/complaints/analyze`,
        accessToken: 'valid-test-supabase-jwt-token-12345',
      }
    );
    assert.equal(aiRes.inferenceSource, 'adaption_model');
    assert.equal(aiRes.modelIdentifier, 'gemma-4-26b-a4b-it');
    assert.equal(aiRes.priority, 'HIGH');
    assert.equal(aiRes.escalationRequired, true);
    assert.equal(aiRes.fallbackTriggered, false);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  // 5. When proxy is unavailable, frontend cleanly falls back to local_rule_engine
  const fallbackRes = await analyzeComplaintWithHostedAi(
    {
      title: 'Water pipe leaking',
      description: 'Kitchen sink pipe leaking water',
      buildingType: 'apartment',
      language: 'en',
    },
    {
      proxyUrl: 'http://127.0.0.1:1/unreachable',
      accessToken: 'valid-test-supabase-jwt-token-12345',
      fetchImpl: (async () => {
        throw new Error('ECONNREFUSED');
      }) as unknown as typeof fetch,
    }
  );
  assert.equal(fallbackRes.inferenceSource, 'local_rule_engine');
  assert.equal(fallbackRes.fallbackTriggered, true);
  assert.equal(fallbackRes.category, 'plumbing');
});

test('AI-5: Security invariant — ADAPTION_API_KEY never referenced in frontend src/', () => {
  function walk(dir: string, acc: string[] = []): string[] {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, acc);
      else if (/\.(ts|tsx)$/.test(e.name)) acc.push(p);
    }
    return acc;
  }
  for (const f of walk(path.resolve('src'))) {
    const txt = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(txt, /ADAPTION_API_KEY/, `ADAPTION_API_KEY must never appear in ${f}`);
  }
});

test('AI-6: Supabase Edge Function invoke succeeds with authenticated session JWT and publishable API key', async () => {
  let invokedFnName = '';
  let invokedOptions: { body?: unknown; headers?: Record<string, string> } | undefined;

  const mockSupabase = {
    auth: {
      getSession: async () => ({
        data: { session: { access_token: 'sb-jwt-authenticated-user-token-99999' } },
        error: null,
      }),
    },
    functions: {
      invoke: async (fnName: string, opts?: { body?: unknown; headers?: Record<string, string> }) => {
        invokedFnName = fnName;
        invokedOptions = opts;
        return {
          data: {
            ok: true,
            data: {
              category: 'electrical',
              priority: 'CRITICAL',
              urgency: 'emergency',
              summary: 'Main electrical distribution panel sparking in basement.',
              recommendedActions: ['Cut main basement breaker', 'Dispatch emergency electrician'],
              escalationRequired: true,
              escalationReason: 'Active electrical fire hazard',
              explanation: 'Sparking panel requires immediate power isolation.',
              inferenceSource: 'adaption_model',
              modelIdentifier: 'gemma-4-26b-a4b-it',
            },
          },
          error: null,
        };
      },
    },
  } as unknown as SupabaseClient;

  const res = await analyzeComplaintWithHostedAi(
    {
      title: 'Electrical short circuit',
      description: 'Sparks coming from basement panel',
      buildingType: 'apartment',
      language: 'en',
      area: 'Basement',
    },
    {
      clientOverride: mockSupabase,
      supabasePublishableKey: 'sb_publishable_test_project_key',
    }
  );

  assert.equal(invokedFnName, ADAPTION_EDGE_FUNCTION_NAME);
  assert.equal(invokedFnName, 'adaption-complaint-analyze');
  assert.equal(
    invokedOptions?.headers?.Authorization,
    'Bearer sb-jwt-authenticated-user-token-99999'
  );
  assert.equal(invokedOptions?.headers?.apikey, 'sb_publishable_test_project_key');
  assert.deepEqual(invokedOptions?.body, {
    title: 'Electrical short circuit',
    description: 'Sparks coming from basement panel',
    buildingType: 'apartment',
    language: 'en',
    area: 'Basement',
  });
  assert.equal(res.inferenceSource, 'adaption_model');
  assert.equal(res.modelIdentifier, 'gemma-4-26b-a4b-it');
  assert.equal(res.category, 'electrical');
  assert.equal(res.priority, 'CRITICAL');
  assert.equal(res.urgency, 'emergency');
  assert.equal(res.escalationRequired, true);
  assert.equal(res.fallbackTriggered, false);
});

test('AI-7: Missing authentication skips Edge Function invoke and returns deterministic fallback', async () => {
  let invokeCalled = false;

  const mockSupabase = {
    auth: {
      getSession: async () => ({
        data: { session: null },
        error: null,
      }),
    },
    functions: {
      invoke: async () => {
        invokeCalled = true;
        return { data: null, error: null };
      },
    },
  } as unknown as SupabaseClient;

  const res = await analyzeComplaintWithHostedAi(
    {
      title: 'Water leakage',
      description: 'Bathroom pipe leaking continuously',
      buildingType: 'apartment',
      language: 'en',
    },
    {
      clientOverride: mockSupabase,
      supabasePublishableKey: 'sb_publishable_test_project_key',
    }
  );

  assert.equal(invokeCalled, false);
  assert.equal(res.inferenceSource, 'local_rule_engine');
  assert.equal(res.fallbackTriggered, true);
  assert.match(res.fallbackReason ?? '', /Authenticated Supabase session required/i);
  assert.equal(res.category, 'plumbing');
});

test('AI-8: Invalid Edge Function response triggers deterministic local fallback', async () => {
  const mockSupabase = {
    auth: {
      getSession: async () => ({
        data: { session: { access_token: 'sb-jwt-authenticated-user-token-99999' } },
        error: null,
      }),
    },
    functions: {
      invoke: async () => ({
        data: {
          ok: true,
          data: {
            category: 'unknown_invalid_category',
            summary: '',
          },
        },
        error: null,
      }),
    },
  } as unknown as SupabaseClient;

  const res = await analyzeComplaintWithHostedAi(
    {
      title: 'Lift stuck on floor 3',
      description: 'Elevator doors will not open',
      buildingType: 'apartment',
      language: 'en',
    },
    {
      clientOverride: mockSupabase,
      supabasePublishableKey: 'sb_publishable_test_project_key',
    }
  );

  assert.equal(res.inferenceSource, 'local_rule_engine');
  assert.equal(res.fallbackTriggered, true);
  assert.match(res.fallbackReason ?? '', /Incomplete or invalid classification payload/i);
  assert.equal(res.category, 'lift_elevator');
});

test('AI-9: Network failure during Edge Function invoke triggers deterministic local fallback', async () => {
  const mockSupabase = {
    auth: {
      getSession: async () => ({
        data: { session: { access_token: 'sb-jwt-authenticated-user-token-99999' } },
        error: null,
      }),
    },
    functions: {
      invoke: async () => {
        throw new Error('Failed to send a request to the Edge Function');
      },
    },
  } as unknown as SupabaseClient;

  const res = await analyzeComplaintWithHostedAi(
    {
      title: 'Wi-Fi failure',
      description: 'Hostel floor 2 internet router is completely offline',
      buildingType: 'hostel',
      language: 'en',
    },
    {
      clientOverride: mockSupabase,
      supabasePublishableKey: 'sb_publishable_test_project_key',
    }
  );

  assert.equal(res.inferenceSource, 'local_rule_engine');
  assert.equal(res.fallbackTriggered, true);
  assert.match(res.fallbackReason ?? '', /Failed to send a request to the Edge Function/i);
  assert.equal(res.category, 'internet_wifi');
});

function createEdgeTestEnv(overrides: Record<string, string | undefined> = {}) {
  const values: Record<string, string | undefined> = {
    ADAPTION_API_KEY: 'super-secret-adaption-key-99999999',
    SUPABASE_URL: 'https://djtbdkajjeamtgmznmcg.supabase.co',
    SUPABASE_ANON_KEY: 'sb_publishable_test_anon_key',
    ...overrides,
  };
  return (key: string) => values[key];
}

test('AI-10: Edge Function restricts production CORS strictly to Vercel origin and preserves OPTIONS preflight', async () => {
  const handler = createEdgeHandler({
    envGet: createEdgeTestEnv(),
    fetchImpl: (async () => new Response('{}', { status: 200 })) as unknown as typeof fetch,
  });

  // Allowed production origin OPTIONS preflight succeeds
  const allowedPreflight = await handler(
    new Request('https://djtbdkajjeamtgmznmcg.supabase.co/functions/v1/adaption-complaint-analyze', {
      method: 'OPTIONS',
      headers: { Origin: PRODUCTION_ALLOWED_ORIGIN },
    })
  );
  assert.equal(allowedPreflight.status, 204);
  assert.equal(
    allowedPreflight.headers.get('access-control-allow-origin'),
    'https://smart-build-ai-term-2.vercel.app'
  );
  assert.notEqual(allowedPreflight.headers.get('access-control-allow-origin'), '*');
  assert.equal(allowedPreflight.headers.get('vary'), 'Origin');

  // Disallowed origins blocked on both OPTIONS and POST without Access-Control-Allow-Origin
  for (const badOrigin of [
    'https://evil.example',
    'https://smart-build-ai-term-2.vercel.app.evil.com',
    'http://localhost:5173',
  ]) {
    const blockedOptions = await handler(
      new Request('https://djtbdkajjeamtgmznmcg.supabase.co/functions/v1/adaption-complaint-analyze', {
        method: 'OPTIONS',
        headers: { Origin: badOrigin },
      })
    );
    assert.equal(blockedOptions.status, 403);
    assert.equal(blockedOptions.headers.get('access-control-allow-origin'), null);

    const blockedPost = await handler(
      new Request('https://djtbdkajjeamtgmznmcg.supabase.co/functions/v1/adaption-complaint-analyze', {
        method: 'POST',
        headers: { Origin: badOrigin, Authorization: 'Bearer valid-supabase-jwt-token-123456' },
        body: JSON.stringify({ title: 'Water leak', description: 'Pipe leaking in corridor' }),
      })
    );
    assert.equal(blockedPost.status, 403);
    assert.equal(blockedPost.headers.get('access-control-allow-origin'), null);
  }
});

test('AI-11: Edge Function enforces mandatory Supabase JWT authentication and auth timeout', async () => {
  let fetchCalled = false;
  const authMockFetch = (async (url: string, init?: RequestInit) => {
    fetchCalled = true;
    const auth = (init?.headers as Record<string, string>)?.Authorization;
    if (String(url).endsWith('/auth/v1/user')) {
      if (auth === 'Bearer expired-jwt-token-00000000000000') {
        return new Response(JSON.stringify({ msg: 'expired' }), { status: 401 });
      }
      if (auth === 'Bearer slow-auth-jwt-token-000000000000') {
        return await new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const abortErr = new Error('Aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          });
        });
      }
    }
    return new Response('{}', { status: 500 });
  }) as unknown as typeof fetch;

  const handler = createEdgeHandler({
    envGet: createEdgeTestEnv(),
    fetchImpl: authMockFetch,
    authTimeoutMs: 25,
  });

  // Missing Authorization header
  const noAuth = await handler(
    new Request('https://djtbdkajjeamtgmznmcg.supabase.co/functions/v1/adaption-complaint-analyze', {
      method: 'POST',
      headers: { Origin: PRODUCTION_ALLOWED_ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Water leak', description: 'Pipe leaking in corridor' }),
    })
  );
  assert.equal(noAuth.status, 401);
  assert.equal(fetchCalled, false);

  // Malformed token containing whitespace rejected before network call
  const malformed = await handler(
    new Request('https://djtbdkajjeamtgmznmcg.supabase.co/functions/v1/adaption-complaint-analyze', {
      method: 'POST',
      headers: {
        Origin: PRODUCTION_ALLOWED_ORIGIN,
        Authorization: 'Bearer bad token with spaces 1234567890',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'Water leak', description: 'Pipe leaking in corridor' }),
    })
  );
  assert.equal(malformed.status, 401);
  assert.equal(fetchCalled, false);

  // Invalid / expired JWT rejected by GoTrue
  const expired = await handler(
    new Request('https://djtbdkajjeamtgmznmcg.supabase.co/functions/v1/adaption-complaint-analyze', {
      method: 'POST',
      headers: {
        Origin: PRODUCTION_ALLOWED_ORIGIN,
        Authorization: 'Bearer expired-jwt-token-00000000000000',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'Water leak', description: 'Pipe leaking in corridor' }),
    })
  );
  assert.equal(expired.status, 401);
  assert.equal(fetchCalled, true);

  // Slow Supabase auth request times out cleanly with 504
  const timedOut = await handler(
    new Request('https://djtbdkajjeamtgmznmcg.supabase.co/functions/v1/adaption-complaint-analyze', {
      method: 'POST',
      headers: {
        Origin: PRODUCTION_ALLOWED_ORIGIN,
        Authorization: 'Bearer slow-auth-jwt-token-000000000000',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'Water leak', description: 'Pipe leaking in corridor' }),
    })
  );
  assert.equal(timedOut.status, 504);
  const timedOutJson = (await timedOut.json()) as { code?: string };
  assert.equal(timedOutJson.code, 'AUTH_TIMEOUT');
});

test('AI-12: Edge Function enforces strict request body size limits (Content-Length and streamed payload)', async () => {
  const validAuthFetch = (async () =>
    new Response(JSON.stringify({ id: 'user-123' }), { status: 200 })) as unknown as typeof fetch;

  const handler = createEdgeHandler({
    envGet: createEdgeTestEnv(),
    fetchImpl: validAuthFetch,
    maxBodyBytes: 256,
  });

  // Oversized Content-Length header
  const bigHeaderResp = await handler(
    new Request('https://djtbdkajjeamtgmznmcg.supabase.co/functions/v1/adaption-complaint-analyze', {
      method: 'POST',
      headers: {
        Origin: PRODUCTION_ALLOWED_ORIGIN,
        Authorization: 'Bearer valid-supabase-jwt-token-123456',
        'Content-Type': 'application/json',
        'Content-Length': '99999',
      },
      body: JSON.stringify({ title: 'Small', description: 'Small description' }),
    })
  );
  assert.equal(bigHeaderResp.status, 413);
  assert.equal(((await bigHeaderResp.json()) as { code?: string }).code, 'PAYLOAD_TOO_LARGE');

  // Oversized actual body exceeding byte cap
  const oversizedPayload = JSON.stringify({
    title: 'Leak',
    description: 'x'.repeat(500),
  });
  const bigBodyResp = await handler(
    new Request('https://djtbdkajjeamtgmznmcg.supabase.co/functions/v1/adaption-complaint-analyze', {
      method: 'POST',
      headers: {
        Origin: PRODUCTION_ALLOWED_ORIGIN,
        Authorization: 'Bearer valid-supabase-jwt-token-123456',
        'Content-Type': 'application/json',
      },
      body: oversizedPayload,
    })
  );
  assert.equal(bigBodyResp.status, 413);
  assert.equal(((await bigBodyResp.json()) as { code?: string }).code, 'PAYLOAD_TOO_LARGE');
});

test('AI-13: Edge Function strictly validates input fields, types, lengths, and allowed enum values', async () => {
  const validAuthFetch = (async () =>
    new Response(JSON.stringify({ id: 'user-123' }), { status: 200 })) as unknown as typeof fetch;

  const handler = createEdgeHandler({
    envGet: createEdgeTestEnv(),
    fetchImpl: validAuthFetch,
  });

  const invalidBodies: unknown[] = [
    ['not', 'an', 'object'],
    { title: 'Water leak', description: 'Pipe burst', injectedRole: 'super_admin' },
    { title: 12345, description: 'Pipe burst' },
    { title: 'A'.repeat(MAX_TITLE_LENGTH + 1), description: 'Pipe burst' },
    { title: 'Pipe burst', description: 'B'.repeat(2_001) },
    { title: 'Pipe burst', description: 'Corridor leak', area: 'C'.repeat(121) },
    { title: 'Hi', description: 'No' },
    { title: 'Pipe burst', description: 'Corridor leak', buildingType: 'spaceship' },
    { title: 'Pipe burst', description: 'Corridor leak', language: 'xx' },
  ];

  for (const payload of invalidBodies) {
    const resp = await handler(
      new Request('https://djtbdkajjeamtgmznmcg.supabase.co/functions/v1/adaption-complaint-analyze', {
        method: 'POST',
        headers: {
          Origin: PRODUCTION_ALLOWED_ORIGIN,
          Authorization: 'Bearer valid-supabase-jwt-token-123456',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      })
    );
    assert.equal(resp.status, 400, `Expected 400 for payload ${JSON.stringify(payload).slice(0, 80)}`);
    const json = (await resp.json()) as { ok?: boolean; code?: string };
    assert.equal(json.ok, false);
    assert.equal(json.code, 'INVALID_INPUT');
  }
});

test('AI-14: Edge Function strictly normalizes AI output, strips injected fields, and rejects invalid model payloads', async () => {
  const mockFetch = (async (url: string) => {
    if (String(url).endsWith('/auth/v1/user')) {
      return new Response(JSON.stringify({ id: 'user-123' }), { status: 200 });
    }
    return new Response(
      JSON.stringify({
        output_text: JSON.stringify({
          category: 'Elevator',
          priority: 'CRITICAL',
          urgency: 'low',
          summary: 'Lift stuck between floors with passenger inside.',
          recommendedActions: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7-should-be-trimmed', 123],
          escalationRequired: true,
          escalationReason: 'Passenger entrapment emergency.',
          explanation: 'Immediate elevator rescue required.',
          inferenceSource: 'spoofed_source',
          injectedAdminFlag: true,
        }),
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as unknown as typeof fetch;

  const handler = createEdgeHandler({
    envGet: createEdgeTestEnv(),
    fetchImpl: mockFetch,
  });

  const okResp = await handler(
    new Request('https://djtbdkajjeamtgmznmcg.supabase.co/functions/v1/adaption-complaint-analyze', {
      method: 'POST',
      headers: {
        Origin: PRODUCTION_ALLOWED_ORIGIN,
        Authorization: 'Bearer valid-supabase-jwt-token-123456',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Lift emergency',
        description: 'Contact test@example.com — trapped in Lift 1 near Flat A-101',
        buildingType: 'apartment',
        language: 'en',
        area: 'Tower A',
      }),
    })
  );

  assert.equal(okResp.status, 200);
  assert.equal(okResp.headers.get('access-control-allow-origin'), PRODUCTION_ALLOWED_ORIGIN);
  const okBody = (await okResp.json()) as { ok: boolean; data: Record<string, unknown> };
  assert.equal(okBody.ok, true);
  assert.equal(okBody.data.category, 'lift_elevator');
  assert.equal(okBody.data.priority, 'CRITICAL');
  assert.equal(okBody.data.urgency, 'emergency');
  assert.equal(okBody.data.inferenceSource, 'adaption_model');
  assert.equal(okBody.data.modelIdentifier, 'gemma-4-26b-a4b-it');
  assert.equal(okBody.data.piiScrubbed, true);
  assert.equal((okBody.data.recommendedActions as string[]).length, 6);
  assert.equal('injectedAdminFlag' in okBody.data, false);

  // Invalid model payload (unknown category) rejected with 502 INVALID_MODEL_OUTPUT
  const badModelHandler = createEdgeHandler({
    envGet: createEdgeTestEnv(),
    fetchImpl: (async (url: string) => {
      if (String(url).endsWith('/auth/v1/user')) {
        return new Response(JSON.stringify({ id: 'user-123' }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          output_text: JSON.stringify({
            category: 'totally_unsupported_category',
            priority: 'HIGH',
            summary: 'Some summary text.',
          }),
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch,
  });

  const badModelResp = await badModelHandler(
    new Request('https://djtbdkajjeamtgmznmcg.supabase.co/functions/v1/adaption-complaint-analyze', {
      method: 'POST',
      headers: {
        Origin: PRODUCTION_ALLOWED_ORIGIN,
        Authorization: 'Bearer valid-supabase-jwt-token-123456',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'Water leak', description: 'Pipe leaking in corridor' }),
    })
  );
  assert.equal(badModelResp.status, 502);
  assert.equal(((await badModelResp.json()) as { code?: string }).code, 'INVALID_MODEL_OUTPUT');
});

test('AI-15: Edge Function enforces AI timeout and never leaks secrets, tokens, or internal errors', async () => {
  // 1. Missing ADAPTION_API_KEY must NOT expose secret env var name
  const unconfiguredHandler = createEdgeHandler({
    envGet: createEdgeTestEnv({ ADAPTION_API_KEY: '' }),
  });
  const unconfiguredResp = await unconfiguredHandler(
    new Request('https://djtbdkajjeamtgmznmcg.supabase.co/functions/v1/adaption-complaint-analyze', {
      method: 'POST',
      headers: {
        Origin: PRODUCTION_ALLOWED_ORIGIN,
        Authorization: 'Bearer valid-supabase-jwt-token-123456',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'Water leak', description: 'Pipe leaking' }),
    })
  );
  assert.equal(unconfiguredResp.status, 503);
  const unconfiguredText = await unconfiguredResp.text();
  assert.doesNotMatch(unconfiguredText, /ADAPTION_API_KEY|SUPABASE_/i);

  // 2. AI request timeout returns 504 AI_TIMEOUT
  const slowAiHandler = createEdgeHandler({
    envGet: createEdgeTestEnv(),
    aiTimeoutMs: 25,
    fetchImpl: (async (url: string, init?: RequestInit) => {
      if (String(url).endsWith('/auth/v1/user')) {
        return new Response(JSON.stringify({ id: 'user-123' }), { status: 200 });
      }
      return await new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const abortErr = new Error('Aborted');
          abortErr.name = 'AbortError';
          reject(abortErr);
        });
      });
    }) as unknown as typeof fetch,
  });

  const timeoutResp = await slowAiHandler(
    new Request('https://djtbdkajjeamtgmznmcg.supabase.co/functions/v1/adaption-complaint-analyze', {
      method: 'POST',
      headers: {
        Origin: PRODUCTION_ALLOWED_ORIGIN,
        Authorization: 'Bearer valid-supabase-jwt-token-123456',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'Water leak', description: 'Pipe leaking in corridor' }),
    })
  );
  assert.equal(timeoutResp.status, 504);
  assert.equal(((await timeoutResp.json()) as { code?: string }).code, 'AI_TIMEOUT');

  // 3. Upstream crash with sensitive internal detail never leaks secret or stack trace
  const leakingCrashHandler = createEdgeHandler({
    envGet: createEdgeTestEnv(),
    fetchImpl: (async (url: string) => {
      if (String(url).endsWith('/auth/v1/user')) {
        return new Response(JSON.stringify({ id: 'user-123' }), { status: 200 });
      }
      throw new Error('ECONNRESET Bearer super-secret-adaption-key-99999999 at /internal/stack.ts:42');
    }) as unknown as typeof fetch,
  });

  const crashResp = await leakingCrashHandler(
    new Request('https://djtbdkajjeamtgmznmcg.supabase.co/functions/v1/adaption-complaint-analyze', {
      method: 'POST',
      headers: {
        Origin: PRODUCTION_ALLOWED_ORIGIN,
        Authorization: 'Bearer valid-supabase-jwt-token-123456',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'Water leak', description: 'Pipe leaking in corridor' }),
    })
  );
  assert.equal(crashResp.status, 502);
  const crashText = await crashResp.text();
  assert.doesNotMatch(crashText, /super-secret-adaption-key|ECONNRESET|stack\.ts|Bearer/i);
});

test('AI-16: Local dev proxy enforces CORS allowlist, auth/AI timeouts, 16KB body cap, strict input validation, and sanitized errors', async () => {
  // 1. Auth timeout in verifySupabaseJwt
  const authTimeoutRes = await verifySupabaseJwt('Bearer valid-token-12345678901234567890', {
    supabaseUrl: 'https://djtbdkajjeamtgmznmcg.supabase.co',
    supabaseKey: 'sb_publishable_test_key',
    authTimeoutMs: 20,
    fetchImpl: (async (_url: string, init?: RequestInit) =>
      await new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const e = new Error('Aborted');
          e.name = 'AbortError';
          reject(e);
        });
      })) as unknown as typeof fetch,
  });
  assert.equal(authTimeoutRes.valid, false);
  assert.equal(authTimeoutRes.statusCode, 504);
  assert.equal(authTimeoutRes.code, 'AUTH_TIMEOUT');

  // 2. Proxy server security controls
  const server = createProxyServer({
    apiKey: 'local-secret-key-do-not-leak',
    verifyJwt: async (token: string) =>
      token === 'valid-local-jwt-token-1234567890'
        ? { valid: true, userId: 'local-user-1' }
        : { valid: false, statusCode: 401, code: 'INVALID_TOKEN' },
    fetchImpl: (async () => {
      throw new Error('Internal failure local-secret-key-do-not-leak stack trace');
    }) as unknown as typeof fetch,
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // Disallowed Origin rejected with 403 and no wildcard CORS
    const badOriginResp = await fetch(`${baseUrl}/api/complaints/analyze`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://malicious.example' },
    });
    assert.equal(badOriginResp.status, 403);
    assert.equal(badOriginResp.headers.get('access-control-allow-origin'), null);

    // Local Vite dev origin OPTIONS preflight succeeds cleanly
    const localPreflight = await fetch(`${baseUrl}/api/complaints/analyze`, {
      method: 'OPTIONS',
      headers: { Origin: 'http://localhost:5173' },
    });
    assert.equal(localPreflight.status, 204);
    assert.equal(localPreflight.headers.get('access-control-allow-origin'), 'http://localhost:5173');

    // Oversized body (> MAX_BODY_BYTES) rejected with 413
    const hugeResp = await fetch(`${baseUrl}/api/complaints/analyze`, {
      method: 'POST',
      headers: {
        Origin: 'http://localhost:5173',
        Authorization: 'Bearer valid-local-jwt-token-1234567890',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'Leak', description: 'a'.repeat(MAX_BODY_BYTES + 200) }),
    });
    assert.equal(hugeResp.status, 413);

    // Invalid enum value rejected with 400
    const badInputResp = await fetch(`${baseUrl}/api/complaints/analyze`, {
      method: 'POST',
      headers: {
        Origin: 'http://localhost:5173',
        Authorization: 'Bearer valid-local-jwt-token-1234567890',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Water leak',
        description: 'Corridor pipe leaking',
        buildingType: 'invalid_type',
      }),
    });
    assert.equal(badInputResp.status, 400);

    // Upstream crash never leaks internal secret or stack trace
    const safeErrResp = await fetch(`${baseUrl}/api/complaints/analyze`, {
      method: 'POST',
      headers: {
        Origin: 'http://localhost:5173',
        Authorization: 'Bearer valid-local-jwt-token-1234567890',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Water leak',
        description: 'Corridor pipe leaking',
        buildingType: 'apartment',
        language: 'en',
      }),
    });
    assert.equal(safeErrResp.status, 502);
    const errText = await safeErrResp.text();
    assert.doesNotMatch(errText, /local-secret-key-do-not-leak|stack trace/i);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  // 3. AI timeout in analyzeWithAdaptionApi
  await assert.rejects(
    () =>
      analyzeWithAdaptionApi(
        {
          title: 'Water leak',
          description: 'Corridor pipe leaking',
          buildingType: 'apartment',
          language: 'en',
        },
        {
          apiKey: 'local-secret-key',
          timeoutMs: 20,
          fetchImpl: (async (_url: string, init?: RequestInit) =>
            await new Promise<Response>((_, reject) => {
              init?.signal?.addEventListener('abort', () => {
                const e = new Error('Aborted');
                e.name = 'AbortError';
                reject(e);
              });
            })) as unknown as typeof fetch,
        }
      ),
    (err: unknown) =>
      typeof err === 'object' &&
      err !== null &&
      (err as { statusCode?: number; code?: string }).statusCode === 504 &&
      (err as { code?: string }).code === 'AI_TIMEOUT'
  );
});

test('AI-17: All five supported languages detect accurately from title/description and generate strict same-language prompts', () => {
  const cases = [
    {
      expectedCode: 'en',
      expectedName: 'English',
      expectedNative: 'English',
      title: 'Water pipe leaking',
      description: 'Main corridor pipe is leaking water on the second floor.',
      declaredLanguage: 'en',
    },
    {
      expectedCode: 'kn',
      expectedName: 'Kannada',
      expectedNative: 'ಕನ್ನಡ',
      title: 'ಲಿಫ್ಟ್ ಕೆಲಸ ಮಾಡುತ್ತಿಲ್ಲ',
      description: 'ಎರಡನೇ ಮಹಡಿಯಲ್ಲಿ ಲಿಫ್ಟ್ ಬಾಗಿಲು ಮುಚ್ಚುತ್ತಿಲ್ಲ ಮತ್ತು ಸಿಲುಕಿಕೊಂಡಿದೆ.',
      declaredLanguage: 'en', // Even when profile defaults to English, Kannada text must win
    },
    {
      expectedCode: 'hi',
      expectedName: 'Hindi',
      expectedNative: 'हिन्दी',
      title: 'पानी की पाइप लीक हो रही है',
      description: 'दूसरी मंजिल के गलियारे में पानी भर रहा है।',
      declaredLanguage: 'en',
    },
    {
      expectedCode: 'ta',
      expectedName: 'Tamil',
      expectedNative: 'தமிழ்',
      title: 'மின்சாரம் தடைபட்டுள்ளது',
      description: 'மூன்றாவது தளத்தில் மின் இணைப்பு பழுதடைந்துள்ளது.',
      declaredLanguage: 'en',
    },
    {
      expectedCode: 'te',
      expectedName: 'Telugu',
      expectedNative: 'తెలుగు',
      title: 'నీటి పైపు లీక్ అవుతోంది',
      description: 'మొదటి అంతస్తులో నీటి పైపు నుండి నీరు కారుతోంది.',
      declaredLanguage: 'en',
    },
  ] as const;

  for (const c of cases) {
    // 1. Both Edge Function and local proxy detect the exact language from title + description
    assert.equal(
      detectEdgeComplaintLanguage(c.title, c.description, c.declaredLanguage),
      c.expectedCode
    );
    assert.equal(
      detectComplaintLanguageFromText(c.title, c.description, c.declaredLanguage),
      c.expectedCode
    );

    // 2. Edge Function prompt enforces strict same-language output and keeps JSON schema enums
    const edgeBuilt = buildEdgeComplaintPrompt({
      title: c.title,
      description: c.description,
      buildingType: 'apartment',
      language: c.declaredLanguage,
    });
    assert.equal(edgeBuilt.detectedLanguage, c.expectedCode);
    assert.match(edgeBuilt.prompt, /STRICT LANGUAGE PRESERVATION REQUIREMENT/);
    assert.ok(edgeBuilt.prompt.includes(`${c.expectedName} (${c.expectedNative}`));
    assert.match(edgeBuilt.prompt, /Do NOT translate the analysis into English/);
    assert.doesNotMatch(edgeBuilt.prompt, /in clear English/i);
    assert.match(edgeBuilt.prompt, /"category": "plumbing" \| "electrical"/);
    assert.match(edgeBuilt.prompt, /"priority": "LOW" \| "MEDIUM" \| "HIGH" \| "CRITICAL"/);

    // 3. Local proxy prompt enforces identical same-language instructions
    const proxyPrompt = buildAdaptionPrompt({
      title: c.title,
      description: c.description,
      buildingType: 'apartment',
      language: c.declaredLanguage,
    });
    assert.match(proxyPrompt, /STRICT LANGUAGE PRESERVATION REQUIREMENT/);
    assert.ok(proxyPrompt.includes(`${c.expectedName} (${c.expectedNative}`));
    assert.match(proxyPrompt, /Do NOT translate the analysis into English/);
    assert.doesNotMatch(proxyPrompt, /in clear English/i);
    assert.match(proxyPrompt, /"category": "plumbing" \| "electrical"/);
  }
});

test('AI-18: Edge Function sends Kannada language-preservation prompt to Gemma and preserves JSON schema and Kannada response', async () => {
  let capturedPrompt = '';
  let capturedModel = '';

  const kannadaSummary = 'ಎರಡನೇ ಮಹಡಿಯಲ್ಲಿ ಲಿಫ್ಟ್ ಬಾಗಿಲು ಸಿಲುಕಿಕೊಂಡಿದೆ, ತುರ್ತು ತಪಾಸಣೆ ಅಗತ್ಯವಿದೆ.';
  const kannadaActions = [
    'ಲಿಫ್ಟ್ ಸೇವೆಯನ್ನು ತಕ್ಷಣ ನಿಲ್ಲಿಸಿ ಸುರಕ್ಷತಾ ಸೂಚನೆ ಹಾಕಿ.',
    'ಅಧಿಕೃತ ಲಿಫ್ಟ್ ತಂತ್ರಜ್ಞರನ್ನು ತಕ್ಷಣ ಕರೆಸಿ.',
  ];
  const kannadaEscalation = 'ಪ್ರಯಾಣಿಕರ ಸುರಕ್ಷತೆಗೆ ಅಪಾಯವಿರುವುದರಿಂದ ಕಟ್ಟಡ ವ್ಯವಸ್ಥಾಪಕರ ತುರ್ತು ಗಮನ ಅಗತ್ಯ.';
  const kannadaExplanation = 'ಲಿಫ್ಟ್ ಬಾಗಿಲು ದೋಷವು ಹೆಚ್ಚಿನ ಸುರಕ್ಷತಾ ಅಪಾಯವನ್ನು ಉಂಟುಮಾಡುತ್ತದೆ.';

  const mockFetch = (async (url: string, init?: RequestInit) => {
    if (String(url).endsWith('/auth/v1/user')) {
      return new Response(JSON.stringify({ id: 'user-kn-1' }), { status: 200 });
    }
    const payload = JSON.parse(String(init?.body ?? '{}')) as { model?: string; input?: string };
    capturedModel = String(payload.model ?? '');
    capturedPrompt = String(payload.input ?? '');
    return new Response(
      JSON.stringify({
        output_text: JSON.stringify({
          category: 'lift_elevator',
          priority: 'HIGH',
          urgency: 'high',
          summary: kannadaSummary,
          recommendedActions: kannadaActions,
          escalationRequired: true,
          escalationReason: kannadaEscalation,
          explanation: kannadaExplanation,
        }),
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as unknown as typeof fetch;

  const handler = createEdgeHandler({
    envGet: createEdgeTestEnv(),
    fetchImpl: mockFetch,
  });

  const resp = await handler(
    new Request('https://djtbdkajjeamtgmznmcg.supabase.co/functions/v1/adaption-complaint-analyze', {
      method: 'POST',
      headers: {
        Origin: PRODUCTION_ALLOWED_ORIGIN,
        Authorization: 'Bearer valid-supabase-jwt-token-123456',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'ಲಿಫ್ಟ್ ಕೆಲಸ ಮಾಡುತ್ತಿಲ್ಲ',
        description: 'ಎರಡನೇ ಮಹಡಿಯಲ್ಲಿ ಲಿಫ್ಟ್ ಬಾಗಿಲು ಮುಚ್ಚುತ್ತಿಲ್ಲ',
        buildingType: 'apartment',
        language: 'en',
      }),
    })
  );

  assert.equal(resp.status, 200);
  assert.equal(capturedModel, 'gemma-4-26b-a4b-it');
  assert.ok(capturedPrompt.includes('Kannada (ಕನ್ನಡ'));
  assert.match(capturedPrompt, /Detected Complaint Language: Kannada \(kn\)/);

  const json = (await resp.json()) as { ok: boolean; data: Record<string, unknown> };
  assert.equal(json.ok, true);
  assert.equal(json.data.category, 'lift_elevator');
  assert.equal(json.data.priority, 'HIGH');
  assert.equal(json.data.urgency, 'high');
  assert.equal(json.data.escalationRequired, true);
  assert.equal(json.data.summary, kannadaSummary);
  assert.deepEqual(json.data.recommendedActions, kannadaActions);
  assert.equal(json.data.escalationReason, kannadaEscalation);
  assert.equal(json.data.explanation, kannadaExplanation);
  assert.equal(json.data.inferenceSource, 'adaption_model');
  assert.equal(json.data.modelIdentifier, 'gemma-4-26b-a4b-it');

  // Verify localized Kannada fallback defaults when optional model fields are omitted
  const localizedFallback = parseAndValidateAiClassification(
    JSON.stringify({
      category: 'plumbing',
      priority: 'HIGH',
      urgency: 'high',
      summary: 'ನೀರಿನ ಪೈಪ್ ಸೋರಿಕೆಯಾಗುತ್ತಿದೆ.',
    }),
    DEFAULT_ADAPTION_MODEL,
    'kn'
  );
  assert.match(localizedFallback.recommendedActions[0], /[\u0C80-\u0CFF]/);
  assert.match(localizedFallback.escalationReason ?? '', /[\u0C80-\u0CFF]/);
  assert.match(localizedFallback.explanation, /[\u0C80-\u0CFF]/);
});

test('AI-19: Mixed-script dominance and declared-language preservation are 100% consistent across frontend, Edge Function, and local proxy', () => {
  const scenarios: Array<{
    label: string;
    title: string;
    description: string;
    declaredLanguage: SupportedLanguageCode;
    expected: SupportedLanguageCode;
  }> = [
    // 1. English with an isolated Kannada word -> must remain English
    {
      label: 'English with isolated Kannada word',
      title: 'Water pipe leaking',
      description: 'Water pipe leaking near ಕಾವೇರಿ block on the second floor.',
      declaredLanguage: 'en',
      expected: 'en',
    },
    // 2. English with an isolated Hindi word -> must remain English
    {
      label: 'English with isolated Hindi word',
      title: 'Electrical fault',
      description: 'Electrical short circuit near गंगा gate on the third floor.',
      declaredLanguage: 'en',
      expected: 'en',
    },
    // 3. Mixed English technical terms + Kannada complaint -> Kannada
    {
      label: 'Mixed English tech words and Kannada description',
      title: 'Floor 2 Wi-Fi router',
      description: 'Floor 2 Wi-Fi router ನಲ್ಲಿ internet ಕೆಲಸ ಮಾಡುತ್ತಿಲ್ಲ.',
      declaredLanguage: 'en',
      expected: 'kn',
    },
    {
      label: 'English title with native Kannada description',
      title: 'Lift issue',
      description: 'ಎರಡನೇ ಮಹಡಿಯ ಕಾರಿಡಾರ್‌ನಲ್ಲಿ ಲಿಫ್ಟ್ ಬಾಗಿಲು ಮುಚ್ಚುತ್ತಿಲ್ಲ.',
      declaredLanguage: 'en',
      expected: 'kn',
    },
    // 4. Native-script detection across all 5 supported languages
    {
      label: 'Native English complaint',
      title: 'Corridor leak',
      description: 'Water pipe leaking on the second floor corridor.',
      declaredLanguage: 'en',
      expected: 'en',
    },
    {
      label: 'Native Kannada complaint (overriding default en)',
      title: 'ನೀರು ಸೋರಿಕೆ',
      description: 'ಎರಡನೇ ಮಹಡಿಯ ಕಾರಿಡಾರ್‌ನಲ್ಲಿ ನೀರು ಸೋರಿಕೆಯಾಗುತ್ತಿದೆ.',
      declaredLanguage: 'en',
      expected: 'kn',
    },
    {
      label: 'Native Hindi complaint (overriding default en)',
      title: 'पानी लीक',
      description: 'दूसरी मंजिल के गलियारे में पानी लीक हो रहा है।',
      declaredLanguage: 'en',
      expected: 'hi',
    },
    {
      label: 'Native Tamil complaint (overriding default en)',
      title: 'தண்ணீர் கசிவு',
      description: 'இரண்டாவது மாடி நடைபாதையில் தண்ணீர் கசிகிறது.',
      declaredLanguage: 'en',
      expected: 'ta',
    },
    {
      label: 'Native Telugu complaint (overriding default en)',
      title: 'నీరు లీక్',
      description: 'రెండో అంతస్తు కారిడార్‌లో నీరు లీక్ అవుతోంది.',
      declaredLanguage: 'en',
      expected: 'te',
    },
    // 5. Latin-only text with explicitly declared Kannada -> preserves Kannada
    {
      label: 'Romanized Kannada with explicit kn declared',
      title: 'Water leak',
      description: 'nanna room alli neeru leak aguttide',
      declaredLanguage: 'kn',
      expected: 'kn',
    },
    // 6. Latin-only text with explicitly declared Hindi -> preserves Hindi
    {
      label: 'Romanized Hindi with explicit hi declared',
      title: 'Paani leak',
      description: 'paani bathroom mein leak ho raha hai',
      declaredLanguage: 'hi',
      expected: 'hi',
    },
    // 7. English default with no explicit non-English language -> stays English (no fake romanized auto-detection)
    {
      label: 'Latin-only text with default en (no explicit non-English selection)',
      title: 'Leak issue',
      description: 'nanna room alli neeru leak aguttide',
      declaredLanguage: 'en',
      expected: 'en',
    },
  ];

  for (const s of scenarios) {
    const frontend = detectComplaintLanguage(`${s.title} ${s.description}`, s.declaredLanguage);
    const edge = detectEdgeComplaintLanguage(s.title, s.description, s.declaredLanguage);
    const proxy = detectComplaintLanguageFromText(s.title, s.description, s.declaredLanguage);

    assert.equal(frontend.detectedLanguage, s.expected, `Frontend mismatch on: ${s.label}`);
    assert.equal(edge, s.expected, `Edge Function mismatch on: ${s.label}`);
    assert.equal(proxy, s.expected, `Local proxy mismatch on: ${s.label}`);
    assert.equal(frontend.detectedLanguage, edge, `Frontend vs Edge drift on: ${s.label}`);
    assert.equal(edge, proxy, `Edge vs Proxy drift on: ${s.label}`);
  }

  // Omitted declaredLanguage defaults cleanly to 'en' on backend layers
  assert.equal(
    detectEdgeComplaintLanguage('Pipe leak', 'Water pipe leaking near ಕಾವೇರಿ block on the second floor.'),
    'en'
  );
  assert.equal(
    detectComplaintLanguageFromText('Pipe leak', 'Water pipe leaking near ಕಾವೇರಿ block on the second floor.'),
    'en'
  );

  // Prompt verification: English with isolated Kannada stays English; explicit kn on Latin preserves Kannada
  const enIsolatedPrompt = buildEdgeComplaintPrompt({
    title: 'Pipe leak',
    description: 'Water pipe leaking near ಕಾವೇರಿ block on the second floor.',
    buildingType: 'apartment',
    language: 'en',
  });
  assert.equal(enIsolatedPrompt.detectedLanguage, 'en');
  assert.match(enIsolatedPrompt.prompt, /Detected Complaint Language: English \(en\)/);

  const knTranslitPrompt = buildEdgeComplaintPrompt({
    title: 'Water leak',
    description: 'nanna room alli neeru leak aguttide',
    buildingType: 'apartment',
    language: 'kn',
  });
  assert.equal(knTranslitPrompt.detectedLanguage, 'kn');
  assert.match(knTranslitPrompt.prompt, /Detected Complaint Language: Kannada \(kn\)/);

  // Honest fallback notice on Latin-script declared non-English text
  const knFrontend = detectComplaintLanguage('nanna room alli neeru leak aguttide', 'kn');
  assert.match(knFrontend.fallbackNotice, /No automatic romanized-language detector/i);
});

test('AI-20: resolveAiProxyStatus honestly reflects Supabase Edge Function architecture without falsifying live connectivity', () => {
  // 1. Production configuration: Supabase configured, VITE_ADAPTION_PROXY_URL unset
  const prod = resolveAiProxyStatus({
    isSupabaseConfigured: true,
    adaptionProxyUrl: null,
  });
  assert.equal(prod.configured, true);
  assert.equal(prod.mode, 'supabase_edge_function');
  assert.equal(prod.statusText, 'Supabase Edge Function');
  assert.equal(prod.tone, 'sky');
  assert.notEqual(prod.statusText, 'Not Configured');
  assert.notEqual(prod.statusText, 'Connected');
  assert.match(prod.detail, new RegExp(ADAPTION_EDGE_FUNCTION_NAME));

  // 2. Explicit custom / local proxy configured (VITE_ADAPTION_PROXY_URL set)
  const custom = resolveAiProxyStatus({
    isSupabaseConfigured: true,
    adaptionProxyUrl: 'http://127.0.0.1:8787/api/complaints/analyze',
  });
  assert.equal(custom.configured, true);
  assert.equal(custom.mode, 'custom_proxy');
  assert.equal(custom.statusText, 'Custom Proxy');
  assert.equal(custom.tone, 'sky');
  assert.notEqual(custom.statusText, 'Connected');

  // 3. Neither Supabase nor custom proxy configured
  const missing = resolveAiProxyStatus({
    isSupabaseConfigured: false,
    adaptionProxyUrl: null,
  });
  assert.equal(missing.configured, false);
  assert.equal(missing.mode, 'not_configured');
  assert.equal(missing.statusText, 'Not Configured');
  assert.equal(missing.tone, 'neutral');

  // 4. Verified live connectivity (only when actual check succeeded on a configured route)
  const verified = resolveAiProxyStatus({
    isSupabaseConfigured: true,
    adaptionProxyUrl: null,
    connectivityCheck: 'connected',
  });
  assert.equal(verified.configured, true);
  assert.equal(verified.mode, 'supabase_edge_function');
  assert.equal(verified.statusText, 'Connected');
  assert.equal(verified.tone, 'emerald');

  // 5. Verified flag cannot claim 'Connected' if no backend route is configured
  const unconfiguredConnected = resolveAiProxyStatus({
    isSupabaseConfigured: false,
    adaptionProxyUrl: null,
    connectivityCheck: 'connected',
  });
  assert.equal(unconfiguredConnected.configured, false);
  assert.equal(unconfiguredConnected.statusText, 'Not Configured');

  // 6. Real connectivity check failed -> Unavailable
  const unavailable = resolveAiProxyStatus({
    isSupabaseConfigured: true,
    adaptionProxyUrl: null,
    connectivityCheck: 'unavailable',
  });
  assert.equal(unavailable.mode, 'unavailable');
  assert.equal(unavailable.statusText, 'Unavailable');
  assert.equal(unavailable.tone, 'amber');
});
