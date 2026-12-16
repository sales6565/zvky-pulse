# Development Plan

Each phase ends with a report and **waits for owner approval**. Estimates are rough
and will be revised after the handoff audit.

| Phase | Scope | Exit criteria |
|---|---|---|
| 0 | Handoff audit, architecture, CLAUDE.md, docs | Report approved; open questions answered or parked |
| 1 | Monorepo scaffold, CI, lint/typecheck/test tooling, Express + Vite shell serving SPA, Prisma + MariaDB connection, initial schema, synthetic seed, health endpoints, port `packages/core` with golden tests | CI green; core calculations pass all reference cases |
| 2 | Google OIDC login, sessions, users/roles admin, RBAC middleware, CSRF, rate limit, audit log plumbing | Only approved domain users sign in; role matrix tests pass |
| 3 | Resources, clients, projects, allocations — CRUD screens ported from prototype, optimistic locking | Feature parity with prototype for these modules; e2e tests |
| 4 | Dashboard, bookings, studio load, capacity planning views | Numbers match prototype on reference data |
| 5 | MIS import (upload → validate → preview → commit), export, reconciliation | Reference MIS files (anonymised) import and reconcile exactly |
| 6 | Executive reports, admin settings, audit log viewer | Reports match prototype; exports correct |
| 7 | Full test pass, security review, performance (indexes, query counts, bundle size) | No high findings; acceptance suite green |
| 8 | GoDaddy staging: pipeline, env vars, SSL, backups, rollback drill | Deployed via Actions; rollback rehearsed |
| 9 | UAT with ZVKY users on staging | Sign-off list complete |
| 10 | Production deployment, data migration (if any), hypercare | Go-live checklist signed |

## Phase 1 detail (proposed, after approval)

1. Branches: create `develop`; protect `main` (owner to enable in GitHub settings).
2. Workspaces scaffold, TypeScript strict, ESLint + Prettier, Vitest, Playwright.
3. `docker-compose.yml` **for local dev only** (MariaDB 10.6/11.x) — not used in hosting.
4. Express app: helmet, pino, error handler, `/api/health`, static SPA serving.
5. Prisma schema v1 (from audited data model), first migration, synthetic seed.
6. Port calculation engine into `packages/core`; convert handoff acceptance cases
   into Vitest golden tests (anonymised).
7. GitHub Actions `ci.yml`.
8. Update all docs; Phase 1 report.
