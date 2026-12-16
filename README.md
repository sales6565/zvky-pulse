# ZVKY PULSE

Internal resource planning, allocation, studio capacity, MIS and executive reporting
for ZVKY Design Studio Private Limited. Private repository — internal use only.

**Status:** Phase 3 (resources, clients, projects, allocations) complete, awaiting owner approval. See `PROGRESS.md`.

Stack: React + TypeScript + Vite · Node.js + Express · MariaDB · Prisma 7 ·
Google Workspace sign-in (Phase 2) · Vitest + Playwright · GoDaddy Node.js hosting.

Start here: `CLAUDE.md` (working rules), `PROGRESS.md` (status),
`DEVELOPMENT_PLAN.md` (phases), `ARCHITECTURE.md`, `DECISIONS.md`.

## Local setup

Requirements: Node.js 22 LTS (≥ 22.12) or 24 LTS, a local MariaDB ≥ 10.6.

```bash
npm ci
cp .env.example .env        # then edit the database URLs
```

Create three local databases (`pulse_dev`, `pulse_test`, `pulse_shadow`) and a user with rights on
them, then:

```bash
npm run db:migrate:deploy   # apply migrations to DATABASE_URL
npm run db:seed             # synthetic studio (local/test databases only)
npm run dev                 # web on http://localhost:5173, API on :3000
```

Signing in locally without Google: enable the built-in mock identity provider in `.env` (see the
"LOCAL DEVELOPMENT / TESTS ONLY" block in `.env.example`), then sign in as the `BOOTSTRAP_ADMIN_EMAILS`
address — that account becomes the first Super Administrator. The mock cannot run in production.

Production-style run: `npm run build && npm start` (one Node process serving SPA + API on `PORT`).
Google Workspace setup and the first administrator: `DEPLOYMENT.md`.

## Tests

```bash
npm test                    # unit + synthetic; server DB tests need TEST_DATABASE_URL
npm run test:e2e            # Playwright, after npm run build; needs TEST_DATABASE_URL (a *_test DB)
npm run test:reference      # private real-data tests; need the handoff package in handoff/
```

The synthetic seed puts bookings in March–April 2027: set the header date to e.g. 10 Mar 2027 to explore
the Resources and Projects screens with data.

The handoff package and all real MIS data stay outside Git (`handoff/` is ignored).
