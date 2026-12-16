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
**Preserve all approved functionality. Never remove, simplify or redesign a feature
without the owner's written approval** (record approvals in `DECISIONS.md`).

## Mandatory stack (do not substitute)

| Layer | Choice |
|---|---|
| Frontend | React + TypeScript + Vite |
| Backend | Node.js + Express (TypeScript) |
| Database | MariaDB |
| ORM | Prisma, `mysql` provider + `@prisma/adapter-mariadb` driver adapter |
| Auth | Google Workspace OAuth 2.0 / OIDC, `zvky.com` domain only (pending D-03) |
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
2. **No push, no deploy without explicit approval** in the current conversation.
   Approval for one push does not cover the next.
3. **Never commit secrets or confidential data:** `.env*` (except `.env.example`),
   credentials, OAuth secrets, API keys, SSH keys, database dumps/backups, MIS
   Excel files, real employee names/emails/salaries/rates, the handoff ZIP or its
   raw seed data. Check `git diff --cached` before every commit. Development and
   tests use **synthetic data only** (`prisma/seed/` generates it).
4. **No undocumented business assumptions.** If a rule is not in the handoff
   spec, add it to `DECISIONS.md` as *Open* and ask. Do not guess.
5. **Calculations.** Reuse the prototype's validated calculation engine; port it
   into `packages/core` as pure TypeScript with no I/O. Every function is covered
   by tests that replay the handoff reference data / acceptance tests.
6. **Server is the authority.** All permission checks, validation and
   calculations that affect stored data run on the server. The client may
   duplicate them for UX only.
7. **Every write** goes through a service function that: validates input (zod),
   checks the role, runs in a DB transaction, checks the row `version` (optimistic
   locking), and writes an `audit_log` row in the same transaction.
8. **Migrations are forward-only** in production (`prisma migrate deploy`). Never
   run `migrate dev`, `db push` or `migrate reset` against staging/production.
   Never edit a migration that has been applied anywhere shared.
9. **Never overwrite production data** in a deployment. Seeds run only in local
   and test databases (guarded by `NODE_ENV` and a DB-name check).
10. Keep the docs current: update `PROGRESS.md` at the end of each work session,
    `DECISIONS.md` when anything is decided, `CHANGELOG.md` per release,
    `DATABASE.md`/`API.md` when schema or endpoints change.

## Repository layout (target — created in Phase 1)

```
apps/web/          React + Vite SPA (ports the prototype UI)
apps/server/       Express API; also serves apps/web/dist in production
packages/core/     Pure TS business logic: calculations, rules, MIS parsing/mapping
packages/shared/   Shared types and zod schemas (API contracts)
prisma/            schema.prisma, migrations/, seed/ (synthetic only)
tests/e2e/         Playwright suites (acceptance tests from the handoff)
scripts/           build, release, backup, restore, deploy helpers
docs/              phase reports and long-form docs
.github/workflows/ ci.yml (every push/PR), deploy-staging.yml, deploy-prod.yml
handoff/           LOCAL ONLY, git-ignored: unpacked handoff package
```

## Branching and commits

- `main` = production-ready, tagged `vX.Y.Z` on release. Protected.
- `develop` = integration branch.
- `feature/<phase>-<topic>` off `develop`; Claude cloud sessions may be required to
  use a `claude/...` branch — follow the session's branch instruction.
- Conventional commits: `feat(scope): ...`, `fix:`, `chore:`, `docs:`, `test:`,
  `refactor:`, `db:` (migrations).

## Commands (available from Phase 1)

```
npm ci                      install all workspaces
npm run dev                 web (Vite) + server (tsx watch) against local MariaDB
npm run lint && npm run typecheck
npm test                    Vitest, all workspaces
npm run test:e2e            Playwright (needs a test DB)
npm run build               builds core, shared, web, server -> dist/
npm run db:migrate:dev      local only
npm run db:migrate:deploy   staging/production
npm run db:seed             local/test only, synthetic data
```

## Where things are documented

`README.md` setup · `ARCHITECTURE.md` design · `DATABASE.md` schema ·
`API.md` endpoints · `SECURITY.md` controls · `DEPLOYMENT.md` GoDaddy, backup,
rollback · `TEST_PLAN.md` tests · `DEVELOPMENT_PLAN.md` phases ·
`PROGRESS.md` status · `DECISIONS.md` decisions and open questions ·
`docs/phase-0/PHASE0_REPORT.md` the audit.
