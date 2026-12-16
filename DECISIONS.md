# Decisions

Status values: *Approved* (owner said yes), *Provisional* (owner approved subject to a condition),
*Proposed* (awaiting owner), *Open* (question for the owner/MIS/HR), *Rejected*.
Nothing *Proposed* or *Open* may be treated as settled. No real employee or client names in this
file — use roles and "Client A/B".

## Approved / provisional (owner message, 2026-12-16)

| ID | Decision | Status |
|---|---|---|
| A-01 | React + TypeScript + Vite frontend | Provisional |
| A-02 | Node.js + Express backend | Provisional |
| A-03 | MariaDB is the production database and, after go-live, the source of truth; MIS import/export retained | Provisional |
| A-04 | Modular monolith; one Node.js app serves frontend and API | Provisional |
| A-05 | GitHub private repo; GitHub-based deployment to GoDaddy | Provisional |
| A-06 | MariaDB-backed sessions | Provisional |
| A-07 | Server-side RBAC | Provisional |
| A-08 | No Redis, Docker or microservices unless technically necessary | Provisional |
| A-09 | Reuse the existing PulseCore calculation engine | Provisional |
| A-10 | Prisma 7 — **only if** compatible with the actual GoDaddy Node/MariaDB versions; do not lock to an incompatible runtime | Provisional |
| A-11 | Internal app only; no client or freelancer access in v1 | Provisional |
| A-12 | Accounts invite-only / administrator-approved | Provisional |
| A-13 | Desktop-first responsive, tablet supported | Provisional |
| A-14 | Preserve the existing Pulse UI/UX, branding and functionality | Provisional |
| A-15 | No salary, cost, billing-rate or financial modules (none exist in the spec — confirmed out of scope by handoff doc 01) | Provisional |
| A-16 | Historical data migration reviewed after the handoff audit → see B-10, B-16 | Provisional |
| A-17 | Prototype vs spec conflicts are documented and decided by the owner | Approved |
| A-18 | Git: local commits OK; push, merge to `main` and production deploy each need owner approval; review staged changes before every push | Approved |
| A-19 | Deployment stays flexible until hosting specs arrive; assume no root/Docker/PM2/Nginx/unrestricted SSH | Approved |

## Technical proposals (from the audit)

| ID | Proposal | Status |
|---|---|---|
| T-01 | npm-workspaces monorepo: `apps/web`, `apps/server`, `packages/core`, `packages/shared` | Proposed |
| T-02 | Keep the prototype's text slug IDs (`r-…`, `c-…`, `p-…`, `a-…`) as `VARCHAR(96)` primary keys — replaces the earlier UUID idea, so the engine, seed and snapshots work unchanged | Proposed |
| T-03 | Prisma 7 + `@prisma/adapter-mariadb` behind a repository layer; fallback Prisma 6 if hosting has Node < 20.19 | Proposed |
| T-04 | Concurrency: `alloc_version` per resource (guards a person's booking list) + `version` on clients, projects, settings, holidays, users; 409 with "changed by X" | Proposed |
| T-05 | Live refresh by polling `GET /api/state?since=<dataVersion>` every 30–60 s | Proposed |
| T-06 | Day matrix computed in memory by the engine; no per-day rows stored | Proposed (handoff recommendation) |
| T-07 | Executive PDF generated server-side with jsPDF + embedded Unicode font (no headless Chromium) | Proposed |
| T-08 | SheetJS ≥ 0.20.3 from the vendor tarball (npm 0.18.5 has two high-severity advisories), committed under `vendor/` with checksum | Proposed |
| T-09 | Self-host all libraries and fonts (`@fontsource/*`); no CDN at runtime | Proposed |
| T-10 | Ported engine is checked against the original `app.js` engine ("legacy oracle") on identical inputs, plus the reference test | Proposed |
| T-11 | Express 5, zod, helmet, `openid-client`, pino | Proposed |
| T-12 | Build in GitHub Actions; deploy a built artefact (no build on the host) | Proposed — depends on hosting |

## Open business decisions

| ID | Question | Ask |
|---|---|---|
| B-01 | Make bookings project-level going forward (project required for new Pulse allocations)? | Owner + MIS |
| B-02 | Is "Client B" (a planner client) its own client or a sub-brand of "Client A" (where the running list files its projects)? | Owner |
| B-03 | Can Leads edit bookings (on their projects), or only view? | Owner |
| B-04 | Can Producers book anyone, or only on their own projects/clients? | Owner |
| B-05 | Do the CEO and VP Ops get logins (Viewer + executive-report access) or only the PDF? | Owner |
| B-06 | Who is backup Admin? | Owner |
| B-07 | What does the second table on the MIS Producers sheet mean (currently counted as co-producers)? | MIS |
| B-08 | MIS sign-off of the export format | MIS |
| B-09 | Store uploaded MIS workbooks? Recommended: no — keep file name, size, SHA-256, preview and decisions only, because the Info sheet holds contact data for ~425 people | Owner |
| B-10 | Import historical leave from the old Google Sheets leave tracker at go-live? | Owner |
| B-11 | Half-day leave: keep "counts as working" or count as 0.5? | Owner |
| B-12 | Approve a pseudonymised copy of the 8 Dec MIS pair as a CI test fixture (real names and contact columns removed) | Owner |
| B-14 | 2027 national holidays and official job titles from HR | Owner / HR |
| B-15 | Which Google Workspace domain(s) may sign in? | Owner |
| B-16 | Go-live data: import the latest MIS pair (handoff recommendation) or migrate the prototype seed? | Owner |
| B-17 | Is `pulse.zvky.com` confirmed; who controls DNS? Staging subdomain wanted? | Owner |
| B-18 | Backup expectations (acceptable data loss / downtime) and off-server backup location | Owner |
| B-19 | Data retention for activity log, import records and departed staff | Owner |
| B-20 | May the ZVKY logo and Pulse icons be committed to the private repo? | Owner |

## Prototype vs specification discrepancies (owner to decide)

| ID | Discrepancy | Recommendation |
|---|---|---|
| X1 | Spec: internal bookings always replace existing work. Engine: internal is "work" (conflict dialog / double booking); only training always replaces | Keep engine behaviour (numbers were validated with it); fix the spec |
| X2 | Spec forbids hard-deleting projects; prototype hard-deletes | Replace delete with Close; allow delete only for projects never booked |
| X3 | Inactive person with exit date stays active until exit date (engine) vs Inactive ⇒ not active (spec) | Keep engine (exit date wins); document |
| X4 | "Upcoming" status has no effect in calculations | Keep (joining date drives it); document |
| X5 | Idle analysis: Manager ability (doc 07) vs "producers view everything except executive report" | Visible to all roles |
| X6 | "Set day status" exists in prototype, not in the screens spec | Keep (it is approved prototype functionality) |
| X7 | Brief: conflict "override if authorised"; prototype: anyone can "Keep both" | Decide with B-03/B-04 |
| X8 | Simplify feedback asked for the name "ZVKY Forge" and a shorter nav; current prototype is "Pulse" with 8 items | Prototype wins ("Pulse", 8 items) |
| X10 | Executive report locked, but its figures derive from data every role can view | Accept: the lock protects the report artefact |
