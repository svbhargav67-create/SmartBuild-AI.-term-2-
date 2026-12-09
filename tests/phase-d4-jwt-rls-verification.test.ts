import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const d1Sql = fs.readFileSync(path.resolve('supabase/migrations/202612070001_phase_d1_core_schema.sql'), 'utf8');
const d2Sql = fs.readFileSync(path.resolve('supabase/migrations/202612070002_phase_d2_rls_and_auth_sync.sql'), 'utf8');
const d3Sql = fs.readFileSync(path.resolve('supabase/migrations/202612070003_phase_d3_invitations.sql'), 'utf8');
const d4Sql = fs.readFileSync(path.resolve('supabase/verification/phase_d4_jwt_rls_verification.sql'), 'utf8');

const stripComments = (sql: string): string =>
  sql
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');

const d4ExecutableSql = stripComments(d4Sql);

// Helper: parse CREATE TABLE public.<name> (...) column names from D1 + D3
function parseSchemaTables(combinedSql: string): Map<string, Set<string>> {
  const tables = new Map<string, Set<string>>();
  const tableRegex = /CREATE TABLE public\.([a-z0-9_]+)\s*\(([\s\S]*?)\n\);/g;
  for (const match of combinedSql.matchAll(tableRegex)) {
    const tableName = match[1];
    const body = match[2];
    const cols = new Set<string>();
    for (const rawLine of body.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (
        !line ||
        line.startsWith('--') ||
        /^CONSTRAINT\b/i.test(line) ||
        /^PRIMARY KEY\b/i.test(line) ||
        /^FOREIGN KEY\b/i.test(line) ||
        /^UNIQUE\b/i.test(line) ||
        /^CHECK\b/i.test(line) ||
        /^REFERENCES\b/i.test(line) ||
        /^OR\b/i.test(line) ||
        line.startsWith('(') ||
        line.startsWith(')')
      ) {
        continue;
      }
      const colMatch = /^([a-z][a-z0-9_]*)\s+(?:UUID|TEXT|CHAR|INTEGER|BIGINT|NUMERIC|BOOLEAN|DATE|TIMESTAMPTZ|JSONB|public\.[a-z0-9_]+)/i.exec(line);
      if (colMatch) {
        cols.add(colMatch[1]);
      }
    }
    tables.set(tableName, cols);
  }
  return tables;
}

// Helper: parse CREATE TYPE public.<enum> AS ENUM (...) values from D1 + D3
function parseSchemaEnums(combinedSql: string): Map<string, Set<string>> {
  const enums = new Map<string, Set<string>>();
  const enumRegex = /CREATE TYPE public\.([a-z0-9_]+)\s+AS ENUM\s*\(([\s\S]*?)\);/g;
  for (const match of combinedSql.matchAll(enumRegex)) {
    const enumName = match[1];
    const vals = new Set<string>();
    for (const valMatch of match[2].matchAll(/'([^']+)'/g)) {
      vals.add(valMatch[1]);
    }
    enums.set(enumName, vals);
  }
  return enums;
}

