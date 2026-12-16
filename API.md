# API

Status: **Inventory v1.** Implemented so far (Phase 1): `GET /api/health`, `GET /api/health/ready`, the JSON 404 for unknown `/api` paths and the error envelope. Everything else arrives in later phases. Based on handoff doc 09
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

Roles: A=admin, M=manager, P=producer, L=lead, S=MIS, V=viewer, *=any signed-in user.
"?" = pending decision (see `DECISIONS.md`).

| Method | Path | Roles | Purpose |
|---|---|---|---|
| GET | /api/health | public | Liveness — **implemented**: `{status:'ok', version, uptimeSeconds}`, `Cache-Control: no-store` |
| GET | /api/health/ready | public | **Implemented**: 200 `{status:'ready', database:'ok', migrationsApplied}`; 503 `{status:'not_ready', database:'not_configured'\|'unreachable'\|'migrations_incomplete'}` (4 s timeout; never exposes connection details) |
| GET | /api/auth/login | public | Start Google OIDC (PKCE, state, nonce) |
| GET | /api/auth/callback | public | Finish OIDC, create session |
| POST | /api/auth/logout | * | Destroy session |
| GET | /api/me | * | User, role, permissions, CSRF token, preferences |
| PUT | /api/me/preferences | * | Working date, theme, sound, chart style |
| GET | /api/users | A | List users |
| POST | /api/users | A | Invite user (email, role) |
| PATCH | /api/users/:id | A | Change role/name/linked resource |
| POST | /api/users/:id/disable | A | Disable + kill sessions |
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
