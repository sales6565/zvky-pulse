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
