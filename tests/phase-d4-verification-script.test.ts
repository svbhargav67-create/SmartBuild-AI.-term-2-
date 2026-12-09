import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const scriptPath = path.resolve('supabase/verification/phase_d4_jwt_rls_verification.sql');
const sql = fs.readFileSync(scriptPath, 'utf8');
const executableSql = sql
  .split(/\r?\n/)
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');

test('Phase D4 Layer 2 script is strictly rollback-safe with zero COMMIT or permanent DDL/privilege changes', () => {
  assert.ok(/^BEGIN;$/m.test(executableSql), 'Script must open with BEGIN;');
  assert.ok(/^ROLLBACK;$/m.test(executableSql), 'Script must end with ROLLBACK;');
  assert.equal(/^\s*COMMIT\s*;/im.test(executableSql), false, 'Script must NEVER execute COMMIT;');

  // Strip single-quoted string literals and ON COMMIT DROP before checking SQL keywords
  const sqlCodeOnly = executableSql
    .replace(/'(?:''|[^'])*'/g, "''")
    .replace(/ON\s+COMMIT\s+DROP/gi, '');

  assert.equal(/\bCOMMIT\b/i.test(sqlCodeOnly), false, 'Script must contain zero COMMIT statements');

  // Strictly prohibited DDL and privilege statements
  assert.equal(/\bGRANT\s+/i.test(sqlCodeOnly), false, 'Script must not execute GRANT');
  assert.equal(/\bREVOKE\s+/i.test(sqlCodeOnly), false, 'Script must not execute REVOKE');
  assert.equal(/\bALTER\s+DEFAULT\s+PRIVILEGES\b/i.test(sqlCodeOnly), false, 'Script must not alter default privileges');
  assert.equal(/\bCREATE\s+(?!TEMP\s+TABLE\b)/i.test(sqlCodeOnly), false, 'Only CREATE TEMP TABLE is permitted');
  assert.equal(/\bALTER\s+TABLE\b/i.test(sqlCodeOnly), false, 'Script must not ALTER TABLE');
  assert.equal(/\bDROP\s+(?:TABLE|FUNCTION|TRIGGER|POLICY|TYPE)\b/i.test(sqlCodeOnly), false, 'Script must not DROP objects');
});

test('Phase D4 Layer 2 script covers all 8 roles, anon, isolation, RPCs, and D2 anon EXECUTE diagnostic', () => {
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
    'has_function_privilege(\'anon\'',
    'request_subscription_cancellation',
    'verify_resolution_feedback',
    'accept_organization_invitation',
    'SET LOCAL ROLE anon',
    'SET LOCAL ROLE authenticated',
    'request.jwt.claims',
    'DATABASE-LEVEL JWT-CONTEXT SIMULATION',
  ];

  for (const marker of requiredMarkers) {
    assert.ok(sql.includes(marker), `Missing required coverage marker: ${marker}`);
  }
});
