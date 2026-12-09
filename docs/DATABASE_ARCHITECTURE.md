# SmartBuild AI — PostgreSQL Database Architecture (Phase D1 Refined Draft)

> **Status:** Refined Architecture & Migration Draft — **Not yet applied to live Supabase.**  
> **Migration Draft:** `supabase/migrations/202612070001_phase_d1_core_schema.sql`  
> **Next Phase (D2):** Row Level Security (RLS) policies, `SECURITY DEFINER` helpers, and auth profile sync triggers.

---

## 1. Multi-Tenant Isolation Strategy

SmartBuild AI supports multiple independent organizations (apartment associations, college hostels, PG accommodations, gated communities, and student residences) with **strict database-enforced isolation**:

1. **Tenant Root (`organizations`):** Every tenant-owned table includes `organization_id`.
2. **Building Scope (`buildings`):** Every building-scoped table includes both `organization_id` and `building_id`.
3. **Composite Foreign Keys:** `buildings` declares `UNIQUE (organization_id, id)` and parent building-scoped tables declare `UNIQUE (organization_id, building_id, id)`. All child foreign keys reference the full composite scope so PostgreSQL physically blocks cross-organization or cross-building relationships before RLS even executes.
4. **Default-Deny RLS Posture:** All **30 tables** enable `ROW LEVEL SECURITY` with zero permissive policies in this draft.

---

## 2. Complete Table Inventory (22 Core + 8 Justified Supporting Tables)

### A. Identity, Tenant & Property Hierarchy (7)
- `organizations`, `profiles`, `buildings`, `organization_memberships`, `building_memberships`, `units`, `residents`

### B. Complaints, Maintenance & Security (5)
- `complaints`, `complaint_attachments`, `maintenance_work_orders`, `maintenance_assignments`, `visitors`

### C. Financial Stream A — Resident-to-Building Payments (2)
- `invoices`, `payments` (supports partial payments, refunds via `refunded_amount_minor`, and webhook idempotency via partial unique index on `provider_reference`)

### D. Financial Stream B — Organization-to-SmartBuild SaaS Subscriptions (2 core + 2 supporting)
- `subscription_plans`, `subscriptions`, `subscription_invoices`, `subscription_payments`
- **Zero shared tables or foreign keys** with Stream A.

### E. Adaptive AI Intelligence & Governance (6 core + 1 supporting)
- `intelligence_contexts`, `complaint_analyses`, `predictive_insights`, `adaptive_decisions`, `resolution_feedback`, `model_evaluations`, `audit_logs`

### F. Adaption & AutoScientist Dataset / Model Lifecycle Tracking (5 supporting)
Designed to track existing external Adaption datasets — such as **`"Building Complaint Target"`** — without generating duplicate datasets or claiming training/deployment before verification:
- `ai_datasets`: Tracks external Adaption dataset name, provider (`'adaption'`), external dataset ID, scope, and status.
- `ai_dataset_versions`: Tracks version tags, external version IDs, record counts, `pii_scrubbing_verified` flag (`CHECK` blocks `quality_verified` unless `pii_scrubbing_verified = TRUE`), and quality scores.
- `ai_training_runs`: Tracks AutoScientist training jobs linked to `ai_dataset_versions` (`CHECK` blocks `completed` unless `completed_at IS NOT NULL`).
- `ai_model_versions`: Tracks candidate/evaluated/approved/retired model versions linked to `ai_training_runs`.
- `ai_model_deployments`: Tracks staging/production deployments linked to `ai_model_versions` (`CHECK` blocks `active` status unless `verified_at IS NOT NULL AND endpoint_reference IS NOT NULL`).
- `model_evaluations`: Links via optional `model_version_id` and `dataset_version_id` FKs and blocks `demonstrates_improvement = TRUE` without a recorded baseline.

---

## 3. Role & Permission Architecture (8 Roles)

Aligned 1:1 between PostgreSQL enums and TypeScript `RoleId` ([src/types/roles.ts](../src/types/roles.ts)):
- **Platform Scope (strictly separate):** `platform_super_admin` (`profiles.is_platform_super_admin`)
- **Organization Scope:** `organization_owner`, `building_manager`, `finance_manager` (`organization_memberships`)
- **Building / Unit Scope:** `building_manager`, `finance_manager`, `security_guard`, `maintenance_staff`, `resident`, `student` (`building_memberships`)
- **`resident` vs. `student`:** Preserved as two distinct roles with explicit `RolePermission[]` arrays in TypeScript and separate enum values in PostgreSQL. Neither role can approve consequential `adaptive_decisions`.

---

## 4. `updated_at` Trigger Matrix

