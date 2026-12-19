# CLAUDE.md — ZVKY PULSE

Standing instructions for every Claude session on this repository. Read this file,
then `PROGRESS.md` and `DECISIONS.md`, before doing anything else.

## What this project is

ZVKY PULSE is the internal resource planning, allocation, studio capacity, MIS and
executive reporting application of ZVKY Design Studio Private Limited. A functional
prototype exists in the **PULSE developer handoff package** (ZIP). This repository
turns that prototype into a secure, multi-user production web application.

The prototype is the reference for UI/UX, branding, navigation, features, business
rules, calculations, MIS import/export, reporting and acceptance criteria.

**Domain in one paragraph.** Every week MIS sends two Excel files: a *Studio Planner* (one row
per artist, one column per calendar day; each cell is a client name, `Idle`, `Leave`, a training
or internal label) and a *Running Project List* (projects per producer and lead). Pulse turns them
into booking ranges per person and computes a **day matrix** (one status per person per day: Off,
Booked, Internal, Idle, Leave, Training, Not booked, Not active), from which every count, load %,
availability, warning, report and MIS export is derived. ~105 artists are *resources* (they do not
log in); users are the owner/admin, managers, producers, leads, MIS and viewers. Long term Pulse
owns the bookings and exports the MIS-format files. Artists' contact details are **never** stored.

**The handoff package** lives unpacked in git-ignored `handoff/PULSE-developer-handoff/`
(not in the repo; ask the owner for the ZIP if absent). Key files: `docs/04-business-rules.md`
(every formula), `docs/05-mis-import.md`, `docs/06-mis-export.md`, `docs/07-users-and-permissions.md`,
`docs/10-acceptance-tests.md`, `prototype/src/app.js` (lines 1–747 = PulseCore engine),
`reference/run-reference.js` + `expected-2026-12-08.json` (golden figures). Phase 0 audit:
`docs/phase-0/PHASE0_REPORT.md`.
**Preserve all approved functionality. Never remove, simplify or redesign a feature
without the owner's written approval** (record approvals in `DECISIONS.md`).

## Mandatory stack (do not substitute)

| Layer | Choice |
|---|---|
| Frontend | React + TypeScript + Vite |
| Backend | Node.js + Express (TypeScript) |
| Database | MariaDB |
| ORM | Prisma 7, `mysql` provider + `@prisma/adapter-mariadb`, behind a repository layer (Prisma 6 fallback if host Node < 20.19) |
| Auth | Google Workspace OAuth 2.0 / OIDC, invite-only, domain per B-15 |
| Tests | Vitest (unit/integration), Playwright (end-to-end) |
| Source control | GitHub private repo `sales6565/zvky-pulse` |
| Hosting | GoDaddy Node.js hosting + MariaDB, deployed from GitHub Actions |

Forbidden: PostgreSQL, Supabase, Firebase, browser `localStorage`/`sessionStorage`
as a data store, any runtime dependency on Claude or another AI API.

## Hard rules

1. **Phase gates.** Work only inside the phase the owner has approved (see
   `PROGRESS.md`). At the end of a phase, report: completed work, files changed,
   test results, known issues, decisions needing approval, commit summary, next
   steps — then stop and wait for approval.
2. **Local commits are fine. Push, merge to `main`, and any deployment each need the
   owner's explicit approval** in the current conversation; approval for one does not cover
   the next. Review the complete staged diff before every push.
3. **Never commit secrets or confidential data:** `.env*` (except `.env.example`),
   credentials, OAuth secrets, API keys, SSH keys, database dumps/backups, MIS
   Excel files, the handoff ZIP or anything copied from `handoff/` (seed.js, Pulse.html,
   expected JSON, the docs verbatim), and **real names of staff, stakeholders or clients** —
   in code, tests, fixtures, comments, docs or commit messages. Refer to people by role and
   to clients as "Client A/B". Check `git diff --cached` before every commit and grep it for
   names from the handoff. Development and CI use **synthetic data only**
   (`prisma/seed/` generates it); a pseudonymised MIS fixture only if B-12 is approved.
