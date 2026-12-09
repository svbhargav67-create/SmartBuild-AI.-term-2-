/**
 * Strictly separated Role-Based Access Control (RBAC) definitions.
 *
 * Key architectural rules:
 * 1. Platform Super Admin and Building Manager (Super Admin) are completely separate.
 * 2. Organization Owner subscription management is separate from Resident-to-Building Finance.
 * 3. One user may hold multiple authorized roles, but permissions are never silently merged.
 */
export type RoleId =
  | 'platform_super_admin'
  | 'organization_owner'
  | 'building_manager'
  | 'finance_manager'
  | 'security_guard'
  | 'maintenance_staff'
  | 'resident'
  | 'student';

export type PermissionScope = 'platform' | 'organization' | 'building' | 'unit';

export type RolePermission =
  | 'platform:manage_tenants'
  | 'platform:manage_plans'
  | 'platform:manage_ai_models'
  | 'org:manage_subscription'
  | 'org:manage_buildings'
  | 'org:manage_admins'
  | 'building:manage_operations'
  | 'building:approve_decisions'
  | 'building:manage_finance'
  | 'building:manage_security'
  | 'building:execute_work_orders'
  | 'unit:submit_complaints'
  | 'unit:view_own_bills'
  | 'unit:submit_feedback'
  | 'unit:trigger_sos';

export interface RoleDefinition {
  id: RoleId;
  title: string;
  shortLabel: string;
  scope: PermissionScope;
  summary: string;
  permissions: RolePermission[];
  responsibilities: string[];
  isolationRule: string;
  accentColor: string;
}

export const ROLE_DEFINITIONS: Record<RoleId, RoleDefinition> = {
  platform_super_admin: {
    id: 'platform_super_admin',
    title: 'Platform Super Admin',
    shortLabel: 'Platform',
    scope: 'platform',
    summary: 'SmartBuild AI platform operator managing tenants, SaaS plans, and system health.',
    permissions: [
      'platform:manage_tenants',
      'platform:manage_plans',
      'platform:manage_ai_models',
    ],
    responsibilities: [
      'Manage registered organizations & tenant status',
      'Configure subscription plans & usage quotas',
      'View platform-wide analytics & service usage',
      'Manage system configuration & platform support',
    ],
    isolationRule: 'Strictly separate from building-level administrators.',
    accentColor: 'text-sky-400',
  },
  organization_owner: {
    id: 'organization_owner',
    title: 'Organization Owner',
    shortLabel: 'Org Owner',
    scope: 'organization',
    summary: 'Customer organization owner managing SaaS subscriptions, properties, and administrators.',
    permissions: [
      'org:manage_subscription',
      'org:manage_buildings',
      'org:manage_admins',
      'building:approve_decisions',
      'unit:submit_feedback',
    ],
    responsibilities: [
      'Purchase & manage SmartBuild SaaS subscriptions',
      'Add & configure multiple buildings independently',
      'Appoint building administrators & org permissions',
      'View organization-wide portfolio analytics',
    ],
    isolationRule: 'Scoped strictly to own organization; never accesses other tenants.',
    accentColor: 'text-indigo-400',
  },
  building_manager: {
    id: 'building_manager',
    title: 'Building Manager',
    shortLabel: 'Operations',
    scope: 'building',
    summary: 'Daily operations lead overseeing residents, complaints, staff, and announcements.',
    permissions: [
      'building:manage_operations',
      'building:approve_decisions',
      'unit:submit_complaints',
      'unit:submit_feedback',
    ],
    responsibilities: [
      'Manage residents, units, and staff assignments',
      'Triage & assign complaints and monitor SLAs',
      'Publish building announcements & notices',
      'View building-level operational analytics',
    ],
    isolationRule: 'Scoped to assigned building(s); separate from platform administration.',
    accentColor: 'text-cyan-400',
  },
  finance_manager: {
    id: 'finance_manager',
    title: 'Finance Manager',
    shortLabel: 'Finance',
    scope: 'building',
    summary: 'Manages resident billing, dues, invoices, building expenses, and reconciliation.',
    permissions: ['building:manage_finance'],
    responsibilities: [
      'Create resident bills & generate invoices',
      'Track collections, dues, and manual confirmations',
      'Record building expenses & financial reports',
      'Reconcile resident-to-building payments',
    ],
    isolationRule: 'Never inherits SmartBuild SaaS subscription billing permissions.',
    accentColor: 'text-emerald-400',
  },
  security_guard: {
    id: 'security_guard',
    title: 'Security Guard',
    shortLabel: 'Security',
    scope: 'building',
    summary: 'Gate and perimeter operations with mobile-first visitor, parcel, and SOS tools.',
    permissions: ['building:manage_security'],
    responsibilities: [
      'Register visitors & verify QR visitor passes',
      'Log visitor entry/exit & security incidents',
      'Receive parcels & trigger resident notifications',
      'Respond immediately to emergency SOS alerts',
    ],
    isolationRule: 'No access to financial management or organization billing.',
    accentColor: 'text-amber-400',
  },
  maintenance_staff: {
    id: 'maintenance_staff',
    title: 'Maintenance Staff',
    shortLabel: 'Maintenance',
    scope: 'building',
    summary: 'Field technicians executing assigned work orders with photo-verified completion.',
    permissions: ['building:execute_work_orders', 'unit:submit_feedback'],
    responsibilities: [
      'View & accept/reject assigned work orders',
      'Update live repair status & maintenance logs',
      'Upload completion photographs for verification',
      'Track recurring equipment maintenance tasks',
    ],
    isolationRule: 'No access to subscription settings or resident financial records.',
    accentColor: 'text-orange-400',
  },
  resident: {
    id: 'resident',
    title: 'Resident',
    shortLabel: 'Resident',
    scope: 'unit',
    summary: 'Apartment, PG, or gated-community resident portal with multilingual AI assistant, personal billing, and SOS.',
    permissions: [
      'unit:submit_complaints',
      'unit:view_own_bills',
      'unit:submit_feedback',
      'unit:trigger_sos',
    ],
    responsibilities: [
      'Use multilingual AI voice assistant & file complaints',
      'View personal bills, receipts & make payments',
      'Book facilities, manage visitors & give feedback',
      'Trigger emergency SOS & receive real-time alerts',
    ],
    isolationRule: 'Strictly isolated to own unit; never accesses other residents’ private records.',
    accentColor: 'text-teal-400',
  },
  student: {
    id: 'student',
    title: 'Student',
    shortLabel: 'Student',
    scope: 'unit',
    summary: 'Hostel and student-residence portal with multilingual AI assistant, hostel fee tracking, mess feedback, and SOS.',
    permissions: [
      'unit:submit_complaints',
      'unit:view_own_bills',
      'unit:submit_feedback',
      'unit:trigger_sos',
    ],
    responsibilities: [
      'Report room & floor maintenance via multilingual AI voice',
      'View personal hostel/term fee invoices & receipts',
      'Submit dining/tiffin feedback & resolution verification',
      'Trigger campus emergency SOS & manage approved visitors',
    ],
    isolationRule: 'Strictly isolated to own hostel/residence room; cannot approve operational decisions or view other students’ records.',
    accentColor: 'text-violet-400',
  },
};

export const ROLE_LIST: RoleDefinition[] = Object.values(ROLE_DEFINITIONS);
