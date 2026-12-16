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
CHECK constraint limits `permission` to the known permission ids.

**user_project_scopes** — `(user_id, project_id) PK`, `project_id → projects` (RESTRICT), `granted_by/at`.

**user_team_scopes** — `(user_id, team) PK`, `team VARCHAR(64)` (a resource department), `granted_by/at`.

**user_preferences** — `user_id PK → users`, `working_date DATE NULL`, `theme` (Phase 2: saved per user),
`sound BOOL`, `chart_style`, `prefs JSON` (other UI choices).

**report_access** — `user_id PK → users`, `is_owner BOOL`, `granted_by → users`, `granted_at` (executive
report access list, B-05).

**rate_limits** — `key VARCHAR(191) PK` (`auth:<ip>`, `api:<ip>`), `count INT`, `reset_at DATETIME(3)`.

**meta** row `admin_bootstrap` — `pending` until the first administrator is bootstrapped, then `done` (B-22).

### Master data
**clients** — `id PK`, `name`, `code NULL`, `color CHAR(7)` (CHECK hex), `notes TEXT`,
`archived_at NULL` (archive instead of delete), `src ENUM('mis','manual')`, `version`, `created_at/by`, `updated_at/by`.

**resources** — `id PK`, `name VARCHAR(191)`, `aliases JSON`, `emp_id NULL`, `dept`, `primary_skill`,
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
`closed_by`, `closed_at`, `edited JSON`, `version`, timestamps/by.

**project_owners** — `project_id → projects`, `role ENUM('co_producer','lead')`, `name`,
`discipline ENUM('','Static Art','Animation')`, `user_id → users NULL`, `position INT`;
PK `(project_id, role, name, discipline)`.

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
misOrder, removedHolidays. (`managers`, `reportOwner`, `reportAccess` are replaced by roles and
`report_access`.)

### Import, snapshots, audit
**imports** — metadata only (B-09): `id INT AI PK`, `as_of DATE`, `planner_name`, `planner_bytes`,
`planner_sha256`, `running_name`, `running_bytes`, `running_sha256`, `status` (ImportStatus enum),
`counts JSON` (processed record counts), `validation_errors JSON`, `preview JSON` (sanitised),
`decisions JSON` (conflict-resolution history), `error`, `created_at/by`, `applied_at/by`.
**Raw workbooks are never stored**; no contact columns are ever read.

**snapshots** — `id DATE PK` (as-of), `import_id → imports`, `data JSON` (start, days, codes, grid,
lightweight masters; ~30–60 KB), `created_at`.

**activity_log** — `id BIGINT AI PK`, `at DATETIME(3)`, `user_id → users NULL`, `by_name`
(display name at the time), `action VARCHAR(64)`, `target VARCHAR(255)`, `entity_type`, `entity_id`,
`old_value TEXT`, `new_value TEXT` (sanitised JSON: secrets, tokens, cookies, nonces and verifiers are
stripped; capped at 4000 chars), `reason` (e.g. override reason), `outcome ENUM('success','failure','denied')`
(Phase 2), `request_id`. Indexes `(at)`, `(entity_type, entity_id)`, `(user_id)`, `(action)`.
Append-only: the app DB user gets no UPDATE/DELETE on this table where hosting allows separate grants.

**meta** — `key PK`, `value` — holds `data_version` (incremented in every write transaction, drives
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

## Workflow
- Local: `prisma migrate dev` → commit migration + schema.
- CI: fresh MariaDB service → `prisma migrate deploy` → tests.
- Staging/production: backup → `prisma migrate deploy` → start. Expand/contract for destructive changes.
