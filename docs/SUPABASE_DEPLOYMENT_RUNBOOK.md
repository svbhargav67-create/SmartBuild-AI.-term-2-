# SmartBuild AI — Supabase Development Deployment Runbook (D1 → D2 → D3)

> **Status:** Ready for development database execution.  
> **Strict Order:** `202612070001` (D1) → `202612070002` (D2) → `202612070003` (D3).

---

## 1. Pre-Flight Check (Supabase SQL Editor)

```sql
SELECT
  current_user AS runner_role,
  current_setting('server_version') AS pg_version,
  EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'extensions') AS has_extensions_schema,
  EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'auth' AND tablename = 'users') AS has_auth_users;
```
**Expected:** `runner_role = 'postgres'`, `pg_version >= 15.x`, both booleans `true`.

---

## 2. Sequential Execution & Scoped Verification Queries

### Step 1 — Run D1 (`supabase/migrations/202612070001_phase_d1_core_schema.sql`)

**Exact Object-Name Scoped Verification:**
```sql
WITH expected_d1_tables(name) AS (
  VALUES
    ('organizations'),('profiles'),('buildings'),('organization_memberships'),
    ('building_memberships'),('units'),('residents'),('complaints'),
    ('complaint_attachments'),('maintenance_work_orders'),('maintenance_assignments'),
    ('invoices'),('payments'),('visitors'),('subscription_plans'),('subscriptions'),
    ('subscription_invoices'),('subscription_payments'),('intelligence_contexts'),
    ('complaint_analyses'),('predictive_insights'),('adaptive_decisions'),
    ('resolution_feedback'),('ai_datasets'),('ai_dataset_versions'),
    ('ai_training_runs'),('ai_model_versions'),('ai_model_deployments'),
    ('model_evaluations'),('audit_logs')
)
SELECT
  (SELECT n.nspname FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pgcrypto') AS pgcrypto_schema,
  (SELECT count(*) FROM expected_d1_tables et JOIN pg_tables pt ON pt.schemaname = 'public' AND pt.tablename = et.name) AS d1_tables_present,
  (SELECT count(*) FROM expected_d1_tables et JOIN pg_tables pt ON pt.schemaname = 'public' AND pt.tablename = et.name AND pt.rowsecurity = true) AS d1_tables_rls_enabled,
  (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND NOT t.tgisinternal AND t.tgname LIKE 'trg_%_updated_at') AS d1_updated_at_triggers;
```
**Expected:** `pgcrypto_schema = 'extensions'`, `d1_tables_present = 30`, `d1_tables_rls_enabled = 30`, `d1_updated_at_triggers = 22`.

---

### Step 2 — Run D2 (`supabase/migrations/202612070002_phase_d2_rls_and_auth_sync.sql`)

**Exact Object-Name Scoped Verification:**
```sql
WITH expected_d2_fns(name) AS (
  VALUES
    ('is_platform_super_admin'),('is_org_member'),('has_org_role'),
    ('has_building_role'),('is_building_member'),('is_resident_owner'),
    ('is_assigned_to_work_order'),('is_complaint_submitter'),
    ('protect_profile_privilege_escalation'),('handle_new_auth_user'),
    ('handle_auth_user_email_updated'),('request_subscription_cancellation'),
    ('protect_complaint_tenant_scope')
)
SELECT
  (SELECT count(*) FROM expected_d2_fns ef JOIN pg_proc p ON p.proname = ef.name JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.prosecdef = true) AS d2_sec_definer_fns,
  (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename <> 'organization_invitations') AS d2_rls_policies,
  (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND 'anon' = ANY(roles)) AS anon_policies,
  (SELECT count(*) FROM information_schema.role_table_grants WHERE table_schema = 'public' AND grantee = 'anon') AS anon_table_grants,
  (SELECT count(*) FROM information_schema.role_table_grants WHERE table_schema = 'public' AND grantee = 'authenticated' AND privilege_type = 'TRUNCATE') AS auth_truncate_grants,
  (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'auth' AND c.relname = 'users' AND t.tgname IN ('on_auth_user_created', 'on_auth_user_email_updated')) AS auth_triggers;
```
**Expected:** `d2_sec_definer_fns = 13`, `d2_rls_policies = 105`, `anon_policies = 0`, `anon_table_grants = 0`, `auth_truncate_grants = 0`, `auth_triggers = 2`.

