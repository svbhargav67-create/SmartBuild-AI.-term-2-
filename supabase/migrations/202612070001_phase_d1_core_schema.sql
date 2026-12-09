-- =============================================================================
-- SmartBuild AI — Phase D1 Core Multi-Tenant Database Schema
-- File: supabase/migrations/202612070001_phase_d1_core_schema.sql
--
-- STATUS: READY FOR REVIEW — DO NOT EXECUTE WITHOUT APPROVAL.
-- ATOMICITY: Wrapped in explicit BEGIN / COMMIT transaction.
-- RLS POLICIES & AUTH TRIGGERS: Implemented in Phase D2 (all 30 tables enable
-- RLS with default-deny posture; zero permissive policies).
-- =============================================================================

BEGIN;

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- Ensure pgcrypto is located in the `extensions` schema even if previously installed elsewhere
DO $$
DECLARE
  v_ext_schema TEXT;
BEGIN
  SELECT n.nspname INTO v_ext_schema
  FROM pg_catalog.pg_extension AS e
  JOIN pg_catalog.pg_namespace AS n ON n.oid = e.extnamespace
  WHERE e.extname = 'pgcrypto';

  IF v_ext_schema IS NOT NULL AND v_ext_schema <> 'extensions' THEN
    EXECUTE 'ALTER EXTENSION pgcrypto SET SCHEMA extensions';
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 1. DOMAIN ENUMS
-- -----------------------------------------------------------------------------

CREATE TYPE public.building_type AS ENUM (
  'apartment',
  'hostel',
  'pg',
  'gated_community',
  'student_residence'
);

CREATE TYPE public.org_role AS ENUM (
  'organization_owner',
  'building_manager',
  'finance_manager'
);

CREATE TYPE public.building_role AS ENUM (
  'building_manager',
  'finance_manager',
  'security_guard',
  'maintenance_staff',
  'resident',
  'student'
);

CREATE TYPE public.complaint_category AS ENUM (
  'plumbing',
  'electrical',
  'lift_elevator',
  'cleaning',
  'water_supply',
  'internet_wifi',
  'security',
  'other'
);

CREATE TYPE public.complaint_priority AS ENUM (
  'low',
  'medium',
  'high',
  'emergency'
);

CREATE TYPE public.complaint_status AS ENUM (
  'pending',
  'assigned',
  'in_progress',
  'resolved',
  'closed',
  'reopened'
);

CREATE TYPE public.input_modality AS ENUM ('text', 'voice');

CREATE TYPE public.supported_language AS ENUM ('en', 'kn', 'hi', 'ta', 'te');

CREATE TYPE public.inference_source AS ENUM (
  'adaption_model',
  'local_rule_engine'
);

CREATE TYPE public.work_order_status AS ENUM (
  'open',
  'assigned',
  'accepted',
  'rejected',
  'in_progress',
  'completed',
  'cancelled'
);

CREATE TYPE public.resident_payment_category AS ENUM (
  'rent',
  'hostel_fees',
  'maintenance_charges',
  'electricity',
  'water',
  'parking_charges',
  'facility_charges',
  'other_charges'
);

CREATE TYPE public.payment_status AS ENUM (
  'unpaid',
  'pending',
  'partially_paid',
  'paid',
  'overdue',
  'failed',
  'refunded'
);

CREATE TYPE public.billing_cycle AS ENUM ('monthly', 'annual');

CREATE TYPE public.subscription_status AS ENUM (
  'trialing',
  'active',
  'past_due',
  'cancelled',
  'expired'
);

CREATE TYPE public.visitor_status AS ENUM (
  'pre_approved',
  'checked_in',
  'checked_out',
  'denied',
  'expired'
);

CREATE TYPE public.predictive_pattern_type AS ENUM (
  'recurring_issue',
  'abnormal_spike',
  'preventive_maintenance'
);

CREATE TYPE public.decision_status AS ENUM (
  'pending_approval',
  'approved',
  'rejected',
  'deferred',
  'executed'
);

CREATE TYPE public.ai_dataset_status AS ENUM (
  'draft',
  'active',
  'archived'
);

CREATE TYPE public.ai_dataset_version_status AS ENUM (
  'draft',
  'curated',
  'expanded',
  'quality_verified',
  'archived'
);

CREATE TYPE public.ai_training_run_status AS ENUM (
  'queued',
  'running',
  'completed',
  'failed',
  'cancelled'
);

CREATE TYPE public.ai_model_version_status AS ENUM (
  'candidate',
  'evaluated',
  'approved',
  'retired'
);

CREATE TYPE public.ai_deployment_environment AS ENUM (
  'staging',
  'production'
);