4. **No undocumented business assumptions.** If a rule is not in the handoff
   spec, add it to `DECISIONS.md` as *Open* and ask. Do not guess.
5. **Calculations.** Port PulseCore (`app.js` lines 1–747) into `packages/core` as pure
   TypeScript with **no behaviour change**. It must reproduce `expected-2026-12-08.json`
   (105 people, 0 failures — the Phase 0 baseline) and match the original engine on identical
   inputs (legacy-oracle tests). Known spec/engine discrepancies (X1–X12 in `DECISIONS.md`)
   are not "fixed" without an owner decision.
5a. **Excel.** Read MIS files only through `@pulse/xlsx` (ExcelJS 4.4.0 adapter exposing the SheetJS
   subset the engine uses, incl. header fills: red header = holiday) — DECISIONS T-13. Do not add
   SheetJS from npm (0.18.5 has unresolved high advisories) and do not bypass network policy to fetch
   it. Write MIS files with ExcelJS. Never read the Info sheet's contact columns. Never persist raw
   uploads (B-09): process in memory, delete temp files even on failure, keep metadata only.
5b. **Dependencies.** Exact versions (`.npmrc save-exact`), lockfile committed, `npm audit
   --audit-level=high` must pass (CI). Patched transitive versions are pinned in root `overrides`;
   record each override in DECISIONS.
6. **Server is the authority.** All permission checks, validation and
   calculations that affect stored data run on the server. The client may
   duplicate them for UX only.
7. **Every write** goes through a service function that: validates input (zod),
   checks the role, runs in a DB transaction, checks the row `version` (optimistic
   locking), and writes an `activity_log` row in the same transaction (`services/audit.ts` `writeAudit`,
   sanitised values; outcome success/failure/denied).
8. **Migrations are forward-only** in production (`prisma migrate deploy`). Never
   run `migrate dev`, `db push` or `migrate reset` against staging/production.
   Never edit a migration that has been applied anywhere shared.
9. **Never overwrite production data** in a deployment. Seeds run only in local
   and test databases (guarded by `NODE_ENV` and a DB-name check).
10. Keep the docs current: update `PROGRESS.md` at the end of each work session,
    `DECISIONS.md` when anything is decided, `CHANGELOG.md` per release,
    `DATABASE.md`/`API.md` when schema or endpoints change.

## Product rules that are easy to get wrong
- Weekends/holidays are **never** idle (MIS writes "Idle" in weekend cells). Leave, training and
  internal are never idle. "Not booked" is available but **not** idle.
- Booked count = client + internal. Load % = (booked + internal) ÷ scheduled days; averages are
  the mean of per-person %. Animator = primary skill matches `/anim/i`.
- Idle ranges always yield; leave sits on top of bookings without deleting them.
- Imports never overwrite fields a user edited (`edited` map) and keep manual ranges.
- Colours are fixed: booked green, idle red, training orange, leave grey; no client may use
  red/orange. Nav stays at 8 items.

## Auth and permissions (Phase 2) — do not weaken
- Permission checks use `packages/shared/src/permissions.ts` (`can`, `canEditBooking`, `canOverrideConflict`,
  `canEditLeave`, `canManageUser`) on the **server**: `requireAuth` / `requirePermission` middleware plus checks
  inside services. The UI only hides what the server would refuse. Access is reloaded on every request.
- Every non-GET `/api` call needs `X-CSRF-Token` + matching `Origin`. Never add a state-changing GET.
- Conflict override (B-21) needs `bookings.override` **and** edit rights, explicit confirmation, a reason and an
  audit row with the original conflict and resulting allocation. Off by default for producers and leads.
- Never store Google access/refresh tokens; never log session ids, CSRF tokens, nonces, verifiers or secrets
  (`sanitize` in `services/audit.ts` drops them; keep it that way).