---

### Step 3 — Run D3 (`supabase/migrations/202612070003_phase_d3_invitations.sql`)

**Exact Object-Name Scoped Verification:**
```sql
SELECT
  EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'organization_invitations' AND rowsecurity = true) AS inv_table_rls,
  (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'organization_invitations') AS inv_policies,
  (SELECT count(*) FROM information_schema.role_table_grants WHERE table_schema = 'public' AND table_name = 'organization_invitations' AND grantee = 'anon') AS inv_anon_grants,
  length(public.hash_invitation_token('verify-token-1234567890')) AS sha256_hex_len;
```
**Expected:** `inv_table_rls = true`, `inv_policies = 4`, `inv_anon_grants = 0`, `sha256_hex_len = 64`.

---

## 3. Real JWT-Based RLS Testing (All 8 Roles Separately)

### Layer 2 — Rollback-Safe Database-Level JWT-Context Simulation (`supabase/verification/phase_d4_jwt_rls_verification.sql`)
- Runs inside a single explicit `BEGIN; ... ROLLBACK;` transaction in Supabase SQL Editor (`postgres` role).
- Simulates JWT sessions via `SET LOCAL ROLE` + `set_config('request.jwt.claims', ...)` across `anon` and all 8 application roles (`platform_super_admin`, `organization_owner`, `building_manager`, `finance_manager`, `security_guard`, `maintenance_staff`, `resident`, `student`), exercising PostgreSQL 15+ RLS, triggers, composite FKs, table grants, and `SECURITY DEFINER` RPCs directly.
- Leaves **zero** permanent users or records in the database and contains **zero** `GRANT`, `REVOKE`, `ALTER DEFAULT PRIVILEGES`, permanent DDL, or `COMMIT` statements.
- **Scope Distinction:** Layer 2 verifies PostgreSQL-level RLS and RPC enforcement; it does **not** replace Layer 3 (real signed GoTrue Auth JWT + PostgREST HTTP testing over the network).

### Layer 3 (Optional) — Real Signed GoTrue JWT / PostgREST Accounts
Before testing `accept_organization_invitation()`, `profiles` triggers, or `auth.uid()` RLS policies:
1. Create **8 distinct test accounts** via Supabase Auth (**Authentication → Users → Add user**, with **Auto Confirm User** checked so `email_confirmed_at IS NOT NULL`):
   - `platform_super_admin` (then set `is_platform_super_admin = TRUE` via SQL Editor as `postgres`)
   - `organization_owner` (Org A) + a second `organization_owner` (Org B) for cross-tenant isolation
   - `building_manager` (Building A1)
   - `finance_manager` (Building A1)
   - `security_guard` (Building A1)
   - `maintenance_staff` (Building A1)
   - `resident` (Building A1, `residents.resident_type = 'resident'`)
   - `student` (Building A2, `residents.resident_type = 'student'`)
2. Confirm that `on_auth_user_created` automatically inserted all `public.profiles` rows with `is_platform_super_admin = FALSE`.

### Role-by-Role Verification Scenarios (Run in `BEGIN; ... ROLLBACK;` or via App JWTs)
1. **`anon`:** `SET LOCAL ROLE anon;` → `SELECT * FROM public.organizations;` must fail with `permission denied for table organizations`.
2. **`platform_super_admin`:** Can manage `subscription_plans`, `ai_datasets`, `ai_dataset_versions`, `ai_training_runs`, `ai_model_versions`, `ai_model_deployments`, `model_evaluations`. Non-admin attempting `UPDATE public.profiles SET is_platform_super_admin = TRUE` or `email = 'spoof@test.com'` raises trigger exception.
3. **`organization_owner` (Org A vs Org B):** Org B sees `0` rows from Org A. Org A owner cannot `UPDATE public.subscriptions SET status = 'active'`, CAN call `public.request_subscription_cancellation(...)`, and cannot revert an `'accepted'` invitation back to `'pending'`.
4. **`building_manager` (Building A1 vs A2):** Manages complaints/work orders/decisions in A1 only; blocked in A2; cannot grant `organization_owner` or `building_manager`.
5. **`finance_manager`:** Manages `invoices` and `payments` in A1; sees `0` rows on `subscriptions`, `subscription_invoices`, `subscription_payments`.
6. **`security_guard`:** Manages `visitors` and reads `category = 'security'` complaints in A1; sees `0` rows on `invoices`, `payments`, `subscriptions`, `adaptive_decisions`.
7. **`maintenance_staff`:** Can `UPDATE` `maintenance_work_orders` **only** when actively assigned via `maintenance_assignments`; unassigned updates blocked; `0` access to finance/subscriptions/decisions.
8. **`resident` (Building A1 — tested independently):**
   - Reads only own `invoices`/`payments`; cannot insert `complaint_attachments` or `complaint_analyses` on another resident's complaint; cannot insert `visitors` with another `host_resident_id`; cannot alter `organization_id`/`building_id` on own complaint; CAN reopen own `resolved` complaint; cannot approve `adaptive_decisions`.