CREATE TYPE public.ai_deployment_status AS ENUM (
  'pending',
  'active',
  'inactive',
  'rolled_back'
);

-- -----------------------------------------------------------------------------
-- 2. SHARED UPDATED_AT TRIGGER FUNCTION (Fixed search_path)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. CORE IDENTITY, TENANT & PROPERTY HIERARCHY
-- -----------------------------------------------------------------------------

-- 1) organizations (top-level multi-tenant boundary)
CREATE TABLE public.organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(trim(name)) >= 2),
  organization_type TEXT NOT NULL CHECK (char_length(trim(organization_type)) >= 2),
  currency_code CHAR(3) NOT NULL,
  contact_email TEXT NOT NULL,
  contact_phone TEXT,
  address TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2) profiles (1:1 with auth.users; platform_super_admin kept strictly separate from org roles)
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) >= 1),
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  preferred_language public.supported_language NOT NULL DEFAULT 'en',
  is_platform_super_admin BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3) buildings (independent properties under an organization; NO default building_type)
CREATE TABLE public.buildings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  name TEXT NOT NULL CHECK (char_length(trim(name)) >= 2),
  building_type public.building_type NOT NULL,
  floors_count INTEGER NOT NULL CHECK (floors_count >= 1),
  units_count INTEGER NOT NULL CHECK (units_count >= 1),
  total_capacity INTEGER NOT NULL CHECK (total_capacity >= 1),
  address TEXT NOT NULL,
  contact_email TEXT,
  contact_phone TEXT,
  currency_code CHAR(3) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Composite unique key enforces tenant isolation for all child tables
  CONSTRAINT buildings_org_id_unique UNIQUE (organization_id, id)
);

CREATE INDEX idx_buildings_org_id ON public.buildings(organization_id);

-- 4) organization_memberships (multi-role support at organization scope)
CREATE TABLE public.organization_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role public.org_role NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT org_memberships_unique_role UNIQUE (organization_id, user_id, role)
);

CREATE INDEX idx_org_memberships_user ON public.organization_memberships(user_id);
CREATE INDEX idx_org_memberships_org ON public.organization_memberships(organization_id);

-- 5) building_memberships (multi-role support at building scope; composite FK prevents cross-org binding)
CREATE TABLE public.building_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  building_id UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role public.building_role NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_building_memberships_building
    FOREIGN KEY (organization_id, building_id)
    REFERENCES public.buildings(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT building_memberships_unique_role
    UNIQUE (organization_id, building_id, user_id, role)
);

CREATE INDEX idx_building_memberships_user ON public.building_memberships(user_id);
CREATE INDEX idx_building_memberships_scope ON public.building_memberships(organization_id, building_id);

-- 6) units (flats, hostel rooms, PG rooms, villas, dorm units)
CREATE TABLE public.units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  building_id UUID NOT NULL,
  unit_code TEXT NOT NULL,
  floor_number INTEGER NOT NULL,
  capacity INTEGER NOT NULL DEFAULT 1 CHECK (capacity >= 1),
  is_occupied BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_units_building
    FOREIGN KEY (organization_id, building_id)
    REFERENCES public.buildings(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT units_unique_code_per_building UNIQUE (organization_id, building_id, unit_code),
  CONSTRAINT units_scope_unique UNIQUE (organization_id, building_id, id)
);

CREATE INDEX idx_units_scope ON public.units(organization_id, building_id);

-- 7) residents (resident/student occupancy records bound strictly to org + building + unit)
CREATE TABLE public.residents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  building_id UUID NOT NULL,
  unit_id UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  resident_type TEXT NOT NULL CHECK (resident_type IN ('resident', 'student')),
  move_in_date DATE NOT NULL,
  move_out_date DATE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_residents_unit
    FOREIGN KEY (organization_id, building_id, unit_id)
    REFERENCES public.units(organization_id, building_id, id) ON DELETE RESTRICT,
  CONSTRAINT residents_scope_unique UNIQUE (organization_id, building_id, id),
  CONSTRAINT residents_scope_unit_unique UNIQUE (organization_id, building_id, id, unit_id),
  CONSTRAINT residents_valid_dates CHECK (move_out_date IS NULL OR move_out_date >= move_in_date)
);

CREATE INDEX idx_residents_scope ON public.residents(organization_id, building_id);
CREATE INDEX idx_residents_user ON public.residents(user_id);

-- -----------------------------------------------------------------------------
-- 4. COMPLAINTS & MAINTENANCE OPERATIONS
-- -----------------------------------------------------------------------------