- Never hard-code domains, e-mails or names. First admin only via `BOOTSTRAP_ADMIN_EMAILS` (B-22).
- The mock identity provider (`AUTH_MOCK_ENABLED`) is for dev/tests only and must stay refused in production.
- Users (logins) and resources (studio people) are separate tables; link via `users.resource_id` only.
- No hard deletes of people or projects (deactivate / close).

## Planning writes (Phase 3) — do not weaken
- Booking changes are built with the engine (`findConflicts`, `applyAllocation`) and judged in
  `services/booking-plan.ts` `assess()`: permission on every changed or added range, scope, past-date policy,
  allowed conflict modes. Anything needing a decision → 409 `NEEDS_CONFIRMATION` with the plan; save only with
  `confirm: true` (+ mode, reason). Never save silently over client work (X1).
- Lock person rows in sorted id order (`SELECT … FOR UPDATE`) and check `alloc_version`; multi-person writes are
  all-or-nothing. Master data uses row `version`. No last-save-wins (X12).
- New client work must name an open project (B-01); historical client-level ranges stay until mapped by someone
  with `bookings.edit_any` (P-11). Training/idle/internal need `bookings.edit_any` (P-12).
- "Today"/"past" use the `studioTimeZone` setting (Asia/Kolkata); past changes need `bookings.edit_past` and a
  reason ≥ 10 characters (B-27). Overrides need `bookings.override` + a reason (X7).
- Employee IDs: unique, registered for ever in `resource_emp_ids`, never reused; `TMP-` is reserved for
  system temporary IDs (B-24). Joining/exit dates bound bookings (X3/X4).
- No hard deletes: resources → mark as left; projects → close/archive/reopen; clients → archive.

## Planning screens (Phase 4) — do not weaken
- Every planning figure on every screen comes from `@pulse/calc` (`packages/calc`, re-exported by `apps/web/src/lib/calc.ts`) on the one engine matrix
  (`data/studio.tsx`). Never add a screen-specific formula; a private reference test pins the module to the baseline.
- Training/internal/idle and set day status: `bookings.edit_any`, or `bookings.edit_team` with the person in one of
  the user's explicitly assigned teams (P-12/P-21). Leave sits on top of bookings and never removes them.
- Holidays: `holidays.edit`; past dates also need `bookings.edit_past` + reason; removed dates go to `removedHolidays`.
- UI preferences (working date, theme, chart style, sound) are server-side (`/api/me/preferences`), never browser storage.
- Grid actions reuse the server's `NEEDS_CONFIRMATION` plan (`ConfirmWrite`); the browser never decides a write.

## MIS import and export (Phase 5) — do not weaken
- Import = preview, then apply. Nothing is saved at upload. Apply re-runs `mergeImport` on current data after locking
  people in id order, checks the preview fingerprint (409 `PREVIEW_STALE`), applies once, all-or-nothing
  (`services/mis/import-service.ts`). Never add an "undo import" or rollback in the interface.
- Every upload passes `@pulse/xlsx` `inspectZip` (size, bomb, entries, macros) before ExcelJS; files stay in memory,
  are never written to disk or stored; only metadata, sanitised preview data (until apply/expiry) and snapshots.
- Imports never overwrite `edited` fields or Pulse-made bookings without a listed decision, never deactivate people
  or archive projects unless the user ticks it, never touch users/permissions/audit/settings, and never bypass
  past-date (`bookings.edit_past` + reason) or permission rules (P-33, P-42). MIS ranges are replaced only inside the
  new planner's window (P-32).
- Export (`mis.export`) keeps the exact MIS layout (doc 06); text is written as text with the formula guard
  (`safeText`, P-37). The MIS colour rules are data (`misFormat` setting, P-31) — never commit the prototype's MIS_FMT
  block (real client names).
- MIS export acceptance is not claimed until the MIS team reviews a generated workbook (B-08). Open: P-44, P-45.
- MIS DB tests must leave the seed intact: use `test/support/planning-tables.ts` (backup/wipe/restore).

## Reports and administration (Phase 6) — do not weaken
- The executive report (screen data, print/PDF, Excel, access list) is served only to users on `report_access`,
  checked on the server every request. The admin role never bypasses it and nobody changes their own access (P-48).
  Report figures come from `@pulse/calc` `executiveReport` — never a separate formula.
