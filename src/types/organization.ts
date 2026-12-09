/**
 * Core Organization & Building domain types.
 *
 * Important rule:
 * BuildingType is NEVER auto-selected during onboarding. It must always be explicitly
 * chosen by the organization administrator and stored independently per building.
 */
export type BuildingType =
  | 'apartment'
  | 'hostel'
  | 'pg'
  | 'gated_community'
  | 'student_residence';

export interface BuildingTypeDescriptor {
  id: BuildingType;
  label: string;
  tagline: string;
  description: string;
  specificModules: string[];
}

export const BUILDING_TYPES: BuildingTypeDescriptor[] = [
  {
    id: 'apartment',
    label: 'Apartments',
    tagline: 'Multi-floor residential towers & RWAs',
    description:
      'Flat-level maintenance charges, parking allocation, clubhouse booking, lift monitoring, and visitor QR passes.',
    specificModules: ['Flat Maintenance Billing', 'Parking Management', 'Clubhouse & Gym Booking'],
  },
  {
    id: 'hostel',
    label: 'Hostels',
    tagline: 'Managed shared living & dining operations',
    description:
      'Room & bed capacity tracking, hostel fee schedules, mess/tiffin ratings, curfew-aware visitor logs, and rapid repair workflows.',
    specificModules: ['Hostel Fee Cycles', 'Food & Tiffin Ratings', 'Bed Capacity Tracking'],
  },
  {
    id: 'pg',
    label: 'PG Accommodations',
    tagline: 'Flexible paying-guest properties',
    description:
      'Multi-property owner dashboards, monthly rent + electricity splits, digital notice boards, and multilingual resident voice support.',
    specificModules: ['Rent & Utility Splits', 'Multi-PG Owner View', 'Tiffin & House Feedback'],
  },
  {
    id: 'gated_community',
    label: 'Gated Communities',
    tagline: 'Multi-block villas, towers & security gates',
    description:
      'Independent block management under one organization, perimeter security & parcel desks, polls, and community announcements.',
    specificModules: ['Multi-Block Isolation', 'Gate Security & Parcels', 'Community Polls'],
  },
  {
    id: 'student_residence',
    label: 'Student Residences',
    tagline: 'Campus housing & institutional dormitories',
    description:
      'Academic-term billing, high-volume multilingual AI complaint triage, Wi-Fi & utility tracking, and emergency SOS response.',
    specificModules: ['Term Fee Management', 'High-Volume AI Triage', 'Campus SOS Alerts'],
  },
];

export interface BuildingRecord {
  id: string;
  organizationId: string;
  name: string;
  buildingType: BuildingType;
  floorsCount: number;
  unitsCount: number;
  totalCapacity: number;
  address: string;
  contactEmail: string;
  contactPhone: string;
  currencyCode: string;
  createdAt: string;
}

export interface OrganizationRecord {
  id: string;
  name: string;
  organizationType: string;
  currencyCode: string;
  createdAt: string;
}
