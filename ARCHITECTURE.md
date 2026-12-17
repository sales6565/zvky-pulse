# Architecture

Status: **Approved baseline; Phase 1 foundation implemented** (see `DECISIONS.md` A-01…A-22, T-01…T-20).

## Context
~110 resources (artists/animators, who do not log in), 30–60 open projects, ~20 clients, a few
thousand booking ranges a year, < 40 users, rarely > 10 concurrent. Correctness and maintainability
matter far more than scale. Numbers must be identical on every screen, report and export, so they are
computed in one place: the PulseCore engine.

## Shape
```
Browser: React SPA (Vite + TS)
   │  same origin, HTTPS, session cookie + CSRF header
   │  uses @pulse/core client-side for instant views; polls /api/state?since=<dataVersion>
   ▼
Node.js process: Express (TS)  — serves apps/web/dist and /api
   middleware: helmet(CSP) → request id + pino → session (MariaDB) → CSRF → rate limit
               → authenticate → authorise(role) → zod validate
   routes → services → repositories (Prisma) ; services call @pulse/core
   services: one DB transaction per write; version check; activity_log row; bump data_version
   imports:  @pulse/xlsx (ExcelJS, in memory) → core.parsePlanner/parseRunning/incomingFrom/mergeImport
   exports:  ExcelJS (MIS planner + running list, executive Excel); executive PDF = browser print (P-46)
   ▼
Prisma 7 Client + @prisma/adapter-mariadb (pure JS driver)  ──►  MariaDB ≥10.6
Google Workspace OIDC (openid-client + jose JWKS check) ◄── /api/auth/login, /api/auth/callback
(development/tests: same-origin mock provider at /__mock-idp, refused in production)
```

## Packages
| Package | Contents | Depends on |
|---|---|---|
| `packages/core` | Ported PulseCore: dates, parsing, merge, matrix, metrics, availability, allocation, warnings, snapshots/diffs, colours. Pure, no I/O; the workbook API object is passed in | — |
| `packages/xlsx` | ExcelJS-backed reader exposing the SheetJS subset the engine uses (T-13); size limit, zip check, no disk writes | exceljs, core types |
| `packages/shared` | zod schemas, API types, permission map (role → capabilities) | core types |
| `packages/calc` | Screen calculations on the engine matrix (`calc.ts`, moved from the web app in Phase 6) and the executive report (`executive.ts`); shared by the browser and the server so reports and screens cannot differ | core |
| `apps/server` | Express app, auth, RBAC, services, repositories, import/export | core, calc, shared, Prisma |
| `apps/web` | React UI ported from the prototype (same CSS tokens/classes) | core, calc, shared |

## Key design choices
- **State model:** the server loads the full dataset (small) and builds the engine's `state`
  (`{settings, resources, clients, projects, alloc, …}`) exactly as the prototype does. A cached copy is
  keyed by `data_version`; any write bumps it. The client receives the same state via `/api/state`.
- **Writes mirror prototype semantics:** e.g. allocation = load the person's ranges, check
  `alloc_version`, run `core.applyAllocation(ranges, prop, mode)`, replace that person's ranges in one
  transaction, log old/new, bump versions.
- **Executive report** data is produced only by the server for users on the access list; PDF/Excel are
  generated server-side so the restriction applies to exports too.
- **Repository layer** isolates Prisma; if the host cannot run Prisma 7 (Node < 20.19), Prisma 6 or a
  plain `mysql2` implementation can be swapped in without touching services.
- **IDs:** prototype slug IDs retained (engine, snapshots and imports depend on them).
- **Time:** dates are calendar dates (no time zone); timestamps UTC; "today" defaults to Asia/Kolkata.

## Cross-cutting
Concurrency (versions + 409), audit (activity_log in-transaction), logging (pino JSON; no personal
data beyond user id/name), health endpoints, config validated at boot, graceful shutdown (Passenger
compatible), self-hosted assets only.

## Not included (unless approved)
Redis, Docker in production, microservices, WebSockets (polling suffices), headless Chromium, any AI
features, salary/cost/rate data.

## Phase 1 implementation status
| Area | State |
|---|---|
| Monorepo, TypeScript project references, ESLint/Prettier, Vitest projects (unit / reference), Playwright | Done |
| `packages/core` engine port (50 exports) + legacy-equivalence and reference tests | Done |
| `packages/xlsx` reader | Done (writer arrives with MIS export, Phase 5) |
| `packages/shared` API types, roles, zod input schemas, permission engine | Done for Phase 2 scope |
| `apps/server`: config (zod), pino logging with redaction, helmet CSP, request ids, error envelope, `/api/health`, `/api/health/ready`, SPA serving, graceful shutdown | Done |
| Sessions, CSRF, rate limiting, Google OIDC, permission/scope engine, user admin and audit services | Done (Phase 2) |
| Planning-data services/repositories with write-path permission checks | Phase 3 |
| `apps/web`: prototype stylesheet and branding, fonts, 8-item nav, date bar, legend, theme toggle, placeholder pages | Done (shell) |
| Prisma schema + initial migration (16 tables) + synthetic seed | Done |
| CI (build + test only) | Done |

