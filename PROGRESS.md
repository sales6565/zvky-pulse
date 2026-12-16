# Progress

## Current phase: 2 (authentication, users, permissions) — complete, awaiting owner approval

Phase 0 and Phase 1 approved 2026-12-16. Phase 2 report: `docs/phase-2/PHASE2_REPORT.md`.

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

### Next
1. Owner reviews `docs/phase-2/PHASE2_REPORT.md`; approves pushing the Phase 2 commits.
2. Owner answers: B-15a (domains), P-01…P-10 confirmations, X1–X12 (especially X1, X5, X7 workflow, B-01).
3. Owner sends GoDaddy hosting specifications (`DEPLOYMENT.md`) and creates the Google OAuth clients
   (`DEPLOYMENT.md` → Google Workspace sign-in) when staging is near.
4. On approval, Phase 3 (resources, projects, clients, allocations) — proposal in the Phase 2 report §16.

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
  screenshots: `DATABASE_URL=<test url> npm run db:seed`. Screenshots: `SCREENSHOT_DIR=docs/phase-2 npx
  playwright test zz-screenshots`.