-- 8) complaints
CREATE TABLE public.complaints (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  complaint_code TEXT NOT NULL,
  organization_id UUID NOT NULL,
  building_id UUID NOT NULL,
  unit_id UUID,
  resident_id UUID,
  submitted_by_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  input_modality public.input_modality NOT NULL DEFAULT 'text',
  language public.supported_language NOT NULL DEFAULT 'en',
  title TEXT NOT NULL CHECK (char_length(trim(title)) >= 3),
  description TEXT NOT NULL CHECK (char_length(trim(description)) >= 3),
  area TEXT,
  category public.complaint_category NOT NULL,
  urgency public.complaint_priority NOT NULL,
  status public.complaint_status NOT NULL DEFAULT 'pending',
  resident_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  duplicate_of_complaint_id UUID,
  resolved_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_complaints_building
    FOREIGN KEY (organization_id, building_id)
    REFERENCES public.buildings(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_complaints_unit
    FOREIGN KEY (organization_id, building_id, unit_id)
    REFERENCES public.units(organization_id, building_id, id) ON DELETE SET NULL (unit_id),
  CONSTRAINT fk_complaints_resident
    FOREIGN KEY (organization_id, building_id, resident_id)
    REFERENCES public.residents(organization_id, building_id, id) ON DELETE SET NULL (resident_id),
  CONSTRAINT complaints_unique_code UNIQUE (organization_id, complaint_code),
  CONSTRAINT complaints_scope_unique UNIQUE (organization_id, building_id, id)
);

ALTER TABLE public.complaints
  ADD CONSTRAINT fk_complaints_duplicate_same_building
  FOREIGN KEY (organization_id, building_id, duplicate_of_complaint_id)
  REFERENCES public.complaints(organization_id, building_id, id) ON DELETE SET NULL (duplicate_of_complaint_id);

CREATE INDEX idx_complaints_scope_created ON public.complaints(organization_id, building_id, created_at DESC);
CREATE INDEX idx_complaints_scope_status ON public.complaints(organization_id, building_id, status);
CREATE INDEX idx_complaints_scope_category ON public.complaints(organization_id, building_id, category);

-- 9) complaint_attachments (Supabase Storage object references)
CREATE TABLE public.complaint_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  building_id UUID NOT NULL,
  complaint_id UUID NOT NULL,
  uploaded_by_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  attachment_kind TEXT NOT NULL CHECK (attachment_kind IN ('intake_photo', 'resolution_photo', 'audio_note')),
  storage_bucket TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_attachments_complaint
    FOREIGN KEY (organization_id, building_id, complaint_id)
    REFERENCES public.complaints(organization_id, building_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_complaint_attachments_complaint ON public.complaint_attachments(organization_id, building_id, complaint_id);

-- 10) maintenance_work_orders
CREATE TABLE public.maintenance_work_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  building_id UUID NOT NULL,
  complaint_id UUID,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category public.complaint_category NOT NULL,
  priority public.complaint_priority NOT NULL,
  status public.work_order_status NOT NULL DEFAULT 'open',
  scheduled_for TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_by_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_work_orders_building
    FOREIGN KEY (organization_id, building_id)
    REFERENCES public.buildings(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_work_orders_complaint
    FOREIGN KEY (organization_id, building_id, complaint_id)
    REFERENCES public.complaints(organization_id, building_id, id) ON DELETE SET NULL (complaint_id),
  CONSTRAINT work_orders_scope_unique UNIQUE (organization_id, building_id, id)
);

CREATE INDEX idx_work_orders_scope_status ON public.maintenance_work_orders(organization_id, building_id, status);

-- 11) maintenance_assignments
CREATE TABLE public.maintenance_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  building_id UUID NOT NULL,
  work_order_id UUID NOT NULL,
  assigned_to_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  assigned_by_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  assignment_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (assignment_status IN ('pending', 'accepted', 'rejected', 'completed')),
  notes TEXT,
  responded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_assignments_work_order
    FOREIGN KEY (organization_id, building_id, work_order_id)
    REFERENCES public.maintenance_work_orders(organization_id, building_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_maintenance_assignments_staff ON public.maintenance_assignments(assigned_to_user_id, assignment_status);

-- -----------------------------------------------------------------------------
-- 5. FINANCIAL STREAM A: RESIDENT-TO-BUILDING PAYMENTS (STRICTLY ISOLATED)
-- -----------------------------------------------------------------------------

-- 12) invoices (Resident -> Building billing ONLY)
CREATE TABLE public.invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number TEXT NOT NULL,
  organization_id UUID NOT NULL,
  building_id UUID NOT NULL,
  resident_id UUID NOT NULL,
  unit_id UUID NOT NULL,
  category public.resident_payment_category NOT NULL,
  description TEXT NOT NULL,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency_code CHAR(3) NOT NULL,
  due_date DATE NOT NULL,
  status public.payment_status NOT NULL DEFAULT 'unpaid',
  issued_by_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_invoices_resident_unit
    FOREIGN KEY (organization_id, building_id, resident_id, unit_id)
    REFERENCES public.residents(organization_id, building_id, id, unit_id) ON DELETE RESTRICT,
  CONSTRAINT invoices_unique_number UNIQUE (organization_id, invoice_number),
  CONSTRAINT invoices_scope_unique UNIQUE (organization_id, building_id, id),
  CONSTRAINT invoices_scope_resident_unique UNIQUE (organization_id, building_id, id, resident_id)
);

