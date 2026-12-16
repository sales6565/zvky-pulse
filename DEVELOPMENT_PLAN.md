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

## Phase 1 detail (starts only after Phase 0 approval)

1. **Branching:** create `develop` from `main` (push needs approval); feature branch `feature/p1-foundation`
   (or the session's `claude/…` branch). Recommend owner enables branch protection on `main`.
2. **Workspace scaffold:** root `package.json` (npm workspaces), TypeScript strict, ESLint, Prettier,
   Vitest, `.nvmrc` (Node 22), `.editorconfig`.
3. **`packages/core`:** port PulseCore section by section — dates/strings, classify/parsers, import
   merge, matrix/metrics/availability, allocation, warnings, snapshots/diffs, colours, leave tracker.
   Inject `uid()` and clock. No behaviour changes; discrepancies are noted, not fixed.
   - Tests: (a) unit tests per function on synthetic inputs; (b) **legacy oracle** — load original
     engine from `handoff/` and compare outputs (skipped when `handoff/` absent); (c) **reference
     test** reproducing `expected-2026-12-08.json` from the real files (local-only); (d) pseudonymised
     fixture version for CI if B-12 approved.
4. **SheetJS:** vendor ≥ 0.20.3 tarball in `vendor/` with SHA-256; confirm reference test still passes.
5. **`packages/shared`:** zod schemas for Resource, Client, Project, Allocation, Holiday, Settings.
6. **`prisma/`:** schema per `DATABASE.md`; first migration incl. hand-written CHECKs and the generated
   `active_name_key`; synthetic seed generator (fake names, ~110 people, ~20 clients) guarded to
   local/test DBs only.
7. **`apps/server`:** Express 5, helmet, pino, error handler, config validation (zod on env),
   `/api/health`, `/api/health/ready`, static serving of `apps/web/dist`, SPA fallback.
8. **`apps/web`:** Vite + React + TS; import prototype CSS tokens; self-hosted fonts; app shell placeholder.
9. **Local dev DB:** `docker-compose.dev.yml` with MariaDB 10.6 for developers who have Docker
   (optional; never used in hosting), plus instructions for a native MariaDB.
10. **CI (`.github/workflows/ci.yml`):** install → lint → typecheck → unit tests → MariaDB 10.6 service
    → migrate deploy → server integration smoke → build → gitleaks.
11. Docs updated; Phase 1 report; local commits; push only with approval.

Estimated Phase 1 effort: 2–3 working sessions.
