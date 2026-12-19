# Progress

## Current phase: 8A (staging deployment preparation) — complete, awaiting hosting details and Phase 8B authorisation

Phases 0–7 approved (Phase 7 on 2026-12-19; feature freeze since Phase 7). Phase 8A documents: `docs/phase-8/`.
Nothing is deployed; no deployment workflow is active; no production database exists or has been touched.

### 2026-12-19 — Phase 8A (preparation only)
- Owner approved Phase 7; the six Phase 7 commits were pushed; CI run 50439046683 passed on MariaDB 10.6 and 10.11.
- P-54 contrast implemented (ink tokens, readable ink on status/client colours, control borders, dark focus ring);
  the accessibility sweep now enforces contrast: 0 findings. `docs/phase-8/CONTRAST.md`.
- P-55: fonts already self-hosted under OFL 1.1 since Phase 1 — Phase 7 parity entry F-49 was wrong; corrected;
  browser test added. Phase 7 report §18 correction: its release check had not run in production mode; it does now.
- `EXPECTED_DATABASE_NAME` guard (P-63) in server, retention and admin-recovery CLIs; release script starts the
  package in production mode and checks the mock and wrong-database refusals; `.env.example` cleaned (removed three
  variables the code never read).
- Written: hosting requirements and checklist (approaches A and B), Google OAuth setup, staging deployment plan with
  environment-variable inventory and backup plan, 21-step staging runbook, staging acceptance checklist, release
  manifest, inactive deploy-workflow template (`docs/phase-8/deploy-staging.workflow.yml`).
- Next: owner supplies hosting details (H-01…H-23), Workspace domains, DNS, backup destination and administrators,
  then explicitly authorises Phase 8B. Phase 8A commits are local until push approval.

### 2026-12-16 — session 1 (Phase 0)
- Phase 0 docs and audit; commits `f4338cf` and `4f48992` **pushed** to `claude/kind-darwin-c8121i`
  with owner approval. Handoff reference test: 105 people, 0 failures.

### 2026-12-16 — session 1, continued (Phase 1)
- Owner approved Phase 0, business decisions B-03/04/05/06/09/12/15/20 and the discrepancy principles;
  authorised Phase 1 (recorded in `DECISIONS.md`).
- Built the monorepo, engine port (`packages/core`), ExcelJS reader (`packages/xlsx`, replaces SheetJS —
  T-13), shared schemas, Prisma 7 schema + init migration + guarded synthetic seed, Express foundation
  (config, logging, errors, health/readiness, SPA serving), React shell with the prototype design, CI.
- Tests: unit 53, private reference/equivalence 25, e2e 5 — all pass. Lint/format/typecheck/build clean.
  `npm audit`: 0 high/critical, 5 moderate (glob via ExcelJS archiver).
- X1–X12 decision matrix written in `DECISIONS.md`.
- 8 local commits; **nothing from Phase 1 pushed** (needs approval).

### 2026-12-16 — session 1, continued (Phase 2)
- Owner approved Phase 1, the technical decisions (ExcelJS, path URLs, theme persistence, stack), B-21 and
  B-22, and authorised Phase 2. The 8 Phase 1 commits were pushed with approval; CI run passed on
  MariaDB 10.6 and 10.11.
- Built Google OIDC sign-in (PKCE/state/nonce, JWKS signature check, domain and invite checks), MariaDB
  sessions (HMAC-stored ids, rotation, idle/absolute expiry, revocation), CSRF + Origin checks, DB-backed rate
  limits, permission engine with per-user grants/withholds and project/team scopes, user administration API
  and screens, audit log page, one-time first-admin bootstrap and console recovery, last-admin protection,
  mock identity provider for dev/tests (refused in production), login / access-denied / session-ended /
  signed-out / 403 screens, profile menu, permission-aware nav, saved theme.
- Migration `20261216071504_auth_and_permissions` (forward-only).
- Tests: 123 unit/integration + 25 private reference + 19 e2e, all passing. Audit unchanged (5 moderate).
- Local commits only; nothing from Phase 2 pushed (needs approval).

### 2026-12-16 — session 1, continued (Phase 3)
- Owner approved Phase 2, the X1–X12 decisions, P-01…P-10, B-01 and the Phase 3 business rules; `ddb6b18`
  pushed with approval. Decisions recorded (`ee6b785`); new interpretations P-11…P-20 await confirmation.
- Built: shared Phase 3 contracts and permissions (`bookings.edit_past`, `projects.edit_any`); migration
  `20261216120000_phase3_master_data` (teams, employee ID register, archive fields, studio time zone and
  history policy); services for resources, lists, clients, projects and bookings (create, edit, cancel, reassign,
  map, set day status) around the unchanged engine with confirmation plans, overrides, historical policy,
  ordered locking and audit; admin recovery CLI in the production build; web screens for Resources, profile,
  Skills & levels, Projects, Clients, project/client pages, forms and the Allocate drawer with the
  conflict/confirmation panel.