- PDF is the browser's print of the report pages (P-46); do not add a server PDF renderer or headless Chromium
  without approval. Excel text goes through `safeText`; no formulas.
- The activity log is read-only: never add an update/delete route. Filters stay bounded (P-50).
- Organisation settings: only the keys in `services/settings.ts` are editable (validated, version-checked, audited);
  calculation rules stay read-only; never store or show secrets there. Personal preferences stay per user (P-49).
- Imported client bookings reuse only person-confirmed project mappings (`mapping_source`, P-45); ambiguous
  holidays and missing-project closures need explicit confirmation (P-44, P-35).

## Hardening and operations (Phase 7) — do not weaken
- Feature freeze since Phase 7: only security fixes, calculation defects, data-loss fixes, completion of approved
  features or acceptance blockers. Everything else goes to the post-launch backlog (ask first).
- Route-level refusals are audited (`services/refusal-audit.ts`, `access.denied`, de-duplicated and capped). Never
  record request bodies, cookies or tokens there. New routes need a row in `apps/server/test/authz-matrix…` (the test
  fails for unknown routes) — regenerate `docs/phase-7/AUTHZ_MATRIX.md` with `AUTHZ_MATRIX_OUT`.
- Check permission **before** validating input on admin/settings routes (a refused user must get 403, not 422).
- Locking a settings row: make sure it exists first (`ensureListRows` / `createMany skipDuplicates` with the
  default value at version 0) — `FOR UPDATE` on a missing row locks nothing (S7-01). List defaults = engine defaults.
- `/api/state` is cached per data fingerprint (`services/state.ts`). Any new table or column the state reads must be
  added to `stateFingerprint`, or screens will show stale data.
- DB CHECK constraints guard booking dates, allocation % and versions (migration `20261218090000_…`); keep them.
- Retention (`npm run retention`): dry run by default; audit/import/snapshot deletion stays blocked until the owner
  approves B-19 (`RETENTION_POLICY_APPROVED=true`). Never delete bookings, people, projects or clients.
- `prisma` is a runtime dependency (migrate deploy on the server); `prisma.config.ts` must not import dev-only packages.
- Backups: `scripts/db-backup.sh` (encrypted, verified, rotated), `db-restore.sh` (empty target or `--replace`;
  non-test names need `RESTORE_CONFIRM`). Never run them against production without the owner's approval.
- Accessibility sweep (`tests/e2e/zzzzz-a11y.spec.ts`) fails on critical/serious findings, colour contrast included
  (P-54 done). Text in status colours uses the `--booked-ink`/`--idle-ink`/`--training-ink` tokens, never the fill
  tokens; text on client colours uses `readableInk` (`apps/web/src/lib/ink.ts`). Fonts are self-hosted OFL packages.

## Staging and deployment (Phase 8) — do not weaken
- Phase 8B (real staging deployment) and every deployment need the owner's explicit approval; production has no
  workflow job. `docs/phase-8/deploy-staging.workflow.yml` stays outside `.github/workflows/` until approved.
- Staging and production set `EXPECTED_DATABASE_NAME`; never remove that guard to make a start-up work.
- Staging uses `NODE_ENV=production`, live Google only, synthetic data; no real MIS data until the owner approves.
- Host-dependent commands in the runbook stay marked PENDING until the hosting answers exist; do not guess them.
- Secrets live only in the host (panel variables or a mode-600 env file) and GitHub Environment secrets for the
  SSH key; never ask for them in chat.

## Repository layout

