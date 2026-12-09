# SmartBuild AI — Development Roadmap

## Phase 1: Foundation, Design System & Cinematic 3D Landing Page (Current)
- [x] Inspect workspace and confirm fresh project initialization
- [x] Define modular architecture, strict tenant/role boundaries, and environment contract
- [x] Initialize React + TypeScript + Vite + Tailwind CSS + Three.js + R3F + GSAP + Framer Motion
- [x] Build initial visual design system (tokens, typography, surfaces, reusable UI primitives, empty/status states)
- [x] Build cinematic 3D architectural landing page with GSAP ScrollTrigger floor-expansion storytelling and WebGL fallback
- [ ] Phase 1B (after review): Authentication screens, multi-step Organization & Building onboarding (zero auto-defaults), independent building switcher, and Role/Permission guard layer

## Phase 2: Database Schema, Auth & Core Dashboards
- [ ] PostgreSQL relational schema & Supabase migrations with strict Row Level Security (RLS)
- [ ] Supabase Auth integration + multi-role assignment (`platform_super_admin`, `organization_owner`, `building_manager`, `finance_manager`, `security_guard`, `maintenance_staff`, `resident`)
- [ ] Organization, multi-building, floor, unit, and resident CRUD workflows
- [ ] Separate, role-specific dashboards with honest empty states

## Phase 3: Complaints, Multilingual AI Assistant & Maintenance
- [ ] End-to-end complaint lifecycle (unique IDs, attachments, timeline, duplicate detection, reopening)
- [ ] Multilingual AI voice & text assistant (English, Kannada, Hindi, Tamil, Telugu) with confirmation-gated complaint filing
- [ ] Maintenance work orders, staff assignment, acceptance/rejection, and completion photos
- [ ] Centralized, event-driven, role-scoped notification system

## Phase 4: Dual Financial Systems & Security Operations
- [ ] Resident-to-building billing, invoices, receipts, dues, expenses, and manual/online payment confirmation
- [ ] Organization-to-SmartBuild SaaS subscription plans, quotas, renewals, and upgrade/downgrade flows
- [ ] Mobile-friendly Security Guard console: visitor registration, QR passes, entry/exit tracking, parcel management, and SOS alerts

## Phase 5: Community, Facilities, Smart Building & Analytics
- [ ] Building-type-aware community features (notice board, polls, feedback, food ratings for hostels/PGs, lost & found)
- [ ] Facility booking (gym, clubhouse, meeting hall, parking)
- [ ] Smart building IoT integration slots (honest disconnected state until hardware is linked)
- [ ] Role-scoped analytics dashboards calculated strictly from real database records + explainable AI reports

## Phase 6: Security, Verification & Production Readiness
- [ ] RLS & cross-tenant isolation testing
- [ ] Role permission boundary verification
- [ ] Mobile responsiveness & accessibility audit
- [ ] 3D & bundle performance optimization and production deployment checklist
