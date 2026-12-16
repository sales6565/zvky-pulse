# Phase 1 Report — Foundation

Date: 2026-12-16 · Branch: `claude/kind-darwin-c8121i` · Status: **complete, awaiting owner approval**.
Real names of staff and clients are never written here. People are referred to by role and clients as "Client A/B".

## 1. Implementation summary

All 15 items in the Phase 1 scope are done:

| # | Scope item | Result |
|---|---|---|
| 1 | Monorepo | npm workspaces: `packages/core`, `packages/xlsx`, `packages/shared`, `apps/server`, `apps/web` |
| 2 | Workspaces + TypeScript | TS 6.0 strict, project references (`tsc -b`), NodeNext for Node packages, Bundler for web |
| 3 | React, Vite, Express | React 19 + Vite 8 SPA; Express 5 API; one Node process serves both in production |
| 4 | Shared packages | `@pulse/shared`: API types, roles, zod input schemas (no contact fields, unknown keys rejected) |
| 5 | Design tokens | Prototype stylesheet ported unchanged (`apps/web/src/styles/pulse.css`: all tokens, light/dark, fixed status colours). Fonts self-hosted |
| 6 | Lint/format | ESLint 10 flat config (TS, React hooks), Prettier. The engine port is exempt from reformatting so it can be compared line by line with the original |
| 7 | Automated tests | Vitest projects `unit` and `reference`; Playwright e2e |
| 8 | App shell | Header (brand, working-date bar with prev/next/Today/date picker, search placeholder, theme toggle, user slot), 8-item nav, legend, placeholder pages naming the phase each view arrives in, 404 page, server-status note |
| 9 | Health checks | `GET /api/health` (liveness) and `GET /api/health/ready` (database reachable and all migrations applied; 4 s bound; no connection details exposed) |
| 10 | MariaDB schema + migrations | Prisma 7 schema for the confirmed entities, initial forward-only migration with hand-written CHECK constraints |
| 11 | Environment config | zod-validated config at boot; `.env.example` updated; production requires HTTPS base URL and a strong session secret |
| 12 | Logging + errors | pino JSON logs with redaction and request ids; JSON error envelope with no stack traces |
| 13 | PulseCore TS migration | Whole engine ported verbatim (50 exports), with equivalence tests against the original engine |
| 14 | GitHub Actions | `ci.yml`: build and test only, on MariaDB 10.6 and 10.11; no deployment |
| 15 | Synthetic fixtures | Synthetic MIS workbook generator (MIS layout, red holiday headers, formulas, weekend Idle, fake Info sheet) and a guarded synthetic DB seed |

## 2. Repository structure

```
apps/server/        Express API (config, logger, db, health routes, error handler) + tests
apps/web/           React SPA: components (Header, Nav, Legend, HealthBadge, WorkingDate), pages, styles, assets
packages/core/      PulseCore engine (TS port of prototype app.js lines 1–747) + rule tests
packages/xlsx/      ExcelJS-backed workbook reader with the SheetJS API subset the engine uses + tests
packages/shared/    API types, roles, zod schemas
prisma/             schema.prisma, migrations/20261216064901_init, seed/ (guard + synthetic seed)
tests/support/      legacy-engine loader (private), synthetic MIS generator, comparison helpers
tests/synthetic/    CI-safe pipeline test, seed-guard test
tests/reference/    PRIVATE real-data tests (skip when handoff/ is absent)
tests/e2e/          Playwright shell tests
scripts/            synthetic fixture generator, repository hygiene check
docs/phase-1/       this report + screenshots
.github/workflows/  ci.yml
```

## 3. Files created and modified

- **Created (109 tracked files in total):** everything under `apps/`, `packages/`, `prisma/`,
  `tests/`, `scripts/` and `.github/`. Root config: `package.json`, `package-lock.json`,
  `tsconfig.base.json`, `vitest.config.ts`, `playwright.config.ts`, `prisma.config.ts`,
  `eslint.config.js`, `.prettierrc.json`, `.prettierignore`, `.editorconfig`, `.npmrc`, `.nvmrc`.
  Also this report and three screenshots.
- **Modified:** `.gitignore`, `.env.example`, `CLAUDE.md`, `README.md`, `PROGRESS.md`,
  `DECISIONS.md`, `CHANGELOG.md`, `ARCHITECTURE.md`, `DATABASE.md`, `API.md`, `TEST_PLAN.md`,
  `SECURITY.md`, `DEPLOYMENT.md`, `DEVELOPMENT_PLAN.md`.

## 4. Database schema and migration summary

There is one migration, `20261216064901_init`, with 16 application tables:

- **Access:** `users`, `sessions`, `user_preferences`, `report_access`, `rate_limits`.
- **Master data:** `clients` (`archived_at`), `resources` (`version` and `alloc_version`, JSON skill
  lists, `edited` map, no contact fields), `projects` (`match_key` unique, close fields),
  `project_owners`.