```
apps/web/          React + Vite SPA (ports the prototype UI)
apps/server/       Express API; also serves apps/web/dist in production
packages/core/     PulseCore engine: verbatim TS port of app.js 1–747 (no Prettier, relaxed lint)
packages/xlsx/     ExcelJS-backed reader with the SheetJS API subset the engine uses
packages/shared/   Shared types and zod schemas (API contracts)
packages/calc/     Screen calculations + executive report on the engine matrix (browser and server)
prisma/            schema.prisma, migrations/ (forward-only), seed/ (synthetic only, guarded)
tests/support/     handoff loader (legacy engine), synthetic MIS generator, comparison helpers
tests/synthetic/   CI-safe pipeline tests on synthetic MIS data
tests/reference/   PRIVATE real-data tests: baseline + legacy equivalence (skip without handoff/)
tests/e2e/         Playwright suites against the built app
scripts/           fixtures, repo hygiene check; later build, backup, restore, deploy helpers
docs/              phase reports (docs/phase-0 … docs/phase-8), uat/, operations/ runbooks
.github/workflows/ ci.yml (build + test only); deploy workflows arrive in Phase 8
handoff/           LOCAL ONLY, git-ignored: unpacked handoff package
```

## Branching and commits

- `main` = production-ready, tagged `vX.Y.Z` on release. Protected.
- `develop` = integration branch.
- `feature/<phase>-<topic>` off `develop`; Claude cloud sessions may be required to
  use a `claude/...` branch — follow the session's branch instruction.
- Conventional commits: `feat(scope): ...`, `fix:`, `chore:`, `docs:`, `test:`,
  `refactor:`, `db:` (migrations).

## Commands

```
npm ci                      install all workspaces
npm run db:generate         generate the Prisma client (also part of build)
npm run dev                 web (Vite :5173, proxies /api) + server (tsx watch :3000)
npm run lint && npm run format:check && npm run typecheck
npm test                    Vitest: unit + synthetic + (private) reference projects
npm run test:reference      private real-data tests only (needs handoff/)
npm run test:e2e            Playwright against the built server (run npm run build first)
npm run build               prisma generate, core/xlsx/shared, web (Vite), server (tsc)
npm start                   node apps/server/dist/index.js (serves API + SPA)
npm run db:migrate:dev      local only (needs SHADOW_DATABASE_URL)
npm run db:migrate:deploy   staging/production (forward-only)
npm run db:seed [-- --reset] local/test only (DB name must end _dev/_test/_local)
bash scripts/check-repo-hygiene.sh   confidential-file check (also in CI)
npm run admin:recover -- --email x@domain --name "N" [--confirm]   server-console admin recovery (built; needs npm run build)
npm run retention [-- --apply --operator "N"]   retention dry run / apply (built; deletion of audit etc. blocked until B-19)
bash scripts/build-release.sh       versioned release tarball + SHA-256, verified with production deps (VERIFY_DATABASE_URL=_test)
bash scripts/db-backup.sh | db-backup-verify.sh | db-restore.sh   backups (docs/operations/BACKUP_AND_RESTORE.md)
LOAD_DATABASE_URL=…_test npx tsx scripts/load-test.ts   load test (built server; synthetic)
UPGRADE_DATABASE_URL=…_test npx tsx scripts/migration-upgrade-check.ts --from <ref>   migration upgrade check
```

Server DB integration tests run only when `TEST_DATABASE_URL` is set (a migrated `_test` database).
E2E also needs it (or `E2E_DATABASE_URL`): it resets that database's auth tables and signs in through the mock
identity provider. Local sign-in without Google: see `.env.example` (mock section).
Before every commit: grep the staged diff for real names from the handoff (keep a local, git-ignored
name list outside the repo, e.g. in the session scratchpad).

## Where things are documented

`README.md` setup · `ARCHITECTURE.md` design · `DATABASE.md` schema ·
`API.md` endpoints · `SECURITY.md` controls · `DEPLOYMENT.md` GoDaddy, backup,
rollback · `TEST_PLAN.md` tests · `DEVELOPMENT_PLAN.md` phases ·
`PROGRESS.md` status · `DECISIONS.md` decisions and open questions ·
`docs/phase-0/PHASE0_REPORT.md` the audit · `docs/phase-7/` security review, parity, load, readiness ·
`docs/uat/` acceptance · `docs/operations/` backup/restore and troubleshooting.