- Tests: unit 95, DB integration 72, private reference 25, e2e 22 — all pass; reference baseline unchanged.
  `npm audit`: 0 high/critical, 5 moderate (unchanged).
- Local commits only; nothing from Phase 3 pushed (needs approval).

### 2026-12-16 — session 1, continued (Phase 4)
- Owner approved Phase 3, P-11 (mapping stays edit-any), P-12 changed (training/internal/idle for producers and
  leads within explicitly authorised teams), B-02 kept separate; the 8 Phase 3 commits were pushed with approval.
  CI then failed on the seed (duplicate settings key) — fixed locally in `4117d2a` (not yet pushed).
- Built: server (`bookings.edit_team`, leave, national holidays, preferences, history window); web shared
  calculation module `lib/calc.ts`, working date sync and shortcuts, global search, Back button, sound; dashboard,
  bookings (6 views + day pop-over), profile/project/client timelines, studio load, idle analysis, leave board/list,
  holidays. No migration.
- Tests: unit 107, DB 86, private reference 26 (new: screens reproduce the baseline), e2e 29 — all pass.
  Performance measured with 140 synthetic people (report §17). `npm audit`: 0 high, 5 moderate (unchanged).
- New interpretations P-21…P-30 in `DECISIONS.md`. Local commits only; nothing from Phase 4 pushed.

### 2026-12-17 — session 1, continued (Phase 5)
- Owner approved Phase 4, P-13…P-21, P-27 (corrected), B-11 (v1 behaviour kept); the six Phase 4 commits were pushed
  and CI run 49979925607 passed on MariaDB 10.6 and 10.11.
- Built: workbook safety (zip guard, limits, no macros), MIS import preview → apply (fingerprint, locks, once only,
  24 h expiry), conflict decisions, leave-tracker import, snapshots and What changed, MIS export (exact MIS layout,
  learned colour rules P-31, formula guard), import centre / What changed / export / leave import screens.
  Migration `20261217090000_phase5_mis_import`. `glob` pinned 15.0.5: `npm audit` 0 vulnerabilities.
- Tests: unit 116, DB 100 (+1 perf on request), private reference 30, e2e 35 — all pass. The production import
  path reproduces the 8 Dec baseline exactly. Performance at 105/150/250 people in the report §19.
- New interpretations P-31…P-43; open P-44 (round-trip holidays) and P-45 (auto project mapping, spec vs owner).
  Local commits only; nothing from Phase 5 pushed.

### 2026-12-17 — session 1, continued (Phase 6)
- Owner approved Phase 5, P-45 (confirmed mappings only), P-44 (no false holidays), P-35 (closure off by default);
  the six Phase 5 commits were pushed and CI run 49995461200 passed on MariaDB 10.6 and 10.11.
- Built: mapping provenance + migration `20261217120000_phase6_mapping_provenance`; ambiguous-holiday and
  missing-project confirmations; `@pulse/calc`; executive report (access list, Excel, print-to-PDF, Manage access);
  activity-log viewer; import detail; Settings; Tutorials. Fixed: an administrator could grant themselves executive
  access (P-48).
- Tests: unit 118, DB 118 (+2 perf on request), private reference 30, e2e 42 (+5 screenshot/perf jobs) — all pass.
  Baseline unchanged. Performance in the report §24.
- New interpretations P-46…P-53. Local commits only; nothing from Phase 6 pushed.

### 2026-12-17 — session 1, continued (Phase 7)
- Owner approved Phase 6 and P-46…P-53, set B-19 retention defaults (provisional) and authorised Phase 7 under a
  feature freeze. The six Phase 6 commits were pushed; CI run 50062731740 passed on MariaDB 10.6 and 10.11.
- Built: route-level refusal audit; permission-before-validation on admin/settings; 409 `DUPLICATE`; two lost-update
  fixes (first change of a setting / master-data list); CHECK-constraint migration `20261218090000_…`; `/api/state`
  fingerprint cache; request timeout, slow-request log, monitor; retention command (dry run; destructive part blocked
  until B-19); encrypted backup/verify/restore scripts; release package script; load-test and migration-upgrade
  scripts; accessibility fixes and axe sweep.
- Tests: unit 134, DB 153 (+2 perf on request), private reference 30, e2e 45 (+5 jobs) — all pass. Baseline unchanged.
- Docs: security review, authorisation matrix, feature parity, load results, readiness register, UAT cases,
  management and MIS checklists, backup/restore and troubleshooting runbooks. New interpretations P-54…P-62.
