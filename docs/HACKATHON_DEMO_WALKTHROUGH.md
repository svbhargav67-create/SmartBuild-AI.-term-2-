# SmartBuild AI — Phase P1 Live Hackathon Demo Walkthrough

This guide prepares a repeatable, live Supabase demonstration across **all 8 roles**, **2 building types** (Apartment + Student Hostel), **multi-tenant isolation**, and the **complete complaint lifecycle**—without weakening RLS or fabricating payment confirmations.

---

## 1. One-Time Supabase Setup (Operator Actions)

### Step A — Create the 9 Demo Auth Users
In **Supabase Dashboard → Authentication → Users → Add user**, create these accounts with **Auto Confirm User** checked (use a strong demo password you keep locally, never committed to Git):

| # | Email | Role in Demo | Scope |
| :- | :- | :- | :- |
| 1 | `demo.superadmin@smartbuild.ai` | Platform Super Admin | Platform-wide *(requires explicit opt-in Step C)* |
| 2 | `demo.owner@smartbuild.ai` | Organization Owner | `SmartBuild Demo Estates [DEMO]` |
| 3 | `demo.manager@smartbuild.ai` | Building Manager | `Skyline Residency [DEMO]` (Apartment only) |
| 4 | `demo.finance@smartbuild.ai` | Finance Manager | `Skyline Residency [DEMO]` |
| 5 | `demo.guard@smartbuild.ai` | Security Guard | `Skyline Residency [DEMO]` |
| 6 | `demo.maintenance@smartbuild.ai` | Maintenance Staff | `Skyline Residency [DEMO]` |
| 7 | `demo.resident@smartbuild.ai` | Resident | Unit `A-101`, `Skyline Residency [DEMO]` |
| 8 | `demo.student@smartbuild.ai` | Student | Room `H-101`, `Campus Crest Hostel [DEMO]` |
| 9 | `demo.otherorg@smartbuild.ai` | Organization Owner | `Horizon Isolated Demo Org [DEMO]` *(cross-tenant proof)* |

> Confirm that the D2 trigger `on_auth_user_created` automatically created all 9 rows in `public.profiles` with `is_platform_super_admin = FALSE`.

### Step B — Run the Idempotent Demo Seed Script
1. Open **Supabase SQL Editor** (as `postgres`).
2. Paste and run `supabase/seed/phase_p1_hackathon_demo_seed.sql`.
3. Confirm the notice: `PHASE P1 DEMO SEED COMPLETED SAFELY`.
   - Zero existing records are overwritten or deleted (`ON CONFLICT DO NOTHING`).
   - All demo records are clearly labeled `[DEMO]` / `DEMO-`.
   - All seeded payments are `status = 'pending'` with `confirmed_at = NULL` (zero fake confirmed payments).

### Step C — Explicit Opt-In: Promote Demo Platform Super Admin
The seed script intentionally **never** modifies `public.profiles`. Only after verifying the exact UUID of `demo.superadmin@smartbuild.ai` in Supabase Auth, run:

```sql
BEGIN;
  UPDATE public.profiles
  SET is_platform_super_admin = TRUE
  WHERE lower(email) = 'demo.superadmin@smartbuild.ai';
COMMIT;
```

### Step D — Verify All 8 Roles Against Live RLS (Read-Only)
1. Paste and run `supabase/seed/phase_p1_verify_demo_rls.sql` in **Supabase SQL Editor**.
2. Confirm **9 / 9 rows return `PASS`** (`P1-01` through `P1-09`). The script ends with `ROLLBACK;` and modifies nothing.

---

## 2. Repeatable 7-Minute Hackathon Live Demo Script

### Act 1 — 3D Landing Page & Architecture (1 min)
- Open `/` to showcase the interactive Three.js architectural building canvas, GSAP scroll story, building-type cards, and 8-role RBAC overview.

