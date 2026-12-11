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
  createProxyServer,
  extractResponsesApiText,
  parseAndValidateAiClassification,
  scrubPiiText,
  verifySupabaseJwt,
} from '../server/adaption-proxy.mjs';
import {
  PRODUCTION_ALLOWED_ORIGIN,
  createEdgeHandler,
} from '../supabase/functions/adaption-complaint-analyze/index.ts';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ADAPTION_EDGE_FUNCTION_NAME,
  analyzeComplaintWithHostedAi,
} from '../src/services/bms/complaintService.ts';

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
