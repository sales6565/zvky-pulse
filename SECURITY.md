# Security

Status: **Phase 1 and Phase 2 controls implemented** (tables at the end). Remaining controls (write-path
checks for planning data, uploads) arrive in Phases 3–5 and are reviewed in Phase 7. Risk assessment: `docs/phase-0/PHASE0_REPORT.md` §5.

## Authentication (Phase 2 — implemented)
- Google Workspace OIDC: authorization code + PKCE (S256) + `state` + `nonce` (`openid-client` 6.9.1). Scopes
  `openid email profile` only — no Google API permissions; Google access/refresh tokens are discarded.
- ID token verified: **signature** against Google's JWKS (`jose`), issuer, audience (our client id), expiry
  (60 s clock tolerance), nonce, `email_verified === true`, and both the `hd` claim and the e-mail domain in
  `GOOGLE_ALLOWED_DOMAINS` (B-15; configurable, never hard-coded).
- Invite-only (A-12): the e-mail must belong to an *invited* or *active* user. Deactivated → refused.
  The stable Google `sub` is bound to the account at first sign-in; a different `sub` for the same e-mail is
  refused (`identity_mismatch`).
- Every refusal is audited with outcome `denied`/`failure`; the e-mail is recorded only when its domain is an
  approved one (no logging of unrelated personal addresses). The user sees a reason category only.
- No passwords. First administrator via `BOOTSTRAP_ADMIN_EMAILS`, once (B-22); recovery only from the server
  console (`npm run admin:recover`, audited). Multiple administrators supported (B-06); the last active
  administrator cannot be deactivated or demoted, and nobody can deactivate themselves.
- The mock identity provider used in development/tests cannot run in production (config refuses to boot,
  and the factory throws).

## Sessions (implemented)
- Opaque 256-bit random value in an HttpOnly cookie (`__Host-pulse_sid`: Secure, Path=/, SameSite=Lax in
  production). Only an HMAC-SHA256 of it (keyed with `SESSION_SECRET`) is stored, so a database leak does not
  reveal usable session ids.
- A new session id at every sign-in (fixation-safe; any session presented during the callback is destroyed).
- Idle timeout (default 8 h) and absolute lifetime (default 7 days), both configurable; expired rows are
  deleted on access and every 15 minutes.
- Logout, "sign out everywhere", admin "revoke sessions" and deactivation delete the session rows at once.
- User status, role, permissions and scopes are re-read on **every** request: deactivation, revocation and
  role/permission changes take effect on the next request.
- No token in browser storage; the CSRF token lives in page memory only.

## Authorisation (implemented for users/admin; enforced for planning data from Phase 3)
- Permissions = role defaults + per-user grants − per-user withholds; Super Administrator holds all;
  `settings.manage` is Super-Administrator-only. Project scope (assigned + owned projects) and resource scope
  (all / own teams). One implementation in `packages/shared/src/permissions.ts`, enforced by server middleware
  and services; the UI uses it only to hide what would be refused.
- Delegated user management cannot escalate (P-07). Executive report access is a separate list (B-05).
- No salary, cost or rate data exists in Pulse (A-15). The restricted dataset is the **executive report**
  (Phase 6), produced only for users on its access list.

## Personal data (handoff rules)
- Never import, store or export resource contact details (e-mail, phone, Skype, desk). The MIS
  Info sheet contains them for ~425 people: the parser reads only the whitelisted columns, and raw
  uploaded workbooks are not persisted (B-09) — parsed in memory, then discarded.
- MIS export leaves all contact columns empty (as the prototype does); a test asserts it.
- Real staff data never enters Git, CI logs, or development databases.

## Dependencies
- SheetJS from npm (0.18.5) has two unresolved high advisories (GHSA-4r6h-8v6p-xvw6 prototype
  pollution, GHSA-5pgg-2g8v-p4x9 ReDoS). The fixed releases are only on the vendor CDN, which this
  environment's network blocks (not bypassed). **Decision T-13: ExcelJS 4.4.0** via `@pulse/xlsx`,
  in memory, size-limited, zip-signature checked.
- Overrides pinning patched transitive versions: `unzipper` 0.12.5 (GHSA-2756-j7rr-9464, high, via
  ExcelJS), `uuid` 11.1.1 (moderate, via ExcelJS), `effect` 3.22.6 (GHSA-7589-6fvf-x4pw, high, via the
  Prisma CLI — tooling only).
- Remaining: 5 **moderate** advisories, one root cause — `glob` ≤ 14.0.5 (GHSA-c6wh-w8c3-cv3g) through
  ExcelJS → archiver/zip-stream/archiver-utils. That path is used only when *writing* zip files and the
  advisory concerns glob's CLI/pattern handling with untrusted patterns; Pulse never passes user input to
  glob. Re-evaluate in Phase 5 (MIS export) — options: override `glob`, or a newer ExcelJS when released.
- Exact versions everywhere (`save-exact`), committed lockfile with integrity hashes, `npm ci` in CI,
  `npm audit --audit-level=high` gates CI.
- All front-end libraries and fonts self-hosted (the prototype loaded them from CDNs).

