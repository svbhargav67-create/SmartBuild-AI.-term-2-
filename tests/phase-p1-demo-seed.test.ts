/**
 * Phase P1 — Demo Seed & Read-Only RLS Verification Script Tests
 *
 * Validates schema/enum compatibility, idempotency, non-destructive guarantees,
 * opt-in Super Admin promotion, zero fake confirmed payments, and rollback safety.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const seedSql = fs.readFileSync(
  path.resolve('supabase/seed/phase_p1_hackathon_demo_seed.sql'),
  'utf8'
);
const verifySql = fs.readFileSync(
  path.resolve('supabase/seed/phase_p1_verify_demo_rls.sql'),
  'utf8'
);
const walkthroughMd = fs.readFileSync(
  path.resolve('docs/HACKATHON_DEMO_WALKTHROUGH.md'),
  'utf8'
);

function stripSqlComments(sql: string): string {
  return sql
    .replace(/--.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');
}

test('P1-1: Demo seed script is strictly non-destructive, idempotent, and uses fixed demo UUIDs', () => {
  const active = stripSqlComments(seedSql);

  assert.match(active, /\bBEGIN\s*;/i);
  assert.match(active, /\bCOMMIT\s*;/i);

  // Zero destructive operations
  assert.doesNotMatch(active, /\b(DELETE\s+FROM|TRUNCATE\s+|DROP\s+|ALTER\s+TABLE|ALTER\s+POLICY)\b/i);

  // Never auto-promotes or modifies public.profiles in executable SQL
  assert.doesNotMatch(active, /\bUPDATE\s+public\.profiles\b/i);

  // Explicit opt-in promotion block exists in comments
  assert.match(seedSql, /EXPLICIT OPT-IN ONLY: PLATFORM SUPER ADMIN PROMOTION/);

  // Every INSERT uses ON CONFLICT ... DO NOTHING
  const insertCount = (active.match(/\bINSERT\s+INTO\s+public\./gi) ?? []).length;
  const onConflictCount = (active.match(/\bON\s+CONFLICT\b[\s\S]*?\bDO\s+NOTHING\b/gi) ?? []).length;
  assert.ok(insertCount >= 14, `Expected >= 14 demo table inserts, got ${insertCount}`);
  assert.equal(onConflictCount, insertCount, 'Every INSERT must use ON CONFLICT ... DO NOTHING');

  // Fixed deterministic demo UUID prefix and [DEMO] labeling
  assert.match(active, /d0000000-0000-4000-8000-000000000001/);
  assert.match(active, /\[DEMO\]/);
});

test('P1-2: Demo seed never creates fake confirmed or paid payments', () => {
  const active = stripSqlComments(seedSql);

  const paymentsBlock = active.match(/INSERT\s+INTO\s+public\.payments[\s\S]*?ON\s+CONFLICT/i)?.[0] ?? '';
  assert.ok(paymentsBlock.length > 0, 'payments insert must exist');
  assert.match(paymentsBlock, /'pending',\s*NULL,\s*NULL/i);
  assert.doesNotMatch(paymentsBlock, /'paid'/i);

  const subPayBlock =
    active.match(/INSERT\s+INTO\s+public\.subscription_payments[\s\S]*?ON\s+CONFLICT/i)?.[0] ?? '';
  assert.ok(subPayBlock.length > 0, 'subscription_payments insert must exist');
  assert.match(subPayBlock, /'pending',\s*NULL/i);
  assert.doesNotMatch(subPayBlock, /'paid'/i);
});

test('P1-3: Demo seed covers Apartment + Student Hostel, all 8 roles, and valid D1 enums', () => {
  const active = stripSqlComments(seedSql);

  // Two building types (valid D1 building_type enum values)
  assert.match(active, /'apartment'/);
  assert.match(active, /'student_residence'/);

  // All 9 demo emails (8 roles + cross-tenant org owner)
  for (const email of [
    'demo.superadmin@smartbuild.ai',
    'demo.owner@smartbuild.ai',
    'demo.manager@smartbuild.ai',
    'demo.finance@smartbuild.ai',
    'demo.guard@smartbuild.ai',
    'demo.maintenance@smartbuild.ai',
    'demo.resident@smartbuild.ai',
    'demo.student@smartbuild.ai',
    'demo.otherorg@smartbuild.ai',
  ]) {
    assert.ok(active.includes(email), `Missing demo email ${email} in seed script`);
    assert.ok(walkthroughMd.includes(email), `Missing demo email ${email} in walkthrough guide`);
  }

  // At least 5 complaints in Skyline Residency so Predictive Intelligence triggers
  assert.match(active, /DEMO-CMP-001/);
  assert.match(active, /DEMO-CMP-005/);
  assert.match(active, /DEMO-CMP-006/);
});

test('P1-4: Demo RLS verification script is strictly read-only and rollback-safe', () => {
  const active = stripSqlComments(verifySql);

  assert.match(active, /\bBEGIN\s*;/i);
  assert.match(active, /\bROLLBACK\s*;/i);
  assert.doesNotMatch(active, /\bCOMMIT\s*;/i);
  assert.doesNotMatch(active, /\b(INSERT\s+INTO\s+public\.|UPDATE\s+public\.|DELETE\s+FROM\s+public\.|GRANT\s+|REVOKE\s+)\b/i);

  // Covers all 9 verification checks (8 roles + cross-tenant org owner)
  for (let i = 1; i <= 9; i += 1) {
    assert.ok(active.includes(`'P1-0${i}'`), `Missing RLS check P1-0${i}`);
  }
});
