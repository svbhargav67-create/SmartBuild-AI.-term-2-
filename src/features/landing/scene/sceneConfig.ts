export interface ArchitecturalChapter {
  id: string;
  floorIndex: number; // 0 = Ground, 1 = Living, 2 = Maintenance, 3 = Finance, 4 = Community/Rooftop
  floorCode: string;
  eyebrow: string;
  title: string;
  description: string;
  highlights: string[];
  accentHex: string;
  accentClass: string;
  cameraPosition: [number, number, number];
  cameraTarget: [number, number, number];
  explosionFactor: number;
  rotationY: number;
}

export const ARCHITECTURAL_CHAPTERS: ArchitecturalChapter[] = [
  {
    id: 'perimeter-security',
    floorIndex: 0,
    floorCode: 'L0 · GROUND & GATE',
    eyebrow: 'Security & Visitor Operations',
    title: 'Zero-friction gate security, QR passes & parcel logging.',
    description:
      'Security guards operate a dedicated mobile-first console for visitor registration, QR pass verification, entry/exit timestamps, parcel handoffs, and instant SOS alerts — strictly isolated from financial data.',
    highlights: [
      'Real-time visitor approval & QR passes',
      'Parcel arrival logging with resident alerts',
      'Emergency SOS broadcast to security desk',
    ],
    accentHex: '#F59E0B',
    accentClass: 'text-amber-400',
    cameraPosition: [7.6, 2.2, 7.6],
    cameraTarget: [0, -1.6, 0],
    explosionFactor: 0.25,
    rotationY: 0.35,
  },
  {
    id: 'ai-living-floor',
    floorIndex: 1,
    floorCode: 'L1 · RESIDENT UNITS',
    eyebrow: 'Multilingual AI Voice Assistant',
    title: 'Speak in English, Kannada, Hindi, Tamil, or Telugu.',
    description:
      'Residents report issues naturally by voice or text. SmartBuild AI classifies the category and urgency, asks for missing unit details, and waits for explicit resident confirmation before creating a tracked complaint ID.',
    highlights: [
      '5-language voice & text interaction layer',
      'Automatic plumbing, electrical & Wi-Fi triage',
      'Confirmation-gated filing — never fabricates data',
    ],
    accentHex: '#38BDF8',
    accentClass: 'text-sky-400',
    cameraPosition: [6.8, 3.3, 6.8],
    cameraTarget: [0, -0.4, 0],
    explosionFactor: 0.72,
    rotationY: 1.15,
  },
  {
    id: 'maintenance-core',
    floorIndex: 2,
    floorCode: 'L2 · OPERATIONS & MEP',
    eyebrow: 'Complaints & Maintenance Execution',
    title: 'From resident report to photo-verified resolution.',
    description:
      'Every complaint generates a unique ID, detects potential duplicates, routes to maintenance technicians as a structured work order, and tracks status transitions through completion photos and resident sign-off.',
    highlights: [
      'Structured 6-stage complaint lifecycle',
      'Technician accept/reject & photo proof',
      'Preventive asset & equipment schedules',
    ],
    accentHex: '#FB923C',
    accentClass: 'text-orange-400',
    cameraPosition: [-6.6, 4.4, 7.1],
    cameraTarget: [0, 0.9, 0],
    explosionFactor: 0.95,
    rotationY: 2.05,
  },
  {
    id: 'dual-finance',
    floorIndex: 3,
    floorCode: 'L3 · GOVERNANCE & LEDGERS',
    eyebrow: 'Dual Financial Architecture',
    title: 'Resident billing and SaaS subscriptions — never mixed.',
    description:
      'Finance managers handle rent, hostel fees, maintenance, utilities, invoices, and expenses. Organization owners manage SmartBuild SaaS subscriptions separately. Payments are only marked paid upon verified confirmation.',
    highlights: [
      'Separate Resident-to-Building & Org-to-SaaS ledgers',
      'Configurable categories per building type',
      'Verified payment & manual reconciliation flows',
    ],
    accentHex: '#34D399',
    accentClass: 'text-emerald-400',
    cameraPosition: [-7.0, 5.4, -6.2],
    cameraTarget: [0, 2.1, 0],
    explosionFactor: 0.85,
    rotationY: 3.05,
  },
  {
    id: 'community-smart-roof',
    floorIndex: 4,
    floorCode: 'L4 & ROOF · COMMUNITY & IOT',
    eyebrow: 'Connected Living & Smart Building Readiness',
    title: 'Tailored community modules & honest IoT integration slots.',
    description:
      'Enable only the features that fit each building type — from clubhouse booking in apartments to tiffin ratings in hostels — paired with future-ready IoT monitoring slots for water tanks, lifts, and smart meters.',
    highlights: [
      'Building-type-specific community & facility booking',
      'Multi-building portfolio isolation per organization',
      'Transparent disconnected state until sensors connect',
    ],
    accentHex: '#818CF8',
    accentClass: 'text-indigo-400',
    cameraPosition: [7.2, 6.8, -6.4],
    cameraTarget: [0, 3.2, 0],
    explosionFactor: 0.6,
    rotationY: 4.15,
  },
];
