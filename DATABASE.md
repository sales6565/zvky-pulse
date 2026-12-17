# Database

Status: **Implemented in Phase 1** — `prisma/schema.prisma` and migration
`prisma/migrations/20261216064901_init` (17 tables incl. `_prisma_migrations`, applied to MariaDB 10.11 locally;
CI also runs it on 10.6). Derived from handoff `reference/schema.sql` and doc 03; conversion rationale in
`docs/phase-0/PHASE0_REPORT.md` §7.

## Conventions

- MariaDB ≥ 10.6, InnoDB, `utf8mb4` / `utf8mb4_unicode_ci`. Timestamps `DATETIME(3)` UTC.
- Calendar dates `DATE`; converted to ISO `YYYY-MM-DD` strings at the repository boundary (the engine
  works on ISO strings).
- Domain IDs keep the prototype format (`VARCHAR(96)`): `r-<slug>`, `c-<slug>`, `p-<client>-<project>`,
  `a-<random>`; generated server-side.
- Fields keep the prototype names in the API/engine layer; columns are `snake_case`, mapped via Prisma `@map`.
- JSON columns only for small attribute lists that SQL never filters on.
- `CHECK` constraints are added in a hand-written section at the end of the migration SQL (Prisma cannot express them).
- Foreign keys from `allocations` and `projects` are `ON DELETE RESTRICT ON UPDATE RESTRICT`: rows with history can't be hard-deleted (owner principle 1), and MariaDB forbids CHECKs on columns of cascading FKs (T-16).
- **Never stored:** e-mail/phone/Skype/desk of resources, salaries, rates, cost.

## Tables

### Access
**users** — `id INT AI PK`, `email VARCHAR(254) UNIQUE`, `google_sub VARCHAR(64) UNIQUE NULL` (stable Google
subject, stored at first sign-in), `name`, `role ENUM('admin','manager','producer','lead','mis','viewer')`
(labels: Super Administrator, Management, …), `status ENUM('invited','active','disabled')`,
`resource_id → resources NULL` (optional link to a studio resource), `resource_scope ENUM('all','teams') NULL`
(null = role default), `last_login_at`, `deactivated_at/by`, `version`, `created_at/by`, `updated_at/by`.
Users are application accounts; studio resources (artists) are a separate table and need no login.

**sessions** — `sid CHAR(64) PK` (HMAC-SHA256 of the cookie value; the raw value is never stored),
`user_id → users` (cascade), `csrf_token`, `expires_at` (absolute), `created_at`, `last_seen_at` (idle
timeout), `ip`, `user_agent`. Indexes on user, expiry, last seen. Expired rows are deleted on access and by a
15-minute housekeeping job.

**auth_flows** — `state_hash CHAR(64) PK`, `nonce`, `code_verifier`, `return_to`, `created_at`, `expires_at`.
One row per sign-in in progress; deleted on callback (single use) or after 10 minutes.

**user_permissions** — `(user_id, permission) PK`, `effect ENUM('grant','deny')`, `granted_by`, `granted_at`.
CHECK constraint `user_permissions_name_chk` checks the id format (`area.action`); the server validates the id against the known permission list (zod) before writing.

**user_project_scopes** — `(user_id, project_id) PK`, `project_id → projects` (RESTRICT), `granted_by/at`.

**user_team_scopes** — `(user_id, team) PK`, `team VARCHAR(64)` (a resource department), `granted_by/at`.

**user_preferences** — `user_id PK → users`, `working_date DATE NULL` (Phase 4: restored at sign-in, P-30), `theme` (Phase 2: saved per user),
`sound BOOL`, `chart_style`, `prefs JSON` (other UI choices).

**report_access** — `user_id PK → users`, `is_owner BOOL`, `granted_by → users`, `granted_at` (executive
report access list, B-05).

**rate_limits** — `key VARCHAR(191) PK` (`auth:<ip>`, `api:<ip>`), `count INT`, `reset_at DATETIME(3)`.

**meta** row `admin_bootstrap` — `pending` until the first administrator is bootstrapped, then `done` (B-22).

### Master data
**clients** — `id PK`, `name`, `code NULL`, `color CHAR(7)` (CHECK hex), `notes TEXT`,
`archived_at NULL`, `archived_by NULL` (Phase 3: archive instead of delete; refused while the client has open
projects, P-14), `src ENUM('mis','manual')`, `version`, `created_at/by`, `updated_at/by`.

