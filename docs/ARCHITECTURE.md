# SmartBuild AI — System Architecture

> **Tagline:** Intelligent Buildings. Connected Living.  
> **Architecture Principle:** Strict multi-tenant isolation, independent domain modules, zero fabricated data, and role-scoped authorization.

---

## 1. High-Level System Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         FRONTEND (React + Vite + TS)                    │
│  ┌──────────────────────┐  ┌─────────────────────────────────────────┐  │
│  │  Public Experience   │  │       Authenticated Workspace           │  │
│  │  • 3D Scroll Landing │  │  • Role-Isolated Dashboards (7 Roles)   │  │
│  │  • Features / Pricing│  │  • Independent Domain Modules           │  │
│  │  • Auth & Onboarding │  │  • Honest Empty & Disconnected States   │  │
│  └──────────────────────┘  └─────────────────────────────────────────┘  │
│                                    │                                    │
│            Typed Domain Services & State Boundaries (No Cross-Leak)     │
└─────────────────────────┬──────────────────────────────┬────────────────┘
                          │                              │
            Supabase JS Client (HTTPS/WSS)     Server-Side AI Proxy
                          │                    (Supabase Edge Functions)
                          ▼                              ▼
┌─────────────────────────────────────────┐  ┌────────────────────────────┐
│            SUPABASE BACKEND             │  │   MODULAR AI LAYER         │
│  • PostgreSQL + Row Level Security (RLS)│  │  • OpenAI-Compatible API   │
│  • Supabase Auth (JWT + Role Claims)    │  │  • Multilingual Voice/STT  │
│  • Supabase Storage (Signed Buckets)    │  │  • Complaint Classifier    │
│  • Supabase Realtime (Scoped Channels)  │  │  • Priority & Dup Detector │
└─────────────────────────────────────────┘  └────────────────────────────┘
```

---

## 2. Core Architectural Guarantees

### 2.1 Multi-Tenant & Multi-Building Isolation
- Every tenant-owned record carries `organization_id` and, where building-scoped, `building_id`.
- PostgreSQL **Row Level Security (RLS)** enforces tenant isolation at the database layer so no query can ever read or mutate another organization's records.
- **Independent Building Selection:** Switching the active building in the UI only updates the building-scoped view context; it never mutates another building's settings or configuration.
- **No Auto-Selected Defaults:** Organization onboarding never pre-selects a building type (`apartment`, `hostel`, `pg`, `gated_community`, `student_residence`), currency, role, or payment category.

### 2.2 Strictly Separated Role-Based Access Control (7 Roles)
Users may hold multiple authorized roles via `organization_memberships` and `user_role_assignments`, but each role has its own dashboard, navigation tree, and permission scope:

| # | Role | Scope | Key Boundaries |
|---|------|-------|----------------|
| 1 | `platform_super_admin` | Platform-wide | Manages SaaS plans, organizations, platform health. Completely separate from building admins. |
| 2 | `organization_owner` | Organization | Purchases SaaS subscriptions, adds buildings & admins, views org-wide analytics. Cannot access other orgs. |
| 3 | `building_manager` | Building | Daily operations, residents, complaint assignment, staff, announcements, building analytics. |
| 4 | `finance_manager` | Building / Org Finance | Resident bills, invoices, collections, expenses, reconciliation. Never manages SmartBuild SaaS subscriptions. |
| 5 | `security_guard` | Building Security | Visitor registration, QR passes, entry/exit logs, parcels, emergency alerts. No access to finance. |
| 6 | `maintenance_staff` | Building Maintenance | Assigned work orders, accept/reject, status updates, completion photos. No access to subscriptions or finance. |
| 7 | `resident` | Personal Unit | AI assistant, personal complaints, personal bills/payments, facility booking, visitors, SOS. No access to other residents' records. |

### 2.3 Two Completely Separate Financial Systems
1. **Organization-to-SmartBuild SaaS Billing (`src/features/billing-subscription/`)**:
   - Plans configurable by Platform Super Admin (no hardcoded fake prices).
   - Tracks organization subscriptions, renewal dates, resident/building/AI quotas, and SaaS invoices.
2. **Resident-to-Building Billing (`src/features/billing-resident/`)**:
   - Tracks rent, hostel fees, maintenance, electricity, water, parking, facility charges, and building expenses.
   - Payments are never marked `paid` without verified payment-provider webhook confirmation or explicit Finance Manager confirmation.

### 2.4 Modular AI Integration Layer (`src/services/ai/`)
- Zero API keys in frontend bundles. All LLM/voice inference calls go through a server-side endpoint (`VITE_AI_PROXY_URL` / Supabase Edge Function).
- Supports **English, Kannada, Hindi, Tamil, and Telugu** via Web Speech API / server-side STT+TTS adapters.
- **Confirmation-First Workflow:** The AI assistant extracts category, priority, and unit details, asks for missing fields, and requires explicit resident confirmation before creating a complaint record.
- Never fabricates building FAQs, payment balances, or complaint statuses.

### 2.5 Zero Fake Data & Honest System States
- Every data view renders a clear empty state (`"No complaints yet."`, `"No payment records available."`, etc.) when no database records exist.
- When Supabase credentials or IoT endpoints are not configured, the UI transparently reports a `Not Connected` / `Not Configured` state rather than simulating live telemetry or fake records.

---

## 3. Frontend Directory Structure

```text
src/
├── config/          # Environment validation & role-aware navigation definitions
├── lib/             # Supabase client factory & utility helpers
├── types/           # Core TypeScript domain types (roles, orgs, buildings, AI, adaptive intelligence)
├── components/
│   ├── ui/          # Design system primitives (Button, Card, Badge, EmptyState, StatusIndicator)
│   └── layout/      # PublicNavbar, PublicFooter, and (Phase 2) RoleAppShell
├── features/
│   ├── landing/     # Phase 1: Cinematic 3D Three.js + GSAP ScrollTrigger landing page
│   ├── auth/        # Authentication flows
│   ├── onboarding/  # Multi-step organization & building onboarding
│   ├── complaints/  # Independent complaint lifecycle module
│   ├── ai-assistant/# Multilingual voice & text AI assistant
│   ├── billing-resident/     # Resident-to-building finance module
│   ├── billing-subscription/ # Org-to-SmartBuild SaaS subscription module
│   ├── security/    # Visitor passes, gate logs, parcels, SOS
│   ├── maintenance/ # Work orders, assets, schedules, IoT status
│   ├── community/   # Building-type-aware notices, polls, facilities
│   ├── notifications/ # Event-driven, role-scoped notification center
│   └── analytics/   # Database-derived analytics per role
└── services/
    ├── ai/          # Modular AI adapter interface
    └── adaption/    # Adaption / AutoScientist client, types & PII-safe JSONL dataset exporter
