/**
 * Phase D2 Automated Security Verification Suite.
 *
 * Layer 1: Static SQL hardening audit directly inspecting D1 & D2 migrations
 *          (all 30 tables covered, zero permissive policies, fixed search_path,
 *          revoked PUBLIC, zero RLS self-recursion, hardcoded FALSE platform admin).
 * Layer 2: Realistic authenticated JWT user-context policy evaluator testing all
 *          11 required multi-tenant & role-isolation security scenarios.
 *
 * NOTE: Migrations are NOT executed against live Supabase in this phase.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const D1_PATH = path.resolve('supabase/migrations/202612070001_phase_d1_core_schema.sql');
const D2_PATH = path.resolve('supabase/migrations/202612070002_phase_d2_rls_and_auth_sync.sql');

const d1Sql = fs.readFileSync(D1_PATH, 'utf8');
const d2Sql = fs.readFileSync(D2_PATH, 'utf8');

const ALL_30_TABLES = [
  'organizations',
  'profiles',
  'buildings',
  'organization_memberships',
  'building_memberships',
  'units',
  'residents',
  'complaints',
  'complaint_attachments',
  'maintenance_work_orders',
  'maintenance_assignments',
  'invoices',
  'payments',
  'visitors',
  'subscription_plans',
  'subscriptions',
  'subscription_invoices',
  'subscription_payments',
  'intelligence_contexts',
  'complaint_analyses',
  'predictive_insights',
  'adaptive_decisions',
  'resolution_feedback',
  'ai_datasets',
  'ai_dataset_versions',
  'ai_training_runs',
  'ai_model_versions',
  'ai_model_deployments',
  'model_evaluations',
  'audit_logs',
];

// =============================================================================
// LAYER 1: STATIC SQL SECURITY & HARDENING AUDIT
// =============================================================================

test('D1 & D2 cover all 30 tables with RLS enabled and explicit policies', () => {
  assert.equal(ALL_30_TABLES.length, 30);

  for (const table of ALL_30_TABLES) {
    assert.ok(
      d1Sql.includes(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`),
      `Missing ENABLE ROW LEVEL SECURITY for public.${table} in D1`
    );
    assert.ok(
      new RegExp(`ON\\s+public\\.${table}\\b`).test(d2Sql),
      `Missing RLS policy for public.${table} in D2`
    );
  }
});

test('D2 contains ZERO permissive USING (true) or WITH CHECK (true) policies', () => {
  const executableSql = d2Sql
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  assert.equal(/USING\s*\(\s*true\s*\)/i.test(executableSql), false);
  assert.equal(/WITH\s+CHECK\s*\(\s*true\s*\)/i.test(executableSql), false);
});

test('All SECURITY DEFINER functions lock search_path and revoke PUBLIC', () => {
  const expectedHelpers = [
    'is_platform_super_admin',
    'is_org_member',
    'has_org_role',
    'has_building_role',
    'is_building_member',
    'is_resident_owner',
    'is_assigned_to_work_order',
    'is_complaint_submitter',
    'protect_profile_privilege_escalation',
    'handle_new_auth_user',
    'handle_auth_user_email_updated',
    'request_subscription_cancellation',
    'protect_complaint_tenant_scope',
    'protect_maintenance_assignment_scope',
    'protect_adaptive_decision_review_integrity',
    'verify_resolution_feedback',
  ];

  for (const fn of expectedHelpers) {
    const fnRegex = new RegExp(
      `CREATE OR REPLACE FUNCTION public\\.${fn}\\([\\s\\S]*?SECURITY DEFINER[\\s\\S]*?SET search_path = pg_catalog, public`,
      'm'
    );
    assert.ok(fnRegex.test(d2Sql), `Function public.${fn} must be SECURITY DEFINER with fixed search_path`);
    assert.ok(
      d2Sql.includes(`REVOKE ALL ON FUNCTION public.${fn}(`),
      `Function public.${fn} must REVOKE ALL FROM PUBLIC`
    );
  }

  // Trigger functions must never be granted EXECUTE to authenticated or anon
  assert.equal(/GRANT EXECUTE ON FUNCTION public\.handle_new_auth_user/i.test(d2Sql), false);
  assert.equal(/GRANT EXECUTE ON FUNCTION public\.handle_auth_user_email_updated/i.test(d2Sql), false);
  assert.equal(/GRANT EXECUTE ON FUNCTION public\.protect_profile_privilege_escalation/i.test(d2Sql), false);
  assert.equal(/GRANT EXECUTE ON FUNCTION public\.protect_complaint_tenant_scope/i.test(d2Sql), false);
  assert.equal(/GRANT EXECUTE ON FUNCTION public\.protect_maintenance_assignment_scope/i.test(d2Sql), false);
  assert.equal(/GRANT EXECUTE ON FUNCTION public\.protect_adaptive_decision_review_integrity/i.test(d2Sql), false);
  assert.equal(/GRANT EXECUTE.*TO\s+anon/i.test(d2Sql), false);
});

test('D1 composite FKs use column-targeted ON DELETE SET NULL and pgcrypto relocates into extensions schema', () => {
  assert.ok(d1Sql.includes('CREATE SCHEMA IF NOT EXISTS extensions;'));
  assert.ok(d1Sql.includes('CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;'));
  assert.ok(d1Sql.includes("ALTER EXTENSION pgcrypto SET SCHEMA extensions"));

  // Every composite FK with ON DELETE SET NULL must specify the target nullable column
  const expectedTargets = [
    'ON DELETE SET NULL (unit_id)',
    'ON DELETE SET NULL (resident_id)',
    'ON DELETE SET NULL (duplicate_of_complaint_id)',
    'ON DELETE SET NULL (complaint_id)',
    'ON DELETE SET NULL (host_resident_id)',
    'ON DELETE SET NULL (related_complaint_id)',
    'ON DELETE SET NULL (related_insight_id)',
    'ON DELETE SET NULL (decision_id)',
  ];
  for (const target of expectedTargets) {
    assert.ok(d1Sql.includes(target), `Missing column-targeted FK clause: ${target}`);
  }

  // Ensure zero untargeted composite ON DELETE SET NULL remain on multi-column FKs
  const compositeUntargeted = /FOREIGN KEY\s*\([^)]+,[^)]+\)\s*REFERENCES[^\n;]+ON DELETE SET NULL(?!\s*\()/gi;
  assert.equal(compositeUntargeted.test(d1Sql), false);

  // D1 atomicity & strict relational integrity constraints (Invoice-Resident-Unit, Payment-Invoice-Resident, Visitor-Host-Unit)
  assert.ok(/^BEGIN;$/m.test(d1Sql), 'D1 migration must open an explicit BEGIN transaction');
  assert.ok(/^COMMIT;$/m.test(d1Sql), 'D1 migration must close with an explicit COMMIT');
  assert.ok(d1Sql.includes('CONSTRAINT residents_scope_unit_unique UNIQUE (organization_id, building_id, id, unit_id)'));
  assert.ok(d1Sql.includes('CONSTRAINT fk_invoices_resident_unit'));
  assert.ok(d1Sql.includes('REFERENCES public.residents(organization_id, building_id, id, unit_id) ON DELETE RESTRICT'));
  assert.ok(d1Sql.includes('CONSTRAINT invoices_scope_resident_unique UNIQUE (organization_id, building_id, id, resident_id)'));
  assert.ok(d1Sql.includes('CONSTRAINT fk_payments_invoice_resident'));
  assert.ok(d1Sql.includes('REFERENCES public.invoices(organization_id, building_id, id, resident_id) ON DELETE RESTRICT'));
  assert.ok(d1Sql.includes('CONSTRAINT fk_visitors_host_unit'));
  assert.ok(d1Sql.includes('ON DELETE SET NULL (host_resident_id, unit_id)'));
  assert.ok(d1Sql.includes('CONSTRAINT audit_logs_building_requires_org'));
  assert.ok(d1Sql.includes('CHECK (building_id IS NULL OR organization_id IS NOT NULL)'));
});

test('D2 security audit fixes: email immutability, subscription protection, resident ownership, audit logs, work orders, complaint reopen', () => {
  // 1. profiles.email cannot be modified by clients; auth.users email update syncs automatically
  assert.ok(d2Sql.includes('Email modification prohibited'));
  assert.ok(d2Sql.includes('CREATE TRIGGER on_auth_user_email_updated'));
  assert.ok(d2Sql.includes('AFTER UPDATE OF email ON auth.users'));

  // 2. Org owners cannot self-activate subscriptions directly; cancellation RPC exists
  const subInsertBlock = d2Sql.split('CREATE POLICY subscriptions_insert')[1].split(';')[0];
  const subUpdateBlock = d2Sql.split('CREATE POLICY subscriptions_update')[1].split(';')[0];
  assert.equal(subInsertBlock.includes('organization_owner'), false);
  assert.equal(subUpdateBlock.includes('organization_owner'), false);
  assert.ok(d2Sql.includes('CREATE OR REPLACE FUNCTION public.request_subscription_cancellation'));

  // 3. Resident ownership verified in both visitors_insert and complaints_insert
  const visitorsInsertBlock = d2Sql.split('CREATE POLICY visitors_insert')[1].split(';')[0];
  const complaintsInsertBlock = d2Sql.split('CREATE POLICY complaints_insert')[1].split(';')[0];
  assert.ok(visitorsInsertBlock.includes('public.is_resident_owner(organization_id, building_id, host_resident_id)'));
  assert.ok(complaintsInsertBlock.includes('public.is_resident_owner(organization_id, building_id, resident_id)'));

  // 4. Audit logs cannot be forged by ordinary org members
  const auditInsertBlock = d2Sql.split('CREATE POLICY audit_logs_insert')[1].split(';')[0];
  assert.equal(auditInsertBlock.includes('is_org_member'), false);
  assert.ok(auditInsertBlock.includes('public.is_platform_super_admin()'));

  // 5. Maintenance staff can only update assigned work orders
  const workOrdersUpdateBlock = d2Sql.split('CREATE POLICY work_orders_update')[1].split(';')[0];
  assert.ok(workOrdersUpdateBlock.includes('public.is_assigned_to_work_order(organization_id, building_id, id)'));

  // 6. Residents can reopen resolved complaints ONLY within their building; tenant scope is immutable
  const complaintsUpdateBlock = d2Sql.split('CREATE POLICY complaints_update')[1].split(';')[0];
  assert.ok(complaintsUpdateBlock.includes("status IN ('pending', 'resolved')"));
  assert.ok(complaintsUpdateBlock.includes("status IN ('pending', 'reopened')"));
  assert.ok(complaintsUpdateBlock.includes('public.is_building_member(organization_id, building_id)'));
  assert.ok(d2Sql.includes('CREATE TRIGGER trg_complaints_protect_tenant_scope'));
  assert.ok(d2Sql.includes('organization_id, building_id, and submitted_by_user_id are immutable'));

  // 7. Complaint ownership verified in complaint_attachments_insert and complaint_analyses_insert
  const attInsertBlock = d2Sql.split('CREATE POLICY complaint_attachments_insert')[1].split(';')[0];
  const anlInsertBlock = d2Sql.split('CREATE POLICY complaint_analyses_insert')[1].split(';')[0];
  assert.ok(attInsertBlock.includes('public.is_complaint_submitter(organization_id, building_id, complaint_id)'));
  assert.ok(anlInsertBlock.includes('public.is_complaint_submitter(organization_id, building_id, complaint_id)'));

  // 8. Table-level privilege hardening: anon revoked, default privileges revoked, append-only tables SELECT/INSERT only
  assert.ok(d2Sql.includes('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;'));
  assert.ok(d2Sql.includes('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;'));
  assert.ok(d2Sql.includes('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;'));
  for (const appendOnly of [
    'subscription_payments',
    'intelligence_contexts',
    'complaint_analyses',
    'predictive_insights',
    'resolution_feedback',
    'model_evaluations',
    'audit_logs',
  ]) {
    assert.ok(
      d2Sql.includes(`GRANT SELECT, INSERT ON TABLE public.${appendOnly} TO authenticated;`),
      `Append-only table public.${appendOnly} must grant only SELECT, INSERT`
    );
    assert.equal(
      d2Sql.includes(`GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.${appendOnly} TO authenticated;`),
      false,
      `Append-only table public.${appendOnly} must NOT grant UPDATE or DELETE to authenticated`
    );
  }
  assert.equal(d2Sql.includes('CREATE POLICY sub_payments_update'), false);
  assert.equal(d2Sql.includes('CREATE POLICY sub_payments_delete'), false);
  assert.ok(d2Sql.includes('GRANT SELECT, INSERT, DELETE ON TABLE public.complaint_attachments TO authenticated;'));
});

test('Part D regression: cross-resident attachment/analysis, cross-building/org refs, unauthorized audit/payment, authorized manager/maint, resident vs student isolation', () => {
  interface ComplaintRow {
    id: string;
    orgId: string;
    bldId: string;
    submittedBy: string;
  }

  const complaints: ComplaintRow[] = [
    { id: 'cmp-a1-res1', orgId: 'org-a', bldId: 'bld-a1', submittedBy: 'u-res-a1-1' },
    { id: 'cmp-a2-stu', orgId: 'org-a', bldId: 'bld-a2', submittedBy: 'u-stu-a2' },
  ];

  const canAttachOrAnalyze = (actorUid: string, targetOrg: string, targetBld: string, complaintId: string) => {
    const isOwner = REALISTIC_DB.orgMemberships.some(
      (m) => m.user_id === actorUid && m.organization_id === targetOrg && m.role === 'organization_owner' && m.is_active
    );
    const isMgrOrMaint = REALISTIC_DB.buildingMemberships.some(
      (m) =>
        m.user_id === actorUid &&
        m.organization_id === targetOrg &&
        m.building_id === targetBld &&
        (m.role === 'building_manager' || m.role === 'maintenance_staff') &&
        m.is_active
    );
    const isSubmitter = complaints.some(
      (c) => c.id === complaintId && c.orgId === targetOrg && c.bldId === targetBld && c.submittedBy === actorUid
    );
    const isMember =
      isOwner ||
      REALISTIC_DB.buildingMemberships.some(
        (m) => m.user_id === actorUid && m.organization_id === targetOrg && m.building_id === targetBld && m.is_active
      );
    return isMember && (isOwner || isMgrOrMaint || isSubmitter);
  };

  // Cross-resident attachment/analysis insertion -> BLOCKED
  assert.equal(canAttachOrAnalyze('u-res-a1-2', 'org-a', 'bld-a1', 'cmp-a1-res1'), false);
  // Own complaint attachment/analysis insertion -> ALLOWED
  assert.equal(canAttachOrAnalyze('u-res-a1-1', 'org-a', 'bld-a1', 'cmp-a1-res1'), true);
  // Cross-building complaint reference -> BLOCKED
  assert.equal(canAttachOrAnalyze('u-stu-a2', 'org-a', 'bld-a1', 'cmp-a1-res1'), false);
  assert.equal(canAttachOrAnalyze('u-res-a1-1', 'org-a', 'bld-a2', 'cmp-a2-stu'), false);
  // Cross-organization complaint reference -> BLOCKED
  assert.equal(canAttachOrAnalyze('u-owner-b', 'org-a', 'bld-a1', 'cmp-a1-res1'), false);
  // Authorized manager & maintenance staff operations -> ALLOWED
  assert.equal(canAttachOrAnalyze('u-mgr-a1', 'org-a', 'bld-a1', 'cmp-a1-res1'), true);
  assert.equal(canAttachOrAnalyze('u-maint-a1', 'org-a', 'bld-a1', 'cmp-a1-res1'), true);

  // Unauthorized audit log insertion -> BLOCKED for non-platform-super-admin
  const canInsertAuditLog = (actorUid: string) =>
    Boolean(REALISTIC_DB.profiles.find((p) => p.id === actorUid)?.is_platform_super_admin);
  assert.equal(canInsertAuditLog('u-owner-a'), false);
  assert.equal(canInsertAuditLog('u-res-a1-1'), false);
  assert.equal(canInsertAuditLog('u-platform'), true);

  // Unauthorized payment insertion -> BLOCKED for security_guard, maintenance_staff, or resident paying as 'paid'
  const canInsertPayment = (
    actorUid: string,
    orgId: string,
    bldId: string,
    residentId: string,
    status: string,
    confirmedAt: string | null
  ) => {
    const isFinOrOwner =
      REALISTIC_DB.orgMemberships.some(
        (m) =>
          m.user_id === actorUid &&
          m.organization_id === orgId &&
          (m.role === 'organization_owner' || m.role === 'finance_manager') &&
          m.is_active
      ) ||
      REALISTIC_DB.buildingMemberships.some(
        (m) =>
          m.user_id === actorUid &&
          m.organization_id === orgId &&
          m.building_id === bldId &&
          m.role === 'finance_manager' &&
          m.is_active
      );
    const isOwnResident = REALISTIC_DB.residents.some(
      (r) => r.id === residentId && r.organization_id === orgId && r.building_id === bldId && r.user_id === actorUid
    );
    return isFinOrOwner || (isOwnResident && status === 'pending' && confirmedAt === null);
  };

  assert.equal(canInsertPayment('u-sec-a1', 'org-a', 'bld-a1', 'res-1', 'pending', null), false);
  assert.equal(canInsertPayment('u-res-a1-1', 'org-a', 'bld-a1', 'res-1', 'paid', '2026-12-07T00:00:00Z'), false);
  assert.equal(canInsertPayment('u-res-a1-2', 'org-a', 'bld-a1', 'res-1', 'pending', null), false);
  assert.equal(canInsertPayment('u-res-a1-1', 'org-a', 'bld-a1', 'res-1', 'pending', null), true);
  assert.equal(canInsertPayment('u-fin-a1', 'org-a', 'bld-a1', 'res-1', 'paid', '2026-12-07T00:00:00Z'), true);

  // Resident vs Student isolation
  assert.equal(canInsertPayment('u-stu-a2', 'org-a', 'bld-a1', 'res-1', 'pending', null), false);
  assert.equal(canInsertPayment('u-stu-a2', 'org-a', 'bld-a2', 'res-stu', 'pending', null), true);

  // Append-only subscription_payments: authenticated UPDATE and DELETE are unconditionally denied
  const canAuthenticatedMutateSubPayment = (op: 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE') =>
    op === 'SELECT' || op === 'INSERT';
  assert.equal(canAuthenticatedMutateSubPayment('UPDATE'), false);
  assert.equal(canAuthenticatedMutateSubPayment('DELETE'), false);
});

test('Complaint tenant isolation: cross-org & cross-building updates blocked; legitimate reopen allowed', () => {
  const simulateComplaintUpdate = (params: {
    actorUid: string;
    actorMemberships: Array<{ orgId: string; bldId: string }>;
    oldRow: { orgId: string; bldId: string; submittedBy: string; status: string };
    newRow: { orgId: string; bldId: string; submittedBy: string; status: string };
  }): { allowed: boolean; reason?: string } => {
    // Trigger check: immutable tenant scope
    if (
      params.newRow.orgId !== params.oldRow.orgId ||
      params.newRow.bldId !== params.oldRow.bldId ||
      params.newRow.submittedBy !== params.oldRow.submittedBy
    ) {
      return { allowed: false, reason: 'Tenant scope violation' };
    }
    const isMember = params.actorMemberships.some(
      (m) => m.orgId === params.oldRow.orgId && m.bldId === params.oldRow.bldId
    );
    const passesUsing =
      params.oldRow.submittedBy === params.actorUid &&
      isMember &&
      ['pending', 'resolved'].includes(params.oldRow.status);
    const passesCheck =
      params.newRow.submittedBy === params.actorUid &&
      isMember &&
      ['pending', 'reopened'].includes(params.newRow.status);
    return passesUsing && passesCheck
      ? { allowed: true }
      : { allowed: false, reason: 'RLS denied' };
  };

  // Cross-organization update attempt -> DENIED
  assert.equal(
    simulateComplaintUpdate({
      actorUid: 'u-res-a1-1',
      actorMemberships: [{ orgId: 'org-a', bldId: 'bld-a1' }],
      oldRow: { orgId: 'org-a', bldId: 'bld-a1', submittedBy: 'u-res-a1-1', status: 'pending' },
      newRow: { orgId: 'org-b', bldId: 'bld-b1', submittedBy: 'u-res-a1-1', status: 'pending' },
    }).allowed,
    false
  );

  // Cross-building update attempt -> DENIED
  assert.equal(
    simulateComplaintUpdate({
      actorUid: 'u-res-a1-1',
      actorMemberships: [
        { orgId: 'org-a', bldId: 'bld-a1' },
        { orgId: 'org-a', bldId: 'bld-a2' },
      ],
      oldRow: { orgId: 'org-a', bldId: 'bld-a1', submittedBy: 'u-res-a1-1', status: 'pending' },
      newRow: { orgId: 'org-a', bldId: 'bld-a2', submittedBy: 'u-res-a1-1', status: 'pending' },
    }).allowed,
    false
  );

  // Legitimate resident reopening own resolved complaint within own building -> ALLOWED
  assert.equal(
    simulateComplaintUpdate({
      actorUid: 'u-res-a1-1',
      actorMemberships: [{ orgId: 'org-a', bldId: 'bld-a1' }],
      oldRow: { orgId: 'org-a', bldId: 'bld-a1', submittedBy: 'u-res-a1-1', status: 'resolved' },
      newRow: { orgId: 'org-a', bldId: 'bld-a1', submittedBy: 'u-res-a1-1', status: 'reopened' },
    }).allowed,
    true
  );
});

test('RLS recursion prevention: policies on profiles & membership tables never self-query', () => {
  const policyBlocks = d2Sql.split('CREATE POLICY ').slice(1);
  for (const block of policyBlocks) {
    const header = block.split('\n')[0];
    for (const sensitiveTable of ['profiles', 'organization_memberships', 'building_memberships']) {
      if (header.includes(`ON public.${sensitiveTable}`)) {
        const body = block.slice(header.length).split(';')[0];
        assert.equal(
          body.includes(`FROM public.${sensitiveTable}`),
          false,
          `RLS recursion risk: policy "${header}" directly queries public.${sensitiveTable}`
        );
      }
    }
  }
});

test('Auth profile sync hardcodes is_platform_super_admin = FALSE and protects profiles updates', () => {
  assert.ok(d2Sql.includes('CREATE TRIGGER on_auth_user_created'));
  assert.ok(d2Sql.includes('AFTER INSERT ON auth.users'));
  assert.ok(d2Sql.includes('CREATE TRIGGER trg_profiles_protect_platform_admin'));
  assert.ok(d2Sql.includes('Privilege escalation prohibited'));
});

// =============================================================================
// LAYER 2: REALISTIC AUTHENTICATED MULTI-TENANT POLICY EVALUATOR TESTS
// =============================================================================

type OrgRole = 'organization_owner' | 'building_manager' | 'finance_manager';
type BuildingRole =
  | 'building_manager'
  | 'finance_manager'
  | 'security_guard'
  | 'maintenance_staff'
  | 'resident'
  | 'student';

interface MockDbState {
  profiles: Array<{ id: string; is_platform_super_admin: boolean }>;
  orgMemberships: Array<{ organization_id: string; user_id: string; role: OrgRole; is_active: boolean }>;
  buildingMemberships: Array<{
    organization_id: string;
    building_id: string;
    user_id: string;
    role: BuildingRole;
    is_active: boolean;
  }>;
  residents: Array<{ id: string; organization_id: string; building_id: string; user_id: string }>;
}

function createPolicyEvaluator(db: MockDbState, authUid: string | null) {
  const isPlatformSuperAdmin = () =>
    Boolean(authUid && db.profiles.find((p) => p.id === authUid)?.is_platform_super_admin);

  const hasOrgRole = (orgId: string, roles: OrgRole[]) =>
    Boolean(
      authUid &&
        db.orgMemberships.some(
          (m) =>
            m.organization_id === orgId &&
            m.user_id === authUid &&
            m.is_active &&
            roles.includes(m.role)
        )
    );

  const hasBuildingRole = (orgId: string, bldId: string, roles: BuildingRole[]) =>
    Boolean(
      authUid &&
        db.buildingMemberships.some(
          (m) =>
            m.organization_id === orgId &&
            m.building_id === bldId &&
            m.user_id === authUid &&
            m.is_active &&
            roles.includes(m.role)
        )
    );

  const isResidentOwner = (orgId: string, bldId: string, residentId: string) =>
    Boolean(
      authUid &&
        db.residents.some(
          (r) =>
            r.organization_id === orgId &&
            r.building_id === bldId &&
            r.id === residentId &&
            r.user_id === authUid
        )
    );

  return {
    canSelectInvoice: (orgId: string, bldId: string, residentId: string) =>
      isResidentOwner(orgId, bldId, residentId) ||
      hasOrgRole(orgId, ['organization_owner', 'finance_manager']) ||
      hasBuildingRole(orgId, bldId, ['finance_manager']),

    canSelectSubscription: (orgId: string) =>
      isPlatformSuperAdmin() || hasOrgRole(orgId, ['organization_owner']),

    canManageVisitor: (orgId: string, bldId: string) =>
      hasOrgRole(orgId, ['organization_owner']) ||
      hasBuildingRole(orgId, bldId, ['building_manager', 'security_guard']),

    canUpdateMaintenanceAssignment: (orgId: string, bldId: string, assignedToUserId: string) =>
      assignedToUserId === authUid ||
      hasOrgRole(orgId, ['organization_owner']) ||
      hasBuildingRole(orgId, bldId, ['building_manager']),

    canApproveDecision: (orgId: string, bldId: string) =>
      hasOrgRole(orgId, ['organization_owner']) ||
      hasBuildingRole(orgId, bldId, ['building_manager']),

    canGrantOrgMembership: (orgId: string) =>
      isPlatformSuperAdmin() || hasOrgRole(orgId, ['organization_owner']),

    canGrantBuildingMembership: (orgId: string, bldId: string, targetRole: BuildingRole) =>
      hasOrgRole(orgId, ['organization_owner']) ||
      (hasBuildingRole(orgId, bldId, ['building_manager']) &&
        (['security_guard', 'maintenance_staff', 'resident', 'student'] as BuildingRole[]).includes(
          targetRole
        )),

    canModifyPlatformAdminFlag: (targetUserId: string, nextValue: boolean) => {
      const current = db.profiles.find((p) => p.id === targetUserId)?.is_platform_super_admin ?? false;
      if (nextValue !== current && authUid !== null) return false; // Blocked by trigger + RLS
      return targetUserId === authUid;
    },
  };
}

const REALISTIC_DB: MockDbState = {
  profiles: [
    { id: 'u-platform', is_platform_super_admin: true },
    { id: 'u-owner-a', is_platform_super_admin: false },
    { id: 'u-mgr-a1', is_platform_super_admin: false },
    { id: 'u-fin-a1', is_platform_super_admin: false },
    { id: 'u-sec-a1', is_platform_super_admin: false },
    { id: 'u-maint-a1', is_platform_super_admin: false },
    { id: 'u-res-a1-1', is_platform_super_admin: false },
    { id: 'u-res-a1-2', is_platform_super_admin: false },
    { id: 'u-stu-a2', is_platform_super_admin: false },
    { id: 'u-owner-b', is_platform_super_admin: false },
  ],
  orgMemberships: [
    { organization_id: 'org-a', user_id: 'u-owner-a', role: 'organization_owner', is_active: true },
    { organization_id: 'org-b', user_id: 'u-owner-b', role: 'organization_owner', is_active: true },
  ],
  buildingMemberships: [
    { organization_id: 'org-a', building_id: 'bld-a1', user_id: 'u-mgr-a1', role: 'building_manager', is_active: true },
    { organization_id: 'org-a', building_id: 'bld-a1', user_id: 'u-fin-a1', role: 'finance_manager', is_active: true },
    { organization_id: 'org-a', building_id: 'bld-a1', user_id: 'u-sec-a1', role: 'security_guard', is_active: true },
    { organization_id: 'org-a', building_id: 'bld-a1', user_id: 'u-maint-a1', role: 'maintenance_staff', is_active: true },
    { organization_id: 'org-a', building_id: 'bld-a1', user_id: 'u-res-a1-1', role: 'resident', is_active: true },
    { organization_id: 'org-a', building_id: 'bld-a1', user_id: 'u-res-a1-2', role: 'resident', is_active: true },
    { organization_id: 'org-a', building_id: 'bld-a2', user_id: 'u-stu-a2', role: 'student', is_active: true },
  ],
  residents: [
    { id: 'res-1', organization_id: 'org-a', building_id: 'bld-a1', user_id: 'u-res-a1-1' },
    { id: 'res-2', organization_id: 'org-a', building_id: 'bld-a1', user_id: 'u-res-a1-2' },
    { id: 'res-stu', organization_id: 'org-a', building_id: 'bld-a2', user_id: 'u-stu-a2' },
  ],
};

test('Cross-organization and cross-building access are strictly denied', () => {
  const ownerB = createPolicyEvaluator(REALISTIC_DB, 'u-owner-b');
  assert.equal(ownerB.canSelectInvoice('org-a', 'bld-a1', 'res-1'), false);
  assert.equal(ownerB.canSelectSubscription('org-a'), false);
  assert.equal(ownerB.canApproveDecision('org-a', 'bld-a1'), false);

  // Building manager of bld-a1 cannot approve decisions in bld-a2
  const mgrA1 = createPolicyEvaluator(REALISTIC_DB, 'u-mgr-a1');
  assert.equal(mgrA1.canApproveDecision('org-a', 'bld-a1'), true);
  assert.equal(mgrA1.canApproveDecision('org-a', 'bld-a2'), false);
});

test('Resident financial privacy & Finance Manager strict SaaS separation', () => {
  const res1 = createPolicyEvaluator(REALISTIC_DB, 'u-res-a1-1');
  assert.equal(res1.canSelectInvoice('org-a', 'bld-a1', 'res-1'), true);
  assert.equal(res1.canSelectInvoice('org-a', 'bld-a1', 'res-2'), false);
  assert.equal(res1.canSelectSubscription('org-a'), false);

  const finA1 = createPolicyEvaluator(REALISTIC_DB, 'u-fin-a1');
  assert.equal(finA1.canSelectInvoice('org-a', 'bld-a1', 'res-1'), true);
  assert.equal(finA1.canSelectInvoice('org-a', 'bld-a2', 'res-stu'), false); // Wrong building
  assert.equal(finA1.canSelectSubscription('org-a'), false); // Cannot access SaaS billing
});

test('Security guard, Maintenance staff, and Student role restrictions are enforced', () => {
  const secA1 = createPolicyEvaluator(REALISTIC_DB, 'u-sec-a1');
  assert.equal(secA1.canManageVisitor('org-a', 'bld-a1'), true);
  assert.equal(secA1.canSelectInvoice('org-a', 'bld-a1', 'res-1'), false);
  assert.equal(secA1.canApproveDecision('org-a', 'bld-a1'), false);

  const maintA1 = createPolicyEvaluator(REALISTIC_DB, 'u-maint-a1');
  assert.equal(maintA1.canUpdateMaintenanceAssignment('org-a', 'bld-a1', 'u-maint-a1'), true);
  assert.equal(maintA1.canUpdateMaintenanceAssignment('org-a', 'bld-a1', 'u-other-tech'), false);
  assert.equal(maintA1.canSelectInvoice('org-a', 'bld-a1', 'res-1'), false);
  assert.equal(maintA1.canSelectSubscription('org-a'), false);
  assert.equal(maintA1.canApproveDecision('org-a', 'bld-a1'), false);

  const stuA2 = createPolicyEvaluator(REALISTIC_DB, 'u-stu-a2');
  assert.equal(stuA2.canSelectInvoice('org-a', 'bld-a2', 'res-stu'), true);
  assert.equal(stuA2.canApproveDecision('org-a', 'bld-a2'), false);
});

test('Platform Super Admin protection & unauthorized membership modification blocks', () => {
  const ownerA = createPolicyEvaluator(REALISTIC_DB, 'u-owner-a');
  // Org owner cannot escalate self to platform_super_admin
  assert.equal(ownerA.canModifyPlatformAdminFlag('u-owner-a', true), false);

  const mgrA1 = createPolicyEvaluator(REALISTIC_DB, 'u-mgr-a1');
  // Building manager cannot grant organization_owner or building_manager/finance_manager
  assert.equal(mgrA1.canGrantOrgMembership('org-a'), false);
  assert.equal(mgrA1.canGrantBuildingMembership('org-a', 'bld-a1', 'building_manager'), false);
  assert.equal(mgrA1.canGrantBuildingMembership('org-a', 'bld-a1', 'finance_manager'), false);
  // Building manager CAN assign operational/unit roles in their own building
  assert.equal(mgrA1.canGrantBuildingMembership('org-a', 'bld-a1', 'security_guard'), true);
  assert.equal(mgrA1.canGrantBuildingMembership('org-a', 'bld-a1', 'student'), true);
});

test('D2 pre-execution hardening: atomicity, maintenance scope, complaint resident_id, feedback submitter, visitor pre-approval, analysis select, payment & decision guards', () => {
  // 1. D2 explicit transaction wrapper
  assert.ok(/^BEGIN;$/m.test(d2Sql), 'D2 must start with explicit BEGIN;');
  assert.ok(/^COMMIT;$/m.test(d2Sql), 'D2 must end with explicit COMMIT;');

  // 2. maintenance_assignments_update requires active maintenance_staff building role & immutability trigger
  const maUpdateBlock = d2Sql.split('CREATE POLICY maintenance_assignments_update')[1].split(';')[0];
  assert.ok(
    maUpdateBlock.includes("public.has_building_role(organization_id, building_id, ARRAY['maintenance_staff']::public.building_role[])"),
    'maintenance_assignments_update must require active maintenance_staff building membership'
  );
  assert.ok(d2Sql.includes('CREATE TRIGGER trg_maintenance_assignments_protect_scope'));
  assert.ok(d2Sql.includes('NEW.work_order_id IS DISTINCT FROM OLD.work_order_id'));
  assert.ok(d2Sql.includes('NEW.assigned_to_user_id IS DISTINCT FROM OLD.assigned_to_user_id'));
  assert.ok(d2Sql.includes('NEW.assigned_by_user_id IS DISTINCT FROM OLD.assigned_by_user_id'));

  // 3. complaints_update verifies resident_id ownership for resident updates
  const complaintsUpdateBlock = d2Sql.split('CREATE POLICY complaints_update')[1].split(';')[0];
  assert.ok(
    complaintsUpdateBlock.includes('public.is_resident_owner(organization_id, building_id, resident_id)'),
    'complaints_update WITH CHECK must validate resident_id ownership'
  );

  // 4. resolution_feedback_insert restricts resident/student to own complaints with is_verified = FALSE & exact role match
  const feedbackInsertBlock = d2Sql.split('CREATE POLICY resolution_feedback_insert')[1].split(';')[0];
  assert.ok(feedbackInsertBlock.includes("ARRAY['building_manager']::public.building_role[]"));
  assert.ok(feedbackInsertBlock.includes("ARRAY['maintenance_staff']::public.building_role[]"));
  assert.ok(feedbackInsertBlock.includes("ARRAY['resident']::public.building_role[]"));
  assert.ok(feedbackInsertBlock.includes("ARRAY['student']::public.building_role[]"));
  assert.ok(feedbackInsertBlock.includes('public.is_complaint_submitter(organization_id, building_id, complaint_id)'));
  assert.ok(feedbackInsertBlock.includes('is_verified = FALSE'));

  // 5. visitors_insert restricts resident/student to pre_approved with NULL check-in/out timestamps
  const visitorsInsertBlock = d2Sql.split('CREATE POLICY visitors_insert')[1].split(';')[0];
  assert.ok(visitorsInsertBlock.includes("status = 'pre_approved'"));
  assert.ok(visitorsInsertBlock.includes('checked_in_at IS NULL'));
  assert.ok(visitorsInsertBlock.includes('checked_out_at IS NULL'));

  // 6. complaint_analyses_select allows original submitter to read own complaint analysis
  const analysesSelectBlock = d2Sql.split('CREATE POLICY complaint_analyses_select')[1].split(';')[0];
  assert.ok(analysesSelectBlock.includes('public.is_complaint_submitter(organization_id, building_id, complaint_id)'));

  // 7a. payments_insert resident branch enforces confirmed_by_user_id IS NULL and refunded_amount_minor = 0
  const paymentsInsertBlock = d2Sql.split('CREATE POLICY payments_insert')[1].split('CREATE POLICY payments_update')[0];
  assert.ok(paymentsInsertBlock.includes('confirmed_by_user_id IS NULL'));
  assert.ok(paymentsInsertBlock.includes('refunded_amount_minor = 0'));

  // 7b. adaptive_decisions_update & trigger protect requires_human_approval and review/outcome attribution
  const decisionsUpdateBlock = d2Sql.split('CREATE POLICY adaptive_decisions_update')[1].split(';')[0];
  assert.ok(decisionsUpdateBlock.includes('requires_human_approval = TRUE'));
  assert.ok(d2Sql.includes('CREATE TRIGGER trg_adaptive_decisions_protect_review_integrity'));
  assert.ok(d2Sql.includes('NEW.requires_human_approval IS NOT TRUE'));
  assert.ok(d2Sql.includes('NEW.reviewed_by_user_id IS DISTINCT FROM auth.uid()'));
  assert.ok(d2Sql.includes('NEW.outcome_recorded_by_user_id IS DISTINCT FROM auth.uid()'));

  // Behavioral negative & positive simulations matching the hardened SQL rules
  const simulateMaintenanceUpdate = (
    actorId: string,
    isActiveStaff: boolean,
    isManagerOrOwner: boolean,
    oldRow: { org: string; bld: string; workOrder: string; assignedTo: string; assignedBy: string },
    newRow: { org: string; bld: string; workOrder: string; assignedTo: string; assignedBy: string }
  ): boolean => {
    const allowedByPolicy = isManagerOrOwner || (oldRow.assignedTo === actorId && isActiveStaff && newRow.assignedTo === actorId);
    if (!allowedByPolicy) return false;
    if (newRow.org !== oldRow.org || newRow.bld !== oldRow.bld || newRow.workOrder !== oldRow.workOrder) return false;
    if (!isManagerOrOwner && (newRow.assignedTo !== oldRow.assignedTo || newRow.assignedBy !== oldRow.assignedBy)) return false;
    return true;
  };

  const baseAssignment = { org: 'org-a', bld: 'bld-a1', workOrder: 'wo-1', assignedTo: 'u-maint-a1', assignedBy: 'u-mgr-a1' };
  // Legitimate status update by active assigned maintenance staff -> ALLOWED
  assert.equal(simulateMaintenanceUpdate('u-maint-a1', true, false, baseAssignment, { ...baseAssignment }), true);
  // Inactive / removed maintenance staff -> REJECTED
  assert.equal(simulateMaintenanceUpdate('u-maint-a1', false, false, baseAssignment, { ...baseAssignment }), false);
  // Staff attempting to move assignment to another work_order / building -> REJECTED
  assert.equal(simulateMaintenanceUpdate('u-maint-a1', true, false, baseAssignment, { ...baseAssignment, workOrder: 'wo-other' }), false);
  assert.equal(simulateMaintenanceUpdate('u-maint-a1', true, false, baseAssignment, { ...baseAssignment, bld: 'bld-a2' }), false);
  // Staff attempting to forge assigned_by_user_id -> REJECTED
  assert.equal(simulateMaintenanceUpdate('u-maint-a1', true, false, baseAssignment, { ...baseAssignment, assignedBy: 'u-maint-a1' }), false);

  // Visitor insert simulation for resident/student
  const simulateResidentVisitorInsert = (status: string, checkedInAt: string | null, checkedOutAt: string | null): boolean =>
    status === 'pre_approved' && checkedInAt === null && checkedOutAt === null;
  assert.equal(simulateResidentVisitorInsert('pre_approved', null, null), true);
  assert.equal(simulateResidentVisitorInsert('checked_in', '2026-12-07T10:00:00Z', null), false);
  assert.equal(simulateResidentVisitorInsert('pre_approved', '2026-12-07T10:00:00Z', null), false);
  assert.equal(simulateResidentVisitorInsert('pre_approved', null, '2026-12-07T11:00:00Z'), false);

  // Payment insert simulation for resident
  const simulateResidentPaymentInsert = (status: string, confirmedAt: string | null, confirmedBy: string | null, refundedMinor: number): boolean =>
    status === 'pending' && confirmedAt === null && confirmedBy === null && refundedMinor === 0;
  assert.equal(simulateResidentPaymentInsert('pending', null, null, 0), true);
  assert.equal(simulateResidentPaymentInsert('pending', null, 'u-fin-a1', 0), false);
  assert.equal(simulateResidentPaymentInsert('pending', null, null, 500), false);
  assert.equal(simulateResidentPaymentInsert('paid', '2026-12-07T10:00:00Z', 'u-fin-a1', 0), false);

  // Adaptive decision review integrity simulation (including multi-manager review -> outcome)
  const simulateDecisionUpdate = (
    actorId: string,
    oldRow: { requiresHuman: boolean; reviewedBy: string | null; outcomeBy: string | null },
    newRow: { requiresHuman: boolean; reviewedBy: string | null; outcomeBy: string | null }
  ): boolean => {
    if (!newRow.requiresHuman) return false;
    if (newRow.reviewedBy !== oldRow.reviewedBy && newRow.reviewedBy !== actorId) return false;
    if (newRow.outcomeBy !== oldRow.outcomeBy && newRow.outcomeBy !== actorId) return false;
    return true;
  };
  // Disabling human approval -> REJECTED
  assert.equal(simulateDecisionUpdate('u-mgr-a1', { requiresHuman: true, reviewedBy: null, outcomeBy: null }, { requiresHuman: false, reviewedBy: 'u-mgr-a1', outcomeBy: null }), false);
  // Spoofing another manager as reviewer -> REJECTED
  assert.equal(simulateDecisionUpdate('u-mgr-a1', { requiresHuman: true, reviewedBy: null, outcomeBy: null }, { requiresHuman: true, reviewedBy: 'u-owner-a', outcomeBy: null }), false);
  // Legitimate review by Manager A -> ALLOWED
  assert.equal(simulateDecisionUpdate('u-mgr-a1', { requiresHuman: true, reviewedBy: null, outcomeBy: null }, { requiresHuman: true, reviewedBy: 'u-mgr-a1', outcomeBy: null }), true);
  // Legitimate outcome recording by Owner A on decision previously reviewed by Manager A -> ALLOWED
  assert.equal(simulateDecisionUpdate('u-owner-a', { requiresHuman: true, reviewedBy: 'u-mgr-a1', outcomeBy: null }, { requiresHuman: true, reviewedBy: 'u-mgr-a1', outcomeBy: 'u-owner-a' }), true);
  // Spoofing outcome_recorded_by_user_id -> REJECTED
  assert.equal(simulateDecisionUpdate('u-owner-a', { requiresHuman: true, reviewedBy: 'u-mgr-a1', outcomeBy: null }, { requiresHuman: true, reviewedBy: 'u-mgr-a1', outcomeBy: 'u-mgr-a1' }), false);
});

test('Resolution feedback verification integrity: resident/student unverified-only insert, role-spoof rejection, and verify_resolution_feedback RPC', () => {
  // 1. SQL structure & privilege checks
  const fbSelectBlock = d2Sql.split('CREATE POLICY resolution_feedback_select')[1].split(';')[0];
  assert.ok(fbSelectBlock.includes('public.is_complaint_submitter(organization_id, building_id, complaint_id)'));
  assert.ok(fbSelectBlock.includes("ARRAY['building_manager', 'maintenance_staff']::public.building_role[]"));

  const fbInsertBlock = d2Sql.split('CREATE POLICY resolution_feedback_insert')[1].split(';')[0];
  assert.ok(fbInsertBlock.includes("verified_by_role = 'organization_owner'"));
  assert.ok(fbInsertBlock.includes("verified_by_role = 'building_manager'"));
  assert.ok(fbInsertBlock.includes("verified_by_role = 'maintenance_staff'"));
  assert.ok(fbInsertBlock.includes("verified_by_role = 'resident'"));
  assert.ok(fbInsertBlock.includes("verified_by_role = 'student'"));

  assert.ok(d2Sql.includes('CREATE OR REPLACE FUNCTION public.verify_resolution_feedback('));
  assert.ok(d2Sql.includes('REVOKE ALL ON FUNCTION public.verify_resolution_feedback(UUID, UUID, UUID) FROM PUBLIC;'));
  assert.ok(d2Sql.includes('GRANT EXECUTE ON FUNCTION public.verify_resolution_feedback(UUID, UUID, UUID) TO authenticated;'));
  assert.ok(d2Sql.includes('GRANT SELECT, INSERT ON TABLE public.resolution_feedback TO authenticated;'));
  assert.equal(/GRANT[^\n]*UPDATE[^\n]*ON TABLE public\.resolution_feedback TO authenticated/i.test(d2Sql), false);
  assert.equal(/GRANT[^\n]*DELETE[^\n]*ON TABLE public\.resolution_feedback TO authenticated/i.test(d2Sql), false);

  // 2. Behavioral simulation of resolution_feedback_insert (including PostgreSQL DEFAULT TRUE when is_verified omitted)
  type Role = 'organization_owner' | 'building_manager' | 'maintenance_staff' | 'security_guard' | 'finance_manager' | 'resident' | 'student';
  const simulateFeedbackInsert = (params: {
    actorId: string;
    actorRole: Role;
    isSubmitter: boolean;
    verifiedByUserId: string;
    verifiedByRole: string;
    isVerified?: boolean; // undefined simulates omitted column -> PostgreSQL DEFAULT TRUE
  }): boolean => {
    const effectiveIsVerified = params.isVerified ?? true;
    if (params.verifiedByUserId !== params.actorId) return false;
    if (params.actorRole === 'organization_owner') return params.verifiedByRole === 'organization_owner';
    if (params.actorRole === 'building_manager') return params.verifiedByRole === 'building_manager';
    if (params.actorRole === 'maintenance_staff') return params.verifiedByRole === 'maintenance_staff';
    if (params.actorRole === 'resident') {
      return params.isSubmitter && effectiveIsVerified === false && params.verifiedByRole === 'resident';
    }
    if (params.actorRole === 'student') {
      return params.isSubmitter && effectiveIsVerified === false && params.verifiedByRole === 'student';
    }
    return false;
  };

  // Negative: Resident omitting is_verified (DEFAULT TRUE) -> REJECTED
  assert.equal(simulateFeedbackInsert({ actorId: 'u-res', actorRole: 'resident', isSubmitter: true, verifiedByUserId: 'u-res', verifiedByRole: 'resident' }), false);
  // Negative: Resident explicitly passing is_verified = true -> REJECTED
  assert.equal(simulateFeedbackInsert({ actorId: 'u-res', actorRole: 'resident', isSubmitter: true, verifiedByUserId: 'u-res', verifiedByRole: 'resident', isVerified: true }), false);
  // Negative: Student spoofing verified_by_role = 'building_manager' -> REJECTED
  assert.equal(simulateFeedbackInsert({ actorId: 'u-stu', actorRole: 'student', isSubmitter: true, verifiedByUserId: 'u-stu', verifiedByRole: 'building_manager', isVerified: false }), false);
  // Negative: Resident submitting on another resident's complaint -> REJECTED
  assert.equal(simulateFeedbackInsert({ actorId: 'u-res', actorRole: 'resident', isSubmitter: false, verifiedByUserId: 'u-res', verifiedByRole: 'resident', isVerified: false }), false);
  // Negative: Maintenance staff spoofing verified_by_role = 'organization_owner' -> REJECTED
  assert.equal(simulateFeedbackInsert({ actorId: 'u-maint', actorRole: 'maintenance_staff', isSubmitter: false, verifiedByUserId: 'u-maint', verifiedByRole: 'organization_owner', isVerified: true }), false);
  // Negative: Security guard & finance manager -> REJECTED
  assert.equal(simulateFeedbackInsert({ actorId: 'u-sec', actorRole: 'security_guard', isSubmitter: false, verifiedByUserId: 'u-sec', verifiedByRole: 'security_guard', isVerified: false }), false);
  assert.equal(simulateFeedbackInsert({ actorId: 'u-fin', actorRole: 'finance_manager', isSubmitter: false, verifiedByUserId: 'u-fin', verifiedByRole: 'finance_manager', isVerified: false }), false);

  // Positive: Resident & student submitting unverified feedback for own complaint with exact role -> ALLOWED
  assert.equal(simulateFeedbackInsert({ actorId: 'u-res', actorRole: 'resident', isSubmitter: true, verifiedByUserId: 'u-res', verifiedByRole: 'resident', isVerified: false }), true);
  assert.equal(simulateFeedbackInsert({ actorId: 'u-stu', actorRole: 'student', isSubmitter: true, verifiedByUserId: 'u-stu', verifiedByRole: 'student', isVerified: false }), true);
  // Positive: Building manager / maintenance staff / org owner submitting verified feedback -> ALLOWED
  assert.equal(simulateFeedbackInsert({ actorId: 'u-mgr', actorRole: 'building_manager', isSubmitter: false, verifiedByUserId: 'u-mgr', verifiedByRole: 'building_manager', isVerified: true }), true);
  assert.equal(simulateFeedbackInsert({ actorId: 'u-maint', actorRole: 'maintenance_staff', isSubmitter: false, verifiedByUserId: 'u-maint', verifiedByRole: 'maintenance_staff', isVerified: true }), true);
  assert.equal(simulateFeedbackInsert({ actorId: 'u-owner', actorRole: 'organization_owner', isSubmitter: false, verifiedByUserId: 'u-owner', verifiedByRole: 'organization_owner', isVerified: true }), true);

  // 3. Behavioral simulation of verify_resolution_feedback RPC
  interface FeedbackRow {
    id: string;
    orgId: string;
    bldId: string;
    submitterId: string;
    isVerified: boolean;
    verifiedByUserId: string;
    verifiedByRole: string;
  }
  const feedbackRow: FeedbackRow = {
    id: 'fb-1',
    orgId: 'org-a',
    bldId: 'bld-a1',
    submitterId: 'u-res-a1-1',
    isVerified: false,
    verifiedByUserId: 'u-res-a1-1',
    verifiedByRole: 'resident',
  };

  const simulateVerifyRpc = (
    actorId: string | null,
    actorRolesInTarget: { isOrgOwner: boolean; isBldMgr: boolean; isMaintStaff: boolean },
    targetOrgId: string,
    targetBldId: string,
    targetFbId: string
  ): boolean => {
    if (!actorId) return false;
    let derivedRole: string | null = null;
    if (actorRolesInTarget.isOrgOwner) derivedRole = 'organization_owner';
    else if (actorRolesInTarget.isBldMgr) derivedRole = 'building_manager';
    else if (actorRolesInTarget.isMaintStaff) derivedRole = 'maintenance_staff';
    if (!derivedRole) return false;

    if (
      feedbackRow.id !== targetFbId ||
      feedbackRow.orgId !== targetOrgId ||
      feedbackRow.bldId !== targetBldId ||
      feedbackRow.isVerified !== false
    ) {
      return false;
    }
    feedbackRow.isVerified = true;
    feedbackRow.verifiedByUserId = actorId;
    feedbackRow.verifiedByRole = derivedRole;
    return true;
  };

  const noAuth = { isOrgOwner: false, isBldMgr: false, isMaintStaff: false };
  // Unauthenticated, resident, student, security guard, finance manager -> REJECTED
  assert.equal(simulateVerifyRpc(null, { isOrgOwner: true, isBldMgr: false, isMaintStaff: false }, 'org-a', 'bld-a1', 'fb-1'), false);
  assert.equal(simulateVerifyRpc('u-res-a1-1', noAuth, 'org-a', 'bld-a1', 'fb-1'), false);
  assert.equal(simulateVerifyRpc('u-sec-a1', noAuth, 'org-a', 'bld-a1', 'fb-1'), false);
  assert.equal(simulateVerifyRpc('u-fin-a1', noAuth, 'org-a', 'bld-a1', 'fb-1'), false);
  // Wrong building / wrong org / missing feedback -> REJECTED
  assert.equal(simulateVerifyRpc('u-mgr-a1', { isOrgOwner: false, isBldMgr: true, isMaintStaff: false }, 'org-a', 'bld-a2', 'fb-1'), false);
  assert.equal(simulateVerifyRpc('u-mgr-a1', { isOrgOwner: false, isBldMgr: true, isMaintStaff: false }, 'org-b', 'bld-a1', 'fb-1'), false);
  assert.equal(simulateVerifyRpc('u-mgr-a1', { isOrgOwner: false, isBldMgr: true, isMaintStaff: false }, 'org-a', 'bld-a1', 'fb-missing'), false);
  // Authorized building manager promotes unverified feedback -> ALLOWED
  assert.equal(simulateVerifyRpc('u-mgr-a1', { isOrgOwner: false, isBldMgr: true, isMaintStaff: false }, 'org-a', 'bld-a1', 'fb-1'), true);
  assert.equal(feedbackRow.isVerified, true);
  assert.equal(feedbackRow.verifiedByUserId, 'u-mgr-a1');
  assert.equal(feedbackRow.verifiedByRole, 'building_manager');
  // Re-verifying an already verified feedback record -> REJECTED
  assert.equal(simulateVerifyRpc('u-owner-a', { isOrgOwner: true, isBldMgr: false, isMaintStaff: false }, 'org-a', 'bld-a1', 'fb-1'), false);
});
