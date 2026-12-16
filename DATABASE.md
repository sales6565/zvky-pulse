# Database

Status: **Provisional (Phase 0).** Tables below come from the domain described in the
brief (resources, projects, clients, allocations, bookings, capacity, MIS, reporting,
admin, audit). They will be reconciled with the prototype's actual data model during
the handoff audit before any migration is written.

## Conventions

- MariaDB ≥ 10.6, InnoDB, `utf8mb4` / `utf8mb4_unicode_ci`.
- Table names `snake_case` plural; Prisma models `PascalCase` with `@@map`.
- PK `id CHAR(36)` UUID (Prisma `@default(uuid())`).
- `created_at`, `updated_at` `DATETIME(3)` UTC; `created_by`, `updated_by` FK users.
- `version INT NOT NULL DEFAULT 0` on editable tables (optimistic locking).
- Soft delete (`archived_at`) for master data that history refers to (resources,
  projects, clients); hard delete only for drafts.
- Hours/FTE `DECIMAL(7,2)`; money `DECIMAL(14,2)` + currency code; percentages
  `DECIMAL(5,2)`.
- Every FK indexed; unique constraints on natural keys (employee code, project code).

## Draft entities

| Area | Table | Purpose (provisional) |
|---|---|---|
| Access | `users` | Google identity (sub, email), name, status, last login |
| | `roles`, `user_roles` | RBAC; permissions defined in code per role |
| | `sessions` | Server-side session store |
| Master | `studios` / `departments` | Organisational units with capacity |
| | `designations`, `skills`, `resource_skills` | Classification |
| | `resources` | Employees/contractors: code, name, studio, designation, type, join/exit date, standard hours, cost rate (restricted) |
| | `clients` | Client master |
| | `projects` | Code, client, studio, PM, status, dates, budget hours/value |
| | `project_phases` (if prototype has them) | |
| Planning | `allocations` | Resource × project × date range × hours/day or % |
| | `bookings` | Tentative vs confirmed demand (confirm distinction in audit) |
| Calendar | `holidays`, `leaves`, `work_calendars` | Capacity inputs (Q-07) |
| MIS | `mis_imports` | Upload metadata, status, row counts, uploaded_by |
| | `mis_import_rows` | Staged raw rows + validation errors |
| | `mis_records` | Committed actuals (timesheet/financial — per audit) |
| | `mis_reconciliations` | PULSE plan vs MIS actual differences |
| Reporting | `report_snapshots` (optional) | Frozen month-end figures for executive reports |
| Admin | `settings` | Key/value app configuration |
| | `audit_log` | Immutable change history |

Capacity, load and utilisation are **computed** (by `packages/core`) from resources,
calendars and allocations, not stored — unless the audit shows the prototype
requires snapshots.

## Migration workflow

- Local: `prisma migrate dev` creates a migration; commit it with the schema.
- CI: `prisma migrate deploy` against a throwaway MariaDB service container, then tests.
- Staging/production: `prisma migrate deploy` during release, after a backup.
- Destructive changes use expand → migrate data → contract across two releases.