CREATE INDEX idx_invoices_scope_status ON public.invoices(organization_id, building_id, status);
CREATE INDEX idx_invoices_resident ON public.invoices(organization_id, building_id, resident_id);

-- 13) payments (Resident -> Building payment transactions ONLY; supports partial payments & refunds)
CREATE TABLE public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  building_id UUID NOT NULL,
  invoice_id UUID NOT NULL,
  resident_id UUID NOT NULL,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  refunded_amount_minor BIGINT NOT NULL DEFAULT 0
    CHECK (refunded_amount_minor >= 0 AND refunded_amount_minor <= amount_minor),
  currency_code CHAR(3) NOT NULL,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('online_gateway', 'bank_transfer', 'upi', 'cash', 'cheque')),
  provider_reference TEXT,
  status public.payment_status NOT NULL DEFAULT 'pending',
  confirmed_by_user_id UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_payments_invoice_resident
    FOREIGN KEY (organization_id, building_id, invoice_id, resident_id)
    REFERENCES public.invoices(organization_id, building_id, id, resident_id) ON DELETE RESTRICT,
  -- Never mark a payment as paid without confirmation timestamp
  CONSTRAINT payments_paid_requires_confirmation
    CHECK (status <> 'paid' OR confirmed_at IS NOT NULL),
  -- Refunded status requires positive refunded amount
  CONSTRAINT payments_refunded_requires_amount
    CHECK (status <> 'refunded' OR refunded_amount_minor > 0)
);

CREATE INDEX idx_payments_scope_invoice ON public.payments(organization_id, building_id, invoice_id);
CREATE UNIQUE INDEX idx_payments_provider_ref_unique
  ON public.payments(organization_id, provider_reference)
  WHERE provider_reference IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 6. SECURITY & VISITOR MANAGEMENT
-- -----------------------------------------------------------------------------

-- 14) visitors
CREATE TABLE public.visitors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  building_id UUID NOT NULL,
  unit_id UUID,
  host_resident_id UUID,
  visitor_name TEXT NOT NULL,
  visitor_phone TEXT,
  purpose TEXT NOT NULL,
  pass_code TEXT NOT NULL,
  status public.visitor_status NOT NULL DEFAULT 'pre_approved',
  checked_in_at TIMESTAMPTZ,
  checked_out_at TIMESTAMPTZ,
  logged_by_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_visitors_building
    FOREIGN KEY (organization_id, building_id)
    REFERENCES public.buildings(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_visitors_unit
    FOREIGN KEY (organization_id, building_id, unit_id)
    REFERENCES public.units(organization_id, building_id, id) ON DELETE SET NULL (unit_id),
  CONSTRAINT fk_visitors_host
    FOREIGN KEY (organization_id, building_id, host_resident_id)
    REFERENCES public.residents(organization_id, building_id, id) ON DELETE SET NULL (host_resident_id),
  CONSTRAINT fk_visitors_host_unit
    FOREIGN KEY (organization_id, building_id, host_resident_id, unit_id)
    REFERENCES public.residents(organization_id, building_id, id, unit_id) ON DELETE SET NULL (host_resident_id, unit_id),
  CONSTRAINT visitors_unique_pass UNIQUE (organization_id, building_id, pass_code)
);

CREATE INDEX idx_visitors_scope_status ON public.visitors(organization_id, building_id, status);

-- -----------------------------------------------------------------------------
-- 7. FINANCIAL STREAM B: ORGANIZATION-TO-SMARTBUILD SAAS SUBSCRIPTIONS
--    (Completely separate from resident invoices & payments)
-- -----------------------------------------------------------------------------

-- 15) subscription_plans (Platform Super Admin configured; zero hardcoded prices)
CREATE TABLE public.subscription_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_code TEXT NOT NULL UNIQUE,
  plan_name TEXT NOT NULL,
  billing_cycle public.billing_cycle NOT NULL,
  price_minor BIGINT NOT NULL CHECK (price_minor >= 0),
  currency_code CHAR(3) NOT NULL,
  max_buildings INTEGER NOT NULL CHECK (max_buildings >= 1),
  max_residents INTEGER NOT NULL CHECK (max_residents >= 1),
  monthly_ai_request_limit INTEGER NOT NULL CHECK (monthly_ai_request_limit >= 0),
  features JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16) subscriptions (Organization -> SmartBuild SaaS subscription)