// Helper: extract top-level comma-separated items without splitting inside parentheses or single-quoted strings
function splitTopLevelCommas(input: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  let inString = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "'" && input[i + 1] === "'") {
      current += "''";
      i++;
      continue;
    }
    if (ch === "'") {
      inString = !inString;
      current += ch;
      continue;
    }
    if (!inString) {
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      else if (ch === ',' && depth === 0) {
        parts.push(current.trim());
        current = '';
        continue;
      }
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

// ---------------------------------------------------------------------------
// 1. Anonymous function permissions (exact signatures, existence, effective anon/PUBLIC ACL)
// ---------------------------------------------------------------------------
test('1. D4 SQL verifies all 19 exact D2/D3 function signatures exist and records missing or anon/PUBLIC EXECUTE as FAIL', () => {
  const expectedSignatures = [
    'public.is_platform_super_admin()',
    'public.is_org_member(uuid)',
    'public.has_org_role(uuid, public.org_role[])',
    'public.has_building_role(uuid, uuid, public.building_role[])',
    'public.is_building_member(uuid, uuid)',
    'public.is_resident_owner(uuid, uuid, uuid)',
    'public.is_assigned_to_work_order(uuid, uuid, uuid)',
    'public.is_complaint_submitter(uuid, uuid, uuid)',
    'public.protect_profile_privilege_escalation()',
    'public.handle_new_auth_user()',
    'public.handle_auth_user_email_updated()',
    'public.request_subscription_cancellation(uuid, uuid)',
    'public.protect_complaint_tenant_scope()',
    'public.protect_maintenance_assignment_scope()',
    'public.protect_adaptive_decision_review_integrity()',
    'public.verify_resolution_feedback(uuid, uuid, uuid)',
    'public.protect_invitation_immutability()',
    'public.hash_invitation_token(text)',
    'public.accept_organization_invitation(text)',
  ];

  // Cross-check count against actual D2 (16) + D3 (3) function definitions
  const d2Fns = [...d2Sql.matchAll(/CREATE OR REPLACE FUNCTION public\.([a-z0-9_]+)\(/g)].map((m) => m[1]);
  const d3Fns = [...d3Sql.matchAll(/CREATE OR REPLACE FUNCTION public\.([a-z0-9_]+)\(/g)].map((m) => m[1]);
  assert.equal(d2Fns.length, 16, 'Expected 16 functions in D2');
  assert.equal(d3Fns.length, 3, 'Expected 3 functions in D3');
  assert.equal(expectedSignatures.length, d2Fns.length + d3Fns.length);

  const diagSection = d4Sql.split('-- 0. DIAGNOSTIC')[1].split('-- 1. SEED ISOLATED FIXTURES')[0];

  for (const sig of expectedSignatures) {
    assert.ok(diagSection.includes(`'${sig}'`), `D4 diagnostic missing exact signature: ${sig}`);
  }

  // Must resolve exact signatures via to_regprocedure and fail on missing functions OR anon/PUBLIC EXECUTE
  assert.ok(diagSection.includes('pg_catalog.to_regprocedure(sig)'), 'Must resolve exact function signatures via to_regprocedure');
  assert.ok(diagSection.includes("pg_catalog.has_function_privilege('anon', fn_oid, 'EXECUTE')"), 'Must check anon EXECUTE');
  assert.ok(diagSection.includes("pg_catalog.has_function_privilege('public', fn_oid, 'EXECUTE')"), 'Must check PUBLIC-inherited EXECUTE');
  assert.ok(diagSection.includes('FILTER (WHERE fn_oid IS NULL)'), 'Must track missing functions');
  assert.ok(
    diagSection.includes("CASE WHEN v_missing_fn_list = 'NONE' AND v_anon_fn_list = 'NONE' THEN 'PASS' ELSE 'FAIL' END"),
    'Must PASS only when all 19 functions exist and none has anon/PUBLIC EXECUTE'
  );
  assert.equal(diagSection.includes("'INFO'"), false, 'Diagnostic must NEVER report unexpected privileges as INFO');
});

// ---------------------------------------------------------------------------
// 2. Permission denial distinction via GET STACKED DIAGNOSTICS (SQLSTATE 42501 vs P0001)
// ---------------------------------------------------------------------------
test('2. Anonymous RPC tests use GET STACKED DIAGNOSTICS to distinguish SQLSTATE 42501 from P0001 function auth errors', () => {
  const anonSection = d4Sql.split('-- 2. ROLE: `anon`')[1].split('-- 3. ROLE 1:')[0];
  const rpcs = [
    'request_subscription_cancellation',
    'verify_resolution_feedback',
    'accept_organization_invitation',
  ];

  // Confirm all 3 RPCs in D2/D3 raise default PL/pgSQL RAISE EXCEPTION (SQLSTATE P0001) on unauthenticated call
  assert.ok(d2Sql.includes("RAISE EXCEPTION 'Authentication required.';"), 'D2 RPCs raise default P0001 Authentication required');
  assert.ok(d3Sql.includes("RAISE EXCEPTION 'Authentication required to accept an invitation.';"), 'D3 RPC raises default P0001 Authentication required');

  for (const rpc of rpcs) {
    assert.ok(anonSection.includes(`public.${rpc}(`), `Missing anon RPC test for public.${rpc}`);
  }

  // Verify GET STACKED DIAGNOSTICS captures RETURNED_SQLSTATE and MESSAGE_TEXT for all 4 anon checks (1 table + 3 RPCs)
  const stackedMatches = [...anonSection.matchAll(/GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_err = MESSAGE_TEXT;/g)];
  assert.equal(stackedMatches.length, 4, 'All 4 anon checks (1 table + 3 RPCs) must use GET STACKED DIAGNOSTICS');

  // Verify SQLSTATE 42501 is required for PASS, P0001 is labeled FUNCTION_AUTH_DENIED (FAIL), and other/success produce FAIL
  assert.ok(anonSection.includes("CASE WHEN v_sqlstate = '42501' THEN 'PASS' ELSE 'FAIL' END"), 'Must require SQLSTATE 42501 for PASS');
  assert.ok(anonSection.includes('PRIVILEGE_DENIED [SQLSTATE=42501]'), 'Must label 42501 privilege denial');
  assert.ok(anonSection.includes("v_sqlstate = 'P0001'"), 'Must explicitly detect P0001 function-level auth rejection');
  assert.ok(anonSection.includes('FUNCTION_AUTH_DENIED [SQLSTATE=P0001]'), 'Must label P0001 function-level denial separately');
  assert.ok(anonSection.includes('UNEXPECTED_ERROR'), 'Must catch unrelated SQLSTATE errors as FAIL');
  assert.ok(anonSection.includes('UNEXPECTED_SUCCESS'), 'Must catch unexpected success as FAIL');
});

// ---------------------------------------------------------------------------
// 3. Transaction safety (BEGIN, final ROLLBACK, zero COMMIT / DDL / privilege edits)
// ---------------------------------------------------------------------------
test('3. Transaction safety: explicit BEGIN, final ROLLBACK, zero COMMIT, GRANT, REVOKE, permanent DDL, or object deletion', () => {
  assert.ok(/^BEGIN;$/m.test(d4ExecutableSql), 'Script must open with BEGIN;');
  assert.ok(/ROLLBACK;\s*$/m.test(d4ExecutableSql), 'Script must end with ROLLBACK;');

  const sqlCodeOnly = d4ExecutableSql
    .replace(/'(?:''|[^'])*'/g, "''")
    .replace(/ON\s+COMMIT\s+DROP/gi, '');

  assert.equal(/\bCOMMIT\b/i.test(sqlCodeOnly), false, 'Script must contain zero COMMIT statements');
  assert.equal(/\bGRANT\s+/i.test(sqlCodeOnly), false, 'Script must not execute GRANT');
  assert.equal(/\bREVOKE\s+/i.test(sqlCodeOnly), false, 'Script must not execute REVOKE');
  assert.equal(/\bALTER\s+DEFAULT\s+PRIVILEGES\b/i.test(sqlCodeOnly), false, 'Script must not ALTER DEFAULT PRIVILEGES');
  assert.equal(/\bCREATE\s+(?!TEMP\s+TABLE\b)/i.test(sqlCodeOnly), false, 'Only CREATE TEMP TABLE is permitted');
  assert.equal(/\bALTER\s+(?:TABLE|TYPE|FUNCTION|POLICY|TRIGGER)\b/i.test(sqlCodeOnly), false, 'Script must not execute ALTER DDL');
  assert.equal(/\bDROP\s+(?:TABLE|FUNCTION|TRIGGER|POLICY|TYPE|INDEX|SCHEMA)\b/i.test(sqlCodeOnly), false, 'Script must not DROP permanent objects');
});

// ---------------------------------------------------------------------------
// 4. SQL coverage across all 8 roles, anon, and critical security assertions
// ---------------------------------------------------------------------------
test('4. SQL coverage: all 8 roles, anon, isolation, ownership, privacy, maintenance, feedback, governance, and invitations', () => {
  const requiredMarkers = [
    'anon',
    'platform_super_admin',
    'organization_owner',
    'building_manager',
    'finance_manager',
    'security_guard',
    'maintenance_staff',
    'resident',
    'student',
    'Org Isolation',
    'Building Isolation',
    'Privilege Escalation',
    'SaaS Protection',
    'SaaS Separation',
    'Append-Only',
    'Financial Privacy',
    'Complaint Ownership',
    'Maintenance Guard',
    'Visitor Security',
    'Payment Guard',
    'Feedback Integrity',
    'AI Governance',
    'Invitations',
    'Student Isolation',
    'SET LOCAL ROLE anon',
    'SET LOCAL ROLE authenticated',
    'request.jwt.claims',
    'DATABASE-LEVEL JWT-CONTEXT SIMULATION',
  ];

  for (const marker of requiredMarkers) {
    assert.ok(d4Sql.includes(marker), `Missing required coverage marker in D4 script: ${marker}`);
  }
});

// ---------------------------------------------------------------------------
// 5. Static migration compatibility check (strictly scoped — does NOT execute runtime FK/NOT NULL/DEFAULT/CHECK)
//    Scope covered statically:
//      (a) Every INSERT/UPDATE/DELETE/FROM public.<table> exists in D1+D3
//      (b) Every column in INSERT/UPDATE statements exists on that table (no positional INSERTs or unparseable SET clauses skipped)
//      (c) Every public.<fn>(...) call in D4 exists in D1+D2+D3
//      (d) Key enum literals used in D4 fixtures exist in D1+D3 enum definitions
//    NOT covered statically (verified only by live PostgreSQL execution):
//      Runtime foreign keys, NOT NULL constraints, column DEFAULT evaluation, CHECK constraints, and trigger execution.
// ---------------------------------------------------------------------------
test('5. Static migration compatibility: D4 tables, columns, function calls, and enum literals match D1/D2/D3 without silently skipping SQL', () => {
  const schemaTables = parseSchemaTables(d1Sql + '\n' + d3Sql);
  const schemaEnums = parseSchemaEnums(d1Sql + '\n' + d3Sql);
  const definedFunctions = new Set<string>([
    ...[...d1Sql.matchAll(/CREATE OR REPLACE FUNCTION public\.([a-z0-9_]+)\(/g)].map((m) => m[1]),
    ...[...d2Sql.matchAll(/CREATE OR REPLACE FUNCTION public\.([a-z0-9_]+)\(/g)].map((m) => m[1]),
    ...[...d3Sql.matchAll(/CREATE OR REPLACE FUNCTION public\.([a-z0-9_]+)\(/g)].map((m) => m[1]),
  ]);

  assert.equal(schemaTables.size, 31, 'Expected 30 D1 tables + 1 D3 table = 31 public tables');
  assert.equal(schemaEnums.size, 24, 'Expected 23 D1 enums + 1 D3 enum = 24 public enums');
  assert.equal(definedFunctions.size, 20, 'Expected 1 D1 + 16 D2 + 3 D3 = 20 public functions');

  const mismatches: string[] = [];

  // 5a. Ensure NO positional INSERT INTO public.<table> VALUES (...) exists (would bypass column validation)
  const positionalInserts = [...d4ExecutableSql.matchAll(/INSERT INTO public\.([a-z0-9_]+)\s+VALUES\b/gi)];
  for (const m of positionalInserts) {
    mismatches.push(`Unsupported positional INSERT into public.${m[1]} (explicit column list required for static check)`);
  }

  // 5b. Validate every explicit INSERT INTO public.<table> (<col list>) VALUES
  const insertMatches = [...d4ExecutableSql.matchAll(/INSERT INTO public\.([a-z0-9_]+)\s*\(([\s\S]*?)\)\s*VALUES/g)];
  assert.ok(insertMatches.length >= 20, `Expected >= 20 public INSERT statements in D4, found ${insertMatches.length}`);
  for (const match of insertMatches) {
    const tableName = match[1];
    const colList = match[2].split(',').map((c) => c.trim()).filter(Boolean);
    const definedCols = schemaTables.get(tableName);
    if (!definedCols) {
      mismatches.push(`INSERT references unknown table public.${tableName}`);
      continue;
    }
    for (const col of colList) {
      if (!definedCols.has(col)) {
        mismatches.push(`INSERT into public.${tableName} references unknown column "${col}"`);
      }
    }
  }

  // 5c. Validate every UPDATE public.<table> SET ... WHERE (never silently skip unparseable assignments)
  const updateMatches = [...d4ExecutableSql.matchAll(/UPDATE public\.([a-z0-9_]+)\s+SET\s+([\s\S]*?)\s+WHERE\b/g)];
  assert.ok(updateMatches.length >= 10, `Expected >= 10 public UPDATE statements in D4, found ${updateMatches.length}`);
  for (const match of updateMatches) {
    const tableName = match[1];
    const setClause = match[2];
    const definedCols = schemaTables.get(tableName);
    if (!definedCols) {
      mismatches.push(`UPDATE references unknown table public.${tableName}`);
      continue;
    }
    for (const assign of splitTopLevelCommas(setClause)) {
      const colMatch = /^([a-z][a-z0-9_]*)\s*=/.exec(assign);
      if (!colMatch) {
        mismatches.push(`Unparseable UPDATE SET assignment on public.${tableName}: "${assign}"`);
        continue;
      }
      if (!definedCols.has(colMatch[1])) {
        mismatches.push(`UPDATE public.${tableName} references unknown column "${colMatch[1]}"`);
      }
    }
  }

  // 5d. Validate every FROM / DELETE FROM public.<table> reference
  for (const match of d4ExecutableSql.matchAll(/(?:FROM|DELETE FROM)\s+public\.([a-z0-9_]+)\b/gi)) {
    const tableName = match[1];
    if (!schemaTables.has(tableName)) {
      mismatches.push(`Query references unknown table public.${tableName}`);
    }
  }

  // 5e. Validate every public.<fn>(...) invocation in D4 executable SQL (excluding string literals)
  const sqlNoStrings = d4ExecutableSql.replace(/'(?:''|[^'])*'/g, "''");
  for (const match of sqlNoStrings.matchAll(/public\.([a-z0-9_]+)\s*\(/g)) {
    const fnName = match[1];
    if (!schemaTables.has(fnName) && !definedFunctions.has(fnName)) {
      mismatches.push(`D4 invokes unknown function public.${fnName}()`);
    }
  }

  // 5f. Validate key enum values used in D4 fixtures exist in D1/D3 enum definitions
  const expectedEnumChecks: Array<[string, string[]]> = [
    ['building_type', ['apartment', 'student_residence']],
    ['org_role', ['organization_owner']],
    ['building_role', ['building_manager', 'finance_manager', 'security_guard', 'maintenance_staff', 'resident', 'student']],
    ['complaint_category', ['plumbing', 'electrical', 'security']],
    ['complaint_priority', ['medium', 'high']],
    ['complaint_status', ['pending', 'resolved', 'reopened']],
    ['work_order_status', ['open', 'assigned', 'in_progress']],
    ['resident_payment_category', ['rent', 'hostel_fees']],
    ['payment_status', ['pending', 'paid']],
    ['billing_cycle', ['monthly']],
    ['subscription_status', ['active', 'cancelled']],
    ['visitor_status', ['pre_approved', 'checked_in']],
    ['decision_status', ['pending_approval', 'approved']],
    ['inference_source', ['local_rule_engine']],
    ['invitation_status', ['pending', 'revoked']],
  ];

  for (const [enumName, usedValues] of expectedEnumChecks) {
    const definedValues = schemaEnums.get(enumName);
    if (!definedValues) {
      mismatches.push(`Enum public.${enumName} not found in D1/D3`);
      continue;
    }
    for (const val of usedValues) {
      if (!definedValues.has(val)) {
        mismatches.push(`Enum value '${val}' is not defined in public.${enumName}`);
      }
    }
  }

  assert.deepEqual(mismatches, [], `Static D4/Migration compatibility mismatches:\n${mismatches.join('\n')}`);
});

// ---------------------------------------------------------------------------
// 6. Defaults audit cleanup: SQLSTATE discipline, preflight, JWT cleanup, no dead INFO status
// ---------------------------------------------------------------------------
test('6. D4 defaults audit cleanup: SQLSTATE-only error assertions, preflight checks, JWT GUC cleanup, centralized test currency, no INFO status', () => {
  // No broad `v_err IS NOT NULL` negative-test fallbacks or bare `SQLERRM` assignments
  assert.equal(/CASE WHEN v_err IS NOT NULL THEN 'PASS'/i.test(d4ExecutableSql), false, 'Broad v_err IS NOT NULL fallbacks must be removed');
  assert.equal(/\bv_err\s*:=\s*SQLERRM\b/i.test(d4ExecutableSql), false, 'Use GET STACKED DIAGNOSTICS instead of bare SQLERRM');

  // Unused INFO status removed from _d4_results CHECK constraint
  assert.ok(d4Sql.includes("CHECK (status IN ('PASS', 'FAIL'))"), '_d4_results must restrict status to PASS/FAIL only');
  assert.equal(d4Sql.includes("'INFO'"), false, 'Unused INFO status must be removed');

  // Preflight environment & role-switching checks present (MEMBER required for SET LOCAL ROLE; USAGE also inspected)
  assert.ok(d4Sql.includes("pg_catalog.to_regclass('auth.users') IS NOT NULL"));
  assert.ok(d4Sql.includes("pg_catalog.pg_has_role(current_user, 'anon', 'MEMBER')"));
  assert.ok(d4Sql.includes("pg_catalog.pg_has_role(current_user, 'authenticated', 'MEMBER')"));
  assert.ok(d4Sql.includes("pg_catalog.pg_has_role(current_user, 'anon', 'USAGE')"));
  assert.ok(d4Sql.includes("pg_catalog.pg_has_role(current_user, 'authenticated', 'USAGE')"));

  // Explicit auth.uid() IS NULL verification during privileged runner operations
  assert.ok(d4Sql.includes('auth.uid() IS NULL'));

  // Every RESET ROLE; is followed by clearing request.jwt.claim.sub / request.jwt.claims
  const resetMatches = [...d4ExecutableSql.matchAll(/RESET ROLE;/g)].length;
  const cleanupMatches = [...d4ExecutableSql.matchAll(/RESET ROLE;\s*\r?\n\s*PERFORM set_config\('request\.jwt\.claim\.sub', '', TRUE\);\s*\r?\n\s*PERFORM set_config\('request\.jwt\.claim\.role', '', TRUE\);\s*\r?\n\s*PERFORM set_config\('request\.jwt\.claims', '', TRUE\);/g)].length;
  assert.ok(resetMatches >= 30, `Expected >= 30 RESET ROLE; blocks, found ${resetMatches}`);
  assert.equal(cleanupMatches, resetMatches, 'Every RESET ROLE; must immediately clear JWT GUC claims');

  // Centralized test currency variable & no extra UPDATE backdate workaround on organization_invitations
  assert.ok(d4Sql.includes("v_test_currency CHAR(3) := 'INR';"));
  assert.equal(/UPDATE public\.organization_invitations SET created_at/i.test(d4ExecutableSql), false, 'Expired invitation should be inserted directly without UPDATE backdate');
});
