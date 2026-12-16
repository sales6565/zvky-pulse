# Architecture

Status: **Proposed (Phase 0)** — awaiting owner approval and the handoff audit.

## Overview

```
Browser (React SPA, same origin)
   │  HTTPS, session cookie, CSRF token
   ▼
Node.js process (Express) ─── serves apps/web/dist (static, cached)
   │  /api/*  JSON REST
   │  middleware: helmet → request id/log → session → CSRF → rate limit
   │              → auth (session user) → RBAC → zod validation
   │  routes → services (transactions, version check, audit) → packages/core (pure logic)
   ▼
Prisma Client + @prisma/adapter-mariadb (pure JS driver)
   ▼
MariaDB (app schema, sessions, audit_log, MIS staging)

Google Workspace OIDC  ◄── /api/auth/login, /api/auth/callback
```

## Why this shape

- **One process, one origin.** Fits GoDaddy Node.js hosting (Passenger-style "Node.js
  App" or a small VPS), removes CORS, and lets cookies be `SameSite=Lax`.
- **Pure-JS database driver.** Prisma 7's driver adapter avoids shipping a native
  query engine compiled for an unknown host OS / OpenSSL version.
- **`packages/core` holds the validated calculation engine** ported from the
  prototype, with no I/O. The server uses it as the authority; the client may use
  it for instant previews. Golden tests from the handoff reference data pin its
  behaviour.
- **Stateless app processes.** Sessions and rate-limit counters live in MariaDB, so
  multiple worker processes (Passenger may spawn several) behave correctly.

## Layers

| Layer | Responsibility | Location |
|---|---|---|
| UI | Screens, routing, forms, tables, charts — ported from prototype | `apps/web/src` |
| API client | Typed fetch wrapper, CSRF header, 401/409 handling | `apps/web/src/api` |
| Contracts | zod schemas + inferred types shared by both sides | `packages/shared` |
| Routes | HTTP mapping only | `apps/server/src/routes` |
| Services | Transactions, RBAC detail, optimistic locking, audit | `apps/server/src/services` |
| Domain | Calculations, rules, MIS parsing/mapping | `packages/core` |
| Data | Prisma schema, migrations | `prisma/` |

## Cross-cutting

- **Concurrency:** every editable row has `version`; updates use
  `WHERE id = ? AND version = ?`; zero rows → 409 with the current record so the UI
  can show "changed by X at T".
- **Audit:** `audit_log(actor, action, entity, entity_id, before, after, ip, at)`.
- **Logging:** structured JSON (pino) to stdout and a rotating file if the host
  does not capture stdout; request id on every line; no personal data in logs
  beyond user id.
- **Errors:** one error handler; clients get a code + message, never stack traces.
- **Health:** `GET /api/health` (process up) and `GET /api/health/ready` (DB reachable,
  migrations applied) — no auth, no sensitive detail.
- **Time:** stored UTC, displayed Asia/Kolkata (pending Q-07).

## Out of scope unless approved

Real-time collaboration, background job queues, Redis, microservices, mobile apps,
any AI features.