CREATE TABLE public.subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  plan_id UUID NOT NULL REFERENCES public.subscription_plans(id) ON DELETE RESTRICT,
  status public.subscription_status NOT NULL DEFAULT 'trialing',
  current_period_start TIMESTAMPTZ NOT NULL,
  current_period_end TIMESTAMPTZ NOT NULL,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT subscriptions_valid_period CHECK (current_period_end > current_period_start),
  CONSTRAINT subscriptions_org_unique UNIQUE (organization_id, id)
);

CREATE INDEX idx_subscriptions_org ON public.subscriptions(organization_id, status);

-- Supporting Table A: subscription_invoices (Org -> SmartBuild SaaS invoices)
CREATE TABLE public.subscription_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  subscription_id UUID NOT NULL,
  invoice_number TEXT NOT NULL UNIQUE,
  amount_minor BIGINT NOT NULL CHECK (amount_minor >= 0),
  currency_code CHAR(3) NOT NULL,
  due_date DATE NOT NULL,
  status public.payment_status NOT NULL DEFAULT 'unpaid',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_sub_invoices_subscription
    FOREIGN KEY (organization_id, subscription_id)
    REFERENCES public.subscriptions(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT sub_invoices_org_unique UNIQUE (organization_id, id)
);

-- Supporting Table B: subscription_payments (Org -> SmartBuild SaaS payments)
CREATE TABLE public.subscription_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  subscription_invoice_id UUID NOT NULL,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency_code CHAR(3) NOT NULL,
  provider_reference TEXT,
  status public.payment_status NOT NULL DEFAULT 'pending',
  confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_sub_payments_invoice
    FOREIGN KEY (organization_id, subscription_invoice_id)
    REFERENCES public.subscription_invoices(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT sub_payments_paid_requires_confirmation
    CHECK (status <> 'paid' OR confirmed_at IS NOT NULL)
);

CREATE UNIQUE INDEX idx_sub_payments_provider_ref_unique
  ON public.subscription_payments(organization_id, provider_reference)
  WHERE provider_reference IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 8. ADAPTIVE AI INTELLIGENCE LAYER (Compatible with Phases A, B & C)
-- -----------------------------------------------------------------------------

-- 17) intelligence_contexts (snapshots of AdaptiveContext)
CREATE TABLE public.intelligence_contexts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  building_id UUID NOT NULL,
  building_type public.building_type NOT NULL,
  actor_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_role TEXT NOT NULL,
  language public.supported_language NOT NULL DEFAULT 'en',
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_intel_contexts_building
    FOREIGN KEY (organization_id, building_id)
    REFERENCES public.buildings(organization_id, id) ON DELETE CASCADE,
  CONSTRAINT intel_contexts_scope_unique UNIQUE (organization_id, building_id, id)
);

CREATE INDEX idx_intel_contexts_scope ON public.intelligence_contexts(organization_id, building_id, captured_at DESC);

