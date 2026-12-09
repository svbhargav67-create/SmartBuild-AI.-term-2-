import type { BuildingType } from '../../types/organization.ts';
import type { RoleId } from '../../types/roles.ts';
import type { SupportedLanguageCode } from '../../types/ai.ts';

// ---------------------------------------------------------------------------
// Generic Service & Pagination Contracts
// ---------------------------------------------------------------------------

export interface PaginationParams {
  page?: number;
  pageSize?: number;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export interface ServiceResult<T = void> {
  ok: boolean;
  data?: T;
  error?: string;
  code?: string;
}

// ---------------------------------------------------------------------------
// D1/D3 Database Enums (Exact match to PostgreSQL schema)
// ---------------------------------------------------------------------------

export type OrgRoleDb = 'organization_owner' | 'building_manager' | 'finance_manager';

export type BuildingRoleDb =
  | 'building_manager'
  | 'finance_manager'
  | 'security_guard'
  | 'maintenance_staff'
  | 'resident'
  | 'student';

export type ComplaintCategoryDb =
  | 'plumbing'
  | 'electrical'
  | 'lift_elevator'
  | 'cleaning'
  | 'water_supply'
  | 'internet_wifi'
  | 'security'
  | 'other';

export type ComplaintPriorityDb = 'low' | 'medium' | 'high' | 'emergency';

export type ComplaintStatusDb =
  | 'pending'
  | 'assigned'
  | 'in_progress'
  | 'resolved'
  | 'closed'
  | 'reopened';

export type WorkOrderStatusDb =
  | 'open'
  | 'assigned'
  | 'accepted'
  | 'rejected'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

export type AssignmentStatusDb = 'pending' | 'accepted' | 'rejected' | 'completed';

export type VisitorStatusDb =
  | 'pre_approved'
  | 'checked_in'
  | 'checked_out'
  | 'denied'
  | 'expired';

export type ResidentPaymentCategoryDb =
  | 'rent'
  | 'hostel_fees'
  | 'maintenance_charges'
  | 'electricity'
  | 'water'
  | 'parking_charges'
  | 'facility_charges'
  | 'other_charges';

export type PaymentStatusDb =
  | 'unpaid'
  | 'pending'
  | 'partially_paid'
  | 'paid'
  | 'overdue'
  | 'failed'
  | 'refunded';

export type PaymentMethodDb =
  | 'online_gateway'
  | 'bank_transfer'
  | 'upi'
  | 'cash'
  | 'cheque';

export type SubscriptionStatusDb =
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'cancelled'
  | 'expired';

export type InvitationStatusDb = 'pending' | 'accepted' | 'revoked' | 'expired';

export type AttachmentKindDb = 'intake_photo' | 'resolution_photo' | 'audio_note';

export const VALID_BUILDING_TYPES: readonly BuildingType[] = [
  'apartment',
  'hostel',
  'pg',
  'gated_community',
  'student_residence',
];

export const COMPLAINT_CATEGORY_LABELS: Record<ComplaintCategoryDb, string> = {
  plumbing: 'Plumbing',
  electrical: 'Electrical',
  lift_elevator: 'Lift / Elevator',
  cleaning: 'Cleaning',
  water_supply: 'Water Supply',
  internet_wifi: 'Internet / Wi-Fi',
  security: 'Security',
  other: 'Other / General Maintenance',
};

export const COMPLAINT_STATUS_LABELS: Record<ComplaintStatusDb, string> = {
  pending: 'Pending',
  assigned: 'Assigned',
  in_progress: 'In Progress',
  resolved: 'Resolved',
  closed: 'Closed',
  reopened: 'Reopened',
};

export const WORK_ORDER_STATUS_LABELS: Record<WorkOrderStatusDb, string> = {
  open: 'Open',
  assigned: 'Assigned',
  accepted: 'Accepted',
  rejected: 'Rejected',
  in_progress: 'In Progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const VISITOR_STATUS_LABELS: Record<VisitorStatusDb, string> = {
  pre_approved: 'Pre-Approved',
  checked_in: 'Checked In',
  checked_out: 'Checked Out',
  denied: 'Denied',
  expired: 'Expired',
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatusDb, string> = {
  unpaid: 'Unpaid',
  pending: 'Pending Verification',
  partially_paid: 'Partially Paid',
  paid: 'Paid (Verified)',
  overdue: 'Overdue',
  failed: 'Failed',
  refunded: 'Refunded',
};

// ---------------------------------------------------------------------------
// Organization, Building, Unit, Resident & Invitation Records
// ---------------------------------------------------------------------------

export interface OrganizationDetail {
  id: string;
  name: string;
  organizationType: string;
  currencyCode: string;
  contactEmail: string;
  contactPhone: string | null;
  address: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BuildingDetail {
  id: string;
  organizationId: string;
  name: string;
  buildingType: BuildingType;
  floorsCount: number;
  unitsCount: number;
  totalCapacity: number;
  address: string;
  contactEmail: string | null;
  contactPhone: string | null;
  currencyCode: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UnitRecord {
  id: string;
  organizationId: string;
  buildingId: string;
  unitCode: string;
  floorNumber: number;
  capacity: number;
  isOccupied: boolean;
  createdAt: string;
}

export interface ResidentRecord {
  id: string;
  organizationId: string;
  buildingId: string;
  unitId: string;
  userId: string;
  residentType: 'resident' | 'student';
  moveInDate: string;
  moveOutDate: string | null;
  isActive: boolean;
  profileName?: string;
  profileEmail?: string;
  unitCode?: string;
  createdAt: string;
}

export interface OrgMembershipListItem {
  id: string;
  organizationId: string;
  userId: string;
  role: OrgRoleDb;
  isActive: boolean;
  profileName?: string;
  profileEmail?: string;
  createdAt: string;
}

export interface BuildingMembershipListItem {
  id: string;
  organizationId: string;
  buildingId: string;
  userId: string;
  role: BuildingRoleDb;
  isActive: boolean;
  profileName?: string;
  profileEmail?: string;
  buildingName?: string;
  createdAt: string;
}

export interface OrganizationInvitationRecord {
  id: string;
  organizationId: string;
  buildingId: string | null;
  invitedEmail: string;
  orgRole: OrgRoleDb | null;
  buildingRole: BuildingRoleDb | null;
  status: InvitationStatusDb;
  invitedByUserId: string;
  acceptedByUserId: string | null;
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Complaint & Feedback Records
// ---------------------------------------------------------------------------

export interface ComplaintRecord {
  id: string;
  complaintCode: string;
  organizationId: string;
  buildingId: string;
  unitId: string | null;
  residentId: string | null;
  submittedByUserId: string;
  inputModality: 'text' | 'voice';
  language: SupportedLanguageCode;
  title: string;
  description: string;
  area: string | null;
  category: ComplaintCategoryDb;
  urgency: ComplaintPriorityDb;
  status: ComplaintStatusDb;
  residentConfirmed: boolean;
  resolvedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ComplaintAttachmentRecord {
  id: string;
  organizationId: string;
  buildingId: string;
  complaintId: string;
  uploadedByUserId: string;
  attachmentKind: AttachmentKindDb;
  storageBucket: string;
  storagePath: string;
  mimeType: string;
  fileSizeBytes: number;
  createdAt: string;
}

export interface ResolutionFeedbackRecord {
  id: string;
  organizationId: string;
  buildingId: string;
  complaintId: string;
  buildingType: BuildingType;
  predictedCategory: ComplaintCategoryDb;
  verifiedCategory: ComplaintCategoryDb;
  predictedUrgency: ComplaintPriorityDb;
  verifiedUrgency: ComplaintPriorityDb;
  wasRecommendationHelpful: boolean;
  verifiedResolutionAction: string;
  resolutionNotes: string | null;
  verifiedByUserId: string;
  verifiedByRole: string;
  isVerified: boolean;
  submittedAt: string;
}

// ---------------------------------------------------------------------------
// Maintenance Work Orders & Assignments
// ---------------------------------------------------------------------------

export interface WorkOrderRecord {
  id: string;
  organizationId: string;
  buildingId: string;
  complaintId: string | null;
  title: string;
  description: string;
  category: ComplaintCategoryDb;
  priority: ComplaintPriorityDb;
  status: WorkOrderStatusDb;
  scheduledFor: string | null;
  completedAt: string | null;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface MaintenanceAssignmentRecord {
  id: string;
  organizationId: string;
  buildingId: string;
  workOrderId: string;
  assignedToUserId: string;
  assignedByUserId: string;
  assignmentStatus: AssignmentStatusDb;
  notes: string | null;
  respondedAt: string | null;
  createdAt: string;
  updatedAt: string;
  workOrderTitle?: string;
}

// ---------------------------------------------------------------------------
// Visitors
// ---------------------------------------------------------------------------

export interface VisitorRecord {
  id: string;
  organizationId: string;
  buildingId: string;
  unitId: string | null;
  hostResidentId: string | null;
  visitorName: string;
  visitorPhone: string | null;
  purpose: string;
  passCode: string;
  status: VisitorStatusDb;
  loggedByUserId: string;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Finance & Subscriptions (Strictly Separated)
// ---------------------------------------------------------------------------

export interface InvoiceRecord {
  id: string;
  invoiceNumber: string;
  organizationId: string;
  buildingId: string;
  residentId: string;
  unitId: string;
  category: ResidentPaymentCategoryDb;
  description: string;
  amountMinor: number;
  currencyCode: string;
  dueDate: string;
  status: PaymentStatusDb;
  issuedByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentRecord {
  id: string;
  organizationId: string;
  buildingId: string;
  invoiceId: string;
  residentId: string;
  amountMinor: number;
  refundedAmountMinor: number;
  currencyCode: string;
  paymentMethod: PaymentMethodDb;
  providerReference: string | null;
  status: PaymentStatusDb;
  confirmedByUserId: string | null;
  confirmedAt: string | null;
  createdAt: string;
}

export interface CurrencyFinancialSummary {
  currencyCode: string;
  totalInvoicedMinor: number;
  outstandingMinor: number;
  overdueMinor: number;
  verifiedPaidMinor: number;
  pendingVerificationMinor: number;
  invoiceCount: number;
  paymentCount: number;
}

export interface SubscriptionRecord {
  id: string;
  organizationId: string;
  planId: string;
  planName?: string;
  planCode?: string;
  billingCycle?: 'monthly' | 'annual';
  priceMinor?: number;
  currencyCode?: string;
  status: SubscriptionStatusDb;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Scoped Role Helper Type
// ---------------------------------------------------------------------------

export interface ScopedRoleCapabilities {
  roles: RoleId[];
  isPlatformSuperAdmin: boolean;
  isOrgOwner: boolean;
  isBuildingManager: boolean;
  isFinanceManager: boolean;
  isSecurityGuard: boolean;
  isMaintenanceStaff: boolean;
  isResidentOrStudent: boolean;
  canManageOrganization: boolean;
  canManageBuildings: boolean;
  canManageComplaints: boolean;
  canManageMaintenance: boolean;
  canManageVisitors: boolean;
  canViewBuildingFinance: boolean;
  canViewSubscriptions: boolean;
}
