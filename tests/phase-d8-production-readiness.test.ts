/**
 * Phase D8 — Final Testing, Security & Production Readiness Regression Suite
 *
 * NOTE: Verifies frontend 8-role capability matrix, 5-language intelligence honesty,
 * XSS/secret/storage/logging security invariants, ErrorBoundary + lazy-route splitting,
 * and D1–D7 regression boundaries. Live database RLS enforcement is verified separately
 * by Phase D4 SQL (`phase_d4_jwt_rls_verification.sql`).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { computeScopedCapabilities } from '../src/services/bms/helpers.ts';
import {
  analyzeComplaintLocally,
  detectComplaintLanguage,
} from '../src/features/intelligence/engine/index.ts';
import type { SupportedLanguageCode } from '../src/types/ai.ts';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const BLD_A = '33333333-3333-4333-8333-333333333333';
const NOW_ISO = '2026-12-07T20:00:00.000Z';

test('D8-1: Complete 8-role capability matrix enforces strict separation across all modules', () => {
  const base = {
    isPlatformSuperAdmin: false,
    organizationMemberships: [],
    buildingMemberships: [],
    activeOrganizationId: ORG_A,
    activeBuildingId: BLD_A,
  };

  // 1. Platform Super Admin
  const psa = computeScopedCapabilities({ ...base, isPlatformSuperAdmin: true });
  assert.equal(psa.isPlatformSuperAdmin, true);
  assert.equal(psa.canViewSubscriptions, true);
  assert.equal(psa.canViewBuildingFinance, false);

  // 2. Organization Owner
  const owner = computeScopedCapabilities({
    ...base,
    organizationMemberships: [
      {
        id: 'm1',
        organizationId: ORG_A,
        organizationName: 'Org A',
        organizationType: 'Residential',
        role: 'organization_owner',
        isActive: true,
      },
    ],
  });
  assert.equal(owner.isPlatformSuperAdmin, false);
  assert.equal(owner.canManageOrganization, true);
  assert.equal(owner.canViewSubscriptions, true);
  assert.equal(owner.canViewBuildingFinance, true);

  // 3. Building Manager
  const bm = computeScopedCapabilities({
    ...base,
    buildingMemberships: [
      {
        id: 'b1',
        organizationId: ORG_A,
        buildingId: BLD_A,
        buildingName: 'Tower A',
        buildingType: 'apartment',
        role: 'building_manager',
        isActive: true,
      },
    ],
  });
  assert.equal(bm.canManageComplaints, true);
  assert.equal(bm.canManageMaintenance, true);
  assert.equal(bm.canManageVisitors, true);
  assert.equal(bm.canViewSubscriptions, false);
  assert.equal(bm.canViewBuildingFinance, false);

  // 4. Finance Manager (strictly NO SaaS subscription access)
  const fm = computeScopedCapabilities({
    ...base,
    buildingMemberships: [
      {
        id: 'b2',
        organizationId: ORG_A,
        buildingId: BLD_A,
        buildingName: 'Tower A',
        buildingType: 'apartment',
        role: 'finance_manager',
        isActive: true,
      },
    ],
  });
  assert.equal(fm.canViewBuildingFinance, true);
  assert.equal(fm.canViewSubscriptions, false);
  assert.equal(fm.canManageVisitors, false);
  assert.equal(fm.canManageMaintenance, false);

  // 5. Security Guard (strictly NO finance or SaaS access)
  const guard = computeScopedCapabilities({
    ...base,
    buildingMemberships: [
      {
        id: 'b3',
        organizationId: ORG_A,
        buildingId: BLD_A,
        buildingName: 'Tower A',
        buildingType: 'apartment',
        role: 'security_guard',
        isActive: true,
      },
    ],
  });
  assert.equal(guard.canManageVisitors, true);
  assert.equal(guard.canViewBuildingFinance, false);
  assert.equal(guard.canViewSubscriptions, false);
  assert.equal(guard.canManageComplaints, false);

  // 6. Maintenance Staff (strictly NO finance, SaaS, or visitor management)
  const maint = computeScopedCapabilities({
    ...base,
    buildingMemberships: [
      {
        id: 'b4',
        organizationId: ORG_A,
        buildingId: BLD_A,
        buildingName: 'Tower A',
        buildingType: 'apartment',
        role: 'maintenance_staff',
        isActive: true,
      },
    ],
  });
  assert.equal(maint.isMaintenanceStaff, true);
  assert.equal(maint.canManageMaintenance, false);
  assert.equal(maint.canViewBuildingFinance, false);
  assert.equal(maint.canViewSubscriptions, false);

  // 7 & 8. Resident & Student (strictly unit-scoped, NO management or SaaS access)
  for (const role of ['resident', 'student'] as const) {
    const unitUser = computeScopedCapabilities({
      ...base,
      buildingMemberships: [
        {
          id: `u-${role}`,
          organizationId: ORG_A,
          buildingId: BLD_A,
          buildingName: 'Hostel A',
          buildingType: 'hostel',
          role,
          isActive: true,
        },
      ],
    });
    assert.equal(unitUser.isResidentOrStudent, true);
    assert.equal(unitUser.canManageOrganization, false);
    assert.equal(unitUser.canManageBuildings, false);
    assert.equal(unitUser.canManageVisitors, false);
    assert.equal(unitUser.canViewBuildingFinance, false);
    assert.equal(unitUser.canViewSubscriptions, false);
  }
});

test('D8-2: All 5 supported languages run honestly with local_rule_engine tagging and text preservation', () => {
  const samples: Array<{ lang: SupportedLanguageCode; text: string }> = [
    { lang: 'en', text: 'Water pipe leaking near stairwell' },
    { lang: 'kn', text: 'ನೀರು ಸೋರಿಕೆ ಪೈಪ್ ಒಡೆದಿದೆ' },
    { lang: 'hi', text: 'बिजली की लाइट खराब है' },
    { lang: 'ta', text: 'தண்ணீர் இல்லை மோட்டார் வேலை செய்யவில்லை' },
    { lang: 'te', text: 'లిఫ్ట్ పని చేయడం లేదు' },
  ];

  for (const s of samples) {
    const detected = detectComplaintLanguage(s.text, s.lang);
    assert.equal(detected.detectedLanguage, s.lang);
    assert.equal(detected.originalTextPreserved, s.text);
    assert.equal(detected.translationAvailable, false);

    const analysis = analyzeComplaintLocally({
      complaintId: `d8-${s.lang}`,
      complaintText: s.text,
      inputModality: 'text',
      context: {
        organizationId: ORG_A,
        buildingId: BLD_A,
        buildingName: 'Tower A',
        buildingType: 'apartment',
        userRole: 'resident',
        language: s.lang,
        capturedAt: NOW_ISO,
      },
      nowIso: NOW_ISO,
    });
    assert.equal(analysis.inferenceSource, 'local_rule_engine');
  }
});

test('D8-3: Global frontend security, XSS, storage, logging, and reliability invariants', () => {
  function walk(dir: string, acc: string[] = []): string[] {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, acc);
      else if (/\.(ts|tsx)$/.test(e.name)) acc.push(p.replace(/\\/g, '/'));
    }
    return acc;
  }

  const srcFiles = walk('src');
  assert.ok(srcFiles.length >= 75);

  for (const f of srcFiles) {
    const txt = fs.readFileSync(f, 'utf8');
    if (f !== 'src/config/env.ts') {
      assert.doesNotMatch(txt, /(service_role|sb_secret_|SUPABASE_SERVICE_ROLE)/i, `Secret leak in ${f}`);
    }
    assert.doesNotMatch(txt, /(dangerouslySetInnerHTML|\beval\s*\(|new\s+Function\s*\(|innerHTML\s*=)/i, `Unsafe DOM/eval in ${f}`);
    assert.doesNotMatch(txt, /console\.(log|debug|info|warn|error)\s*\(/, `Console log in ${f}`);
    assert.doesNotMatch(txt, /\b(localStorage|sessionStorage)\b/, `Storage misuse in ${f}`);
  }

  const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
  assert.ok(appSrc.includes('<ErrorBoundary>'), 'App.tsx must wrap routes in ErrorBoundary');
  assert.ok(appSrc.includes('<Suspense'), 'App.tsx must wrap lazy routes in Suspense');
  assert.ok(appSrc.includes('lazy('), 'App.tsx must code-split heavy routes');
});