### Act 2 — Complete Complaint Lifecycle (Resident → Manager → Maintenance → Verification) (2.5 min)
1. **Sign in as Resident (`demo.resident@smartbuild.ai`):**
   - Open `/workspace/complaints` → select `Skyline Residency [DEMO]`.
   - Enter a multilingual complaint (e.g., Kannada: `ನೀರು ಸೋರಿಕೆ ಪೈಪ್ ಒಡೆದಿದೆ` or English) → click **Run Local Triage** (shows honest deterministic category/urgency + preserved original text) → click **Submit Complaint**.
   - Show `/workspace/finance`: Resident sees ONLY their own `A-101` invoices (`DEMO-INV-A101-01`, `DEMO-INV-A101-02`) and honest unconfigured payment gateway notice.
   - Show `/workspace/visitors`: Pre-approved visitor `Ananya Rao [DEMO]` (`DEMO-VIS-001`).
2. **Sign in as Building Manager (`demo.manager@smartbuild.ai`):**
   - Open `/workspace/complaints`: See all `Skyline Residency` complaints (and **0** `Campus Crest Hostel` complaints — live building isolation!).
   - Mark the newly submitted complaint `Assigned`, then open `/workspace/maintenance` to create/assign a work order to `demo.maintenance@smartbuild.ai`.
   - Click **Verify** on the seeded unverified resident feedback (`DEMO-CMP-001`) to trigger the `verify_resolution_feedback` PostgreSQL RPC.
   - Open `/intelligence` → click **Load Live Building Data** → show live Predictive Building Intelligence detecting the recurring `plumbing` pattern across the 5+ seeded Apartment complaints.
3. **Sign in as Maintenance Staff (`demo.maintenance@smartbuild.ai`):**
   - Open `/workspace/maintenance`: Accept the pending assignment (`DEMO-CMP-002` / new work order) and mark work order `In Progress` / `Completed`.
   - Note that Finance and Subscription tabs are hidden and blocked by RLS.

### Act 3 — Security Guard & Finance Manager Role Separation (1.5 min)
1. **Sign in as Security Guard (`demo.guard@smartbuild.ai`):**
   - Open `/workspace/visitors` → click **Check In** on `Ananya Rao [DEMO]` (`DEMO-VIS-001`) and **Check Out** on `Karthik Plumbing Vendor [DEMO]`.
   - Confirm zero access to `/workspace/finance` or `/workspace/subscription`.
2. **Sign in as Finance Manager (`demo.finance@smartbuild.ai`):**
   - Open `/workspace/finance` → show Apartment invoice summary, overdue amount, and pending UPI payment (`DEMO-PENDING-UPI-001`).
   - Confirm Finance Manager has **zero** access to `/workspace/subscription` (strictly separated from SmartBuild SaaS billing).

### Act 4 — Student Isolation, Org Owner SaaS Portal & Platform Super Admin (2 min)
1. **Sign in as Student (`demo.student@smartbuild.ai`):**
   - Show `Campus Crest Hostel [DEMO]` complaint (`DEMO-CMP-006`, Tamil Wi-Fi issue) and Hostel fee invoice (`DEMO-INV-H101-01`) — **zero** visibility into `Skyline Residency`.
2. **Sign in as Organization Owner (`demo.owner@smartbuild.ai`):**
   - Open `/workspace/subscription`: Show active `Growth Portfolio [DEMO]` plan, live usage metering (2/5 buildings, 2/500 residents), SaaS invoice (`DEMO-SAAS-INV-001`), and period-end cancellation RPC.
3. **Sign in as Platform Super Admin (`demo.superadmin@smartbuild.ai`):**
   - Open `/platform`: Show platform-wide org count (2 demo orgs), configurable plans manager, verified-only revenue (`—` because zero fake confirmed payments exist), and confirm resident invoices remain isolated.
4. **Optional Cross-Tenant Proof (`demo.otherorg@smartbuild.ai`):**
   - Sign in as `demo.otherorg@smartbuild.ai` → sees ONLY `Horizon Isolated Demo Org [DEMO]` and **zero** records from `SmartBuild Demo Estates [DEMO]`.