- **Planning:** `allocations` (`seq` order, override by/at/reason), `holidays`, `settings`.
- **Import and audit:** `imports` (metadata only, per B-09), `snapshots`, `activity_log` (with
  `reason` and `request_id`), `meta` (`data_version`).

Hand-written CHECK constraints:
- Booking end ≥ start; `pct` between 1 and 100.
- A client booking needs a client.
- An override needs its user and reason.
- Hex colours on clients and projects; non-negative headcount.
- Project end ≥ start; exit date ≥ joining date.

Other database rules:
- **Foreign keys are RESTRICT**, so referenced rows can't be hard-deleted.
- Calendar dates use `DATE`; timestamps use `DATETIME(3)` in UTC; text is utf8mb4.

What has been verified:
- The migration applies to MariaDB 10.11 locally.
- CI runs it on 10.6 and 10.11.
- The CHECK constraints reject invalid rows, and the foreign keys block deleting a person who has bookings.
- The synthetic seed loads 40 people, 5 clients, 6 projects, 209 booking ranges and 1 holiday through the real import pipeline.

## 5. Application shell screenshots

`docs/phase-1/shell-light.png`, `shell-dark.png` (1440×900) and `shell-tablet.png` (900 px, collapsed nav).
They were taken from the production build served by Express, with no console errors or CSP violations.

## 6. Test results (2026-12-16, Node 22.23.5, MariaDB 10.11.14)

| Suite | Result |
|---|---|
| Unit: core rules 28, xlsx reader 4, synthetic pipeline 5, seed guard 2, server 14 (incl. readiness against a real DB) | **53 passed** |
| Private reference and equivalence | **25 passed** |
| Playwright e2e (nav, deep links, 404, date bar, theme, security headers, no console errors) | **5 passed** |
| `npm run lint`, `format:check`, `typecheck`, `build` | clean |
| CI without the handoff package | reference tests skip (25 skipped) and everything else runs |

CI has not run on GitHub yet, because nothing from Phase 1 has been pushed.

## 7. Original vs TypeScript calculation comparison

**Reference baseline (8 Dec 2026 MIS files, same reference dates).** The TypeScript engine plus the
ExcelJS reader reproduce `expected-2026-12-08.json` **exactly** (deep equality, including the
independent raw-planner count and the producer and lead project counts):

| Figure | Expected | TS engine |
|---|---|---|
| Resources | 105 | 105 |
| Individual calculation failures | 0 | 0 |
| Booked / idle / leave / training today | 92 / 8 / 5 / 0 | 92 / 8 / 5 / 0 |
| Artist average load | 61% | 61% |
| Animator average load | 74% | 74% |
| Producer and lead project counts | as in the JSON | identical |

**Legacy oracle.** The original `app.js` engine is loaded from the private handoff workspace and
run side by side with the port on identical inputs:

- Both real MIS pairs (3 Nov and 8 Dec), compared step by step:
  - `parsePlanner`, `parseRunning`, `incomingFrom` and `mergeImport`.
  - The full day matrix for every person.
  - Metrics, status, availability, segments, week grid and ranges for every person and day.
  - Warnings and project staffing.
  - Snapshots and cell decoding.
  - 600 seeded allocation proposals per pair, through every mode (replace, keep both, training replace and so on).
- A second import (3 Nov state, then the 8 Dec files) with manual edits and conflicts, plus the
  grid and master diffs.
- Five synthetic seeds.
- Export parity: the port exports every function the original does.

**There are zero differences anywhere.** The original engine stays in `handoff/` as the
regression reference, and the X1–X12 discrepancies are preserved as-is.

## 8. Dependency security report

| Item | Finding | Action |
|---|---|---|
| SheetJS `xlsx` 0.18.5 (npm) | 2 high, unresolved (GHSA-4r6h-8v6p-xvw6, GHSA-5pgg-2g8v-p4x9) | **Not used.** Patched builds exist only on the vendor CDN, which this environment blocks. I didn't bypass that. **ExcelJS 4.4.0** behind `@pulse/xlsx` instead (T-13), proven equivalent above |
| `unzipper` ≤ 0.12.4 (via ExcelJS) | high, GHSA-2756-j7rr-9464 | `overrides` → 0.12.5 |
| `uuid` (via ExcelJS) | moderate | `overrides` → 11.1.1 |
| `effect` ≤ 3.22.0 (via Prisma CLI) | high, GHSA-7589-6fvf-x4pw | `overrides` → 3.22.6 (migration tooling only) |
| `glob` ≤ 14.0.5 (via ExcelJS → archiver; 5 entries in the audit) | moderate, GHSA-c6wh-w8c3-cv3g | Accepted for now: only on the zip-*writing* path, and user input never reaches glob. Re-check in Phase 5 |
| Totals | `npm audit`: **0 critical, 0 high, 5 moderate** | CI fails on any high or critical |

Integrity measures:
- Exact versions everywhere.
- The committed `package-lock.json` has integrity hashes, and CI installs with `npm ci`.
- No CDN at runtime.
- The branding PNGs had embedded content-credential metadata, which I stripped before committing.

## 9. Confidentiality check

