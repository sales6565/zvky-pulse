# API

Status: **Inventory v2.** Implemented: health (Phase 1); sign-in, session, profile and user administration (Phase 2 — see *Implemented in Phase 2* below). Everything else arrives in later phases. Based on handoff doc 09
and the prototype's actions.

## Conventions
- Base `/api`, JSON, same origin. Session cookie; `X-CSRF-Token` header on every non-GET.
- Request bodies validated with zod (shared in `packages/shared`); unknown keys rejected.
- Writes send the relevant `version` (row) or `allocVersion` (per resource). Stale → `409`
  `{ error: { code: 'CONFLICT', changedBy, changedAt, current } }`.
- Every write returns the changed records, their new versions and the new `dataVersion`.
- Every write is logged in `activity_log` in the same transaction.
- Errors: `{ error: { code, message, details? } }`. Codes: 400, 401, 403, 404, 409, 413, 422, 429, 500.
- Dates `YYYY-MM-DD`; timestamps ISO-8601 UTC.

Permissions are enforced per request on the server (`packages/shared/src/permissions.ts`); the role
letters below are the planned defaults. Roles: A=admin, M=manager, P=producer, L=lead, S=MIS, V=viewer, *=any signed-in user.
"?" = pending decision (see `DECISIONS.md`).

| Method | Path | Roles | Purpose |
|---|---|---|---|
| GET | /api/health | public | Liveness — **implemented**: `{status:'ok', version, uptimeSeconds}`, `Cache-Control: no-store` |
| GET | /api/health/ready | public | **Implemented**: 200 `{status:'ready', database:'ok', migrationsApplied}`; 503 `{status:'not_ready', database:'not_configured'\|'unreachable'\|'migrations_incomplete'}` (4 s timeout; never exposes connection details) |
| — | *(auth, me and user administration)* | | **Implemented in Phase 2** — see the next section |
| GET | /api/state | * | Resources, clients, projects, owners, allocations, holidays, settings, `dataVersion` |
| GET | /api/state?since=v | * | Changed-since for live refresh (or full state if too old) |
| POST | /api/resources | A M S | Add resource / new joinee (optional first project) |
| PATCH | /api/resources/:id | A M S | Edit (marks `edited` fields; deactivate via status) |
| POST | /api/clients | A M P | New client (colour checks) |
| PATCH | /api/clients/:id | A M P | Edit / rename / recolour |
| POST | /api/projects | A M P | New project |
| PATCH | /api/projects/:id | A M P | Edit (incl. close/reopen) |
| DELETE | /api/projects/:id | A M P ? | Only if never booked (X2) |
| POST | /api/allocations/check | A M P L? S | Conflicts per person for a proposal |
| POST | /api/allocations | A M P L? S | Allocate; `mode: plain\|replace\|double` |
| PATCH | /api/allocations/:id | A M P L? S | Edit dates/project/% |
| DELETE | /api/allocations/:id | A M P L? S | Delete booking |
| POST | /api/allocations/:id/map-project | A M P L? S | Map client-level booking to a project |
| POST | /api/projects/:id/assign-client-bookings | A M P S | Bulk "Assign to this project" |
| PUT | /api/resources/:id/days/:date | A M P L? S | Set one day's status (X6) |
| POST | /api/leave | A M P L S | Add leave |
| PATCH | /api/leave/:id | A M P L S | Edit leave |
| DELETE | /api/leave/:id | A M P L S | Delete leave |
| POST | /api/leave/import-tracker | A | Import old leave tracker (B-10) |
| POST | /api/holidays | A M | Add holiday |
| PATCH | /api/holidays/:date | A M | Rename / move |
| DELETE | /api/holidays/:date | A M | Delete (remembered in `removedHolidays`) |
| GET | /api/settings | * | Master lists and thresholds |
| PUT | /api/settings/:key | A M | Edit a list/threshold |
| POST | /api/imports/preview | A S | Multipart planner + running → preview + import id |
| GET | /api/imports | A S | Import history |
| GET | /api/imports/:id | A S | One preview |
| POST | /api/imports/:id/apply | A S | Apply with decisions → snapshot |
| GET | /api/snapshots | * | Snapshot index |
| GET | /api/snapshots/:id/diff?against=&from= | * | "What changed" |
| GET | /api/exports/mis/planner?start=&weeks= | A M S P? | Studio Planner xlsx |
| GET | /api/exports/mis/running | A M S P? | Running Project List xlsx |
| GET | /api/reports/executive?weeks=&format=json\|pdf\|xlsx | on access list | Executive report |
| GET | /api/reports/executive/access | report owner | Access list |
| PUT | /api/reports/executive/access | report owner | Change access list (logged) |
| GET | /api/reports/idle?from=&to= | * (X5) | Idle analysis |
| GET | /api/log?from=&to=&actor=&action= | A M S (P/L ?) | Activity log |

