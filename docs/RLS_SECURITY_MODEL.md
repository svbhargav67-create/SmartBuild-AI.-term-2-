# SmartBuild AI — Phase D2 Row Level Security & Authorization Model

> **Migration Draft:** `supabase/migrations/202612070002_phase_d2_rls_and_auth_sync.sql`  
> **Depends On:** `supabase/migrations/202612070001_phase_d1_core_schema.sql`  
> **Status:** Draft verified statically and against realistic authenticated policy models — **NOT yet executed against live Supabase.**

---

## 1. Hardened `SECURITY DEFINER` Helper Functions

Every authorization helper uses `SECURITY DEFINER`, locks `SET search_path = pg_catalog, public`, uses fully schema-qualified table/function references, revokes `PUBLIC`, and grants `EXECUTE` strictly to `authenticated` (never `anon`):

| Function | Signature | Purpose |
|----------|-----------|---------|
| `public.is_platform_super_admin` | `() -> BOOLEAN` | Reads `public.profiles.is_platform_super_admin` for `auth.uid()` without RLS recursion |
| `public.is_org_member` | `(target_org_id UUID) -> BOOLEAN` | True if `auth.uid()` has an active row in `organization_memberships` or `building_memberships` for `target_org_id` |
| `public.has_org_role` | `(target_org_id UUID, allowed_roles public.org_role[]) -> BOOLEAN` | Verifies active org-level role (`organization_owner`, `building_manager`, `finance_manager`) |
| `public.has_building_role` | `(target_org_id UUID, target_building_id UUID, allowed_roles public.building_role[]) -> BOOLEAN` | Verifies active building-level role within the exact org+building scope |
| `public.is_building_member` | `(target_org_id UUID, target_building_id UUID) -> BOOLEAN` | True for `organization_owner` or any active `building_memberships` holder in that building |
| `public.is_resident_owner` | `(target_org_id UUID, target_building_id UUID, target_resident_id UUID) -> BOOLEAN` | Verifies `residents.user_id = auth.uid()` for strict resident/student financial and visitor privacy |

---

## 2. Platform Admin Protection & Minimal Auth Profile Sync

1. **`public.protect_profile_privilege_escalation()` (`BEFORE UPDATE ON public.profiles`):**
   - Raises an exception whenever `is_platform_super_admin` is changed while `auth.uid() IS NOT NULL` (any JWT-authenticated client session).
   - Combined with `profiles_update` RLS (`is_platform_super_admin = public.is_platform_super_admin()`), neither ordinary users nor `organization_owner`s can escalate to Platform Super Admin.
2. **`public.handle_new_auth_user()` (`AFTER INSERT ON auth.users`):**
   - Automatically inserts a minimal `public.profiles` row (`ON CONFLICT (id) DO NOTHING`) when a Supabase Auth user registers.
   - **Always hardcodes `is_platform_super_admin = FALSE`**, ignoring any client-supplied signup metadata.
   - Trigger functions revoke `PUBLIC` execute permissions.

---

## 3. Eight-Role Permission Matrix (All 30 Tables)

Legend: `R` = SELECT, `C` = INSERT, `U` = UPDATE, `D` = DELETE, `Own` = restricted to own records, `Sec` = security category only, `Pend` = pending payment initiation only, `—` = Denied (default-deny).

| Table(s) | Platform Super Admin | Org Owner | Building Manager | Finance Manager | Security Guard | Maintenance Staff | Resident | Student |
|----------|----------------------|-----------|------------------|-----------------|----------------|-------------------|----------|---------|
| `organizations` | R C U D | R U | R | R | R | R | R | R |
| `profiles` | R C D | Own R U | Own R U | Own R U | Own R U | Own R U | Own R U | Own R U |
| `buildings` | R | R C U D | R U | R | R | R | R | R |
| `organization_memberships` | R C U D | R C U D | Own R | Own R | Own R | Own R | Own R | Own R |
| `building_memberships` | R | R C U D | R C* U* | Own R | Own R | Own R | Own R | Own R |
| `units` | — | R C U D | R C U | R | R | R | R | R |
| `residents` | — | R C U D | R C U | R | R | — | Own R | Own R |
| `complaints` | — | R C U D | R C U | Own R C | Sec R / Own C | R / Own C | Own R C U* | Own R C U* |
| `complaint_attachments` | — | R C D | R C D | Own R C | Own R C | R C | Own R C | Own R C |
| `maintenance_work_orders` | — | R C U D | R C U | — | — | R U | — | — |
| `maintenance_assignments` | — | R C U D | R C U D | — | — | Own R U | — | — |
| `invoices` (Resident) | — | R C U D | — | R C U | — | — | Own R | Own R |
| `payments` (Resident) | — | R C U D | — | R C U | — | — | Own R / Pend C | Own R / Pend C |
| `visitors` | — | R C U D | R C U D | — | R C U | — | Own R / C | Own R / C |
| `subscription_plans` | R C U D | R (active) | R (active) | R (active) | R (active) | R (active) | R (active) | R (active) |
| `subscriptions` (SaaS) | R C U D | R C U | — | — | — | — | — | — |
| `subscription_invoices` | R C U D | R | — | — | — | — | — | — |
| `subscription_payments` | R C U D | R / Pend C | — | — | — | — | — | — |
| `intelligence_contexts` | — | R C | R C | Own R C | Own R C | Own R C | Own R C | Own R C |
| `complaint_analyses` | — | R C | R C | C | C | R C | C | C |
| `predictive_insights` | — | R C | R C | — | — | — | — | — |
| `adaptive_decisions` | — | R C U D | R C U | — | — | — | — | — |
| `resolution_feedback` | — | R C | R C | — | — | Own R C | Own R C | Own R C |
| `ai_datasets` | R C U D | Org R | — | — | — | — | — | — |
| `ai_dataset_versions`, `ai_training_runs`, `ai_model_versions`, `ai_model_deployments` | R C U D | — | — | — | — | — | — | — |
| `model_evaluations` | R C | Org R | — | — | — | — | — | — |
| `audit_logs` (Append-only) | R C | R C | R C | C | C | C | C | C |

> `*` `building_manager` may only insert/update `building_memberships` for `security_guard`, `maintenance_staff`, `resident`, and `student` (never escalating to `building_manager`, `finance_manager`, or `organization_owner`).

---

## 4. Remaining Security Limitations (Deferred to Phase D3+)
1. **Live PostgreSQL Execution Pending:** Migrations D1 and D2 have not yet been applied to your live Supabase instance; live `pgTAP` / JWT-authenticated integration tests against Supabase should be run immediately after migration approval.
2. **Supabase Storage Bucket Policies:** Storage bucket RLS policies for `complaint_attachments` paths will be configured alongside Storage bucket creation in Phase D3.
3. **Frontend Auth & Session Flows:** Login, signup, invite acceptance, and JWT session handling belong to Phase D3.
4. **Database Rate Limiting & Edge Proxy Auth:** Server-side Adaption proxy JWT validation and API rate limiting will be implemented when deploying the Supabase Edge Function.