-- Supporting Table C: complaint_analyses (persists Phase A/B/C ComplaintAnalysis)
CREATE TABLE public.complaint_analyses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  building_id UUID NOT NULL,
  complaint_id UUID NOT NULL,
  context_id UUID NOT NULL,
  predicted_category public.complaint_category NOT NULL,
  predicted_urgency public.complaint_priority NOT NULL,
  confidence NUMERIC(4, 3) NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  explanation TEXT NOT NULL,
  evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  duplicate_candidates JSONB NOT NULL DEFAULT '[]'::jsonb,
  staff_recommendation JSONB,
  recommended_action TEXT NOT NULL,
  inference_source public.inference_source NOT NULL,
  model_identifier TEXT,
  analyzed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_complaint_analyses_complaint
    FOREIGN KEY (organization_id, building_id, complaint_id)
    REFERENCES public.complaints(organization_id, building_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_complaint_analyses_context
    FOREIGN KEY (organization_id, building_id, context_id)
    REFERENCES public.intelligence_contexts(organization_id, building_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_complaint_analyses_complaint ON public.complaint_analyses(organization_id, building_id, complaint_id);

-- 18) predictive_insights (persists Phase A/B/C PredictiveInsight)
CREATE TABLE public.predictive_insights (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  building_id UUID NOT NULL,
  context_id UUID NOT NULL,
  pattern_type public.predictive_pattern_type NOT NULL,
  affected_category public.complaint_category NOT NULL,
  affected_area TEXT,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  recommended_preventive_action TEXT NOT NULL,
  confidence NUMERIC(4, 3) NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  historical_sample_size INTEGER NOT NULL CHECK (historical_sample_size >= 1),
  window_start TIMESTAMPTZ NOT NULL,
  window_end TIMESTAMPTZ NOT NULL,
  inference_source public.inference_source NOT NULL,
  model_identifier TEXT,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_predictive_insights_context
    FOREIGN KEY (organization_id, building_id, context_id)
    REFERENCES public.intelligence_contexts(organization_id, building_id, id) ON DELETE RESTRICT,
  CONSTRAINT predictive_insights_scope_unique UNIQUE (organization_id, building_id, id)
);

CREATE INDEX idx_predictive_insights_scope ON public.predictive_insights(organization_id, building_id, generated_at DESC);

-- 19) adaptive_decisions (human-in-the-loop recommendations & outcomes)
CREATE TABLE public.adaptive_decisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  building_id UUID NOT NULL,
  context_id UUID NOT NULL,
  related_complaint_id UUID,
  related_insight_id UUID,
  title TEXT NOT NULL,
  recommended_action TEXT NOT NULL,
  rationale TEXT NOT NULL,
  urgency public.complaint_priority NOT NULL,
  confidence NUMERIC(4, 3) NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  requires_human_approval BOOLEAN NOT NULL DEFAULT TRUE,
  status public.decision_status NOT NULL DEFAULT 'pending_approval',
  inference_source public.inference_source NOT NULL,
  model_identifier TEXT,
  reviewed_by_user_id UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reviewed_by_role TEXT,
  review_notes TEXT,
  reviewed_at TIMESTAMPTZ,
  outcome_summary TEXT,
  outcome_resolved_successfully BOOLEAN,
  outcome_recorded_by_user_id UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  outcome_recorded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_decisions_context
    FOREIGN KEY (organization_id, building_id, context_id)
    REFERENCES public.intelligence_contexts(organization_id, building_id, id) ON DELETE RESTRICT,
  CONSTRAINT fk_decisions_complaint
    FOREIGN KEY (organization_id, building_id, related_complaint_id)
    REFERENCES public.complaints(organization_id, building_id, id) ON DELETE SET NULL (related_complaint_id),
  CONSTRAINT fk_decisions_insight
    FOREIGN KEY (organization_id, building_id, related_insight_id)
    REFERENCES public.predictive_insights(organization_id, building_id, id) ON DELETE SET NULL (related_insight_id),
  CONSTRAINT adaptive_decisions_scope_unique UNIQUE (organization_id, building_id, id),
  -- Execution requires prior human review
  CONSTRAINT decisions_executed_requires_review
    CHECK (status <> 'executed' OR (reviewed_by_user_id IS NOT NULL AND reviewed_at IS NOT NULL))
);

CREATE INDEX idx_adaptive_decisions_scope_status ON public.adaptive_decisions(organization_id, building_id, status);

-- 20) resolution_feedback (verified ground truth for Adaption JSONL export)
CREATE TABLE public.resolution_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  building_id UUID NOT NULL,
  complaint_id UUID NOT NULL,
  decision_id UUID,
  building_type public.building_type NOT NULL,
  predicted_category public.complaint_category NOT NULL,
  verified_category public.complaint_category NOT NULL,
  predicted_urgency public.complaint_priority NOT NULL,
  verified_urgency public.complaint_priority NOT NULL,
  category_matched BOOLEAN GENERATED ALWAYS AS (predicted_category = verified_category) STORED,
  urgency_matched BOOLEAN GENERATED ALWAYS AS (predicted_urgency = verified_urgency) STORED,
  was_recommendation_helpful BOOLEAN NOT NULL,
  verified_resolution_action TEXT NOT NULL,
  resolution_notes TEXT,
  verified_by_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  verified_by_role TEXT NOT NULL,
  is_verified BOOLEAN NOT NULL DEFAULT TRUE,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_feedback_complaint
    FOREIGN KEY (organization_id, building_id, complaint_id)
    REFERENCES public.complaints(organization_id, building_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_feedback_decision
    FOREIGN KEY (organization_id, building_id, decision_id)
    REFERENCES public.adaptive_decisions(organization_id, building_id, id) ON DELETE SET NULL (decision_id)
);

CREATE INDEX idx_resolution_feedback_scope ON public.resolution_feedback(organization_id, building_id, is_verified);

-- -----------------------------------------------------------------------------
-- 8B. ADAPTION & AUTOSCIENTIST DATASET / MODEL LIFECYCLE TRACKING
--     (Tracks external datasets such as "Building Complaint Target", versions,
--      training runs, model versions, and verified deployments.)
-- -----------------------------------------------------------------------------

