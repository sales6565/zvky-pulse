# Decisions

Status values: *Approved* (owner said yes), *Provisional* (owner approved subject to a condition),
*Proposed* (awaiting owner), *Open* (question for the owner/MIS/HR), *Rejected*.
Nothing *Proposed* or *Open* may be treated as settled. No real employee or client names in this
file — use roles and "Client A/B".

## Architecture and process (owner messages, 2026-12-16)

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
| A-20 | Runtime: prefer Node.js 24 LTS or 22 LTS; never an end-of-life Node for production | Approved |
| A-21 | Excel: no library version with known unresolved high-severity vulnerabilities; never bypass network/security restrictions; pin versions and verify integrity; run import-equivalence tests | Approved |
| A-22 | Original JavaScript engine kept as the regression reference (private handoff workspace); port incrementally, no unnecessary rewrite or optimisation; automated equivalence tests between the two engines | Approved |
| A-11 | Internal app only; no client or freelancer access in v1 | Provisional |
| A-12 | Accounts invite-only / administrator-approved | Provisional |
| A-13 | Desktop-first responsive, tablet supported | Provisional |
| A-14 | Preserve the existing Pulse UI/UX, branding and functionality | Provisional |
| A-15 | No salary, cost, billing-rate or financial modules (none exist in the spec — confirmed out of scope by handoff doc 01) | Provisional |
| A-16 | Historical data migration reviewed after the handoff audit → see B-10, B-16 | Provisional |
| A-17 | Prototype vs spec conflicts are documented and decided by the owner | Approved |
| A-18 | Git: local commits OK; push, merge to `main` and production deploy each need owner approval; review staged changes before every push | Approved |
| A-19 | Deployment stays flexible until hosting specs arrive; assume no root/Docker/PM2/Nginx/unrestricted SSH | Approved |

## Business decisions approved (owner message, 2026-12-16, Phase 1 authorisation)

| ID | Decision | Status | Implemented in |
|---|---|---|---|
| B-03 | **Leads** may create and modify allocations for their **assigned projects**, within their authorised resource scope. They must **not** override booking conflicts unless explicitly granted that permission. | Approved | Phase 2 (permissions), Phase 3 (enforcement) |
| B-04 | **Producers** may view studio-wide availability and allocate available resources to **projects assigned to them**. They must not modify another producer's bookings without authorisation. | Approved | Phase 2/3 |
| B-05 | **CEO and VP Operations** get access to executive dashboards, studio capacity, utilisation and management reports. Executive-report access stays **separately configurable** (`report_access` table, not tied to a role). | Approved | Phase 2 (accounts), Phase 6 (reports) |
| B-06 | **Multiple administrators** supported. The secondary admin is nominated later. No names or e-mail addresses hard-coded anywhere (first admin is bootstrapped from configuration, see Phase 2 proposal). | Approved | Phase 2 |
| B-09 | **Do not retain original MIS workbooks.** Keep only: original filename, size, SHA-256 checksum, import date/time, importing user, status, processed record counts, validation errors, conflict-resolution history and relevant sanitised snapshots. Temporary uploads are deleted after processing **including failed imports**. Personal phone numbers and e-mail addresses from MIS files are never persisted. (Resolves X9.) | Approved | Phase 1 (schema: `imports` holds metadata only; reader works in memory), Phase 5 |
| B-12 | **Synthetic or thoroughly anonymised MIS fixtures** approved: replace names, employee IDs, client and project names consistently across files; remove contact information, hidden content and metadata; preserve structure. No confidential commercial allocation data committed without approval. The real-data reference test stays a **private local test**. Phase 1 uses a fully synthetic generator (no real data derived at all). | Approved | Phase 1 |
| B-15 | **Google Workspace OAuth/OIDC** with administrator-approved accounts. Allowed domains configurable (`GOOGLE_ALLOWED_DOMAINS`, later also an admin setting). Exact domains to be supplied by the owner. No external clients or freelancers in v1. | Approved (domains pending) | Phase 2 |
| B-20 | Authorised ZVKY logos, icons and Pulse branding may be committed. Prototype files containing real employee/client data may not. | Approved | Phase 1 (`apps/web/src/assets`, metadata stripped) |

