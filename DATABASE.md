# Database

Status: **Design v1 (Phase 0, from the handoff audit).** Implemented as Prisma schema + migrations in
Phase 1. Derived from handoff `reference/schema.sql` and doc 03; conversion rationale in
`docs/phase-0/PHASE0_REPORT.md` §7.

## Conventions

- MariaDB ≥ 10.6, InnoDB, `utf8mb4` / `utf8mb4_unicode_ci`. Timestamps `DATETIME(3)` UTC.
- Calendar dates `DATE`; converted to ISO `YYYY-MM-DD` strings at the repository boundary (the engine
  works on ISO strings).
- Domain IDs keep the prototype format (`VARCHAR(96)`): `r-<slug>`, `c-<slug>`, `p-<client>-<project>`,
  `a-<random>`; generated server-side.
- Fields keep the prototype names in the API/engine layer; columns are `snake_case`, mapped via Prisma `@map`.
- JSON columns only for small attribute lists that SQL never filters on.
- `CHECK` constraints and generated columns are added in hand-written migration SQL.
- **Never stored:** e-mail/phone/Skype/desk of resources, salaries, rates, cost.

## Tables

### Access
**users** — `id INT AI PK`, `email VARCHAR(254) UNIQUE`, `google_sub VARCHAR(64) UNIQUE NULL`,
`name`, `role ENUM('admin','manager','producer','lead','mis','viewer')`,
`status ENUM('invited','active','disabled')`, `resource_id → resources NULL` (leads who are on the planner),
`last_login_at`, `version`, `created_at/by`, `updated_at/by`.

**sessions** — `sid VARCHAR(128) PK`, `user_id → users`, `data JSON`, `expires_at DATETIME(3)` (indexed),
`created_at`, `last_seen_at`, `ip`, `user_agent`.

**user_preferences** — `user_id PK → users`, `working_date DATE NULL`, `theme`, `sound BOOL`,
`chart_style`, `prefs JSON` (other UI choices).

**report_access** — `user_id PK → users`, `is_owner BOOL`, `granted_by → users`, `granted_at`.

**rate_limits** — `key VARCHAR(191) PK`, `count INT`, `reset_at DATETIME(3)`.

### Master data
**clients** — `id PK`, `name`, `code NULL`, `color CHAR(7)`, `parent_id → clients NULL` (B-02),
`notes TEXT`, `src ENUM('mis','manual')`, `version`, `created_at/by`, `updated_at/by`.

**resources** — `id PK`, `name VARCHAR(191)`, `aliases JSON`, `emp_id NULL`, `dept`, `primary_skill`,
`secondary JSON`, `software JSON`, `proficiency JSON`, `level`, `source_level`, `designation`,
`joining DATE NULL`, `exit_date DATE NULL`, `status ENUM('Active','Upcoming','Inactive')`,
`inactive_by NULL` ('import'), `src`, `edited JSON` (field→true), `version` (row),
`alloc_version INT` (guards this person's booking list), timestamps/by.
Generated: `active_name_key VARCHAR(191) AS (IF(status<>'Inactive', LOWER(name), NULL)) PERSISTENT`,
`UNIQUE(active_name_key)`.

**projects** — `id PK`, `match_key VARCHAR(191) UNIQUE NULL` (`compact(client)|compact(project)`), `name`,
`client_id → clients`, `producer VARCHAR NULL` (name, as MIS writes it), `producer_user_id → users NULL`,
`start_date`, `end_date`, `status ENUM('Active','Starting soon','On hold','Completed','Closed')`,
`priority ENUM('High','Normal','Low')`, `headcount INT NULL`, `color CHAR(7) NULL`, `notes`,
`src`, `in_producer_list BOOL NULL`, `in_lead_list BOOL NULL`, `producer_block INT NULL`,
`closed_by`, `closed_at`, `edited JSON`, `version`, timestamps/by.

**project_owners** — `project_id → projects`, `role ENUM('co_producer','lead')`, `name`,
`discipline ENUM('','Static Art','Animation')`, `user_id → users NULL`, `position INT`;
PK `(project_id, role, name, discipline)`.

### Planning
**allocations** — `id PK`, `resource_id → resources`, `s DATE`, `e DATE`,
`t ENUM('client','internal','training','leave','idle')`, `client_id → clients NULL`,
`project_id → projects NULL`, `auto_mapped BOOL`, `label NULL`, `leave_type NULL`, `note NULL`,
`pct TINYINT DEFAULT 100`, `src ENUM('mis','manual')`, timestamps/by.
Checks: `e >= s`, `pct BETWEEN 1 AND 100`, `t <> 'client' OR client_id IS NOT NULL`.
Indexes: `(resource_id, s, e)`, `(project_id)`, `(client_id)`.
Leave is stored here as `t='leave'` (as in the prototype) — no separate leave table.

**holidays** — `d DATE PK`, `label`, `detected BOOL`, `version`, timestamps/by.

**settings** — `key VARCHAR(64) PK`, `value JSON`, `version`, `updated_at/by`. Keys: levels, software,
departments, disciplines, workDays, longIdleDays, endingSoonDays, statuses, priorities, leaveTypes,
misOrder, removedHolidays. (`managers`, `reportOwner`, `reportAccess` are replaced by roles and
`report_access`.)

### Import, snapshots, audit
**imports** — `id INT AI PK`, `as_of DATE`, `planner_name`, `planner_sha256`, `planner_bytes`,
`running_name`, `running_sha256`, `running_bytes`, `status ENUM('previewed','applied','discarded','failed')`,
`preview JSON`, `decisions JSON`, `created_at/by`, `applied_at/by`. Raw files: **not stored** pending B-09.

**snapshots** — `id DATE PK` (as-of), `import_id → imports`, `data JSON` (start, days, codes, grid,
lightweight masters; ~30–60 KB), `created_at`.

**activity_log** — `id BIGINT AI PK`, `at DATETIME(3)`, `user_id → users NULL`, `by_name`
(display name at the time), `action VARCHAR(64)`, `target VARCHAR(255)`, `entity_type`, `entity_id`,
`old_value TEXT`, `new_value TEXT`, `request_id`. Indexes `(at)`, `(entity_type, entity_id)`.
Append-only: the app DB user gets no UPDATE/DELETE on this table where hosting allows separate grants.

**meta** — `key PK`, `value` — holds `data_version` (incremented in every write transaction, drives
live refresh).

## Migration of prototype data
`prototype/src/seed.js` documents map 1:1 (doc 03 → tables above). A one-off script (local only,
never committed with data) can load it; the handoff recommends instead importing the latest MIS pair
at go-live (B-16). Either way, verify with the reference figures afterwards.

## Workflow
- Local: `prisma migrate dev` → commit migration + schema.
- CI: fresh MariaDB service → `prisma migrate deploy` → tests.
- Staging/production: backup → `prisma migrate deploy` → start. Expand/contract for destructive changes.
