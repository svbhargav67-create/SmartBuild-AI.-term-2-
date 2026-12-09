/**
 * Automated verification of Supabase environment validation and client initialization.
 * Reads real values from `.env.local` without creating any tables, auth, or RLS policies.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { validateSupabaseEnv } from '../src/config/env.ts';
import {
  SupabaseConfigError,
  createValidatedSupabaseClient,
} from '../src/lib/supabase.ts';

function parseEnvFile(filePath: string): Record<string, string> {
  const raw = fs.readFileSync(filePath, 'utf8');
  const result: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const value = trimmed.slice(eqIdx + 1).trim();
    result[key] = value;
  }
  return result;
}

test('.gitignore protects .env.local from being committed', () => {
  const gitignore = fs.readFileSync(path.resolve('.gitignore'), 'utf8');
  assert.ok(gitignore.includes('.env.local'));
});

test('validateSupabaseEnv rejects missing, malformed, and secret keys', () => {
  assert.equal(validateSupabaseEnv(null, null).valid, false);
  assert.equal(validateSupabaseEnv('not-a-url', 'sb_publishable_123').valid, false);
  assert.equal(
    validateSupabaseEnv('https://example.supabase.co', 'sb_secret_forbidden').valid,
    false
  );
  assert.throws(
    () => createValidatedSupabaseClient('https://example.supabase.co', 'sb_secret_forbidden'),
    (err: unknown) => err instanceof SupabaseConfigError
  );
});

test('Supabase client initializes cleanly from .env.local credentials', () => {
  const envLocalPath = path.resolve('.env.local');
  assert.ok(fs.existsSync(envLocalPath), '.env.local must exist');

  const vars = parseEnvFile(envLocalPath);
  const url = vars.VITE_SUPABASE_URL ?? null;
  const key = vars.VITE_SUPABASE_PUBLISHABLE_KEY ?? null;

  const validation = validateSupabaseEnv(url, key);
  assert.equal(validation.valid, true, validation.error ?? 'Expected valid Supabase env');

  const client = createValidatedSupabaseClient(url, key);
  assert.ok(client, 'Supabase client should be initialized');
  assert.equal(typeof client.from, 'function');
  assert.equal(typeof client.auth.getSession, 'function');
  assert.equal(typeof client.channel, 'function');
});