-- Supporting Table D: ai_datasets
CREATE TABLE public.ai_datasets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL, -- NULL = platform-wide dataset
  name TEXT NOT NULL CHECK (char_length(trim(name)) >= 2),
  external_provider TEXT NOT NULL DEFAULT 'adaption',
  external_dataset_id TEXT,
  description TEXT,
  status public.ai_dataset_status NOT NULL DEFAULT 'draft',
  created_by_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT ai_datasets_unique_external_id UNIQUE (external_provider, external_dataset_id)
);

CREATE INDEX idx_ai_datasets_org ON public.ai_datasets(organization_id);

-- Supporting Table E: ai_dataset_versions
CREATE TABLE public.ai_dataset_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dataset_id UUID NOT NULL REFERENCES public.ai_datasets(id) ON DELETE RESTRICT,
  version_tag TEXT NOT NULL CHECK (char_length(trim(version_tag)) >= 1),
  external_version_id TEXT,
  record_count INTEGER NOT NULL CHECK (record_count >= 0),
  pii_scrubbing_verified BOOLEAN NOT NULL DEFAULT FALSE,
  quality_score NUMERIC(5, 4) CHECK (quality_score >= 0 AND quality_score <= 1),
  quality_evaluation_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  status public.ai_dataset_version_status NOT NULL DEFAULT 'draft',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT ai_dataset_versions_unique_tag UNIQUE (dataset_id, version_tag),
  -- Cannot mark quality_verified without PII scrubbing verification
  CONSTRAINT ai_dataset_versions_verified_requires_pii_check
    CHECK (status <> 'quality_verified' OR pii_scrubbing_verified = TRUE)
);

CREATE INDEX idx_ai_dataset_versions_dataset ON public.ai_dataset_versions(dataset_id, created_at DESC);

-- Supporting Table F: ai_training_runs (AutoScientist / Adaption training jobs)
CREATE TABLE public.ai_training_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dataset_version_id UUID NOT NULL REFERENCES public.ai_dataset_versions(id) ON DELETE RESTRICT,
  external_run_id TEXT,
  trainer_engine TEXT NOT NULL DEFAULT 'autoscientist',
  status public.ai_training_run_status NOT NULL DEFAULT 'queued',
  training_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  error_summary TEXT,
  created_by_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT ai_training_runs_valid_times
    CHECK (completed_at IS NULL OR started_at IS NULL OR completed_at >= started_at),
  -- Never claim training completed without completion timestamp
  CONSTRAINT ai_training_runs_completed_requires_timestamp
    CHECK (status <> 'completed' OR completed_at IS NOT NULL)
);

CREATE INDEX idx_ai_training_runs_dataset_version ON public.ai_training_runs(dataset_version_id, created_at DESC);

-- Supporting Table G: ai_model_versions
CREATE TABLE public.ai_model_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  training_run_id UUID REFERENCES public.ai_training_runs(id) ON DELETE RESTRICT,
  model_identifier TEXT NOT NULL,
  model_version TEXT NOT NULL,
  status public.ai_model_version_status NOT NULL DEFAULT 'candidate',
  artifact_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT ai_model_versions_unique_id_ver UNIQUE (model_identifier, model_version)
);

-- Supporting Table H: ai_model_deployments
CREATE TABLE public.ai_model_deployments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  model_version_id UUID NOT NULL REFERENCES public.ai_model_versions(id) ON DELETE RESTRICT,
  environment public.ai_deployment_environment NOT NULL,
  endpoint_reference TEXT,
  status public.ai_deployment_status NOT NULL DEFAULT 'pending',
  verified_at TIMESTAMPTZ,
  deployed_at TIMESTAMPTZ,
  deployed_by_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Never claim a model deployment is active without verification and endpoint reference
  CONSTRAINT ai_deployments_active_requires_verification
    CHECK (status <> 'active' OR (verified_at IS NOT NULL AND endpoint_reference IS NOT NULL))
);

CREATE INDEX idx_ai_model_deployments_env_status ON public.ai_model_deployments(environment, status);