## Implemented in Phase 2 (authentication, profile, user administration)

All `/api` responses carry `Cache-Control: no-store` where they contain user data. Every non-GET request needs
the session cookie, `X-CSRF-Token` (from `GET /api/me`) and an `Origin` equal to `APP_BASE_URL`; otherwise 403
`BAD_ORIGIN` / `CSRF_FAILED`. Without a session: 401 `UNAUTHENTICATED`; with an expired/revoked one: 401
`SESSION_EXPIRED`. Missing permission: 403 `FORBIDDEN`. Stale `version`: 409 `CONFLICT`. Too many requests:
429 `RATE_LIMITED`. Without a database every route below answers 503 `DB_UNAVAILABLE`.

| Method | Path | Needs | Body / query | Result |
|---|---|---|---|---|
| GET | /api/auth/login | public, rate-limited | `?returnTo=/path` (same-site, non-API) | 302 to Google (or the dev mock); sets the short-lived `pulse_auth` cookie |
| GET | /api/auth/callback | public | provider's `code`, `state` | 302 to `returnTo` with a **new** session cookie, or to `/access-denied?reason=` (`not_approved`, `inactive`, `domain`, `unverified`, `invalid_response`, `flow_expired`, `identity_mismatch`, `rate_limited`, `provider_error`) |
| POST | /api/auth/logout | session + CSRF | — | 204; session row deleted, cookie cleared |
| GET | /api/me | session | — | `MeResponse`: user (id, name, email, role, resourceId), effective permissions, resource scope, project ids, teams, executive access, CSRF token, theme, session expiry |
| PUT | /api/me/preferences | session + CSRF | `{theme: 'light'\|'dark'\|null}` | saved preference |
| POST | /api/me/sessions/revoke | session + CSRF | — | 204; signs the user out on every device (audited) |
| GET | /api/admin/users | `users.manage` | — | `{users: AdminUserSummary[]}` |
| POST | /api/admin/users | `users.manage` | `{email, name, role, resourceId?}` | 201 `{user}` (status *invited*) |
| GET | /api/admin/users/:id | `users.manage` | — | `{user: AdminUserDetail}` (grants, withholds, scopes, effective permissions, active sessions) |
| PATCH | /api/admin/users/:id | `users.manage` | `{version, name?, role?, resourceId?, resourceScope?}` | `{user}`; 409 `LAST_ADMIN` when demoting the last active admin |
| POST | /api/admin/users/:id/deactivate | `users.manage` | `{version}` | `{user}`; all sessions deleted; 409 `LAST_ADMIN` / `SELF_DEACTIVATION` |
| POST | /api/admin/users/:id/activate | `users.manage` | `{version}` | `{user}` (active if they have signed in before, else invited) |
| PUT | /api/admin/users/:id/permissions | `users.manage` | `{version, grants[], denies[]}` | `{user}` |
| PUT | /api/admin/users/:id/project-scopes | `users.manage` | `{version, projectIds[]}` | `{user}` |
| PUT | /api/admin/users/:id/team-scopes | `users.manage` | `{version, teams[]}` | `{user}` |
| PUT | /api/admin/users/:id/executive-access | `users.manage` (Super Administrator) | `{version, access}` | `{user}`; 409 `REPORT_OWNER` for the report owner |
| POST | /api/admin/users/:id/revoke-sessions | `users.manage` | — | `{user}` |
| GET | /api/admin/users/:id/history | `users.manage` | — | `{entries: AuditEntry[]}` (changes to the account and its sign-ins) |
| GET | /api/admin/scope-options | `users.manage` | — | projects, teams (departments), resources for the pickers |
| GET | /api/admin/permissions-catalog | `users.manage` | — | roles with default permissions and resource scope; permission labels |
| GET | /api/admin/audit | `audit.view` | `?action=<prefix>&outcome=&before=<id>&limit=1..200` | `{entries, nextBefore}` (newest first, cursor paging) |

