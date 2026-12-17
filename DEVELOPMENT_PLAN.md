# Development Plan

Each phase ends with a report (completed work, files, tests, issues, decisions, commits, next steps)
and **waits for owner approval**. Order follows the owner's phase list, with the handoff's build order
folded in: engine first, read-only screens before editing. **First milestone: the owner can run the
Wednesday review from Pulse** (end of Phase 4).

| Phase | Scope | Exit criteria | Decisions needed first |
|---|---|---|---|
| 0 | Handoff audit, architecture, docs | This report approved | — |
| 1 | Foundation: monorepo, CI, Express + Vite shell with prototype CSS, Prisma schema v1 + first migration, synthetic seed, health endpoints, **PulseCore → TypeScript with reference + legacy-oracle tests** | CI green; ported engine reproduces `expected-2026-12-08` locally and matches the legacy engine on synthetic data | B-12 (CI fixture), T-08 (SheetJS tarball) |
| 2 | Google OIDC, sessions, invite-only users, roles + per-user permissions and scopes, RBAC middleware, CSRF, rate limits, audit service and page, user admin screens, first-admin bootstrap, theme preference | Only invited users of the approved domain sign in; security and role tests pass | B-03, B-04, B-05, B-06, B-15, B-21, B-22 — **delivered** |
| 3 | Resource master, clients, projects and allocations (owner phase list): `GET /api/state`; Resources list + profile + new joinee, Skills & levels lists; Clients (colour rules) and Projects pages incl. close/reopen (X2); allocate drawer with conflict check, **authorised override workflow (B-21/X7)**, map client-level bookings to projects, set day status (X6); every write via service + version + audit; search | Figures match the reference data through the API; permission rules enforced on every write; acceptance checks for these screens automated | B-01, B-02, X1–X4, X6 |
| 4 | Dashboard, Bookings (all 6 views), Load (4 tabs), leave board/list and holidays, idle analysis (X5), working-date preference, live refresh (`/api/state?since=`) | Visual parity with prototype; manual acceptance checks 1–11, 15, 16 automated in Playwright | B-11, B-14 (holidays), X5 |
| 5 | MIS import (upload → preview → decisions → apply → snapshot), "What changed" screen, MIS export (both files), round-trip test, leave-tracker import if approved | Import 3 Nov then 8 Dec pair reproduces reference; export re-imports with identical figures; MIS sign-off requested | B-07, B-08, B-09, B-10 |
| 6 | Executive report (JSON/PDF/Excel, access list), idle analysis, admin pages (users, settings), audit log filters | Acceptance check 13; report numbers match prototype | B-05 |
| 7 | Hardening: full acceptance suite, security review, dependency audit, performance (state payload, matrix caching), accessibility pass | No high findings; all tests green | — |
| 8 | GoDaddy staging: pipeline, env vars, SSL, backups, restore drill, rollback drill | Deployed by Actions; rollback rehearsed | Hosting specs, B-17, B-18 |
| 9 | UAT with owner + two producers in parallel with MIS spreadsheet (one week, per handoff) | Sign-off list | — |
| 10 | Production: go-live data load (B-16), HR holidays/titles loaded, hypercare | Go-live checklist signed | B-14, B-16 |

## Phase 1 — delivered (2026-12-16, awaiting approval)

Report: `docs/phase-1/PHASE1_REPORT.md`. Differences from the plan above, each recorded in `DECISIONS.md`:
- SheetJS tarball not used (vendor CDN blocked, not bypassed) → ExcelJS adapter `@pulse/xlsx` (T-13).
- No generated `active_name_key` column (see DATABASE.md); `allocations.seq` and override columns added (T-15, X7).
- No `docker-compose.dev.yml` (Docker is not required anywhere); README documents native MariaDB.
- gitleaks deferred to Phase 7; CI runs a repository hygiene check meanwhile.
- `develop` branch not created yet (needs push approval); work is on the session branch.

## Phase 2 — delivered (2026-12-16, awaiting approval)

Report: `docs/phase-2/PHASE2_REPORT.md`. Working-date preference and `GET /api/state` move to Phases 3–4
(where the data and screens exist); the audit log page and user admin screens planned for Phase 6 were
delivered early because Phase 2 required them.

## Phase 3 — delivered (2026-12-16, awaiting approval)

Report: `docs/phase-3/PHASE3_REPORT.md`. Differences from the plan above: the timelines on the profile and
project pages and the cell pop-over for "Set day status" move to Phase 4 with the booking grid (the server
rules for X6 are delivered); the header's global search stays disabled until Phase 4; leave entry stays in
Phase 4 (leave board).

## Phase 4 — delivered (2026-12-16, awaiting approval)

Report: `docs/phase-4/PHASE4_REPORT.md`. Dashboard, bookings (day, week, month, date range, 6 weeks, timeline),
profile/project/client timelines, studio load, idle analysis, leave board and list, national holidays, global search,
working date and preferences. Not in Phase 4: executive report and tutorials (Phase 6), MIS export (Phase 5).

## Phase 5 — delivered (2026-12-17, awaiting approval)

Report: `docs/phase-5/PHASE5_REPORT.md`. MIS import centre (preview, conflicts, apply once, stale-preview check),
leave-tracker import, import history, snapshots and What changed, MIS export in the MIS layout, workbook upload
safety, round-trip and MariaDB baseline tests, performance at 105/150/250 people. Open: P-44, P-45, B-07, B-08.

## Phase 6 — delivered (2026-12-17, awaiting approval)

Report: `docs/phase-6/PHASE6_REPORT.md`. P-44 (no false holidays on round trip), P-45 (mapping provenance), P-35
(closure off by default); executive report (access list, 4/6/8 weeks, PDF via print, Excel, manage access);
activity-log viewer; import history detail; Settings (personal vs organisation); tutorials by role; `@pulse/calc`
shared by browser and server. Open: P-46…P-53, B-07, B-08, B-19.

## Phase 7 — delivered (2026-12-17, awaiting approval)

Report: `docs/phase-7/PHASE7_REPORT.md`. Security review and findings register, route-level refusal audit,
authorisation matrix over every route, two lost-update fixes, CHECK-constraint migration, concurrency, migration
upgrade, calculation edge-case, load and accessibility tests, retention command (destructive part blocked until
B-19), encrypted backup/restore scripts, release package, monitoring, feature-parity register, UAT material and
production readiness register. Feature freeze in force.

## Phase 8 — proposal (starts only after Phase 7 approval and the hosting details)

GoDaddy staging: confirm the hosting answers, create the staging database and Google OAuth client, deploy the
release package by the method the host supports, run migrations, bootstrap the first administrator, verify live
Google sign-in, backups and the deployment checklist. See `docs/phase-7/PHASE7_REPORT.md` §30.
