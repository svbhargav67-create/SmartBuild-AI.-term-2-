/**
 * Phase D5 — Building Management Application Integration Tests
 *
 * NOTE: These frontend unit/integration tests use mocked Supabase responses
 * to verify service contracts, input validation, role-based UI scoping,
 * honest empty/error states, and security guardrails.
 * Mocked tests do NOT prove live PostgreSQL RLS enforcement (see Phase D4).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';

import {
  computeScopedCapabilities,
  formatMinorCurrency,
  formatSupabaseError,
  normalizePagination,
} from '../src/services/bms/helpers.ts';
import {
  createBuilding,
  createOrganizationInvitation,
  listBuildings,
} from '../src/services/bms/organizationService.ts';
import {
  createComplaint,
  runHonestComplaintTriage,
  submitResolutionFeedback,
  updateComplaint,
  validateAttachmentFile,
} from '../src/services/bms/complaintService.ts';
import {
  assignStaffToWorkOrder,
  createWorkOrder,
  respondToMaintenanceAssignment,
} from '../src/services/bms/maintenanceService.ts';
import { createVisitor, updateVisitorStatus } from '../src/services/bms/visitorService.ts';
import {
  computeCurrencyFinancialSummaries,
  getPaymentGatewayAvailability,
  listInvoices,
} from '../src/services/bms/financeService.ts';
import type { InvoiceRecord, PaymentRecord } from '../src/services/bms/types.ts';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';
const BLD_A = '33333333-3333-4333-8333-333333333333';
const BLD_B = '44444444-4444-4444-8444-444444444444';
const USER_1 = '55555555-5555-4555-8555-555555555555';
const USER_2 = '66666666-6666-4666-8666-666666666666';
const WO_1 = '77777777-7777-4777-8777-777777777777';
const CMP_1 = '88888888-8888-4888-8888-888888888888';
const RES_1 = '99999999-9999-4999-8999-999999999999';
const UNIT_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function createMockSupabase(handler: {
  table?: string;
  onInsert?: (payload: Record<string, unknown>) => { data: unknown; error: unknown };
  onUpdate?: (payload: Record<string, unknown>) => { data: unknown; error: unknown };
  onSelect?: (filters: Record<string, unknown>) => { data: unknown; error: unknown; count?: number };
}): SupabaseClient {
  const filters: Record<string, unknown> = {};
  let mode: 'select' | 'insert' | 'update' = 'select';
  let writePayload: Record<string, unknown> = {};

  const builder: Record<string, unknown> = {
    select() {
      return builder;
    },
    insert(payload: Record<string, unknown>) {
      mode = 'insert';
      writePayload = payload;
      return builder;
    },
    update(payload: Record<string, unknown>) {
      mode = 'update';
      writePayload = payload;
      return builder;
    },
    eq(col: string, val: unknown) {
      filters[col] = val;
      return builder;
    },
    order() {
      return builder;
    },
    range() {
      if (mode === 'select' && handler.onSelect) {
        return Promise.resolve(handler.onSelect(filters));
      }
      return Promise.resolve({ data: [], error: null, count: 0 });
    },
    single() {
      if (mode === 'insert' && handler.onInsert) {
        return Promise.resolve(handler.onInsert(writePayload));
      }
      if (mode === 'update' && handler.onUpdate) {
        return Promise.resolve(handler.onUpdate(writePayload));
      }
      return Promise.resolve({ data: null, error: null });
    },
    maybeSingle() {
      if (handler.onSelect) return Promise.resolve(handler.onSelect(filters));
      return Promise.resolve({ data: null, error: null });
    },
  };

  return {
    from() {
      return builder;
    },
  } as unknown as SupabaseClient;
}

test('D5: Scoped role capabilities enforce org/building isolation and subscription separation', () => {
  // Finance Manager in Org A must NEVER inherit SaaS subscription permissions or leak into Org B
  const fmOrgA = computeScopedCapabilities({
    isPlatformSuperAdmin: false,
    organizationMemberships: [
      {
        id: 'om1',
        organizationId: ORG_A,
        organizationName: 'Org A',
        organizationType: 'Residential',
        role: 'finance_manager',
        isActive: true,
      },
    ],
    buildingMemberships: [],
    activeOrganizationId: ORG_A,
    activeBuildingId: null,
  });

  assert.equal(fmOrgA.isFinanceManager, true);
  assert.equal(fmOrgA.canViewBuildingFinance, true);
  assert.equal(fmOrgA.canViewSubscriptions, false);
  assert.equal(fmOrgA.canManageOrganization, false);

  // Same user viewing Org B has zero roles in Org B
  const fmOrgB = computeScopedCapabilities({
    isPlatformSuperAdmin: false,
    organizationMemberships: [
      {
        id: 'om1',
        organizationId: ORG_A,
        organizationName: 'Org A',
        organizationType: 'Residential',
        role: 'finance_manager',
        isActive: true,
      },
    ],
    buildingMemberships: [],
    activeOrganizationId: ORG_B,
    activeBuildingId: null,
  });
  assert.deepEqual(fmOrgB.roles, []);
  assert.equal(fmOrgB.canViewBuildingFinance, false);

  // Resident in Building A has zero roles in Building B
  const residentBldB = computeScopedCapabilities({
    isPlatformSuperAdmin: false,
    organizationMemberships: [],
    buildingMemberships: [
      {
        id: 'bm1',
        organizationId: ORG_A,
        buildingId: BLD_A,
        buildingName: 'Tower A',
        buildingType: 'apartment',
        role: 'resident',
        isActive: true,
      },
    ],
    activeOrganizationId: ORG_A,
    activeBuildingId: BLD_B,
  });
  assert.deepEqual(residentBldB.roles, []);
  assert.equal(residentBldB.isResidentOrStudent, false);
});

test('D5: Organization & building service validates inputs and scopes queries to organizationId', async () => {
  let capturedOrgFilter: unknown = null;
  const mockClient = createMockSupabase({
    onSelect: (filters) => {
      capturedOrgFilter = filters.organization_id;
      return {
        data: [
          {
            id: BLD_A,
            organization_id: ORG_A,
            name: 'Skyline Residency',
            building_type: 'apartment',
            floors_count: 10,
            units_count: 40,
            total_capacity: 120,
            address: '100 Main St',
            contact_email: null,
            contact_phone: null,
            currency_code: 'INR',
            is_active: true,
            created_at: '2026-01-01T00:00:00Z',
            updated_at: '2026-01-01T00:00:00Z',
          },
        ],
        error: null,
        count: 1,
      };
    },
  });

  const res = await listBuildings(ORG_A, { page: 1, pageSize: 10 }, mockClient);
  assert.equal(res.ok, true);
  assert.equal(capturedOrgFilter, ORG_A);
  assert.equal(res.data?.items.length, 1);

  // Invalid building type rejected before DB call
  const badBld = await createBuilding(
    {
      organizationId: ORG_A,
      name: 'Invalid',
      buildingType: 'commercial_building' as unknown as 'apartment',
      floorsCount: 2,
      unitsCount: 5,
      totalCapacity: 10,
      address: '123 Road',
      currencyCode: 'INR',
    },
    mockClient
  );
  assert.equal(badBld.ok, false);
  assert.match(badBld.error ?? '', /not supported by the current database schema/i);

  // Invitation creation hashes token (never stores plaintext) and enforces pending status
  let insertedInvite: Record<string, unknown> | null = null;
  const inviteClient = createMockSupabase({
    onInsert: (payload) => {
      insertedInvite = payload;
      return {
        data: {
          id: CMP_1,
          ...payload,
          created_at: '2026-01-01T00:00:00Z',
        },
        error: null,
      };
    },
  });

  const invRes = await createOrganizationInvitation(
    {
      organizationId: ORG_A,
      invitedByUserId: USER_1,
      invitedEmail: 'resident@example.com',
      scope: 'building',
      buildingId: BLD_A,
      buildingRole: 'resident',
    },
    inviteClient
  );
  assert.equal(invRes.ok, true);
  assert.ok(invRes.data?.rawToken && invRes.data.rawToken.length >= 32);
  assert.equal(insertedInvite?.status, 'pending');
  assert.equal(insertedInvite?.accepted_by_user_id, null);
  assert.notEqual(insertedInvite?.token_hash, invRes.data?.rawToken);
  assert.equal(String(insertedInvite?.token_hash).length, 64);
});

test('D5: Complaint submission, local triage labeling, status update, and resident feedback RLS rules', async () => {
  // Honest local triage labeling when Adaption endpoint is not configured
  const triage = runHonestComplaintTriage({
    title: 'Main water pipe leaking on 2nd floor',
    description: 'Continuous water leak flooding corridor',
    buildingType: 'apartment',
    language: 'en',
  });
  assert.equal(triage.inferenceSource, 'local_rule_engine');
  assert.match(triage.inferenceLabel, /Local deterministic/i);

  // Attachment validation
  assert.equal(validateAttachmentFile({ name: 'a.jpg', type: 'image/jpeg', size: 1024 }).valid, true);
  assert.equal(validateAttachmentFile({ name: 'a.exe', type: 'application/x-msdownload', size: 100 }).valid, false);
  assert.equal(validateAttachmentFile({ name: 'big.png', type: 'image/png', size: 20 * 1024 * 1024 }).valid, false);

  // Complaint creation & status update
  let insertedComplaint: Record<string, unknown> | null = null;
  let updatedComplaint: Record<string, unknown> | null = null;
  const cmpClient = createMockSupabase({
    onInsert: (payload) => {
      insertedComplaint = payload;
      return {
        data: {
          id: CMP_1,
          ...payload,
          resolved_at: null,
          closed_at: null,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        },
        error: null,
      };
    },
    onUpdate: (payload) => {
      updatedComplaint = payload;
      return {
        data: {
          id: CMP_1,
          complaint_code: 'CMP-261207-ABC123',
          organization_id: ORG_A,
          building_id: BLD_A,
          unit_id: null,
          resident_id: null,
          submitted_by_user_id: USER_1,
          input_modality: 'text',
          language: 'en',
          title: 'Pipe leak',
          description: 'Water leaking',
          area: null,
          category: 'plumbing',
          urgency: 'high',
          status: payload.status,
          resident_confirmed: false,
          resolved_at: payload.resolved_at ?? null,
          closed_at: null,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        },
        error: null,
      };
    },
  });

  const created = await createComplaint(
    {
      organizationId: ORG_A,
      buildingId: BLD_A,
      submittedByUserId: USER_1,
      language: 'en',
      title: 'Pipe leak',
      description: 'Water leaking in corridor',
      category: 'plumbing',
      urgency: 'high',
    },
    cmpClient
  );
  assert.equal(created.ok, true);
  assert.equal(insertedComplaint?.status, 'pending');

  const updated = await updateComplaint(ORG_A, BLD_A, CMP_1, { status: 'resolved' }, cmpClient);
  assert.equal(updated.ok, true);
  assert.equal(updatedComplaint?.status, 'resolved');
  assert.ok(updatedComplaint?.resolved_at);

  // Resident resolution feedback MUST insert with is_verified = false (matches D2 RLS)
  let fbPayload: Record<string, unknown> | null = null;
  const fbClient = createMockSupabase({
    onInsert: (payload) => {
      fbPayload = payload;
      return { data: { id: WO_1, ...payload, submitted_at: '2026-01-01T00:00:00Z' }, error: null };
    },
  });
  const fbRes = await submitResolutionFeedback(
    {
      organizationId: ORG_A,
      buildingId: BLD_A,
      complaintId: CMP_1,
      buildingType: 'apartment',
      predictedCategory: 'plumbing',
      verifiedCategory: 'plumbing',
      predictedUrgency: 'high',
      verifiedUrgency: 'high',
      wasRecommendationHelpful: true,
      verifiedResolutionAction: 'Replaced valve',
      verifiedByUserId: USER_1,
      verifiedByRole: 'resident',
    },
    fbClient
  );
  assert.equal(fbRes.ok, true);
  assert.equal(fbPayload?.is_verified, false);
});

test('D5: Maintenance work order assignment and technician scoped response', async () => {
  let assignedPayload: Record<string, unknown> | null = null;
  let responsePayload: Record<string, unknown> | null = null;
  const woClient = createMockSupabase({
    onInsert: (payload) => {
      assignedPayload = payload;
      return {
        data: {
          id: WO_1,
          ...payload,
          responded_at: null,
          completed_at: null,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        },
        error: null,
      };
    },
    onUpdate: (payload) => {
      responsePayload = payload;
      return {
        data: {
          id: WO_1,
          organization_id: ORG_A,
          building_id: BLD_A,
          work_order_id: WO_1,
          assigned_to_user_id: USER_2,
          assigned_by_user_id: USER_1,
          assignment_status: payload.assignment_status,
          notes: payload.notes,
          responded_at: payload.responded_at,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        },
        error: null,
      };
    },
  });

  const wo = await createWorkOrder(
    {
      organizationId: ORG_A,
      buildingId: BLD_A,
      title: 'Fix elevator sensor',
      description: 'Door sensor intermittently stuck',
      category: 'lift_elevator',
      priority: 'high',
      createdByUserId: USER_1,
    },
    woClient
  );
  assert.equal(wo.ok, true);

  const asg = await assignStaffToWorkOrder(
    {
      organizationId: ORG_A,
      buildingId: BLD_A,
      workOrderId: WO_1,
      assignedToUserId: USER_2,
      assignedByUserId: USER_1,
    },
    woClient
  );
  assert.equal(asg.ok, true);
  assert.equal(assignedPayload?.assignment_status, 'pending');

  const resp = await respondToMaintenanceAssignment(
    ORG_A,
    BLD_A,
    WO_1,
    'accepted',
    'Heading to floor 3',
    woClient
  );
  assert.equal(resp.ok, true);
  // Must ONLY touch assignment_status, notes, responded_at (D2 trigger compliance)
  assert.deepEqual(Object.keys(responsePayload ?? {}).sort(), [
    'assignment_status',
    'notes',
    'responded_at',
  ]);
});

test('D5: Visitor management enforces resident pre_approved rule and guard check-in/out', async () => {
  let visitorInsert: Record<string, unknown> | null = null;
  let visitorUpdate: Record<string, unknown> | null = null;
  const visClient = createMockSupabase({
    onInsert: (payload) => {
      visitorInsert = payload;
      return {
        data: {
          id: CMP_1,
          ...payload,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        },
        error: null,
      };
    },
    onUpdate: (payload) => {
      visitorUpdate = payload;
      return {
        data: {
          id: CMP_1,
          organization_id: ORG_A,
          building_id: BLD_A,
          unit_id: UNIT_1,
          host_resident_id: RES_1,
          visitor_name: 'Asha',
          visitor_phone: null,
          purpose: 'Family visit',
          pass_code: 'VIS-123456',
          status: payload.status,
          logged_by_user_id: USER_1,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        },
        error: null,
      };
    },
  });

  // Resident cannot forge checked_in status — service forces pre_approved
  const visRes = await createVisitor(
    {
      organizationId: ORG_A,
      buildingId: BLD_A,
      unitId: UNIT_1,
      hostResidentId: RES_1,
      visitorName: 'Asha',
      purpose: 'Family visit',
      status: 'checked_in',
      loggedByUserId: USER_1,
      isResidentSelfRegistration: true,
    },
    visClient
  );
  assert.equal(visRes.ok, true);
  assert.equal(visitorInsert?.status, 'pre_approved');

  // Guard checks visitor in
  const checkIn = await updateVisitorStatus(ORG_A, BLD_A, CMP_1, 'checked_in', visClient);
  assert.equal(checkIn.ok, true);
  assert.equal(visitorUpdate?.status, 'checked_in');
});

test('D5: Finance summaries group by currency honestly and never simulate payment processing', async () => {
  const gateway = getPaymentGatewayAvailability();
  assert.equal(gateway.configured, false);
  assert.match(gateway.notice, /not configured/i);

  const invoices: InvoiceRecord[] = [
    {
      id: 'inv1',
      invoiceNumber: 'INV-001',
      organizationId: ORG_A,
      buildingId: BLD_A,
      residentId: RES_1,
      unitId: UNIT_1,
      category: 'maintenance_charges',
      description: 'Monthly maintenance',
      amountMinor: 500000,
      currencyCode: 'INR',
      dueDate: '2026-12-15',
      status: 'unpaid',
      issuedByUserId: USER_1,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'inv2',
      invoiceNumber: 'INV-002',
      organizationId: ORG_A,
      buildingId: BLD_A,
      residentId: RES_1,
      unitId: UNIT_1,
      category: 'rent',
      description: 'Monthly rent',
      amountMinor: 120000,
      currencyCode: 'USD',
      dueDate: '2026-12-10',
      status: 'overdue',
      issuedByUserId: USER_1,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];
  const payments: PaymentRecord[] = [
    {
      id: 'pay1',
      organizationId: ORG_A,
      buildingId: BLD_A,
      invoiceId: 'inv1',
      residentId: RES_1,
      amountMinor: 200000,
      refundedAmountMinor: 0,
      currencyCode: 'INR',
      paymentMethod: 'upi',
      providerReference: 'UPI-REF-1',
      status: 'paid',
      confirmedByUserId: USER_1,
      confirmedAt: '2026-12-05T00:00:00Z',
      createdAt: '2026-12-05T00:00:00Z',
    },
  ];

  const summaries = computeCurrencyFinancialSummaries(invoices, payments);
  assert.equal(summaries.length, 2);
  const inr = summaries.find((s) => s.currencyCode === 'INR');
  const usd = summaries.find((s) => s.currencyCode === 'USD');
  assert.equal(inr?.outstandingMinor, 500000);
  assert.equal(inr?.verifiedPaidMinor, 200000);
  assert.equal(usd?.overdueMinor, 120000);
  assert.ok(formatMinorCurrency(500000, 'INR').includes('5,000.00'));
});

test('D5: Unauthorized 42501 RLS errors and invalid inputs are handled cleanly', async () => {
  const deniedClient = createMockSupabase({
    onSelect: () => ({
      data: null,
      error: { code: '42501', message: 'new row violates row-level security policy' },
    }),
  });

  const denied = await listInvoices(ORG_A, BLD_A, undefined, undefined, deniedClient);
  assert.equal(denied.ok, false);
  assert.equal(denied.code, '42501');
  assert.match(denied.error ?? '', /Row Level Security/i);

  // Invalid UUID rejected
  const badOrg = await listInvoices('not-a-uuid', null, undefined, undefined, deniedClient);
  assert.equal(badOrg.ok, false);

  // Pagination clamps bounds safely
  assert.deepEqual(normalizePagination({ page: -5, pageSize: 9999 }), {
    page: 1,
    pageSize: 100,
    from: 0,
    to: 99,
  });

  // Error helper maps 23505
  assert.match(formatSupabaseError({ code: '23505', message: 'dup' }, 'err').message, /already exists/i);
});

test('D5 Security Static Audit: No service_role/secret keys in frontend and all workspace routes are protected', () => {
  const dirs = [
    path.resolve('src/services/bms'),
    path.resolve('src/features/workspace'),
  ];
  for (const dir of dirs) {
    const entries = fs.readdirSync(dir, { recursive: true }) as string[];
    for (const rel of entries) {
      const full = path.join(dir, rel);
      if (!fs.statSync(full).isFile()) continue;
      const content = fs.readFileSync(full, 'utf8');
      assert.doesNotMatch(content, /service_role/i, `Forbidden service_role reference in ${full}`);
      assert.doesNotMatch(content, /sb_secret_/i, `Forbidden sb_secret_ reference in ${full}`);
    }
  }

  const appSource = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  for (const route of [
    '/workspace',
    '/workspace/organization',
    '/workspace/complaints',
    '/workspace/maintenance',
    '/workspace/visitors',
    '/workspace/finance',
  ]) {
    assert.ok(appSource.includes(`path="${route}"`), `Missing route ${route} in App.tsx`);
  }
  assert.equal((appSource.match(/<ProtectedRoute/g) ?? []).length >= 7, true);
});

test('D5 Regression: AccountWorkspacePage loads authorized buildings via RLS listBuildings() for Organization Owners', async () => {
  const accountPageSrc = fs.readFileSync(
    path.resolve('src/features/auth/pages/AccountWorkspacePage.tsx'),
    'utf8'
  );
  assert.ok(
    accountPageSrc.includes("import { listBuildings } from '@/services/bms/organizationService'"),
    'AccountWorkspacePage must use RLS-protected listBuildings()'
  );
  assert.ok(
    accountPageSrc.includes('loadAuthorizedBuildings(activeOrganizationId)'),
    'AccountWorkspacePage must refresh authorized buildings on active org change and Sync Permissions'
  );

  // Verify Organization Owner with 0 building_memberships rows still receives org buildings from listBuildings()
  const mockClient = createMockSupabase({
    onSelect: (filters) => {
      assert.equal(filters.organization_id, ORG_A);
      return {
        data: [
          {
            id: BLD_A,
            organization_id: ORG_A,
            name: 'Skyline Residency [DEMO]',
            building_type: 'apartment',
            floors_count: 8,
            units_count: 32,
            total_capacity: 120,
            address: 'Block A',
            contact_email: null,
            contact_phone: null,
            currency_code: 'INR',
            is_active: true,
            created_at: '2026-12-01T00:00:00Z',
            updated_at: '2026-12-01T00:00:00Z',
          },
          {
            id: BLD_B,
            organization_id: ORG_A,
            name: 'Campus Crest Hostel [DEMO]',
            building_type: 'student_residence',
            floors_count: 5,
            units_count: 40,
            total_capacity: 160,
            address: 'Block B',
            contact_email: null,
            contact_phone: null,
            currency_code: 'INR',
            is_active: true,
            created_at: '2026-12-01T00:00:00Z',
            updated_at: '2026-12-01T00:00:00Z',
          },
        ],
        error: null,
        count: 2,
      };
    },
  });

  const ownerBuildings = await listBuildings(ORG_A, { page: 1, pageSize: 100 }, mockClient);
  assert.equal(ownerBuildings.ok, true);
  assert.equal(ownerBuildings.data?.items.length, 2);
});

test('DB Duplicate Building Protection: migration creates partial unique index for active building names only', () => {
  const migrationPath = path.resolve(
    'supabase/migrations/202612110001_buildings_unique_active_name.sql'
  );
  const sql = fs.readFileSync(migrationPath, 'utf8');
  const executableSql = sql
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');

  assert.match(executableSql, /\bBEGIN\s*;/i);
  assert.match(executableSql, /\bCOMMIT\s*;/i);
  assert.match(
    executableSql,
    /CREATE\s+UNIQUE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+idx_buildings_org_active_name_unique\s+ON\s+public\.buildings\s*\(\s*organization_id\s*,\s*lower\(\s*btrim\(\s*name\s*\)\s*\)\s*\)\s+WHERE\s+is_active\s+IS\s+TRUE\s*;/i
  );

  // Must NOT alter RLS policies, grants, triggers, tables, or existing data
  assert.doesNotMatch(
    executableSql,
    /\b(ALTER\s+TABLE|DROP\s+TABLE|CREATE\s+POLICY|ALTER\s+POLICY|DROP\s+POLICY|GRANT\b|REVOKE\b|CREATE\s+TRIGGER|DELETE\s+FROM|UPDATE\s+public\.|TRUNCATE\b)\b/i
  );
});

test('DB Duplicate Building Protection: createBuilding maps specific 23505 index error and preserves unrelated 23505 handling', async () => {
  const makeErrorClient = (errorObj: { code: string; message: string; details?: string }) =>
    ({
      from(table: string) {
        assert.equal(table, 'buildings');
        return {
          insert() {
            return {
              select() {
                return {
                  single: async () => ({ data: null, error: errorObj }),
                };
              },
            };
          },
        };
      },
    }) as unknown as SupabaseClient;

  // 1. Specific 23505 for idx_buildings_org_active_name_unique -> friendly duplicate building error + code 23505
  const dupActiveClient = makeErrorClient({
    code: '23505',
    message:
      'duplicate key value violates unique constraint "idx_buildings_org_active_name_unique"',
    details: 'Key (organization_id, lower(btrim(name)))=(org, smartbuild tower 1) already exists.',
  });

  const dupRes = await createBuilding(
    {
      organizationId: ORG_A,
      name: '  SmartBuild Tower 1  ',
      buildingType: 'student_residence',
      floorsCount: 5,
      unitsCount: 50,
      totalCapacity: 20,
      address: 'Bengaluru, Karnataka, India',
      currencyCode: 'INR',
    },
    dupActiveClient
  );

  assert.equal(dupRes.ok, false);
  assert.equal(dupRes.code, '23505');
  assert.equal(
    dupRes.error,
    "An active building named 'SmartBuild Tower 1' already exists in this organization."
  );

  // 2. Unrelated 23505 constraint (e.g., primary key) -> must NOT become duplicate-building-name message
  const unrelatedDupClient = makeErrorClient({
    code: '23505',
    message: 'duplicate key value violates unique constraint "buildings_pkey"',
  });

  const unrelatedRes = await createBuilding(
    {
      organizationId: ORG_A,
      name: 'SmartBuild Tower 2',
      buildingType: 'apartment',
      floorsCount: 4,
      unitsCount: 20,
      totalCapacity: 60,
      address: 'Bengaluru, Karnataka, India',
      currencyCode: 'INR',
    },
    unrelatedDupClient
  );

  assert.equal(unrelatedRes.ok, false);
  assert.equal(unrelatedRes.code, '23505');
  assert.equal(unrelatedRes.error, 'A record with this unique identifier already exists.');
  assert.doesNotMatch(unrelatedRes.error ?? '', /An active building named/i);
});
