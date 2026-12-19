# Decisions

Status values: *Approved* (owner said yes), *Provisional* (owner approved subject to a condition),
*Proposed* (awaiting owner), *Open* (question for the owner/MIS/HR), *Rejected*.
Nothing *Proposed* or *Open* may be treated as settled. No real employee or client names in this
file — use roles and "Client A/B".

## Architecture and process (owner messages, 2026-12-16)

| ID | Decision | Status |
|---|---|---|
| A-01 | React + TypeScript + Vite frontend | Approved (owner, Phase 2 authorisation) |
| A-02 | Node.js + Express backend | Approved (owner, Phase 2 authorisation) |
| A-03 | MariaDB is the production database and, after go-live, the source of truth; MIS import/export retained | Approved (owner, Phase 2 authorisation) |
| A-04 | Modular monolith; one Node.js app serves frontend and API | Approved (owner, Phase 2 authorisation) |
| A-05 | GitHub private repo; GitHub-based deployment to GoDaddy | Provisional |
| A-06 | MariaDB-backed sessions | Approved (owner, Phase 2 authorisation) |
| A-07 | Server-side RBAC | Approved (owner, Phase 2 authorisation) |
| A-08 | No Redis, Docker or microservices unless technically necessary | Provisional |
| A-09 | Reuse the existing PulseCore calculation engine | Approved (owner, Phase 2 authorisation) |
| A-10 | Prisma 7 — **only if** compatible with the actual GoDaddy Node/MariaDB versions; do not lock to an incompatible runtime | Approved subject to hosting compatibility |
| A-20 | Runtime: prefer Node.js 24 LTS or 22 LTS; never an end-of-life Node for production | Approved |
| A-21 | Excel: no library version with known unresolved high-severity vulnerabilities; never bypass network/security restrictions; pin versions and verify integrity; run import-equivalence tests | Approved |
| A-22 | Original JavaScript engine kept as the regression reference (private handoff workspace); port incrementally, no unnecessary rewrite or optimisation; automated equivalence tests between the two engines | Approved |
| A-11 | Internal app only; no client or freelancer access in v1 | Approved (owner, Phase 2 authorisation) |
| A-12 | Accounts invite-only / administrator-approved | Approved (owner, Phase 2 authorisation) |
| A-13 | Desktop-first responsive, tablet supported | Provisional |
| A-14 | Preserve the existing Pulse UI/UX, branding and functionality | Approved (owner, Phase 2 authorisation) |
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
| B-21 | **Booking-conflict override** is a per-user permission (`bookings.override`) granted explicitly by an administrator; **off by default** for producers and leads. Using it (Phase 3) needs explicit confirmation and a mandatory reason, and records the original conflict, resulting allocation, user and timestamp in an audit row. Checked on the server on every request, so revocation is immediate. Phase 2 delivers the permission infrastructure only | Approved (owner, Phase 2 authorisation) | Phase 2 (permission), Phase 3 (workflow) |
| B-22 | **First administrator** from secure server configuration (`BOOTSTRAP_ADMIN_EMAILS`), verified through Google sign-in, only before any administrator was provisioned, concurrency-safe, transactional, audited, disabled for good after success (not re-opened by later deactivations); last active administrator cannot be removed or demoted; setup and recovery documented (`DEPLOYMENT.md`) | Approved | Phase 2 |
| B-23 | Roles: Super Administrator, Management, Producer, Lead, MIS, Viewer with individually configurable permissions and project/resource scopes, enforced on the backend; users are separate from studio resources with an optional link | Approved | Phase 2 |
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
| T-13 | **Excel reading uses ExcelJS 4.4.0** through `@pulse/xlsx`, a small adapter that exposes exactly the SheetJS API subset the engine uses (`SheetNames`, `Sheets`, `!ref`, `sheet_to_json` with `header:1/raw/defval/blankrows`, `decode_range`, `encode_cell`, cell fill `s.fgColor.rgb`). Formula cells return cached results; dates become 1900 serials; reading is in memory with a size limit and zip-signature check. Verified: reproduces the 2026-12-08 reference baseline exactly and is identical to the original engine + SheetJS on both real MIS pairs. ExcelJS's vulnerable transitive packages are pinned by npm `overrides` (`unzipper` 0.12.5, `uuid` 11.1.1). Writing (Phase 5) also uses ExcelJS. | **Approved** (owner, Phase 2 authorisation) |
| T-14 | Prisma CLI's transitive `effect` pinned to 3.22.6 by `overrides` (GHSA-7589-6fvf-x4pw, high, fixed > 3.22.0). Dev/migration tooling only. | Implemented |
| T-15 | Allocation order is persisted (`allocations.seq`): the engine is order-sensitive (with a double booking the first range keeps the day's status), so a person's list is stored and returned in exactly the engine's order | Implemented (schema) |
| T-16 | Relations from `allocations` and `projects` use `ON UPDATE RESTRICT` / `ON DELETE RESTRICT` (MariaDB forbids CHECK constraints on columns of FKs with cascading actions, and Restrict also enforces "no hard deletes" at the database level) | Implemented |
| T-17 | The SPA uses path routes (`/dashboard`, `/bookings`, …) instead of the prototype's `#/` hash routes; the server falls back to `index.html` for non-API paths | **Approved** (owner, Phase 2 authorisation) |
| T-18 | Theme (light/dark) follows the OS until the user chooses; the choice is saved per user in `user_preferences.theme` (`PUT /api/me/preferences`) and applied at sign-in. Browser storage is not used | **Approved**; implemented Phase 2 |
| T-19 | Vite 8 (required by `@vitejs/plugin-react` 6), React 19, TypeScript 6.0 (typescript-eslint does not support TS 7 yet), Vitest 5, Playwright 1.63 | Implemented |
| T-20 | `packages/core/src` is excluded from Prettier and has relaxed lint rules so the port stays line-comparable with the original engine | Implemented |
| T-21 | OIDC with `openid-client` 6.9.1: authorization code + PKCE (S256) + `state` + `nonce`, scopes `openid email profile` only, `prompt=select_account`, `hd` hint when one domain is configured. The ID token's **signature** is additionally verified with `jose` 6.3.1 against the provider's JWKS (RS256, issuer, audience, expiry, 60 s clock tolerance), because openid-client does not re-verify signatures of tokens received directly from the token endpoint. No Google access/refresh token is stored | Implemented (Phase 2) |
| T-22 | Claims accepted only if `email_verified === true`, the `hd` claim **and** the e-mail domain are both in `GOOGLE_ALLOWED_DOMAINS`, and the account exists in `users` (invited/active). Identity key = Google `sub` (stored on first sign-in); a known e-mail presenting a different `sub` is refused (`identity_mismatch`) | Implemented |
| T-23 | Sign-in flow state lives in `auth_flows` (SHA-256 of `state` as key; nonce, PKCE verifier, return path; 10 min, single use, deleted on callback) plus a short-lived `pulse_auth` cookie holding the state. Return path restricted to same-site, non-API paths (no open redirect) | Implemented |
| T-24 | Sessions: 32 random bytes in an HttpOnly cookie (`__Host-pulse_sid`, Secure, SameSite=Lax, Path=/ in production; `pulse_sid` over plain http in development); the database stores only HMAC-SHA256(`SESSION_SECRET`, value). New id at every sign-in (fixation-safe). Idle timeout `SESSION_IDLE_TIMEOUT_MINUTES` (480) and absolute lifetime `SESSION_ABSOLUTE_TIMEOUT_HOURS` (168). User, role, permissions and scopes are re-read from the database on **every** request, so revocations and role changes apply at once | Implemented |
| T-25 | CSRF: per-session random token returned by `GET /api/me`, required in `X-CSRF-Token` on every non-GET API request (timing-safe compare) **and** `Origin` must equal `APP_BASE_URL`'s origin | Implemented |
| T-26 | Rate limiting in MariaDB (`rate_limits`, fixed window, upsert): sign-in starts per IP (`RATE_LIMIT_AUTH_MAX` per `RATE_LIMIT_WINDOW_MINUTES`) and all API calls per IP (`RATE_LIMIT_API_MAX`). No Redis (A-08) | Implemented |
| T-27 | Mock identity provider for local development and automated tests (`AUTH_MOCK_ENABLED`), mounted at `/__mock-idp` on the same origin. The server refuses to start with it when `NODE_ENV=production` (config check) and the mock factory itself throws in production. Production also requires the Google issuer | Implemented |
| T-28 | Permission model: role defaults + per-user **grants** and **withholds** (`user_permissions`); Super Administrator always holds every permission; `settings.manage` is Super-Administrator-only; resource scope `all`/`teams` (lead default `teams`); project scope = explicitly authorised projects ∪ projects the user produces/leads. One shared implementation (`packages/shared/src/permissions.ts`) used by the server for enforcement and by the UI for display | Implemented |
| T-29 | Concurrency for user administration: optimistic `version` on `users`; last-administrator checks lock the target row **and** all active administrators in id order (`SELECT … FOR UPDATE`), so two admins deactivating each other can never leave zero admins; a deadlock/lock timeout becomes HTTP 409 | Implemented |
| T-30 | First-admin bootstrap (B-22): `BOOTSTRAP_ADMIN_EMAILS` is honoured only while `meta.admin_bootstrap = 'pending'` (set by the migration). The first successful bootstrap locks that row (`FOR UPDATE`), creates the admin, makes them executive-report owner, sets `done` and writes `admin.bootstrap` — all in one transaction. Later admin loss never re-opens it; recovery is the server-console command `npm run admin:recover` (audited as `admin.recovery`) | Implemented |
| T-31 | ExcelJS's transitive `glob` pinned to **15.0.5** by root `overrides` (GHSA-c6wh-w8c3-cv3g, moderate, fixed > 14.0.5; it reached us through `exceljs → archiver → archiver-utils → glob@7`). Reachability before the fix: none — ExcelJS writes workbooks from in-memory buffers (`archiver.append`) and never calls archiver's glob/directory helpers. glob 15's CommonJS build still exposes `sync`, the only function `archiver-utils` references. Workbook reading and writing re-tested (unit, synthetic, round-trip). `npm audit` now reports 0 vulnerabilities of any severity. | Implemented (Phase 5) |

Known tooling quirk: `prisma migrate diff --from-migrations --to-schema` reports a spurious
`ALTER TABLE user_preferences MODIFY prefs JSON NULL` on MariaDB (JSON is an alias of LONGTEXT with a CHECK
constraint, which Prisma introspects inconsistently). The column is identical; ignore it, and never "fix" it
by editing the applied migration.

## Phase 2 approval (owner message, 2026-12-16)

Approved: Phase 2 as the baseline; the authentication, session, permission and audit architecture;
P-02 (Management read-only by default, more permissions configurable by authorised administrators);
P-04 (departments are the teams in v1) **with the requirement that the design supports future
cross-department project teams without a major redesign**; P-05 (historical bookings without a project
only with explicitly authorised permission); P-10 (no automated invitation e-mails in v1); executive report
access stays separately configurable; conflict override stays off by default for producers and leads;
administrator recovery via the audited server-console command, which **must run with production
dependencies only before the staging deployment** (tracked for Phase 3/8).

## Phase 2 interpretations (status per row)

These are choices Phase 2 had to make to implement the approved rules. Rows not marked approved are
implemented as described, are each easy to change, and await confirmation.

| ID | Interpretation | Why |
|---|---|---|
| P-01 | Role names map to the existing stored codes: Super Administrator = `admin`, Management = `manager` (labels only; codes unchanged) | Keeps the Phase 1 schema and the handoff role codes |
| P-02 | **Approved 2026-12-16** — Management defaults: view studio, idle analysis, management reports — **no editing** by default (owner: "do not automatically grant unrestricted editing permissions"). Executive report access only via the separate list | Owner instruction |
| P-03 | Default permissions per role as in the matrix in `docs/phase-2/PHASE2_REPORT.md` §4 (MIS: bookings incl. any project, leave, resource master, import/export/reconcile; Producer: bookings on assigned projects, leave, clients & projects; Lead: bookings on assigned projects within their teams, leave; Viewer: view only) | Derived from handoff doc 07 + B-03/B-04 |
| P-04 | **Approved 2026-12-16** — A "team" is a resource **department** (`resources.dept`, plus the departments list in settings) | No other team concept exists in the handoff data |
| P-05 | **Approved 2026-12-16** — A booking **without a project** (client-level, historical — principle 5) can be edited only with `bookings.edit_any` (Admin, MIS by default), because it cannot be tied to anyone's assigned projects | Avoids inventing project mappings |
| P-06 | Any administrator can grant/remove executive report access (the report **owner** — the bootstrap admin — cannot lose it) | B-05 "separately configurable"; owner role from prototype |
| P-07 | A user with delegated `users.manage` (not a Super Administrator) cannot change administrators or themselves, create administrators, change executive access, delegate `users.manage`, or grant permissions they do not hold | Prevents privilege escalation |
| P-08 | Idle analysis (`idle.view`) defaults to Super Administrator and Management only, as written in doc 07, until X5 is decided (it can be granted per user). No screen uses it before Phase 4 | X5 not yet decided |
| P-09 | Administrators cannot deactivate their own account (another administrator must) | Avoids accidental lock-out |
| P-10 | **Approved 2026-12-16** — Users are told about their invitation by the administrator; Pulse sends no e-mail (no mail service in scope) | No e-mail infrastructure approved |

## Phase 3 authorisation — decisions approved (owner message, 2026-12-16)

All X1–X12 discrepancies and P-01…P-10 interpretations are now decided. Where a decision differs from the
matrix recommendation below, this section wins.

| ID | Approved decision | Where |
|---|---|---|
| X1 | Keep the prototype behaviour. Internal work that clashes with client work shows the conflict and needs explicit confirmation; client bookings are never removed silently. **Replace** needs edit rights on every affected booking; **keep both** needs `bookings.override` when the engine finds a conflict. Training keeps its engine behaviour (it replaces what is under it) but every destructive change made through Pulse is permission-checked, confirmed and audited. The engine is not changed. | Phase 3 server, Phase 4 grid |
| X2 | Projects are never hard-deleted: close, archive and authorised reopen. Closed and archived projects are excluded from new booking selections. History and audit kept. | Phase 3 |
| X3 | Keep the engine: a future exit date keeps the person available up to and including that date ("Leaving on" indicator). **New bookings after the exit date are refused.** Inactive without an exit date is outside current and future capacity. Historical calculations unchanged. | Phase 3 |
| X4 | The joining date drives availability. Upcoming people can be booked from their joining date, never before; "Upcoming" is shown clearly. | Phase 3 |
| X5 | Idle analysis is visible to **all signed-in users**, read-only, with no HR or contact data. Interface in Phase 4. (Replaces P-08.) | Phase 3 defaults, Phase 4 UI |
| X6 | Keep "Set day status". The server checks permission for every affected booking, returns the bookings it would remove or change, needs confirmation when client work is affected, saves in one transaction and audits before/after. It cannot bypass project or team limits. | Server Phase 3, grid UI Phase 4 |
| X7 | Override off by default for producers, leads **and MIS**; granted explicitly by administrators; confirmation and a reason of **at least 10 characters**; server-enforced; full audit. Partial allocations whose percentages fit within 100 % are not conflicts (engine rule). | Phase 3 |
| X8 | Keep "Pulse", the branding and the 8-item navigation. | — |
| X9 | As B-09: no raw MIS files; metadata, processed records and sanitised snapshots only. | Phase 5 |
| X10 | Executive report access stays a separate list; normal reports follow normal permissions. | Phase 6 |
| X11 | Correct the misleading status-ranking text in the docs only; calculations unchanged. | Phase 3 docs |
| X12 | Version checks and transactions for resources, clients, projects and bookings; no last-save-wins; clear conflict message with a reload option. | Phase 3 |
| P-01…P-10 | All approved. P-03 subject to the project and historical-editing rules below; P-06: Super Administrators manage executive access, the owner policy stays, every change audited; P-08 is replaced by X5. **A Super Administrator does not bypass the executive-report access list.** | — |
| B-01 | **Approved.** New client-work bookings created in Pulse must name a valid (open, non-archived) project. Historical MIS client-level bookings may stay without a project and show "Assign to project"; no guessed mappings. Internal, training, idle and other non-client statuses need no project. | Phase 3 |
| B-24 | **Employee IDs** are unique when assigned. Confirmed staff should have official IDs; upcoming staff without one may get a temporary system-generated ID (`TMP-000001`…), replaceable later without breaking history (history is keyed on the internal resource id). An ID once used by one person is never given to another (ID register). | Phase 3 |
| B-25 | **Producers** see studio-wide availability; create clients and projects where authorised; edit projects assigned to them; allocate to and modify bookings on their assigned projects. Another producer's projects or bookings only with explicit authorisation. Client-master changes are permission-checked and audited. | Phase 3 |
| B-26 | **Leads** allocate and modify bookings on their assigned projects **and** authorised teams only. | Phase 3 |
| B-27 | **Historical booking protection** (configurable policy, server-enforced): producers and leads may change today and future dates within their scope. Past dates only for MIS, Super Administrators or users granted `bookings.edit_past`, always with a meaningful reason (≥ 10 characters) and a full audit. "Today" is computed in the studio time zone (setting, initially `Asia/Kolkata`). No payroll or financial features. | Phase 3 |
| B-28 | **Client relationships:** unresolved parent/child clients stay separate until confirmed (B-02 stays open); clients are never merged automatically. | Phase 3 |

### Phase 3 implementation interpretations (await confirmation; each easy to change)

| ID | Interpretation | Why |
|---|---|---|
| P-11 | "Assign to project" on a client-level booking is an edit of a booking without a project, so it needs `bookings.edit_any` (P-05). Recommended alternative for the owner to consider: allow producers to map onto **their own** projects. | P-05 as approved; no rule given for mapping |
| P-12 | Training, idle and internal ranges have no project, so creating or changing them also needs `bookings.edit_any` (MIS, Super Administrator) under P-05. Producers and leads cannot set training/idle until the owner says otherwise. | P-05 wording covers every booking without a project |
| P-13 | Projects: edit needs `clients_projects.edit` **and** the project assigned to the user (producer/co-producer/lead link or explicit grant), or the new permission `projects.edit_any` (Super Administrator by default). Any user with `clients_projects.edit` may create a project; a producer who creates one is linked as its producer. | B-25 |
| P-14 | A project can be archived only once it is Closed or Completed; reopening sets it back to Active and clears the archive mark. A client can be archived only when it has no open projects; archived clients accept no new bookings or projects. | X2, "Prevent new bookings for archived clients" |
| P-15 | Edits that keep a booking on a closed or archived project are allowed for corrections (shortening, cancelling, notes); moving a booking **onto** such a project, or creating one, is refused. | X2 + history preservation |
| P-16 | Proficiency levels for skills and software use a configurable list, default Beginner / Intermediate / Advanced / Expert (doc 03 says the field exists but is unused). | Owner asked for proficiency; no values given |
| P-17 | Teams: a `teams` table with members. Every department is a team (kept in step with the resource's department); further cross-department teams can be added later without a redesign. User team scopes refer to teams by name. | P-04 + future teams |
| P-18 | "Mark as left" asks for an exit date (default today). Reactivating clears the inactive mark. | X3 |
| P-19 | New permission `bookings.edit_past` (default: MIS and Super Administrator) implements B-27; new permission `projects.edit_any` implements P-13. `idle.view` becomes a default for every role (X5). | B-27, P-13, X5 |
| P-20 | The prototype drawer's "Client (no project yet)" type is not offered for **new** bookings (B-01); it stays for editing existing client-level bookings. Allocation percentage is a field in the drawer (default 100 %). | B-01, owner's "allocation percentages" |

## Phase 4 authorisation — decisions (owner message, 2026-12-16)

Numbering note: the owner's message called the training rule "P-11" and the mapping rule "P-12". In this file
the IDs are the other way round (P-11 = mapping, P-12 = training/idle/internal). The decisions are recorded by
content under this file's IDs; code comments use this file's IDs.

| ID | Decision | Where |
|---|---|---|
| P-12 (changed) | **Training, internal work and idle are not limited to MIS and Super Administrators.** Producers and leads manage them for people in their **explicitly authorised teams**, through a new granular permission `bookings.edit_team` (default for producer and lead roles; can be denied per user). They still cannot remove or shorten another producer's client bookings without permission on those bookings; existing client work is never removed silently; conflict rules, confirmation, the historical policy and the audit all apply. Idle is normally derived from the absence of work; the prototype's explicit idle and "Set day status" stay, with the same safeguards. The engine is unchanged. | Phase 4 server + UI |
| P-11 (approved) | Final mapping of historical client-only bookings to projects stays restricted to `bookings.edit_any` (MIS, Super Administrators, explicitly authorised users). Producers see unmapped bookings ("Assign to project" pool on project and client pages, "client-level" marks in the grid) but cannot map them. No mapping approval workflow (none in the specification). Mappings are never guessed. | Phase 3 rule kept, Phase 4 visibility |
| P-13…P-20 | Approved as recommended on 2026-12-17 (see Phase 5 section). | — |
| B-02 | Client relationships stay separate until explicitly confirmed. | — |

### Phase 4 implementation interpretations (await confirmation; each easy to change)

| ID | Interpretation | Why |
|---|---|---|
| P-21 | "Explicitly authorised teams" (P-12) means teams listed on the user's team scope. A studio-wide resource scope (producers' default) is **not** enough: an administrator assigns teams to a producer before they can set training, internal work or idle. | Owner: "within explicitly authorised resource and team scopes" |
| P-22 | National holidays: `holidays.edit` (Super Administrator by default; can be granted). Adding, moving, renaming or deleting a holiday dated **before today** changes past figures, so it also needs `bookings.edit_past` and a reason (B-27). A deleted or moved-away date is remembered in `removedHolidays` so a later MIS import does not re-add it silently. Deleting removes the row; the audit log keeps the old value. | "Historical holiday preservation" |
| P-23 | Leave: `leave.edit` within the resource scope (producers studio-wide, leads their teams). Leave that covers bookings needs confirmation (the bookings stay and are listed). Cancelling leave is always confirmed. Past dates follow B-27. Leave before the joining date or after the exit date is refused. The leave type must be on the configurable list. | Doc 02/04, B-27, X3/X4 |
| P-24 | The working date, the dashboard chart style and the sound setting persist per user on the server (`user_preferences`), never in browser storage. | Doc 02 "selected date persists per user"; no localStorage |
| P-25 | The Reports navigation item opens for every user with `idle.view` (all roles, X5) and lands on Idle analysis; the executive report tab arrives in Phase 6 behind its own access list. The nav stays at 8 items. | X5 + X8 |
| P-26 | GET /api/state loads bookings that ended at most `stateHistoryDays` ago (setting, default 730 days, minimum 90) so the browser never loads unlimited history. Older bookings stay in the database, the audit log and exports. | Owner: "Avoid loading unlimited historical data" |
| P-27 | Dashboard "Resources Booked" counts client **and** internal work (rule: booked = client + internal), but its link opens the Day view filtered to "Resources booked" (client work only), exactly as the prototype does (`s=booked` → `work`). Kept as built; adding the Internal chip makes the two numbers match. Alternative: make the link select both chips. | Prototype `VIEWS.dashboard` / `bkFilterBar` |
| P-28 | Tutorials stays a placeholder page: the prototype's tutorial text names real staff and clients, so it is not copied. A role-based rewrite (no names) is proposed for Phase 6. | Confidentiality rule 3 |
| P-29 | *Superseded in Phase 5: the export is built and enabled for `mis.export`.* "Export for MIS" is shown on Bookings (prototype position) but disabled with a "Phase 5" hint until the MIS export is built and its advisories re-checked. | Phase 5 scope |
| P-30 | The selected working date restores from the user's saved preference (P-24) at sign-in, not "today". The header "Today" button and the `t` key return to today in the studio time zone. | Doc 02 "selected date persists per user" |

## Phase 4 approval and Phase 5 authorisation — decisions (owner message, 2026-12-17)

| ID | Decision | Implemented |
|---|---|---|
| P-13 … P-20 | **Approved as recommended**: producers edit assigned projects unless granted broader permission (P-13); projects are closed before archiving and clients with open projects cannot be archived (P-14); bookings on closed projects may be shortened, cancelled or annotated, new work is refused (P-15); configurable Beginner / Intermediate / Advanced / Expert proficiency (P-16); departments are teams, cross-department teams supported later (P-17); Mark as left needs an exit date and reactivation clears it (P-18); historical editing and project administration permissions as built (P-19); new client bookings need a project, allocation defaults to 100 % (P-20). | As built in Phase 3 |
| P-21 | **Approved**: producers and leads need explicitly assigned resource teams before creating training, internal work or idle. No automatic studio-wide editing. | As built in Phase 4 |
| P-27 (changed) | **Correct the inconsistency**: the Booked card counts client + internal work, and its drill-down now selects both "Resources booked" and "Internal" chips under the same date **and department** filter, so the list shows exactly the people the card counts. Idle and Training drill-downs carry the department too. The formula is unchanged. Browser regression test added. | Phase 5 (web + e2e) |
| B-11 | **Decided for v1**: keep the validated behaviour (half-day leave counts as a working day for capacity). Half-day information stays in the leave record (leave type). No fractional capacity in Phase 5. Counting half-days as 50 % capacity is a possible post-UAT enhancement that needs separate approval, a separately documented baseline and tests. | Leave-tracker import keeps the type |
| B-02 | Unchanged: the two possibly related clients stay separate until confirmed. | — |
| Numbering | **Correction recorded**: the Phase 4 instruction called the training/internal rule "P-11" and the mapping rule "P-12". The canonical IDs in this file are the reverse: **P-11 = mapping of client-only bookings** (restricted), **P-12 = training/internal/idle within explicitly authorised teams**. The approved content is implemented under the canonical IDs; no ID was renumbered. | Docs only |

### Phase 5 implementation interpretations (await confirmation; each easy to change)

| ID | Interpretation | Why |
|---|---|---|
| P-31 | **MIS export style rules are data, not code.** The prototype hard-codes the MIS team's conditional-format rules, static client fills and master client list (`MIS_FMT`), which contain real client names and therefore cannot be committed. Pulse stores them in the `misFormat` setting, learned from an MIS Studio Planner workbook that a user with `mis.export` uploads ("Learn format from an MIS planner"; the file is read in memory and discarded, only the rules are kept). Until a format is learned, the export uses Pulse client colours and a List sheet of Pulse clients plus Idle/Leave/Training. The workbook structure is identical either way. | Confidentiality rule 3; doc 06 |
| P-32 | **MIS history is kept.** The prototype replaces *all* of a person's MIS ranges on every import, so last month's MIS bookings vanished (snapshots kept them). Pulse replaces MIS ranges **only inside the new planner's date window**; MIS ranges before (or after) the window stay as history. Calculations inside the window are identical to the engine; the reference baseline is unaffected (it starts from empty data). | Owner: "Preserve historical allocations"; MariaDB is the source of truth |
| P-33 | **Imports respect the historical policy.** If applying an import would change any booking on a date before today (studio time zone), or add a holiday dated before today, the importing user needs `bookings.edit_past` and a reason of at least 10 characters (MIS has the permission by default). Without it the whole import is refused, never partly applied. | B-27; "Import permissions must not bypass … historical editing" |
| P-34 | **Preview, then commit against the same data.** Apply re-runs the validated merge on the current data after locking every person row (id order) and the affected projects. A fingerprint of everything the merge reads (resource and booking-list versions, project, client, holiday and setting versions) is taken at preview; if it differs at apply, the response is 409 `PREVIEW_STALE` and the user refreshes the preview (nothing is saved). An import can be applied once (`previewed → applied` is a conditional update). Previews expire after `misPreviewHours` (default 24 h); the sanitised parsed model kept for apply is then deleted, the metadata stays. | Owner §9 |
| P-35 | **Missing-from-file options as in the handoff.** "Close projects missing from the Running List" stays **on by default** (doc 05) but is shown in the preview with the full list and can be unticked; "Mark people missing from the planner inactive" stays **off by default**. Nothing is closed or deactivated without the preview being confirmed. Recommendation: switch the project option off by default once bookings are maintained in Pulse (doc 05 "After MIS moves to Pulse"). | Doc 05 vs owner §6 — please confirm the default |
| P-36 | **Employee IDs from MIS never merge people.** An incoming EMP ID is only filled in when the person has none (engine rule) **and** the ID is not registered to anyone else (B-24). Otherwise it is skipped and listed in the preview as a warning. | B-24 |
| P-37 | **Spreadsheet formula injection.** Exported text is always written as text cells, never as formulas. Text that starts with `=`, `+`, `-`, `@`, tab or carriage return is written with a leading apostrophe. Client names inside the conditional-format and validation formulas are escaped the Excel way (`"` → `""`). | Owner §12 |
| P-38 | **Leave-tracker import** (doc 08 #10): preview, then commit. Names are matched to resources by name or alias; unmatched names, duplicates (the same person already has non-MIS leave on exactly those dates) and rows without a valid date are listed and skipped. Each leave is added with the engine's leave rule (sits on top of bookings; bookings are never removed). Needs `leave.edit` within the resource scope; past dates need `bookings.edit_past` + reason; holidays from the SETTINGS sheet need `holidays.edit` and skip dates in `removedHolidays`. Half-day types are kept in the leave type (B-11). | Doc 05/08; B-11 |
| P-39 | **"What changed since last import"** compares the two most recent snapshots (or any two chosen snapshots) with the engine's `diffGrids` / `diffMasters`, plus leave-day changes, people joining/leaving and working-day totals per category counted from the same snapshot grids. Visible to users with `reports.view` or `mis.reconcile`. | Doc 08 #9 |
| P-40 | **Upload limits** (environment, with safe defaults): 15 MB per workbook, 150 MB uncompressed, 3 000 archive entries, 2 million cells; workbooks containing macros (`vbaProject.bin`) are refused; external links and formulas are never evaluated (cached values only). Files are processed in memory and never written to disk. | Owner §15; B-09 |
| P-41 | **Upload transport.** Workbooks are sent as base64 inside a JSON request (per-route body limit) rather than multipart, so no upload library or temporary file is needed. | B-09; no new dependency |
| P-42 | **Importer permissions.** `mis.import` covers reading the files, new clients and projects, MIS lists in settings and holidays detected in the planner. Applying also needs `bookings.edit_any` when booking lists change, `resources.edit` when people are added or updated, and `bookings.edit_past` plus a reason (≥ 10 characters) when any date before today changes. The leave-tracker import needs `mis.import` and `leave.edit`, keeps the per-person scope of `canEditLeave`, accepts leave types not in the list with a warning, and never re-adds a holiday listed in `removedHolidays`. Users, permissions, audit and application settings are never touched by an import. | Owner Phase 5 §8, §9; P-33 |
| P-43 | **Export keeps the Lead level.** The prototype left the Info sheet's seniority column (the unnamed column after Designation) empty, so re-importing a Pulse export turned every Lead into their resource type. Pulse writes `Lead` there for people whose level is Lead. Intentional export difference E-1; found by the round-trip test. | Doc 06; round-trip §13 |
| P-44 | *Decided 2026-12-17, see below.* **Was open — fully unplanned weekdays look like holidays after a round trip.** Doc 06 exports "Not booked" as `Idle`; the engine reads a weekday on which *everyone* is `Idle` as a studio holiday (parsePlanner). On the 8 Dec data the last exported week is entirely unplanned, so re-importing the export proposes five holidays. Nothing is saved silently: the preview lists detected holidays. Options: (a) keep as is and rely on the preview (current); (b) export a day column that is entirely "Not booked" as blank cells; (c) when the file was produced by Pulse, do not apply the "everyone Idle" rule. Recommendation (b); needs owner approval because it changes the doc 06 format. | Doc 05, doc 06; round-trip §13 |
| P-45 | *Decided 2026-12-17, see below.* **Was open — automatic project mapping on import (spec vs owner instruction).** Doc 04 §(client work) and doc 05 ("Project mapping") say an imported client-only range (a) inherits the project of the previous import's matching range, else (b) is auto-mapped when the client has exactly one open project (`auto: true`). The engine does both, and Pulse stores (b) as `allocations.auto_mapped`. The Phase 5 instruction says "Never invent project mappings for client-only bookings". Not changed without your decision (owner: no handoff rule changed without approval). Options: (1) keep the spec, and show auto-mapped bookings with an "Auto-mapped — confirm" marker; (2) keep (a) inheritance only, since it carries a mapping a person made or accepted, and leave (b) cases as "Assign to project"; (3) no mapping on import at all. Recommendation (2). The reference baseline does not depend on it (producer/lead counts come from the Running Project List). | Doc 04, doc 05; owner Phase 5 §8 |

## Phase 5 approval and Phase 6 authorisation — decisions (owner message, 2026-12-17)

| ID | Decision | Applies |
|---|---|---|
| P-45 | **Approved, changed:** an imported client-only range reuses a project only when the previous mapping's **provenance** shows it was confirmed by a person (assigned in Pulse or confirmed from a suggestion), the project still belongs to that client and is open. An inferred mapping (the engine's single-open-project rule or an earlier inference) is never treated as confirmed and is never carried forward. A client with one open project is offered as a **suggestion** in the reconciliation screen; unconfirmed bookings stay client-level ("Assign to project"). Provenance is stored per booking (manual / carried forward / unmapped / needs review); existing records whose provenance cannot be established are flagged for review, never guessed. Mapping changes are audited. The original engine and its reference tests are unchanged; the production rule is applied around the engine and tested separately. | Phase 6 |
| P-44 | **Correct the round trip:** a fully unplanned working day, or a working day on which every person is explicitly Idle, must never silently become a holiday. Where a workbook cannot distinguish a holiday from a studio-wide idle day, the import preview flags the ambiguity and the holiday calendar changes only after explicit confirmation. Evaluate exporting all-unplanned day columns blank against the MIS format. Preserve approved holidays, weekends, explicit idle, unplanned days, leave and training. Legacy interpretation rules are not changed silently. Tested for both cases plus the real-data round trip; intentional workbook differences documented. | Phase 6 |
| P-35 | **Changed:** automatic closure of projects missing from the Running Project List is **off by default**. The preview lists them with status, producers and existing bookings; closing requires explicit selection and confirmation; bookings are never cancelled. | Phase 6 |
| B-07 | Stays open: the second Producers table keeps its validated interpretation (co-producers); clarification from the MIS team recorded as outstanding. | — |
| B-08 | Stays open: MIS team approval of the export is mandatory. The synthetic sample workbooks are approved for internal review. No claim of final MIS compatibility. | — |

Remaining interpretations (P-21 to P-43) are presented in the Phase 6 report and are not approved by default.

## Phase 6 interpretations (proposed 2026-12-17, not approved until the owner says so)

| ID | Interpretation | Basis |
|---|---|---|
| P-46 | **PDF = the browser's print dialog.** "Export PDF" re-fetches the report (audited as `report.executive.export`, format `pdf`) and opens the print dialog on A4 landscape pages with branding, title, period, filters, generation time and page numbers (CSS `@page` counters; Chromium-based browsers show them, Firefox and Safari may not). No server PDF library and no headless Chromium (GoDaddy capabilities unknown); full Unicode through the browser's fonts. Pulse records that the print layout was produced, not whether the user saved a file. Excel uses ExcelJS (already pinned), text cells only, no formulas. | Owner Phase 6 §6 |
| P-47 | **The executive report follows the header working date**, like every planning screen (prototype). The date must be within 366 days of today; the period is 4, 6 or 8 weeks (default 6) from the Monday of that week. "Capacity changes" compares the period with the one before it; figures before the loaded history (`stateHistoryDays`) are marked *partial*. | Doc 02; prototype `S.date` |
| P-48 | **Nobody changes their own executive report access** — a Super Administrator included — so the admin role alone never opens the report. Super Administrators manage the list for others; the owner (bootstrap administrator) keeps access. Found and fixed in Phase 6 (before: an administrator could add themselves). | Owner: "A Super Administrator role alone must not bypass" |
| P-49 | **Organisation settings screen.** Editable (`settings.manage`, Super Administrators): studio time zone (IANA name), past-day protection (`bookingHistoryPolicy.lockPast`), planning history window (90–3650 days) and MIS preview expiry (1–168 h). Each change is validated, version-checked (409 `STALE`), audited (`setting.update`, old and new value) and refreshes every open screen. Calculation rules (working week, long-idle and ending-soon thresholds, status colours) are shown read-only. Reading the settings is open to every signed-in user (no secrets are stored there). Master data, holidays, client colours, users, executive access and the MIS format stay on their existing screens, linked from Settings. | Owner Phase 6 §9 |
| P-50 | **Activity-log filters.** Date range, person, action group, entity type, resource, client, project and outcome; 50 rows per page (max 200), newest first, keyset paging. Client and project filters search inside the recorded values, so they need a date range of at most one year. Records stay read-only (no edit or delete route). | Owner Phase 6 §7 |
| P-51 | **Tutorials rewritten for production**, grouped by role (Management, Producers, Leads, MIS, Administrators, plus topics for everyone) with the keyboard shortcuts. The prototype text is not copied (it names real people, P-28). Every group is readable by every user; the reader's role is selected first. | Doc 02; P-28 |
| P-52 | **Settings and Activity log open from the profile menu**, so the navigation stays at 8 items (X8). | X8 |
| P-53 | **Renaming master data** (department, skill, level, software) renames it on every resource that uses it and in teams; removal is refused while in use. Snapshots and the activity log keep the old name, but screens and reports for past dates show the current name. Keeping the name as it was on each date would need versioned master data — a possible later enhancement, not built. | Owner Phase 6 §10 |

## Phase 6 approval and Phase 7 authorisation — decisions (owner message, 2026-12-17)

Feature freeze: Phase 7 is security, quality, performance and production readiness only; new feature requests go
to a post-launch backlog unless they fix security, a calculation defect, data loss, complete an approved feature
or remove an acceptance blocker.

| ID | Decision | Where |
|---|---|---|
| P-46 | **Approved:** PDF through the browser's print dialog (no server Chromium). | — |
| P-47 | **Approved:** the executive report follows the selected working date. | — |
| P-48 | **Approved:** nobody grants or removes their own executive access. | — |
| P-49 | **Approved:** the four validated organisation settings stay the only editable ones. | — |
| P-50 | **Approved:** activity-log pagination and bounded queries. | — |
| P-51 | **Approved:** role-based tutorials. | — |
| P-52 | **Approved:** Settings stays in the profile menu. | — |
| P-53 | **Approved:** renamed master data shows its current name; original audit values stay preserved. | — |
| B-19 | **Provisional** retention defaults (allocation/project/client history indefinite; operational audit 24 months; security/sign-in logs 12 months; import history and snapshots 24 months; unconfirmed previews 24 h; workbooks never; expired sessions within 7 days; rate-limit records ≤ 7 days; backups daily 30 days / weekly 12 weeks / monthly 12 months). Destructive cleanup of audit, import history and snapshots stays **disabled until final approval**; dry run, counts, operator authorisation and an audit row are required. | Phase 7 (`services/retention.ts`) |
| — | Proposed RPO 24 h and RTO 4 h need verification and final approval (B-18). | Phase 7 tested locally |

### Phase 7 implementation interpretations (proposed 2026-12-17, not approved until the owner says so)

| ID | Interpretation | Why |
|---|---|---|
| P-54 | *Approved and implemented 2026-12-19, see below.* **Colour contrast (proposal).** Some text uses fixed design colours below WCAG AA (status pill green 3.4:1, muted grey 3.7:1 in the executive report, idle red on grey 4.49:1). Proposal: darken only the **text** uses of these colours (e.g. pill text, muted report text); cell fills and status colours stay as approved. Alternative: keep as is (report-only). | Owner Phase 7 §14; S7-12 |
| P-55 | *Resolved 2026-12-19, see below: the fonts were already bundled; this row was wrong.* **Brand fonts (proposal).** The handoff asks to self-host the two brand fonts (doc 08 #14). ~~None are bundled; the CSP blocks remote fonts, so system fonts show.~~ Proposal: add the two open-licence fonts as exact-pinned npm font packages served from Pulse itself. Alternative: keep system fonts. Needs approval (new dependency, visible change). | Doc 08 #14; feature freeze |
| P-56 | **Refusal audit.** Route-level refusals (missing permission, CSRF, wrong origin) write `access.denied` with the route pattern (ids replaced by `:id`), code, missing permission and client IP; at most one row per user/IP + code + route per minute and 300 a minute overall; never request bodies, tokens or cookies. Counted as security logs for retention (12 months, provisional). | Owner Phase 7 §8 |
| P-57 | **Studio-data cache.** `GET /api/state` answers from an in-memory cache keyed on a fingerprint of everything it reads (data version + row count and latest change of each table), so it can never be stale; two variants (with/without the user list). No Redis (measured need, no new infrastructure). | Load test |
| P-58 | **Retention categories.** Security logs = actions starting `auth.`, `session.` or `access.denied`; all other audit rows are operational. The two newest snapshots and every import a kept snapshot refers to are never deleted. Expired previews are cleared, not deleted. Periods have minimum floors (audit 180/90 days, imports/snapshots 90 days) so a typo cannot wipe history. | B-19 provisional |
| P-59 | **First change of a setting or list.** The settings row is created with the default value at version 0 before locking (identical to "no row"), so concurrent first saves cannot both win; master-data lists start from the engine defaults shown on screen. Fixes S7-01/S7-02. | X12 |
| P-60 | **Backups.** `mariadb-dump --single-transaction` → gzip → AES-256 (passphrase file) with SHA-256 and verification; restore only into an empty database or with `--replace`, and non-test names need `RESTORE_CONFIRM`. | Owner Phase 7 §16 |
| P-61 | **Prisma CLI at run time.** `prisma` (same version) is a production dependency so `migrate deploy` runs on the server; its peer dependencies `typescript` and `dotenv` are installed there but not used by the application. | S7-03 |
| P-62 | *Closed 2026-12-19 (P-54 done).* **Accessibility gate.** The browser suite fails on any critical or serious axe finding except colour contrast of the fixed design colours (reported until P-54 is decided). Not a certification. | Owner Phase 7 §14 |


## Phase 7 approval and Phase 8A preparation — decisions (owner message, 2026-12-19)

Feature freeze continues (v1 scope frozen; only security, data integrity, accessibility, approved parity, deployment
compatibility, operational acceptance and defect fixes). Push of the six Phase 7 commits approved; no merge, no
deployment, no production database.

| ID | Decision | Implemented |
|---|---|---|
| P-54 | **Approved and implemented:** WCAG 2.2 AA contrast in light and dark themes without redesign. Status *fills* unchanged; text uses of green/red/orange use darker (light theme) or lighter (dark theme) "ink" tokens; text on idle/training/internal cells uses a readable ink; control borders 3:1; dark focus ring 5.3:1; report greys darkened. Measurements in `docs/phase-8/CONTRAST.md`. The browser sweep now **fails** on contrast findings too. | Phase 8A |
| P-55 | **Resolved — no change needed.** The approved typography (Schibsted Grotesk, Chakra Petch, Outfit for the wordmark) has been self-hosted since Phase 1 through exact-pinned `@fontsource/*` 5.3.1 packages, SIL Open Font License 1.1 (commercial use, embedding and redistribution allowed; licence text ships in the package). No external font service; CSP `font-src 'self'`. The Phase 7 parity entry F-49 ("not bundled") was an audit error, corrected. A browser test now proves the three families load from Pulse itself. | Phase 8A (test only) |
| P-62 | **Closed:** with P-54 done the accessibility gate has no report-only exceptions. Still not a certification. | Phase 8A |
| B-18 | **Provisionally approved:** RPO 24 h, RTO 4 h, daily encrypted backups, verified off-server copies. The off-server destination is still to be supplied; the targets are not claimed on GoDaddy until the staging restore test is done. | Plan: `docs/phase-8/STAGING_DEPLOYMENT_PLAN.md` §6 |
| B-19 | **Unchanged (provisional):** periods as listed above; destructive cleanup of audit, import history and snapshots stays disabled until final management approval; sessions, previews and rate-limit records follow the operational rules. | — |
| B-17 | **Proposed by the owner:** staging `pulse-staging.zvky.com`, production `pulse.zvky.com`; DNS control still to be confirmed. | — |

### Phase 8A interpretations (proposed 2026-12-19, not approved until the owner says so)

| ID | Interpretation | Why |
|---|---|---|
| P-63 | **`EXPECTED_DATABASE_NAME`.** Optional setting; when set, the server, the retention CLI and the admin-recovery CLI refuse to run unless `DATABASE_URL` names exactly that database (the error names both database names, never the URL). Required by the runbook on staging and production. | Owner Phase 8 §10: staging must not reach the production database |
| P-64 | **Text on client colours** (booking cells, project chips): dark ink or white, whichever reaches 4.5:1; for the few mid-tones where neither does, black or white, whichever is higher (`apps/web/src/lib/ink.ts`). Replaces the engine's `textOn` threshold on screen only; the engine is unchanged. | P-54 |
| P-65 | **Staging demonstration data** comes from importing the committed synthetic MIS workbooks through the MIS screen (the seed refuses non-test database names by design). Alternative: restore a seeded `_local` database onto staging with `RESTORE_CONFIRM`. | Owner Phase 8 §9 |

## Open business decisions

| ID | Question | Ask | Needed by |
|---|---|---|---|
| B-02 | Is "Client B" (a planner client) its own client or a sub-brand of "Client A" (where the running list files its projects)? | Owner | Phase 3 |
| B-07 | What does the second table on the MIS Producers sheet mean (currently counted as co-producers)? | MIS | Phase 5 |
| B-08 | MIS sign-off of the export format | MIS | Phase 5 |
| B-10 | Import historical leave from the old Google Sheets leave tracker at go-live? | Owner | Phase 9 |
| B-14 | 2027 national holidays and official job titles from HR (development uses synthetic holidays only) | Owner / HR | Before UAT |
| B-16 | Go-live data: import the latest MIS pair (handoff recommendation) or migrate the prototype seed? | Owner | Phase 9 |
| B-17 | Staging `pulse-staging.zvky.com` and production `pulse.zvky.com` proposed 2026-12-19; who controls DNS? | Owner | Phase 8 |
| B-18 | RPO 24 h / RTO 4 h provisionally approved 2026-12-19; still needed: the off-server backup location, and the staging restore test | Owner | Phase 8 |
| B-19 | Final data retention policy (provisional defaults built; audit/import/snapshot deletion blocked until approved) | Owner | Before production |
| B-15a | (still open) The exact Google Workspace domain list — sign-in in production stays impossible until it is set | Owner | Phase 8 |

## Prototype vs specification discrepancy matrix (X1–X12)

"Blocks Phase 1?" — none do: Phase 1 contains no business-rule implementation beyond the verbatim engine port,
which keeps the prototype behaviour everywhere (rule 5). The column shows when a decision is needed.

| # | Topic | Prototype behaviour | Specification requirement | Recommended production behaviour | Operational impact | Blocks Phase 1? / needed by |
|---|---|---|---|---|---|---|
| X1 | Internal bookings vs existing work | Internal counts as work: it goes through the conflict dialog (replace / keep both); only **training** always replaces | Doc 04 §7: training **or internal** always replaces existing work | **Keep the engine behaviour** (the validated figures depend on it) and correct the spec. Per principle 4, nothing changes silently; any future change is a separate owner decision with re-baselined figures | None if kept. Changing it would alter booked/load figures and break the reference baseline | No — Phase 3 |
| X2 | Deleting projects | Hard delete; existing bookings become client-level | Doc 07: projects are never hard-deleted | **No hard delete.** "Close" (status Closed + closed_by/at) replaces Delete; bookings keep their project link; closed projects are hidden from pickers but stay in history and reports. DB enforces it (FK RESTRICT) | Producers use Close instead of Delete; nothing is lost | No — Phase 3 |
| X3 | Inactive person who has an exit date | Stays active until the exit date | Doc 04: Inactive ⇒ Not active | **Keep the engine** (exit date wins; without an exit date Inactive ⇒ Not active). Show the exit date clearly on the person | Leavers still count until their last day, which matches how MIS plans notice periods | No — Phase 3 |
| X4 | "Upcoming" status | No effect; only the joining date matters | Status listed in the spec without a stated effect | **Keep**: the joining date drives availability; "Upcoming" is a label. Document it in the tutorial | None | No — Phase 3 |
| X5 | Idle analysis access | Visible to everyone | Doc 07 lists it as a Manager ability, but also says Producers/Leads view everything except the executive report | **Visible to every signed-in role** (read-only); only actions are role-restricted | Producers and leads can find idle people to book (consistent with B-04) | Open — Phase 2 ships `idle.view` for Admin/Management only (P-08), grantable per user; decide before Phase 4 |
| X6 | "Set day status" | Exists (quick per-day status edit) | Not described in the screens spec | **Keep** (approved prototype functionality), subject to the same permissions and audit as any booking edit | None | No — Phase 4 |
| X7 | Conflict override | Anyone can choose "Keep both" | Brief: "override if authorised" | **Override requires explicit permission** (admins/managers; Leads and Producers only if granted — B-03, B-21). Every override stores user, timestamp and mandatory reason (`allocations.override_by/at/reason`, enforced by a CHECK constraint) and an audit row | Some users must ask a manager to double-book; overrides become traceable | Permission part **resolved by B-21** (Phase 2); the override workflow is built in Phase 3 |
| X8 | Product name and nav | "Pulse", 8 nav items | Earlier "simplify" feedback asked for "ZVKY Forge" and a shorter nav | **Prototype wins**: "Pulse", 8 items (as built in the Phase 1 shell) | None | No — confirm |
| X9 | Keeping raw MIS files | Not applicable (browser only) | Doc 09: keep every imported workbook as audit trail; docs 03/05: never store contact data | **Resolved by B-09**: metadata, checksum, counts, errors, decisions and sanitised snapshots only; temp files deleted, also on failure | No contact data at rest; re-import needs the original file from MIS | Resolved |
| X10 | Executive report lock | Report locked to named roles | Doc 07: report restricted | **Accept**: the lock protects the report artefact; underlying figures stay visible per role. Access via configurable `report_access` (B-05) | None | No — Phase 6 |
| X11 | Priority numbers in doc 04 §1 | Engine uses internal weights leave 6 > client 5 > internal 4 > training 2 > idle 1 | Doc 04 shows these weights in the same table as status codes, which reads ambiguously | **Documentation fix only**: weights ≠ status codes (`ST` 0–7). No behaviour change | None | No — clarity only |
| X12 | Concurrency scope | Single-user browser app | Handoff schema versions resources only; doc 07 asks for concurrency protection on all edits | **Version every editable entity** (`version` on clients, projects, settings, holidays, users; `alloc_version` per person's bookings); stale writes get 409 with who changed it | Users occasionally reload and redo an edit instead of silently overwriting a colleague | No — schema done in Phase 1; enforced from Phase 3 |