## Input and output
- zod validation on every request body, query and param; reject unknown keys.
- Prisma parameterised queries; raw SQL only via tagged templates.
- helmet with strict CSP (self only; Google endpoints for auth redirects).
- CSRF: per-session token in `X-CSRF-Token` required on every non-GET request **and** `Origin` must match
  `APP_BASE_URL` (implemented Phase 2).
- Uploads: size limit, type and magic-byte check, parsed in memory, never stored in
  web root; spreadsheet export neutralises formula injection.

## Abuse and integrity
- Rate limits (DB-backed, per IP, fixed window): sign-in strict (30/15 min), API general (1200/15 min);
  uploads strict from Phase 5.
- Transactions on all multi-row writes; optimistic locking; audit log on every change.

## Secrets
- Only in host environment variables and GitHub encrypted secrets.
- `.env.example` documents names only. CI runs `scripts/check-repo-hygiene.sh` (fails if `.env`,
  spreadsheets outside synthetic fixtures, dumps, keys, archives, backups or handoff files are tracked);
  a gitleaks secret scan is added in Phase 7. Staged diffs are grepped for real names before every commit.

## Data protection
- Synthetic data in development and CI (B-12). Real-data tests run only locally from the git-ignored handoff.
- Backups encrypted at rest when stored off-server; access limited to named admins.
- Retention per B-19.

## Phase 1 implemented controls
| Control | Where |
|---|---|
| Config validated at boot; production requires https `APP_BASE_URL`, `SESSION_SECRET` ≥ 32 chars, MySQL/MariaDB URL; errors name fields, never values | `apps/server/src/config.ts` |
| helmet: CSP `default-src 'self'`, no inline scripts, `frame-ancestors 'none'`, `object-src 'none'`, form-action self + Google; HSTS in production; nosniff, referrer policy, COOP/CORP | `apps/server/src/app.ts` |
| JSON body limit 1 MB; malformed JSON → 400; oversize → 413 | app + error handler |
| Error envelope without stack traces or internals; request id returned for support | `middleware/error-handler.ts` |
| pino structured logs with redaction (cookies, authorization, passwords, secrets, tokens, emails); sanitised request ids | `logger.ts` |
| Readiness never reveals connection details; DB timeouts bounded | `db.ts`, `routes/health.ts` |
| Fonts, icons and libraries self-hosted; no CDN at runtime; no browser storage used | `apps/web` |
| Branding PNGs stripped of embedded metadata before commit | `apps/web/src/assets` |
| DB: CHECK constraints, FK RESTRICT (no hard deletes of referenced rows), override audit columns | migration |
| Seed refuses production `NODE_ENV` and non-`_dev/_test/_local` databases | `prisma/seed/guard.ts` |
| CI: least-privilege token (`contents: read`), hygiene check, high-severity audit gate, no deploy | `.github/workflows/ci.yml` |

## Phase 2 implemented controls
| Control | Where |
|---|---|
| OIDC with PKCE/state/nonce, JWKS signature check, claim checks, invite-only, `sub` binding | `apps/server/src/auth/oidc.ts`, `services/auth-service.ts` |
| One-time sign-in flow records (hashed state, 10 min), same-site return path only | `routes/auth.ts`, `auth_flows` |
| HMAC-stored sessions, rotation at sign-in, idle + absolute expiry, per-request reload of user and access | `auth/session.ts`, `auth/middleware.ts`, `auth/subject.ts` |
| CSRF token + Origin check on all state-changing API calls | `auth/middleware.ts` |
| DB-backed rate limits for sign-in and API | `auth/rate-limit.ts` |
| Permission/scope engine and escalation guards | `packages/shared/src/permissions.ts`, `services/users.ts` |
| Transactional, versioned user changes; deadlock-safe last-admin protection; one-time bootstrap | `services/users.ts`, `services/auth-service.ts` |
| Audit of sign-in (success/denied/failure), sign-out, user, role, permission, scope, executive-access, session and admin events, with sanitised before/after values; no edit/delete API | `services/audit.ts` |
| Mock identity provider refused in production | `config.ts`, `auth/mock-idp.ts` |
| Production config requires Google client id/secret, allowed domains, `SESSION_SECRET`, https base URL | `config.ts` |

Recommended at deployment (Phase 8): give the application's database user no UPDATE/DELETE on
`activity_log` where the host allows per-table grants, so audit rows are append-only even at the SQL level.

## Phase 3 implemented controls
- Every planning write (resources, lists, clients, projects, bookings) is validated with zod, permission- and
  scope-checked on the server, run in one transaction with an optimistic-lock check, and audited in the same
  transaction with before/after values; refused attempts are audited with outcome `denied`.
- Booking scope: producers and leads only on assigned projects and (leads) authorised teams; bookings without a
  project, training, idle and internal need `bookings.edit_any`; conflict override needs `bookings.override`
  plus edit rights, explicit confirmation and a reason of at least 10 characters (B-21, X7).
- Historical protection (B-27): dates before today in the studio time zone (`Asia/Kolkata`) change only with
  `bookings.edit_past` (MIS and Super Administrators by default) and a meaningful reason.