- `handoff/`, the ZIP, MIS workbooks, `seed.js`, `Pulse.html` and the expected JSON are git-ignored
  and not tracked. `scripts/check-repo-hygiene.sh` enforces this locally and in CI.
- I scanned every staged diff against the list of names that appear in the handoff. The scan found
  two real client names in test strings; I replaced them with synthetic names before committing.
  The final scan is clean.
- All fixtures are synthetic. The Info-sheet contact values in the generator are fake and are tested
  to never come out of the parser.

## 10. Outstanding decisions

**Technical (owner to confirm):**
- T-13: ExcelJS replaces SheetJS.
- Accepting the 5 moderate `glob` advisories until Phase 5.
- T-17: path routes instead of hash routes.
- T-18: theme isn't saved until Phase 2.

**Business:**
- Needed for Phase 2:
  - B-15a: the exact Google Workspace domains.
  - B-21: can an admin grant the override permission to individual Leads or Producers?
  - B-22: first-admin bootstrap through the `BOOTSTRAP_ADMIN_EMAILS` environment variable.
- Needed later: B-01, B-02, B-07, B-08, B-10, B-11, B-14, B-16 to B-19.
- **Discrepancy matrix X1–X12:** in `DECISIONS.md`, with recommendations. None of them blocks Phase 1.

## 11. Hosting compatibility status

- **Runtime:** Node 22 or 24 LTS (engines `^22.12.0 || ^24.0.0`). Prisma 7 runs with no native
  runtime binaries.
- **Migrations:** the migration CLI needs a native schema-engine binary. If the host can't run it,
  apply the plain SQL files.
- **Database:** MariaDB 10.6 or newer.
- **Process:** one Node process, Passenger-compatible start (`node apps/server/dist/index.js`, `PORT`).
- **Memory:** about 512 MB.
- **Not yet known:** all GoDaddy specifics (11 questions in `DEPLOYMENT.md`). No deployment
  configuration is final.

## 12. Git commit summary (local, not pushed)

```
71dd86c chore: npm workspaces monorepo, TypeScript, ESLint, Prettier and Vitest setup
a2c9838 feat(core): TypeScript port of the PulseCore engine with legacy-equivalence tests
80858d6 feat(shared): shared API types, roles and zod input schemas
8f8431b db: MariaDB schema and initial migration, guarded synthetic seed
26c28a0 feat(server): Express API foundation with health checks, logging and error handling
e27a33a feat(web): React + Vite application shell with the Pulse design system
8afa53d ci: build-and-test workflow and repository hygiene check
(+ docs commit for this report and the documentation updates)
```

## 13. Phase 2 proposal: authentication, users and permissions

1. **Sign-in:** Google OIDC with `openid-client` (authorization code + PKCE + state + nonce).
   - Accept only verified e-mails in `GOOGLE_ALLOWED_DOMAINS` (checking the `hd` claim and the
     e-mail domain) that belong to an **active, administrator-approved** user. Everyone else gets
     a "request access" page.
2. **First admin (B-22):** `BOOTSTRAP_ADMIN_EMAILS` is honoured only while no admin exists. No
   names or e-mails in the code (B-06). Multiple admins are supported.
3. **Sessions:**
   - Stored in MariaDB (`sessions` table), in an httpOnly, Secure, SameSite=Lax cookie.
   - The session id is regenerated at login.
   - Idle timeout of 8 h and absolute timeout of 7 days.
   - Logging out, or an admin deactivating a user, ends all of that user's sessions.
4. **CSRF:** a synchronizer token sent in the `X-CSRF-Token` header, plus an Origin check.
   **Rate limits** are stored in the database (strict on auth, general on the API).
5. **Permission map** in `@pulse/shared`, enforced by middleware and inside services:
   - Admin: everything, including users and settings.
   - Manager: all planning, plus conflict overrides.
   - Producer (B-04): views studio-wide availability and books onto projects assigned to them. They
     can't change another producer's bookings.
   - Lead (B-03): books onto their assigned projects within their resource scope. No override unless
     granted (B-21).
   - MIS: import and export.
   - Viewer: read only.
   - Executive reports (B-05): a separate `report_access` grant for the CEO and VP Ops.
   - Idle analysis visible to every role (X5).
   - Overrides (X7): the permission is checked, and the reason is mandatory and audited.
   - Project-assignment checks use `projects.producer_user_id` and `project_owners.user_id`. Linking
     MIS names to user accounts is an admin task.
6. **API:** `GET /api/me`, `PUT /api/me/preferences`, user admin (`/api/users` for invite, approve,
   role change, deactivate, report-access grant), and an activity-log service that every later write
   uses (one transaction, version check, audit row).
7. **Web:** sign-in and access-request pages, the signed-in user in the header, a sign-out control,
   and the admin "Users and access" screen. Theme and working date are saved per user.
8. **Tests:** a role × endpoint permission matrix, session expiry and rotation, CSRF, rate limits,
   domain and approval checks (with a mocked OIDC provider), and Playwright sign-in through a test-only
   provider stub that is never built into production.