### Principles for discrepancies (owner, 2026-12-16)

1. Projects and resources with historical references are never hard-deleted — archive, deactivate or close.
2. Historical allocations and audit history are preserved.
3. Booking-conflict overrides require explicit authorisation and record user, timestamp and reason.
4. Internal-booking conflict rules are not changed silently.
5. Historical client-level bookings are preserved without inventing project mappings.

## Technical decisions

| ID | Decision | Status |
|---|---|---|
| T-01 | npm-workspaces monorepo: `apps/web`, `apps/server`, `packages/core`, `packages/xlsx`, `packages/shared` | Implemented (Phase 1) |
| T-02 | Keep the prototype's text slug IDs (`r-…`, `c-…`, `p-…`, `a-…`) as `VARCHAR(96)` primary keys, so the engine, imports and snapshots work unchanged | Implemented (Phase 1 schema) |
| T-03 | Prisma 7 (`prisma-client` generator, ESM) + `@prisma/adapter-mariadb` (pure JS driver, no native query engine at runtime) behind a repository layer; fallback Prisma 6 if hosting has Node < 20.19 | Implemented, provisional on hosting (A-10) |
| T-04 | Concurrency: `alloc_version` per resource (guards a person's booking list) + `version` on clients, projects, settings, holidays, users; 409 with "changed by X" | Schema columns in place; enforced from Phase 3 |
| T-05 | Live refresh by polling `GET /api/state?since=<dataVersion>` every 30–60 s (`meta.data_version`) | Proposed (Phase 4) |
| T-06 | Day matrix computed in memory by the engine; no per-day rows stored | Implemented (schema has no day table) |
| T-07 | Executive PDF generated server-side with jsPDF + embedded Unicode font (no headless Chromium) | Proposed (Phase 6) |
| T-08 | ~~SheetJS ≥ 0.20.3 from the vendor tarball~~ **Superseded by T-13.** The patched SheetJS builds are only published on the vendor CDN, which this environment's network policy blocks; it was not bypassed (A-21). | Superseded |
| T-09 | Self-host all libraries and fonts (`@fontsource/*`); no CDN at runtime | Implemented (Phase 1) |
| T-10 | Ported engine is checked against the original `app.js` engine ("legacy oracle") on identical inputs, plus the reference test | Implemented (Phase 1) |
| T-11 | Express 5, zod, helmet, pino; `openid-client` from Phase 2 | Implemented (Phase 1, except OIDC) |
| T-12 | Build in GitHub Actions; deploy a built artefact (no build on the host) | Proposed — depends on hosting |
| T-13 | **Excel reading uses ExcelJS 4.4.0** through `@pulse/xlsx`, a small adapter that exposes exactly the SheetJS API subset the engine uses (`SheetNames`, `Sheets`, `!ref`, `sheet_to_json` with `header:1/raw/defval/blankrows`, `decode_range`, `encode_cell`, cell fill `s.fgColor.rgb`). Formula cells return cached results; dates become 1900 serials; reading is in memory with a size limit and zip-signature check. Verified: reproduces the 2026-12-08 reference baseline exactly and is identical to the original engine + SheetJS on both real MIS pairs. ExcelJS's vulnerable transitive packages are pinned by npm `overrides` (`unzipper` 0.12.5, `uuid` 11.1.1). Writing (Phase 5) also uses ExcelJS. | Implemented (Phase 1) — owner to confirm |
| T-14 | Prisma CLI's transitive `effect` pinned to 3.22.6 by `overrides` (GHSA-7589-6fvf-x4pw, high, fixed > 3.22.0). Dev/migration tooling only. | Implemented |
| T-15 | Allocation order is persisted (`allocations.seq`): the engine is order-sensitive (with a double booking the first range keeps the day's status), so a person's list is stored and returned in exactly the engine's order | Implemented (schema) |
| T-16 | Relations from `allocations` and `projects` use `ON UPDATE RESTRICT` / `ON DELETE RESTRICT` (MariaDB forbids CHECK constraints on columns of FKs with cascading actions, and Restrict also enforces "no hard deletes" at the database level) | Implemented |
| T-17 | The SPA uses path routes (`/dashboard`, `/bookings`, …) instead of the prototype's `#/` hash routes; the server falls back to `index.html` for non-API paths | Implemented |
| T-18 | Theme (light/dark) follows the OS and is toggled in memory in Phase 1; persisted per user in `user_preferences` from Phase 2. Browser storage is not used | Implemented |
| T-19 | Vite 8 (required by `@vitejs/plugin-react` 6), React 19, TypeScript 6.0 (typescript-eslint does not support TS 7 yet), Vitest 5, Playwright 1.63 | Implemented |
| T-20 | `packages/core/src` is excluded from Prettier and has relaxed lint rules so the port stays line-comparable with the original engine | Implemented |

Known tooling quirk: `prisma migrate diff --from-migrations --to-schema` reports a spurious
`ALTER TABLE user_preferences MODIFY prefs JSON NULL` on MariaDB (JSON is an alias of LONGTEXT with a CHECK
constraint, which Prisma introspects inconsistently). The column is identical; ignore it, and never "fix" it
by editing the applied migration.

## Open business decisions

| ID | Question | Ask | Needed by |
|---|---|---|---|
| B-01 | Make bookings project-level going forward (project required for new Pulse allocations)? Historical client-level bookings stay as they are (principle 5) | Owner + MIS | Phase 3 |
| B-02 | Is "Client B" (a planner client) its own client or a sub-brand of "Client A" (where the running list files its projects)? | Owner | Phase 3 |
| B-07 | What does the second table on the MIS Producers sheet mean (currently counted as co-producers)? | MIS | Phase 5 |
| B-08 | MIS sign-off of the export format | MIS | Phase 5 |
| B-10 | Import historical leave from the old Google Sheets leave tracker at go-live? | Owner | Phase 9 |
| B-11 | Half-day leave: keep "counts as working" (engine) or count as 0.5? | Owner | Phase 4 |
| B-13 | Decide the discrepancy matrix below (X1–X12) | Owner | see matrix |
| B-14 | 2027 national holidays and official job titles from HR | Owner / HR | Phase 4 |
| B-15a | The exact Google Workspace domain list | Owner | Phase 2 |
| B-16 | Go-live data: import the latest MIS pair (handoff recommendation) or migrate the prototype seed? | Owner | Phase 9 |
| B-17 | Is `pulse.zvky.com` confirmed; who controls DNS? Staging subdomain wanted? | Owner | Phase 8 |
| B-18 | Backup expectations (acceptable data loss / downtime) and off-server backup location | Owner | Phase 8 |
| B-19 | Data retention for activity log, import records and departed staff | Owner | Phase 6 |
| B-21 | Phase 2: may an administrator also grant a Lead/Producer the "override conflicts" permission per person (B-03/X7)? Proposed: yes, as an explicit per-user permission flag, off by default | Owner | Phase 2 |
| B-22 | Phase 2: bootstrap of the first administrator — proposed: `BOOTSTRAP_ADMIN_EMAILS` environment variable read only while no admin exists | Owner | Phase 2 |

## Prototype vs specification discrepancy matrix (X1–X12)

"Blocks Phase 1?" — none do: Phase 1 contains no business-rule implementation beyond the verbatim engine port,
which keeps the prototype behaviour everywhere (rule 5). The column shows when a decision is needed.

| # | Topic | Prototype behaviour | Specification requirement | Recommended production behaviour | Operational impact | Blocks Phase 1? / needed by |
|---|---|---|---|---|---|---|
| X1 | Internal bookings vs existing work | Internal counts as work: it goes through the conflict dialog (replace / keep both); only **training** always replaces | Doc 04 §7: training **or internal** always replaces existing work | **Keep the engine behaviour** (the validated figures depend on it) and correct the spec. Per principle 4, nothing changes silently; any future change is a separate owner decision with re-baselined figures | None if kept. Changing it would alter booked/load figures and break the reference baseline | No — Phase 3 |
| X2 | Deleting projects | Hard delete; existing bookings become client-level | Doc 07: projects are never hard-deleted | **No hard delete.** "Close" (status Closed + closed_by/at) replaces Delete; bookings keep their project link; closed projects are hidden from pickers but stay in history and reports. DB enforces it (FK RESTRICT) | Producers use Close instead of Delete; nothing is lost | No — Phase 3 |
| X3 | Inactive person who has an exit date | Stays active until the exit date | Doc 04: Inactive ⇒ Not active | **Keep the engine** (exit date wins; without an exit date Inactive ⇒ Not active). Show the exit date clearly on the person | Leavers still count until their last day, which matches how MIS plans notice periods | No — Phase 3 |
| X4 | "Upcoming" status | No effect; only the joining date matters | Status listed in the spec without a stated effect | **Keep**: the joining date drives availability; "Upcoming" is a label. Document it in the tutorial | None | No — Phase 3 |
| X5 | Idle analysis access | Visible to everyone | Doc 07 lists it as a Manager ability, but also says Producers/Leads view everything except the executive report | **Visible to every signed-in role** (read-only); only actions are role-restricted | Producers and leads can find idle people to book (consistent with B-04) | No — Phase 2 (matrix) |
| X6 | "Set day status" | Exists (quick per-day status edit) | Not described in the screens spec | **Keep** (approved prototype functionality), subject to the same permissions and audit as any booking edit | None | No — Phase 4 |
| X7 | Conflict override | Anyone can choose "Keep both" | Brief: "override if authorised" | **Override requires explicit permission** (admins/managers; Leads and Producers only if granted — B-03, B-21). Every override stores user, timestamp and mandatory reason (`allocations.override_by/at/reason`, enforced by a CHECK constraint) and an audit row | Some users must ask a manager to double-book; overrides become traceable | No — Phase 2 (permission) / Phase 3 (flow) |
| X8 | Product name and nav | "Pulse", 8 nav items | Earlier "simplify" feedback asked for "ZVKY Forge" and a shorter nav | **Prototype wins**: "Pulse", 8 items (as built in the Phase 1 shell) | None | No — confirm |
| X9 | Keeping raw MIS files | Not applicable (browser only) | Doc 09: keep every imported workbook as audit trail; docs 03/05: never store contact data | **Resolved by B-09**: metadata, checksum, counts, errors, decisions and sanitised snapshots only; temp files deleted, also on failure | No contact data at rest; re-import needs the original file from MIS | Resolved |
| X10 | Executive report lock | Report locked to named roles | Doc 07: report restricted | **Accept**: the lock protects the report artefact; underlying figures stay visible per role. Access via configurable `report_access` (B-05) | None | No — Phase 6 |
| X11 | Priority numbers in doc 04 §1 | Engine uses internal weights leave 6 > client 5 > internal 4 > training 2 > idle 1 | Doc 04 shows these weights in the same table as status codes, which reads ambiguously | **Documentation fix only**: weights ≠ status codes (`ST` 0–7). No behaviour change | None | No — clarity only |
| X12 | Concurrency scope | Single-user browser app | Handoff schema versions resources only; doc 07 asks for concurrency protection on all edits | **Version every editable entity** (`version` on clients, projects, settings, holidays, users; `alloc_version` per person's bookings); stale writes get 409 with who changed it | Users occasionally reload and redo an edit instead of silently overwriting a colleague | No — schema done in Phase 1; enforced from Phase 3 |