-- 21) model_evaluations (verified Adaption / AutoScientist evaluation runs; never fabricated)
CREATE TABLE public.model_evaluations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL, -- NULL = platform-wide model
  model_version_id UUID REFERENCES public.ai_model_versions(id) ON DELETE SET NULL,
  dataset_version_id UUID REFERENCES public.ai_dataset_versions(id) ON DELETE SET NULL,
  model_identifier TEXT NOT NULL,
  model_version TEXT NOT NULL,
  dataset_version TEXT NOT NULL,
  evaluation_dataset_size INTEGER NOT NULL CHECK (evaluation_dataset_size > 0),
  accuracy NUMERIC(5, 4) NOT NULL CHECK (accuracy >= 0 AND accuracy <= 1),
  precision_score NUMERIC(5, 4) NOT NULL CHECK (precision_score >= 0 AND precision_score <= 1),
  recall_score NUMERIC(5, 4) NOT NULL CHECK (recall_score >= 0 AND recall_score <= 1),
  f1_score NUMERIC(5, 4) NOT NULL CHECK (f1_score >= 0 AND f1_score <= 1),
  baseline_model_version TEXT,
  baseline_accuracy NUMERIC(5, 4) CHECK (baseline_accuracy >= 0 AND baseline_accuracy <= 1),
  baseline_f1_score NUMERIC(5, 4) CHECK (baseline_f1_score >= 0 AND baseline_f1_score <= 1),
  demonstrates_improvement BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  evaluated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Cannot claim improvement without a recorded baseline
  CONSTRAINT model_eval_improvement_requires_baseline
    CHECK (NOT demonstrates_improvement OR (baseline_model_version IS NOT NULL AND baseline_f1_score IS NOT NULL))
);

CREATE INDEX idx_model_evaluations_model ON public.model_evaluations(model_identifier, evaluated_at DESC);

-- 22) audit_logs (immutable operational & governance audit trail)
CREATE TABLE public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE RESTRICT,
  building_id UUID,
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  action TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_audit_building
    FOREIGN KEY (organization_id, building_id)
    REFERENCES public.buildings(organization_id, id) ON DELETE RESTRICT,
  CONSTRAINT audit_logs_building_requires_org
    CHECK (building_id IS NULL OR organization_id IS NOT NULL)
);

CREATE INDEX idx_audit_logs_scope_created ON public.audit_logs(organization_id, building_id, created_at DESC);
CREATE INDEX idx_audit_logs_entity ON public.audit_logs(entity_type, entity_id);

-- -----------------------------------------------------------------------------
-- 9. UPDATED_AT TRIGGERS (Mutable tables ONLY; immutable tables intentionally excluded)
-- -----------------------------------------------------------------------------
-- Immutable / append-only tables WITHOUT updated_at triggers:
--   complaint_attachments, subscription_payments, intelligence_contexts,
--   complaint_analyses, predictive_insights, resolution_feedback,
--   model_evaluations, audit_logs

CREATE TRIGGER trg_organizations_updated_at BEFORE UPDATE ON public.organizations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_buildings_updated_at BEFORE UPDATE ON public.buildings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_org_memberships_updated_at BEFORE UPDATE ON public.organization_memberships FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_building_memberships_updated_at BEFORE UPDATE ON public.building_memberships FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_units_updated_at BEFORE UPDATE ON public.units FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_residents_updated_at BEFORE UPDATE ON public.residents FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_complaints_updated_at BEFORE UPDATE ON public.complaints FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_work_orders_updated_at BEFORE UPDATE ON public.maintenance_work_orders FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_assignments_updated_at BEFORE UPDATE ON public.maintenance_assignments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_invoices_updated_at BEFORE UPDATE ON public.invoices FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_payments_updated_at BEFORE UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_visitors_updated_at BEFORE UPDATE ON public.visitors FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_subscription_plans_updated_at BEFORE UPDATE ON public.subscription_plans FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_subscriptions_updated_at BEFORE UPDATE ON public.subscriptions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_sub_invoices_updated_at BEFORE UPDATE ON public.subscription_invoices FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_adaptive_decisions_updated_at BEFORE UPDATE ON public.adaptive_decisions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_ai_datasets_updated_at BEFORE UPDATE ON public.ai_datasets FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_ai_dataset_versions_updated_at BEFORE UPDATE ON public.ai_dataset_versions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_ai_training_runs_updated_at BEFORE UPDATE ON public.ai_training_runs FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_ai_model_versions_updated_at BEFORE UPDATE ON public.ai_model_versions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_ai_model_deployments_updated_at BEFORE UPDATE ON public.ai_model_deployments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 10. DEFAULT-DENY RLS POSTURE (Policies & SECURITY DEFINER helpers in Phase D2)
-- -----------------------------------------------------------------------------
-- Enabling RLS with no policies ensures default-deny for anon/authenticated
-- roles until strict Phase D2 policies are reviewed and applied.

ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.buildings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.building_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.residents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.complaints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.complaint_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.maintenance_work_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.maintenance_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visitors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.intelligence_contexts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.complaint_analyses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.predictive_insights ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.adaptive_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resolution_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_datasets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_dataset_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_training_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_model_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_model_deployments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.model_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

COMMIT;