**resources** — `id PK`, `name VARCHAR(191)`, `aliases JSON`, `emp_id NULL UNIQUE` (Phase 3: unique when
assigned, CHECK not empty), `emp_id_temp BOOL` (true = system-generated temporary ID `TMP-000001…`, B-24), `dept`, `primary_skill`,
`secondary JSON`, `software JSON`, `proficiency JSON`, `level`, `source_level`, `designation`,
`joining DATE NULL`, `exit_date DATE NULL`, `status ENUM('Active','Upcoming','Inactive')`,
`inactive_by NULL` ('import'), `src`, `edited JSON` (field→true), `version` (row),
`alloc_version INT` (guards this person's booking list), timestamps/by. CHECK `exit_date >= joining`.
(The Phase 0 idea of a generated unique "active name" column was dropped: the engine already resolves
names and aliases, and a DB-level rule could reject legitimate MIS imports. A `parent_id` for client
sub-brands waits for B-02.)

**projects** — `id PK`, `match_key VARCHAR(191) UNIQUE NULL` (`compact(client)|compact(project)`), `name`,
`client_id → clients`, `producer VARCHAR NULL` (name, as MIS writes it), `producer_user_id → users NULL`,
`start_date`, `end_date`, `status ENUM('Active','Starting soon','On hold','Completed','Closed')`,
`priority ENUM('High','Normal','Low')`, `headcount INT NULL`, `color CHAR(7) NULL`, `notes`,
`src`, `in_producer_list BOOL NULL`, `in_lead_list BOOL NULL`, `producer_block INT NULL`,
`closed_by`, `closed_at`, `archived_at NULL`, `archived_by NULL` (Phase 3: close → archive → reopen; no
hard delete, X2), `edited JSON`, `version`, timestamps/by.

**project_owners** — `project_id → projects`, `role ENUM('co_producer','lead')`, `name`,
`discipline ENUM('','Static Art','Animation')`, `user_id → users NULL`, `position INT`;
PK `(project_id, role, name, discipline)`.

**resource_emp_ids** (Phase 3, B-24) — register of every employee ID ever assigned: `emp_id VARCHAR(32) PK`,
`resource_id → resources` (RESTRICT), `kind ENUM('official','temporary')`, `assigned_at`, `assigned_by`,
`retired_at NULL`. An ID belongs to one person for ever, so it can never be reused for someone else and
histories never merge. Replacing a temporary ID with the official one retires the temporary ID.

**teams** (Phase 3, P-04/P-17) — `id INT AI PK`, `name VARCHAR(64) UNIQUE`, `kind ENUM('department','custom')`,
`archived_at NULL`, `version`, timestamps/by. Every department is a team (kept in step when departments are
added or renamed); `custom` teams allow future cross-department teams without a redesign.

**team_members** (Phase 3) — `(team_id, resource_id) PK`, `team_id → teams` (cascade), `resource_id → resources`
(RESTRICT). A resource's department team membership follows its department. A lead's resource scope is the
union of the teams in `user_team_scopes`.

### Planning
**allocations** — `id PK`, `resource_id → resources`, `s DATE`, `e DATE`,
`t ENUM('client','internal','training','leave','idle')`, `client_id → clients NULL`,
`project_id → projects NULL`, `auto_mapped BOOL`, `label NULL`, `leave_type NULL`, `note NULL`,
`pct TINYINT DEFAULT 100`, `src ENUM('mis','manual')`, `seq INT` (position in the person's list — the
engine is order-sensitive, T-15), `override_by → users.id NULL`, `override_at NULL`, `override_reason NULL`
(X7: every authorised conflict override records who, when and why), timestamps/by.
Checks: `e >= s`, `pct BETWEEN 1 AND 100`, `t <> 'client' OR client_id IS NOT NULL`,
`override_at IS NULL OR (override_by AND override_reason are set)`.
Indexes: `(resource_id, seq)`, `(resource_id, s, e)`, `(project_id)`, `(client_id)`.
Leave is stored here as `t='leave'` (as in the prototype) — no separate leave table.

**holidays** — `d DATE PK`, `label`, `detected BOOL`, `version`, timestamps/by.

**settings** — `key VARCHAR(64) PK`, `value JSON`, `version`, `updated_at/by`. Keys: levels, software,
departments, disciplines, workDays, longIdleDays, endingSoonDays, statuses, priorities, leaveTypes,
misOrder, removedHolidays; Phase 3: `studioTimeZone` (`"Asia/Kolkata"`, decides what "today" and "past" mean),
`bookingHistoryPolicy` (`{"lockPast": true}` — past dates editable only with `bookings.edit_past`, B-27),
`proficiencyLevels` (Beginner … Expert, P-16). Phase 4: `stateHistoryDays` (default 730, minimum 90 — how far back
GET /api/state sends finished bookings, P-26); `removedHolidays` now also records holidays deleted or moved in Pulse
(P-22). No schema migration in Phase 4. (`managers`, `reportOwner`, `reportAccess` are replaced by roles and
`report_access`.)

### Import, snapshots, audit
**imports** — metadata only (B-09): `id INT AI PK`, `as_of DATE`, `planner_name`, `planner_bytes`,
`planner_sha256`, `running_name`, `running_bytes`, `running_sha256`, `status` (ImportStatus enum),
`counts JSON` (processed record counts), `validation_errors JSON`, `preview JSON` (sanitised),
`decisions JSON` (conflict-resolution history), `error`, `created_at/by`, `applied_at/by`.
Phase 5 (`20261217090000_phase5_mis_import`): `kind ENUM('mis','leave')`, `payload JSON` (sanitised parsed model
kept between preview and apply, cleared on apply, discard or expiry), `fingerprint CHAR(64)` (versions the merge
read; apply refuses if changed), `expires_at DATETIME(3)` (`misPreviewHours`, default 24), `reason VARCHAR(500)`
(past-change reason); index `(status, expires_at)`. Status flow: `previewed → applied | discarded | failed`.
**Raw workbooks are never stored**; no contact columns are ever read. Settings added in Phase 5: `misFormat`
(learned MIS colour rules, P-31), `misPreviewHours`.

Phase 6 (`20261217120000_phase6_mapping_provenance`): `allocations.mapping_source` ENUM
(`manual`, `carried`, `review`, `none`) records how a client booking got its project (P-45); existing auto-mapped rows
were set to `review`, rows with a project and no flag to `manual`. Settings edited from the Settings screen (P-49):
`studioTimeZone`, `bookingHistoryPolicy`, `stateHistoryDays`, `misPreviewHours` (each row keeps `version`,
`updated_at`, `updated_by`). Executive report access uses the Phase 2 `report_access` table.

**snapshots** — `id DATE PK` (as-of), `import_id → imports`, `data JSON` (start, days, codes, grid,
lightweight masters; ~30–60 KB), `created_at`.

**activity_log** — `id BIGINT AI PK`, `at DATETIME(3)`, `user_id → users NULL`, `by_name`
(display name at the time), `action VARCHAR(64)`, `target VARCHAR(255)`, `entity_type`, `entity_id`,
`old_value TEXT`, `new_value TEXT` (sanitised JSON: secrets, tokens, cookies, nonces and verifiers are
stripped; capped at 4000 chars), `reason` (e.g. override reason), `outcome ENUM('success','failure','denied')`
(Phase 2), `request_id`. Indexes `(at)`, `(entity_type, entity_id)`, `(user_id)`, `(action)`.
Append-only: the app DB user gets no UPDATE/DELETE on this table where hosting allows separate grants.

**meta** — `key PK`, `value` — holds `temp_emp_seq` (Phase 3; only increases, so temporary IDs are never
reused), `data_version` (incremented in every write transaction, drives
live refresh).

## Migration of prototype data
`prototype/src/seed.js` documents map 1:1 (doc 03 → tables above). A one-off script (local only,
never committed with data) can load it; the handoff recommends instead importing the latest MIS pair
at go-live (B-16). Either way, verify with the reference figures afterwards.

## Seed (synthetic only)
`npm run db:seed` builds a fictional studio from the synthetic MIS generator through the real import
pipeline and stores it. Refuses unless `NODE_ENV` is development/test **and** the database name ends in
`_dev`, `_test` or `_local`; refuses a non-empty database unless `--reset`.

## Known quirk
`prisma migrate diff` may report a spurious `MODIFY prefs JSON NULL` on `user_preferences` (MariaDB JSON
introspection). Harmless; never edit the applied migration to silence it.

## Migrations
| Migration | Phase | Content |
|---|---|---|
| `20261216064901_init` | 1 | All Phase 1 tables, enums, indexes, CHECK constraints, FK RESTRICT |
| `20261216071504_auth_and_permissions` | 2 | `users.resource_scope/deactivated_at/deactivated_by`; `sessions` reworked (`sid CHAR(64)` HMAC, `csrf_token`, no `data` column, `last_seen_at` index — the table has never held rows in any environment); new `auth_flows`, `user_permissions` (+ CHECK on permission ids), `user_project_scopes`, `user_team_scopes`; `activity_log.outcome` + action index; inserts `meta.admin_bootstrap = 'pending'`. Forward-only; applied cleanly to MariaDB 10.6 (CI) and 10.11 (local) |
| `20261216120000_phase3_master_data` | 3 | `resources.emp_id_temp`, unique `emp_id` (empty strings → NULL first, CHECK not empty); `clients.archived_by`; `projects.archived_at/by`; new `resource_emp_ids` (existing IDs registered as official), `teams` (one per department, from resources and the departments setting), `team_members` (every resource in its department team); settings `studioTimeZone`, `bookingHistoryPolicy`, `proficiencyLevels` and `meta.temp_emp_seq` added with `INSERT IGNORE` (existing values kept). Forward-only; applied to MariaDB 10.11 locally (dev and test databases); CI runs it on 10.6 and 10.11 |
| `20261217090000_phase5_mis_import` | 5 | MIS import tables (previews, history, snapshots); see the Phase 5 notes above |
| `20261217120000_phase6_mapping_provenance` | 6 | `allocations.mapping_source` (P-45); see the Phase 6 notes above |
| `20261218090000_phase7_integrity_checks` | 7 | CHECK constraints only: `allocations` end ≥ start and `pct` 1–100; `version` ≥ 0 on resources (also `alloc_version`), projects, clients, holidays, settings and users. No data change. Verified on fresh MariaDB 10.6/10.11 (CI) and by upgrading populated databases from the Phase 3, 4 and 5 commits (`scripts/migration-upgrade-check.ts`, row counts and checksums preserved) |

## Workflow
- Local: `prisma migrate dev` → commit migration + schema.
- CI: fresh MariaDB service → `prisma migrate deploy` → tests.
- Staging/production: backup → `prisma migrate deploy` → start. Expand/contract for destructive changes.