## Phase 3 implementation status
- `GET /api/state` returns the planning data in the engine's shape; the browser computes the day matrix for display
  with `@pulse/core` (as the prototype did). Writes go through server services (`services/resources.ts`,
  `master.ts`, `bookings.ts`) that use the same engine functions (`findConflicts`, `applyAllocation`,
  `normalizeRanges`) to build the result, then check permissions, scope, eligibility, the historical policy and
  the conflict rules (`services/booking-plan.ts`, pure and unit-tested) before saving.
- Booking writes that need a decision answer `409 NEEDS_CONFIRMATION` with a plan; the web app shows it in a
  confirmation panel and re-sends with the user's choice. Nothing is saved until then.
- Web screens: Resources (list, profile, add/edit, Skills & levels), Projects (projects, clients, project and
  client pages, forms), Allocate drawer (create, edit, cancel, move, assign to project). (Dashboard, booking grid,
  load, leave and idle analysis arrived in Phase 4; executive report and tutorials remain for Phase 6.)
- Teams: every department is a team (`teams`, `team_members`); custom cross-department teams are possible
  without a schema change.

## Phase 4 implementation status
- One calculation module for every planning screen: `apps/web/src/lib/calc.ts` (ported from the prototype's view
  helpers) works on the single engine matrix built in `data/studio.tsx`. The dashboard, booking grid, studio load,
  idle analysis, leave board, timelines and search therefore always show the same figures. No screen has its own
  formula. A private reference test proves the module reproduces the 8 Dec 2026 baseline; a synthetic test runs in CI.
- The matrix is rebuilt only when the data or the horizon changes (moving the working date normally reuses it);
  a sequence guard drops stale `/api/state` responses, and the timeline rows are memoised so a date step only moves
  the selected-day marker.
- Writes from the grid (cell pop-over: edit, assign to project, set day status, leave, allocate) reuse the
  Phase 3 drawer and confirmation panel (`components/schedule.tsx` `ConfirmWrite`) and the server's
  `NEEDS_CONFIRMATION` flow. The browser never decides; it shows the server's plan.
- New server services: leave (`services/bookings.ts`), national holidays (`services/holidays.ts`) and per-user
  preferences (`routes/me.ts`). No new tables.
- No WebSockets or Redis: after each successful write the screen reloads `/api/state` (measured at about 35 ms
  for 140 synthetic people).

## Phase 5 implementation status
- MIS import runs the engine's own parsers and `mergeImport` on the server (`services/mis/`): `engine-state.ts`
  (database ↔ engine state), `merge-plan.ts` (preview summary and decisions), `persist.ts` (writes the merged state,
  audit per record), `import-service.ts` (preview, refresh, apply, discard, expiry), `leave-import.ts`,
  `export-service.ts`, `changes.ts` (snapshots, What changed).
- Preview → apply: the parsed model is stored sanitised on the `imports` row with a fingerprint of everything the
  merge reads; apply locks people in id order, re-runs the merge on current data and commits in one transaction.
- Workbooks: `@pulse/xlsx` `inspectZip` guards every upload before ExcelJS; `mis-write.ts` writes the MIS layout;
  `mis-format.ts` learns the MIS colour rules (stored as the `misFormat` setting).
- No queue, worker, Redis or temporary files: a 250-person first import commits in about 6 s in-process.

## Phase 6 implementation status
- `@pulse/calc`: the planning calculations moved out of the web app so the server computes the executive report
  with exactly the module the screens use (`apps/web/src/lib/calc.ts` re-exports it). No formula changed.
- `services/reports.ts` + `routes/reports.ts`: access check, report, Excel (`@pulse/xlsx` `table-write.ts`), audit.
- PDF: the report pages are print-styled (A4 landscape, page counters); no server-side renderer (P-46).
- `services/settings.ts`: organisation settings (P-49). Activity log filters in `services/users.ts`.
- Web: executive report, activity log, import detail, Settings (`/settings`) and Tutorials pages.

## Calculation note: status codes vs. ranking weights (X11)
The engine has two different number sets that the handoff's doc 04 §1 shows side by side:
- **Status codes** (`ST`, one per person per day in the matrix): Off 0, Booked/Working 1, Internal 2, Idle 3,
  Leave 4, Training 5, Not booked 6, Not active 7. They are identifiers, not priorities.
- **Ranking weights** (inside `buildMatrix`) decide which booking shows when ranges overlap on a day:
  leave 6 > client 5 > internal 4 > training 2 > idle 1. Overlapping client/internal work is not ranked: both
  are kept and the day is flagged double-booked when the total exceeds 100 %.
This is documentation only; the calculations are unchanged.