There is deliberately **no** endpoint that edits or deletes audit entries.
Delegated `users.manage` (non-admins) is limited as described in `DECISIONS.md` P-07.

## Implemented in Phase 3 (resource master, clients, projects, allocations)

Same conventions as Phase 2 (session, CSRF + Origin on every non-GET, zod validation → 400 `VALIDATION_FAILED`
with `details: [{path, message}]`). Every write runs in one database transaction, checks the row `version`
(or, for bookings, the person's `allocVersion`) and writes an `activity_log` row in the same transaction.
Refused attempts (403) are audited with outcome `denied`. Phase 3 error codes:

| Status | Code | Meaning |
|---|---|---|
| 409 | `STALE` | Someone else changed the record (or the person's booking list) since you loaded it. Reload; nothing was saved (X12) |
| 409 | `NEEDS_CONFIRMATION` | The booking change needs a decision. `details` is a `BookingPlan`: conflicts, bookings that would change, past dates, allowed modes, whether a reason is required. Re-send with `confirm: true` (+ `mode`, `reason`, `skipConflicted`) |
| 409 | `DUPLICATE` / `EMP_ID_TAKEN` | Name already used / employee ID belongs or belonged to someone else (B-24) |
| 403 | `FORBIDDEN` | No permission, project not assigned to you, resource outside your teams, or a client-level / non-project booking without `bookings.edit_any` |
| 403 | `OVERRIDE_FORBIDDEN` | "Keep both" without `bookings.override` (X7) |
| 403 | `PAST_LOCKED` | The change touches a date before today (studio time zone) without `bookings.edit_past` (B-27) |
| 400 | `BAD_MODE` | `mode: 'double'` for a non-work booking (training/idle always replace) |
| 422 | `INVALID` | Business rule: before joining / after exit (X3/X4), closed or archived project or client (X2), new client work without a project (B-01), no project for mapping, archive refused with open projects (P-14), reserved colour, … |
| 404 | `NOT_FOUND` | Unknown id |

| Method | Path | Needs | Body | Result |
|---|---|---|---|---|
| GET | /api/state | `studio.view` | — | Planning data in the engine's shape: `today` (studio time zone), `dataVersion`, `settings` (+ holidays, proficiency levels), `settingsVersions`, `resources` (+ teams, `empIdTemp`, `version`, `allocVersion`), `clients`, `projects` (+ owners), `alloc` (per person), `teams`, `users` (only for `clients_projects.edit` / `users.manage`, to link owners). No contact data exists to return |
| POST | /api/resources | `resources.edit` | `ResourceCreate` (`tempEmpId: true` asks for a `TMP-` ID) | 201 `{resource}` |
| GET | /api/resources/:id | `studio.view` | — | `{resource}` |
| PATCH | /api/resources/:id | `resources.edit` | `ResourceUpdate` incl. `version` | `{resource}`; changed fields marked `edited` (protected from MIS overwrite); renamed people keep the old name as an alias |
| POST | /api/resources/:id/mark-left | `resources.edit` | `{version, exit}` | `{resource, bookingsAfterExit}`; status Inactive with exit date; bookings kept (P-18, X3) |
| POST | /api/resources/:id/reactivate | `resources.edit` | `{version}` | `{resource}`; exit date cleared |
| GET | /api/resources/:id/history | `resources.edit` or `bookings.edit` or `audit.view` | — | `{entries: AuditEntry[]}` (read-only) |
| POST | /api/resources/:id/day-status | `bookings.edit` (+ edit rights on every affected booking) | `DayStatus {allocVersion, date, status: training\|idle, confirm?, reason?, dryRun?}` | `BookingResult` (X6) |
| PUT | /api/lists/:key | `lists.edit` | `ListChange {op: add\|rename\|remove\|move, version, value, to?, dir?}`; key ∈ software, levels, departments, disciplines, proficiencyLevels | `{key, values, version, renamedOn}`; rename updates every resource (and teams for departments); remove refused while in use |
| POST | /api/clients | `clients_projects.edit` | `ClientCreate {name, code?, color, notes?}` | 201 `{client}`; reserved Idle/Training colours refused |
| PATCH | /api/clients/:id | `clients_projects.edit` | `ClientUpdate` incl. `version` | `{client}` |
| POST | /api/clients/:id/archive · /unarchive | `clients_projects.edit` | `{version}` | `{client}`; archive refused while the client has open projects |
| GET | /api/clients/:id/history | `clients_projects.edit` or `audit.view` | — | `{entries}` |
| POST | /api/projects | `clients_projects.edit` | `ProjectCreate {name, clientId, producer?, producerUserId?, coProducers[], leads[{name, discipline, userId?}], start?, end?, status, priority, headcount?, notes?}` | 201 `{project}`; a producer creating a project is linked as its producer |
| PATCH | /api/projects/:id | `clients_projects.edit` + (assigned or `projects.edit_any`) | `ProjectUpdate` incl. `version` | `{project}`; client change refused once bookings exist |
| POST | /api/projects/:id/close · /archive · /reopen | same as PATCH | `{version}` | `{project}`; archive only after close (P-14) |
| GET | /api/projects/:id/history | `clients_projects.edit` or `audit.view` | — | `{entries}` |
| POST | /api/bookings | `bookings.edit` (+ scope) | `BookingCreate {kind: project\|training\|idle\|internal, projectId?, label?, s, e, pct, note?, resources: [{id, allocVersion}], skipConflicted?, mode?, confirm?, reason?, dryRun?}` | 201 `BookingResult {saved, plan, alloc, allocVersions}` |
| PATCH | /api/bookings/:id | `bookings.edit` (+ scope on old and new) | `BookingUpdate` (+ `resourceId`, `allocVersion`) | `BookingResult` |
| POST | /api/bookings/:id/cancel | `bookings.edit` (+ scope) | `{resourceId, allocVersion, confirm?, reason?}` | `BookingResult`; always asks for confirmation |
| POST | /api/bookings/:id/reassign | `bookings.edit` (+ scope on both people) | `{resourceId, allocVersion, toResourceId, toAllocVersion, s?, e?, mode?, confirm?, reason?}` | `BookingResult`; only the chosen dates move; client-level bookings must be mapped first |
| POST | /api/bookings/:id/map | `bookings.edit_any` (P-11) | `{resourceId, allocVersion, projectId, s, e, confirm?, reason?}` | `BookingResult`; maps a historical client-level booking to a project of the same client for the chosen dates only (B-01) |


## Implemented in Phase 4 (planning screens: leave, national holidays, preferences)

Same conventions and error codes as Phase 3. The dashboard, bookings grid, studio load, idle analysis, timelines and
search are computed in the browser from `GET /api/state` with the shared engine (one matrix, `apps/web/src/lib/calc.ts`);
they add no read endpoints. Every write below is re-checked and recomputed on the server.

| Method | Path | Needs | Body | Result |
|---|---|---|---|---|
| GET | /api/state | `studio.view` | — | As Phase 3, plus `historyFrom`: bookings that ended before it are not sent (setting `stateHistoryDays`, default 730, P-26); holidays carry `version` |
| POST | /api/resources/:id/day-status | `bookings.edit`; training/idle also `bookings.edit_any` **or** `bookings.edit_team` with the person in one of the user's teams (P-12/P-21); edit rights on every client booking it would change | as Phase 3 | `BookingResult`; client work shown and confirmed, never removed silently (X1/X6) |
| POST | /api/bookings (kind training / idle / internal) | same team rule as day-status | as Phase 3 | as Phase 3 |
| POST | /api/leave | `leave.edit` + resource scope | `LeaveCreate {resourceId, allocVersion, s, e, type, note?, confirm?, reason?}` | 201 `BookingResult`; covered bookings stay and are listed in the confirmation (`plan.kept`); before joining / after exit → 422; past → B-27 |
| PATCH | /api/leave/:id | `leave.edit` + scope | `LeaveUpdate` (+ `resourceId`, `allocVersion`) | `BookingResult` |
| POST | /api/leave/:id/cancel | `leave.edit` + scope | `{resourceId, allocVersion, confirm?, reason?}` | `BookingResult`; always confirmed |
| GET | /api/holidays | `studio.view` | — | `{holidays: [{d, label, detected, version}]}` |
| POST | /api/holidays | `holidays.edit` (+ `bookings.edit_past` and reason for a past date) | `HolidayCreate {d, label, reason?}` | 201 `{holiday}`; duplicate date → 409 `DUPLICATE` |
| PATCH | /api/holidays/:d | same | `HolidayUpdate {version, d, label, reason?}` | `{holiday}`; moving away remembers the old date in `removedHolidays` |
| POST | /api/holidays/:d/delete | same | `{version, reason?}` | `{deleted}`; the date is remembered in `removedHolidays` so an MIS import does not re-add it (P-22) |
| PUT | /api/me/preferences | session + CSRF | partial `{theme?, workingDate?, chartStyle?, sound?}` | saved preferences (P-24, P-30) |

Deleting a holiday uses POST (not DELETE) like the other lifecycle actions, so every state change goes through the
same CSRF-checked POST/PATCH handling.

Booking writes lock every affected person's row in id order (`SELECT … FOR UPDATE`), so concurrent writes to the
same person are serialised and multi-person writes cannot deadlock; a failure rolls back every person. The
conflict and replacement rules are the engine's (`findConflicts`, `applyAllocation`) — unchanged. An authorised
"keep both" stores `override_by/at/reason` on the new range and writes a `booking.override` audit row with the
original conflict (old value) and the resulting allocation (new value).

## Implemented in Phase 5 (MIS import, export and reconciliation)
Workbooks are sent as `{ name, data }` with base64 `data` in JSON (per-route limit; P-41). Errors: 422
`WORKBOOK_REJECTED` (with a reason), 409 `PREVIEW_STALE`, `PREVIEW_EXPIRED`, `SNAPSHOT_EXISTS`, `ALREADY_APPLIED`,
403 `FORBIDDEN`, `REASON_REQUIRED` / `PAST_LOCKED` for past dates.

| Method and path | Permission | Purpose |
|---|---|---|
| `POST /api/mis/imports/preview` `{files:[planner, running], asOf?}` | `mis.import` | Parse in memory, merge against current data, store a preview; nothing else is written |
| `GET /api/mis/imports` | `mis.import` or `mis.reconcile` | Import history (metadata only) |
| `GET /api/mis/imports/:id` | same | Counts, validation messages, decisions |
| `POST /api/mis/imports/:id/preview` | `mis.import` | Refresh a stale preview against current data |
| `POST /api/mis/imports/:id/apply` `{decisions, reason?, replaceSnapshot?}` | `mis.import` + edit rights for what changes (P-42) | Apply once, in one transaction |
| `POST /api/mis/imports/:id/discard` | `mis.import` | Discard a preview |
| `POST /api/mis/leave/preview` `{file}` | `mis.import` + `leave.edit` | Leave-tracker preview |
| `POST /api/mis/leave/:id/apply` `{reason?}` | same | Add the leave (on top of bookings) |
| `GET /api/mis/snapshots` | `reports.view`, `mis.reconcile` or `mis.import` | Snapshot list |
| `GET /api/mis/changes?base&target&from` | same | What changed between two snapshots |
| `GET /api/mis/export?which=planner\|running&start=YYYY-MM-DD&weeks=4\|6\|8` | `mis.export` | Download the workbook (audited) |
| `GET /api/mis/format` · `POST /api/mis/format {file, version}` · `POST /api/mis/format/reset {version}` | `mis.export` | Learned MIS colour rules (P-31) |

## Implemented in Phase 6 (executive report, activity log, settings)
Errors: 403 `REPORT_LOCKED` (not on the executive access list; audited as denied), 422 `INVALID` (bad parameters,
date more than 366 days from today, content filter without a date range of at most a year), 409 `STALE` (setting
changed by someone else), 403 `FORBIDDEN`.

| Method and path | Permission | Purpose |
|---|---|---|
| `GET /api/reports/executive?weeks=4\|6\|8&date=YYYY-MM-DD&purpose=view\|print` | executive access list (not the role) | Report figures from `@pulse/calc` on the engine matrix; `purpose=print` is the PDF export (audited `report.executive.export`, format `pdf`) |
| `GET /api/reports/executive/export?weeks&date` | executive access list | Excel workbook, 7 sheets, text cells only (audited, format `xlsx`) |
| `GET /api/reports/executive/access` | executive access or Super Administrator | Who is on the list (owner marked) |
| `PUT /api/admin/users/:id/executive-access {version, access}` | Super Administrator, never for yourself (P-48) | Grant / revoke; owner keeps access; audited |
| `GET /api/admin/audit?from&to&userId&action&entityType&resource&client&project&outcome&before&limit` | `audit.view` | Activity log, newest first, keyset paging (P-50) |
| `GET /api/admin/audit/actors` | `audit.view` | People who appear in the log (for the filter) |
| `GET /api/admin/settings` | signed in | Editable organisation settings (value, version, last change) and fixed calculation settings |
| `PUT /api/admin/settings/:key {version, value}` | `settings.manage` | `studioTimeZone`, `bookingHistoryPolicy`, `stateHistoryDays`, `misPreviewHours` (P-49); audited `setting.update` |
| `GET /api/mis/imports/:id` (extended) | `mis.import` or `mis.reconcile` | Adds uploader/applier names, snapshot, audit trail and `fileRetained: false` for the detail panel |

There is no route that edits or deletes activity-log records.

## Phase 7 changes (no new routes)
- Every refusal at the route level (401/403 from `requireAuth` / `requirePermission`) writes one `access.denied`
  activity-log row (method, path pattern, missing permission, outcome `denied`); identical refusals within 60 s are
  counted on the first row, and at most 300 rows per minute are written. No bodies, cookies or tokens are recorded.
- Admin and settings routes check permission before validating input: a refused user gets 403, not 422.
- New error: 409 `DUPLICATE` (a unique value such as an employee ID or e-mail is already taken) instead of 500.
- `GET /api/state` is cached per data fingerprint; the response is identical, repeated requests are cheaper.
- Requests time out after `REQUEST_TIMEOUT_SECONDS` (default 120); slow requests are logged.
- Every route is listed with its access rule in `docs/phase-7/AUTHZ_MATRIX.md` (generated by a test that fails when
  a route is missing). Retention is a console command (`npm run retention`), not an API.
