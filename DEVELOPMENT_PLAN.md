# Development Plan

Each phase ends with a report (completed work, files, tests, issues, decisions, commits, next steps)
and **waits for owner approval**. Order follows the owner's phase list, with the handoff's build order
folded in: engine first, read-only screens before editing. **First milestone: the owner can run the
Wednesday review from Pulse** (end of Phase 4).

| Phase | Scope | Exit criteria | Decisions needed first |
|---|---|---|---|
| 0 | Handoff audit, architecture, docs | This report approved | — |
| 1 | Foundation: monorepo, CI, Express + Vite shell with prototype CSS, Prisma schema v1 + first migration, synthetic seed, health endpoints, **PulseCore → TypeScript with reference + legacy-oracle tests** | CI green; ported engine reproduces `expected-2026-12-08` locally and matches the legacy engine on synthetic data | B-12 (CI fixture), T-08 (SheetJS tarball) |
| 2 | Google OIDC, sessions, invite-only users, roles, RBAC middleware, CSRF, rate limits, activity-log plumbing, `GET /api/state` + live refresh, user preferences | Only invited users of the approved domain sign in; role matrix tests pass | B-03, B-04, B-05, B-06, B-15 |
| 3 | Read-only screens: shell (nav, working date, search, back, legend, theme, sound), Dashboard, Bookings (all 6 views), Resources + profile, Load (4 tabs), Projects/clients pages, Leave board/list/holidays, Tutorials | Visual parity with prototype; figures match the reference data through the API | B-02 |
| 4 | Editing: allocate drawer + conflicts + map to project + set day status; resources (new joinee), Skills & levels lists; clients (colour rules), projects; leave, holidays; activity log view; optimistic locking UI | Manual acceptance checks 1–11, 15, 16 automated in Playwright | B-01, X1–X7 |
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

## Phase 2 — proposal (starts only after Phase 1 approval)

See `docs/phase-1/PHASE1_REPORT.md` §13: Google OIDC (`openid-client`, PKCE/state/nonce), allowed
domains from `GOOGLE_ALLOWED_DOMAINS`, admin-approved accounts, first-admin bootstrap (B-22), MariaDB
sessions, CSRF, rate limits, permission map implementing B-03/B-04/B-05/B-06/X5/X7 (+ B-21), user
admin API and screens, activity-log service, `GET /api/me`, preferences (theme, working date).