- Concurrency: person rows are locked in a fixed (id) order; stale versions are refused (no last-save-wins).
- Identifier safety: employee IDs are registered for ever (no reuse, no merged histories); `TMP-` is reserved.
- No hard deletes of people, clients or projects; no contact details are stored or returned.
- The web UI hides actions the server would refuse, but never relies on that.

## Phase 4 implemented controls
- Training, internal work and idle (incl. set day status) need `bookings.edit_any`, or `bookings.edit_team` with the
  person in one of the user's **explicitly assigned** teams (P-12/P-21); changing someone else's client booking
  still needs edit rights on that booking, explicit confirmation and an audit row.
- Leave (`leave.edit` within the resource scope) and national holidays (`holidays.edit`) are server-checked,
  versioned, audited with before/after values and subject to the historical policy (B-27).
- `GET /api/state` sends only bookings inside the history window (`stateHistoryDays`, P-26); idle analysis shows no
  contact or HR data (none is stored).
- Global search runs in the browser over data the user was already sent. It calls no external service.
- Preferences (working date, theme, chart style, sound) live on the server. Nothing is kept in browser storage.
- The studio graph is an SVG string built only from numbers and fixed labels; names are rendered by React
  (escaped), never as raw HTML.
- Route-level refusals (`requirePermission`) return 403 without an audit row; refusals inside services are
  audited with outcome `denied` (known gap, listed in the Phase 4 report).

## Phase 5 implemented controls
- MIS uploads (`mis.import`; leave tracker also `leave.edit`; learn format `mis.export`) are sent as base64 JSON with
  a per-route body limit and processed in memory only — no temporary files, no public URLs, never stored (B-09).
- Zip guard before ExcelJS: signature and central directory, 15 MB per file, 150 MB uncompressed, ratio limit, each
  entry inflated with an output cap, 3 000 entries, 2 million cells; ZIP64, encryption, unknown compression,
  unsafe entry paths and macros (`vbaProject.bin`) refused. Formulas and external links are never evaluated.
- The Info sheet's contact columns are never read; snapshots and previews hold no contact, user or security data;
  validation messages name sheets and rows, not personal data. Expired previews lose their parsed data.
- Imports never touch users, permissions, audit or application settings, and never bypass booking, past-date
  (`bookings.edit_past` + reason) or scope rules (P-33, P-42). Apply is once-only, fingerprint-checked, locked and
  all-or-nothing (P-34).
- Export: `mis.export`, audited; text is written as text and anything that could start a formula gets a leading
  apostrophe (P-37); no contact details, credentials or session data in any export.
- MIS endpoints audit refusals (`denied`) and failures; the application-wide route-level audit gap remains for Phase 7.
- Dependencies: `glob` 15.0.5 override; `npm audit` reports 0 vulnerabilities.

## Phase 6 implemented controls
- Executive report: every route (screen data, print/PDF, Excel, access list) checks the access list on the server;
  the admin role alone never opens it and nobody can change their own access (P-48). Refusals are audited and the
  403 body carries no report data. Grants and revocations apply on the next request (access reloaded each request).
- Report parameters are validated strictly (weeks 4/6/8, ISO date within 366 days); the report is computed from the
  already-bounded planning state, so its cost does not depend on user input. Excel text cells go through `safeText`
  (no formulas); the PDF is the browser's print of escaped React output.
- Activity log: read-only (no update/delete route), filters validated (identifier patterns, at most 200 rows per
  page, content filters limited to a one-year range); values were sanitised when written.
- Settings: only operational keys are editable, each validated, version-checked and audited; no secrets live in the
  settings table and none are shown. Calculation rules are read-only.
- Import detail never offers the workbook (not stored) and never returns the parsed payload or fingerprint.

## Phase 7 implemented controls
Full review: `docs/phase-7/SECURITY_REVIEW.md` (findings S7-01…S7-16; no Critical, no open High).
- Route-level refusals audited (`access.denied`, de-duplicated, capped); request bodies, cookies and tokens never
  recorded.
- Permission checked before input validation on admin/settings routes.
- Authorisation matrix test over every route × role (`docs/phase-7/AUTHZ_MATRIX.md`); a missing route fails the test.
- Lost-update fixes: first change of an organisation setting or master-data list now locks a pre-created row
  (S7-01/S7-02).
- Database CHECK constraints on booking dates, allocation % and versions.
- Request timeout, slow-request log, lightweight monitor (memory, event-loop delay, database) with redacted logs.
- Retention command with dry run; deletion of audit, import history and snapshots blocked until B-19 is approved.
- Encrypted, verified backups (`scripts/db-backup.sh`, AES-256 via OpenSSL, passphrase from a file outside the
  repository); restore refuses non-empty or non-test targets without explicit confirmation.
- Accessibility sweep (axe) in the browser suite.
- Live Google sign-in is **not** yet verified: mock-provider tests only until Phase 8 staging (S7-13).

## Reporting a vulnerability
Contact the ZVKY PULSE technical owner (to be named) — do not open a public issue.
