# SmartBuild AI — Database Relationships & Hierarchy (Phase D1)

## 1. Core Multi-Tenant Hierarchy

```mermaid
erDiagram
    organizations ||--o{ buildings : "owns"
    organizations ||--o{ organization_memberships : "has"
    profiles ||--o{ organization_memberships : "holds org roles"
    buildings ||--o{ building_memberships : "has"
    profiles ||--o{ building_memberships : "holds building roles"
    buildings ||--o{ units : "contains"
    units ||--o{ residents : "houses"
    profiles ||--o{ residents : "occupies"
    buildings ||--o{ visitors : "logs"
```

## 2. Complaints, Maintenance & Adaptive Intelligence

```mermaid
erDiagram
    buildings ||--o{ complaints : "scopes"
    complaints ||--o{ complaint_attachments : "has files"
    complaints ||--o{ maintenance_work_orders : "spawns"
    maintenance_work_orders ||--o{ maintenance_assignments : "assigned via"
    buildings ||--o{ intelligence_contexts : "captures"
    intelligence_contexts ||--o{ complaint_analyses : "contextualizes"
    complaints ||--o{ complaint_analyses : "analyzed by"
    intelligence_contexts ||--o{ predictive_insights : "produces"
    intelligence_contexts ||--o{ adaptive_decisions : "recommends"
    complaints ||--o{ adaptive_decisions : "triggers"
    predictive_insights ||--o{ adaptive_decisions : "triggers"
    complaints ||--o{ resolution_feedback : "verified by"
    adaptive_decisions ||--o{ resolution_feedback : "evaluated by"
```

## 3. Strictly Separated Financial Streams

```mermaid
erDiagram
    %% Stream A: Resident-to-Building Payments
    residents ||--o{ invoices : "billed for rent/fees/utilities"
    invoices ||--o{ payments : "settled by"

    %% Stream B: Organization-to-SmartBuild SaaS Subscriptions
    subscription_plans ||--o{ subscriptions : "defines quotas"
    organizations ||--o{ subscriptions : "subscribes"
    subscriptions ||--o{ subscription_invoices : "billed by SmartBuild"
    subscription_invoices ||--o{ subscription_payments : "paid to SmartBuild"
```

## 4. Adaption Dataset & AutoScientist ML Lifecycle

```mermaid
erDiagram
    ai_datasets ||--o{ ai_dataset_versions : "versioned as"
    ai_dataset_versions ||--o{ ai_training_runs : "trains via AutoScientist"
    ai_training_runs ||--o{ ai_model_versions : "produces"
    ai_model_versions ||--o{ ai_model_deployments : "deployed as"
    ai_model_versions ||--o{ model_evaluations : "evaluated in"
    ai_dataset_versions ||--o{ model_evaluations : "benchmarked on"
```

## 5. Composite Foreign Key Isolation Pattern

Every building-scoped child table enforces cross-tenant safety at the PostgreSQL constraint layer:

```text
organizations (id)
  └── buildings (organization_id, id)  [UNIQUE]
        ├── units (organization_id, building_id, id)  [UNIQUE]
        │     └── residents (organization_id, building_id, id)  [UNIQUE]
        │           └── invoices (organization_id, building_id, id)  [UNIQUE]
        │                 └── payments (FK -> organization_id, building_id, invoice_id)
        ├── complaints (organization_id, building_id, id)  [UNIQUE]
        │     ├── complaint_attachments (FK -> organization_id, building_id, complaint_id)
        │     ├── complaint_analyses (FK -> organization_id, building_id, complaint_id)
        │     ├── maintenance_work_orders (FK -> organization_id, building_id, complaint_id)
        │     └── resolution_feedback (FK -> organization_id, building_id, complaint_id)
        └── intelligence_contexts (organization_id, building_id, id)  [UNIQUE]
              ├── predictive_insights (FK -> organization_id, building_id, context_id)
              └── adaptive_decisions (FK -> organization_id, building_id, context_id)
```