- Local commits only; nothing from Phase 7 pushed.

### Next
1. Owner reviews `docs/phase-7/PHASE7_REPORT.md`; approves pushing the Phase 7 commits; then verify CI on MariaDB
   10.6 and 10.11 (the Phase 7 migration runs there for the first time).
2. Owner decides the open interpretations (report §21) and B-19 final retention.
3. MIS team reviews a generated export (B-08) and explains the second Producers table (B-07).
4. Owner sends GoDaddy hosting specifications, Google Workspace domains (B-15a), 2027 holidays (B-14), administrators.
5. On approval and with the hosting answers, Phase 8 (GoDaddy staging) — proposal in the report §30.

### Environment notes for future sessions
- The handoff is not in Git. A new session needs the ZIP again (owner upload) → unzip to `handoff/`.
  Without it, reference tests skip; everything else runs.
- Local MariaDB in a cloud session: `apt-get update && apt-get install -y mariadb-server`, start
  `mariadbd --user=mysql --bind-address=127.0.0.1 --port=3306 &`, create `pulse_dev`, `pulse_test`,
  `pulse_shadow` (utf8mb4_unicode_ci) and a local user; put the URLs in a git-ignored `.env`.
  Then `npm run db:migrate:deploy` (and against `pulse_test`), `npm run db:seed`.
- `cdn.sheetjs.com` is blocked by the network policy; not needed any more (T-13).
- Playwright uses the preinstalled Chromium (@playwright/test 1.63.0 matches it).
- Local sign-in without Google: in `.env` set `AUTH_MOCK_ENABLED=true`, `GOOGLE_CLIENT_ID=pulse-dev`,
  `GOOGLE_CLIENT_SECRET=pulse-dev-secret`, `GOOGLE_ALLOWED_DOMAINS=example.test`,
  `BOOTSTRAP_ADMIN_EMAILS=admin@example.test`; with the Vite dev server also `APP_BASE_URL=http://localhost:5173`.
- E2E needs `TEST_DATABASE_URL` (or `E2E_DATABASE_URL`), a migrated `*_test` database; seed it for nicer
  screenshots: `DATABASE_URL=<test url> npm run db:seed -- --reset`. Screenshots: `SCREENSHOT_DIR=docs/phase-2`
  or `PHASE3_SCREENSHOT_DIR=docs/phase-3/screenshots npx playwright test zz-screenshots` (reseed first so the
  pictures show no test-created records). Synthetic bookings are in March–April 2027.
- Phase 4 screenshots: seed a separate `*_test` database and run with `E2E_DATABASE_URL=<it>
  PHASE4_SCREENSHOT_DIR=$PWD/docs/phase-4/screenshots npx playwright test zz-screenshots -g "phase 4"`.
  Performance: seed with `--people 140`, then `E2E_DATABASE_URL=<it> PHASE4_PERF_OUT=<file.json> npx playwright
  test zz-perf`.
- The working date is a saved per-user preference: e2e tests set it explicitly (`Choose date`).
- Phase 5: MIS database tests back up and restore the planning tables (`test/support/planning-tables.ts`), so the
  seed stays intact for later suites. `db:seed -- --reset` also clears imports and snapshots. Screenshots and the
  synthetic sample export: reseed, then `SCREENSHOT_DIR=$PWD/docs/phase-5/screenshots npx playwright test zzz-mis`
  (writes `tests/fixtures/synthetic/mis-export-sample/`). Performance: `PHASE5_PERF_OUT=<file.json> npx vitest run
  --project db apps/server/test/mis-perf.integration.test.ts`.
- Phase 6: screenshots — reseed, then `SCREENSHOT_DIR=$PWD/docs/phase-6/screenshots npx playwright test zzzz-phase6
  --grep-invert "import history"` (the import-detail shot needs import history, i.e. after the MIS suite). This also
  writes `tests/fixtures/synthetic/executive-report-sample/`. Performance: `PHASE6_PERF_OUT=<file.json> node
  --expose-gc node_modules/vitest/vitest.mjs run --project db apps/server/test/reports-perf.integration.test.ts`.
- Phase 7: authorisation matrix doc — `AUTHZ_MATRIX_OUT=docs/phase-7/AUTHZ_MATRIX.md npx vitest run --project db
  apps/server/test/authz-matrix.integration.test.ts`. Accessibility results — `A11Y_OUT=docs/phase-7/a11y-results.json
  npx playwright test zzzzz-a11y`. Load test — seed a `*_load_test` database (`--people 500`) and run
  `LOAD_DATABASE_URL=<it> npx tsx scripts/load-test.ts` against the built server. Backup scripts need `openssl`,
  `mariadb-dump` and a passphrase file outside the repository (`docs/operations/BACKUP_AND_RESTORE.md`).