```

---

## 4. Adaption & AutoScientist Integration Architecture

SmartBuild AI uses the **Adaption** platform for dataset generation, dataset quality improvement, dataset expansion, **AutoScientist** model training, controlled evaluation, and model deployment.

### 4.1 Integration Topology

```text
Frontend (React + TS)
  │  src/services/adaption/adaptionClient.ts
  │  (Uses ONLY VITE_ADAPTION_PROXY_URL + VITE_ADAPTION_MODEL_ID — zero API keys)
  ▼
Secure Backend Proxy (Supabase Edge Function / Server Route)
  │  Injects server-side ADAPTION_API_KEY & routes to ADAPTION_DEPLOYED_ENDPOINT
  │  Validates JWT, organization_id, building_id, and user role
  ▼
Adaption Platform Deployed Model (Trained via AutoScientist)
  │  Returns structured prediction payload
  ▼
Frontend tags response with `inferenceSource: 'adaption_model'`
(Strictly separated from any `'local_rule_engine'` deterministic checks)
```

### 4.2 Dataset & Controlled Learning Workflow

1. **Real Operational Capture:** Residents submit text/voice complaints; staff and managers verify resolution outcomes (`ResolutionFeedback`).
2. **PII-Safe JSONL Export (`src/services/adaption/datasetExporter.ts`):**
   - Exports only verified records (`verifiedOnly: true` by default).
   - Excludes all resident personal fields (names, emails, phones, user IDs, unit IDs) from the schema and redacts accidental PII (emails, phone numbers, flat/room numbers) in free text.
   - Outputs schema-versioned JSONL containing: sanitized complaint text, building type, language, verified category, verified urgency, explanation, recommended action, and verified resolution feedback.
3. **Adaption Curation & Expansion:** Exported JSONL is uploaded to Adaption for dataset quality improvement and controlled expansion where underrepresented categories or languages exist.
4. **AutoScientist Training & Evaluation (`ModelEvaluationRun`):**
   - Candidate models are evaluated on held-out datasets for **Accuracy, Precision, Recall, and F1 Score** with explicit `BaselineComparison`.
   - SmartBuild AI never claims the model has improved unless a recorded `ModelEvaluationRun` demonstrates a verified positive delta over baseline (`hasVerifiedModelImprovement`).

### 4.3 Model Deployment Architecture & Inference Separation

- **Zero Invented Endpoints:** `AdaptionClient` never hardcodes an endpoint URL or model identifier. When `VITE_ADAPTION_PROXY_URL` or `VITE_ADAPTION_MODEL_ID` is absent, `getStatus()` reports `Not Configured`.
- **Honest Failure Handling:** Network failures, timeouts, non-2xx HTTP responses, and malformed JSON raise typed `AdaptionClientError` instances (`NOT_CONFIGURED`, `NETWORK_ERROR`, `TIMEOUT`, `HTTP_ERROR`, `INVALID_RESPONSE`) rather than fabricating predictions.
- **Explicit Source Tagging:** Every analysis, predictive insight, and decision carries `inferenceSource: 'adaption_model' | 'local_rule_engine'` so users and evaluators always know whether a result came from the deployed Adaption model or local deterministic rules.

### 4.4 Security Considerations

- **No Secrets in Frontend Bundles:** `ADAPTION_API_KEY` must ONLY be stored in server-side secrets (e.g., Supabase Edge Function secrets) and never prefixed with `VITE_`.
- **Zero PII in Training Datasets:** Exported JSONL strips personal identifiers and redacts inline emails, phone numbers, and unit numbers before leaving the application.
- **Human-in-the-Loop Governance:** Consequential recommendations (`AdaptiveDecision`) require explicit human approval (`pending_approval` -> `approved` / `rejected` / `deferred`) and record reviewer role + verified outcome.
- **Tenant & Role Boundaries:** All inference requests include `AdaptiveContext` (`organizationId`, `buildingId`, `buildingType`, `userRole`) so the backend proxy can enforce RLS and role permissions.

### 4.5 Environment Variable Instructions

Copy `.env.example` to `.env.local` and configure only the public frontend variables:

```env
# Frontend (.env.local) — safe to expose to browser
VITE_ADAPTION_PROXY_URL=https://<your-backend-proxy-or-edge-function>
VITE_ADAPTION_MODEL_ID=<your-deployed-adaption-model-id>
```

Configure secret credentials strictly in your backend / Supabase Edge Function secrets:

```env
# Server-side secrets ONLY (never prefix with VITE_)
ADAPTION_API_KEY=<your-adaption-api-key>
ADAPTION_DEPLOYED_ENDPOINT=<your-adaption-model-endpoint>
ADAPTION_MODEL_ID=<your-deployed-adaption-model-id>
```
