-- ============================================================================
-- SmartBuild AI — Active Building Name Uniqueness Guard
-- File: supabase/migrations/202612110001_buildings_unique_active_name.sql
--
-- PURPOSE:
--   Prevents two active buildings in the same organization from having
--   identical names (case-insensitive, surrounding whitespace ignored) on
--   both INSERT and UPDATE, while allowing:
--     - Identical building names across different organizations.
--     - Reuse of names belonging to inactive/archived buildings (is_active = FALSE).
--
-- SAFETY GUARANTEES:
--   - Forward-only, idempotent (IF NOT EXISTS).
--   - Does NOT modify existing migrations, RLS policies, grants, triggers,
--     or unrelated tables.
-- ============================================================================

BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS idx_buildings_org_active_name_unique
  ON public.buildings (organization_id, lower(btrim(name)))
  WHERE is_active IS TRUE;

COMMIT;