9. **`student` (Building A2 — tested independently from `resident`):**
   - Reads only own student `invoices`/`payments` in Building A2; sees `0` rows from Building A1's resident; cannot approve `adaptive_decisions`; accepts a confirmed-email invitation token once via `accept_organization_invitation()`, and second attempt fails cleanly.

---

## 4. Safe Rollback & Recovery Order (Development Environment ONLY)

> **CRITICAL WARNING:** Always drop `auth.users` triggers **BEFORE** dropping `public.profiles` or `public` tables; otherwise new Supabase Auth signups will fail! Never run a destructive reset on a database containing real customer data.

### Rollback D3 Only
```sql
DROP FUNCTION IF EXISTS public.accept_organization_invitation(TEXT);
DROP FUNCTION IF EXISTS public.hash_invitation_token(TEXT);
DROP TRIGGER IF EXISTS trg_org_invitations_protect_immutability ON public.organization_invitations;
DROP FUNCTION IF EXISTS public.protect_invitation_immutability();
DROP TABLE IF EXISTS public.organization_invitations CASCADE;
DROP TYPE IF EXISTS public.invitation_status;
```

### Rollback D2 Only (Dependency-Safe Order)
```sql
-- 1. Drop auth.users triggers FIRST
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
DROP TRIGGER IF EXISTS on_auth_user_email_updated ON auth.users;

-- 2. Drop public triggers added in D2
DROP TRIGGER IF EXISTS trg_profiles_protect_platform_admin ON public.profiles;
DROP TRIGGER IF EXISTS trg_complaints_protect_tenant_scope ON public.complaints;

-- 3. Drop D2 functions with CASCADE (safely drops dependent D2 RLS policies while keeping D1 tables intact in default-deny RLS mode)
DROP FUNCTION IF EXISTS public.request_subscription_cancellation(UUID, UUID) CASCADE;
DROP FUNCTION IF EXISTS public.protect_complaint_tenant_scope() CASCADE;
DROP FUNCTION IF EXISTS public.handle_auth_user_email_updated() CASCADE;
DROP FUNCTION IF EXISTS public.handle_new_auth_user() CASCADE;
DROP FUNCTION IF EXISTS public.protect_profile_privilege_escalation() CASCADE;
DROP FUNCTION IF EXISTS public.is_complaint_submitter(UUID, UUID, UUID) CASCADE;
DROP FUNCTION IF EXISTS public.is_assigned_to_work_order(UUID, UUID, UUID) CASCADE;
DROP FUNCTION IF EXISTS public.is_resident_owner(UUID, UUID, UUID) CASCADE;
DROP FUNCTION IF EXISTS public.is_building_member(UUID, UUID) CASCADE;
DROP FUNCTION IF EXISTS public.has_building_role(UUID, UUID, public.building_role[]) CASCADE;
DROP FUNCTION IF EXISTS public.has_org_role(UUID, public.org_role[]) CASCADE;
DROP FUNCTION IF EXISTS public.is_org_member(UUID) CASCADE;
DROP FUNCTION IF EXISTS public.is_platform_super_admin() CASCADE;
```

### Full Development Reset (Empty Dev DB Only)
1. Run **Rollback D3 Only**.
2. Run **Rollback D2 Only** (guarantees `auth.users` triggers are removed first).
3. Drop the 30 D1 tables (`CASCADE`), `public.set_updated_at()`, and the 23 D1 enums, then re-run D1 → D2 → D3.