`public.set_updated_at()` is defined with `SET search_path = pg_catalog, public` and attached **exclusively** to mutable tables:
- **Mutable tables WITH `BEFORE UPDATE` triggers (22):** `organizations`, `profiles`, `buildings`, `organization_memberships`, `building_memberships`, `units`, `residents`, `complaints`, `maintenance_work_orders`, `maintenance_assignments`, `invoices`, `payments`, `visitors`, `subscription_plans`, `subscriptions`, `subscription_invoices`, `adaptive_decisions`, `ai_datasets`, `ai_dataset_versions`, `ai_training_runs`, `ai_model_versions`, `ai_model_deployments`.
- **Immutable / append-only tables WITHOUT `updated_at` triggers (8):** `complaint_attachments`, `subscription_payments`, `intelligence_contexts`, `complaint_analyses`, `predictive_insights`, `resolution_feedback`, `model_evaluations`, `audit_logs`.

---

## 5. Phase D2 RLS Security Preparation (`SECURITY DEFINER` Helpers)

To prevent recursive RLS evaluation while enforcing strict tenant/role isolation, Phase D2 will introduce three `SECURITY DEFINER` helper functions with strict hardening:

1. `public.is_platform_super_admin() RETURNS BOOLEAN`
2. `public.is_org_member(target_org_id UUID) RETURNS BOOLEAN`
3. `public.has_building_role(target_org_id UUID, target_building_id UUID, allowed_roles public.building_role[]) RETURNS BOOLEAN`

### Mandatory Security Requirements for Phase D2 Helpers
- **Fixed `search_path`:** Every `SECURITY DEFINER` function MUST declare `SET search_path = pg_catalog, public` to prevent search-path hijacking.
- **Schema-Qualified References:** All table and function calls inside helpers MUST be fully qualified (`public.profiles`, `public.organization_memberships`, `public.building_memberships`, `auth.uid()`).
- **Restricted `EXECUTE` Permissions:**
  ```sql
  REVOKE ALL ON FUNCTION public.is_platform_super_admin() FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION public.is_platform_super_admin() TO authenticated;
  ```
  (Same `REVOKE FROM PUBLIC` + `GRANT TO authenticated` pattern for `is_org_member` and `has_building_role`; never grant `EXECUTE` to `anon`.)
- **Privilege Escalation Protection:**
  - `profiles` RLS `UPDATE` policy + `BEFORE UPDATE` trigger MUST reject any change to `is_platform_super_admin` by non-service-role actors.
  - `organization_memberships` and `building_memberships` write policies MUST restrict role grants strictly to `organization_owner` (within own org) or `building_manager` (limited to operational/unit roles within own building, never granting `organization_owner`).
- **Platform Admin Protection:** `is_platform_super_admin` can ONLY be assigned via service-role / controlled SQL migration — never via client signup or self-update.

---

## 6. Payment Reconciliation Architecture (Partial Payments, Refunds & Settlement)

Resident-to-building payments (`invoices` + `payments`) follow a ledger-derived settlement model:

1. **Multiple Partial Payments:** One `invoice` may have multiple `payments` rows. A payment only counts toward settlement when `status = 'paid'` (enforced by `confirmed_at IS NOT NULL`).
2. **Refund Accounting:** Refunds are recorded via `payments.refunded_amount_minor` (`CHECK (refunded_amount_minor >= 0 AND refunded_amount_minor <= amount_minor)`). Net settled value per payment is `amount_minor - refunded_amount_minor`.
3. **Invoice Settlement Formula (computed transactionally):**
   - `net_settled_minor = SUM(CASE WHEN status IN ('paid', 'refunded') THEN amount_minor - refunded_amount_minor ELSE 0 END)`
   - `net_settled_minor = 0` & refund occurred → `refunded`
   - `net_settled_minor = 0` & past `due_date` → `overdue`, else `unpaid`
   - `0 < net_settled_minor < invoice.amount_minor` → `partially_paid`
   - `net_settled_minor >= invoice.amount_minor` → `paid`
4. **Concurrency & Idempotency Guarantees:**
   - Partial unique index `idx_payments_provider_ref_unique (organization_id, provider_reference) WHERE provider_reference IS NOT NULL` prevents duplicate webhook processing.
   - Server-side reconciliation transactions lock the target invoice row with `SELECT ... FROM public.invoices WHERE id = $1 FOR UPDATE` before inserting/confirming a payment and recomputing `invoices.status`, eliminating double-settlement race conditions.
5. **SaaS Separation:** `subscription_invoices` and `subscription_payments` apply the same idempotency index independently and never touch resident `invoices` or `payments`.
