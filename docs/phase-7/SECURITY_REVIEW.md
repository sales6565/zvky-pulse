# Phase 7 — security review

Scope: the whole application at the end of Phase 6 plus the Phase 7 changes (branch `claude/kind-darwin-c8121i`).
Method: code review against the OWASP Top 10 (2021) and the OWASP ASVS 4.0 level 2 chapters that apply to an
internal web application, plus automated tests that attack the running server (authorisation matrix, privilege
escalation, CSRF, concurrency, upload safety). Testing used only the local development environment and disposable
`_test` databases. **Not covered:** live Google sign-in (needs the company's OAuth client — Phase 8 staging), the
GoDaddy host, TLS and any proxy in front of Node, and penetration testing by a third party.

Severity: **Critical** = exploitable data loss or takeover; **High** = must be fixed before production;
**Medium** = needs a fix or an approved mitigation; **Low** = minor or defence in depth; **Info** = noted only.

## 1. Findings register

| ID | Finding | Component | Severity | Reproduction conditions | Operational impact | Remediation | Status | Regression test |
|---|---|---|---|---|---|---|---|---|
| S7-01 | Two simultaneous **first-ever** changes of an organisation setting (or of a master-data list) could both succeed: with no settings row yet, `SELECT … FOR UPDATE` locked nothing, so both passed the version check — last save wins (X12). | `services/settings.ts`, `services/master.ts`, MIS apply | High | Fresh database; two administrators save the same setting at the same moment (found by a repeated concurrency test). | One change silently lost; audit shows two changes. | The row is created (default value, version 0 — identical to "no row") in its own statement before the locking transaction. | **Fixed** | `concurrency-phase7`: first-ever setting race ×8, first list change ×5 |
| S7-02 | The master-data list editor started from an empty list when no row existed, although every screen showed the engine defaults (e.g. the two default departments). The first change on a fresh database dropped them. | `services/master.ts` | Medium | Fresh database, add a department. | Default entries vanish from pick lists. | List defaults now come from the engine defaults. | **Fixed** | `concurrency-phase7`: defaults kept |
| S7-03 | `migrate deploy` could not run on a production-only install: the Prisma CLI was a dev dependency and `prisma.config.ts` imported `dotenv`. | packaging | High | `npm ci --omit=dev`, then `npm run db:migrate:deploy`. | Deployment blocked or forces dev tools onto the server. | `prisma` moved to runtime dependencies; config uses Node's built-in `.env` loader. | **Fixed** | `scripts/build-release.sh` installs the package with production dependencies only, migrates a fresh database and runs the CLIs |
| S7-04 | Permission refusals in route middleware (missing permission, CSRF, wrong origin) were not audited; only refusals inside services were. | `middleware/error-handler.ts`, `auth/middleware.ts` | Medium | Any user calling an API they may not use. | Probing went unnoticed in the activity log. | `access.denied` audit rows (route pattern, code, missing permission, IP), de-duplicated per user/IP + code + route per minute, capped at 300 rows a minute, never with bodies or secrets. | **Fixed** | `authz-matrix`: refusal rows, dedup, CSRF/origin rows |
| S7-05 | Organisation-settings changes validated the value before checking permission, so a refused user received a 422 that revealed the validation rules. | `routes/admin.ts` | Low | Viewer `PUT /api/admin/settings/studioTimeZone` with bad value. | Minor information disclosure. | Permission (and audit) first, then validation. | **Fixed** | `authz-matrix` |
| S7-06 | Simultaneous creation of the same unique record (e.g. the same holiday) returned 500. | error handler | Medium | Two users add the same holiday at once. | Confusing error, logged as a server fault. | Unique-key violations map to 409 `DUPLICATE` with a reload hint. | **Fixed** | `concurrency-phase7`: holiday race (201 + 409) |
| S7-07 | Database did not itself enforce booking date order, allocation % range or non-negative versions (only the services did). | schema | Medium | A future code path or manual SQL writes `e < s` or `pct = 0`. | Corrupt calculations. | Forward-only migration `20261218090000_phase7_integrity_checks` adds CHECK constraints. | **Fixed** | `db-integrity` (CHECK enforcement) |
| S7-08 | `GET /api/state` used ~120 ms CPU per request and blocked the single Node process when several users loaded screens together (health probe p95 up to 0.57 s with 5 users). | `services/state.ts` | Medium (availability) | 5+ users refreshing planning screens. | Slow screens for everyone during busy moments. | Column select + cache keyed on a data fingerprint (never stale). | **Fixed** | `concurrency-phase7`: cache freshness; load test |
| S7-09 | No request timeout, slow-request log or runtime health signal. | `index.ts`, `app.ts` | Low | Hung client or slow query. | Resource exhaustion invisible. | `REQUEST_TIMEOUT_SECONDS`, header/keep-alive timeouts, `slow request` warnings, memory/event-loop summary every 15 min, fatal exit on uncaught exceptions (host restarts the app). | **Fixed** | config tests; manual |
| S7-10 | Accessibility: labels not matching visible text, an unnamed select, keyboard-unreachable scroll areas, activity-log rows openable only by mouse, executive report unreadable in dark mode. | web | Medium (usability/legal) | axe-core sweep. | Keyboard and screen-reader users blocked in places. | Fixed in markup/CSS without design changes. | **Fixed** | `zzzzz-a11y.spec.ts` (fails on critical/serious) |
| S7-11 | Executive report and MIS export endpoints validate query parameters before the access check, so an unauthorised caller with a malformed query gets 422 instead of 403. | `routes/reports.ts`, MIS export | Low | Malformed query from a user without access. | No data disclosed; the refusal for valid queries is 403 and audited. | Accepted for v1; reorder when those routes next change. | **Open (accepted, Low)** | `authz-matrix` covers the 403 path |
| S7-12 | Colour contrast below WCAG AA for some fixed design colours (status pill green 3.4:1, muted grey 3.7:1, idle red on grey 4.49:1). | design tokens | Low | axe colour-contrast rule. | Harder to read for low-vision users. | P-54 approved 2026-12-19. | **Fixed in Phase 8A** (`docs/phase-8/CONTRAST.md`; sweep enforces contrast). Was: **Open — decision** | reported in `a11y-results.json` |
| S7-13 | Live Google OIDC not yet exercised (all sign-in tests use the mock provider, which uses the same verification code). | auth | Medium | — | A configuration mistake would appear only on staging. | Staging checklist in `DEPLOYMENT.md` (Phase 8). | **Open — Phase 8** | — |
| S7-14 | Refusal audit stores the client IP address. | audit | Info | — | Personal data in security logs. | Needed to investigate probing; covered by the security-log retention (12 months, B-19 provisional). | Accepted | — |
| S7-15 | Single Node process; at 250+ people with 10+ continuously active users p95 exceeds 2 s; 500 people needs ~1 GB RAM. | architecture | Info | Load test. | None at today's 105 people. | Re-measure on staging; optimise recomputation if the studio grows past ~200. | Accepted for v1 | load test script |
| S7-16 | Backup verifier read the dump with `grep -q`, which closed the pipe early and reported a valid backup as broken (found while testing the new script, before commit). | `scripts/db-backup-verify.sh` | Medium | Any backup. | Every backup would have been flagged as failed. | Reads the dump once; wrong passphrase, truncation and tampering detected. A backup that fails verification is renamed `.failed`. | **Fixed** | `docs/operations/BACKUP_AND_RESTORE.md` §6 test log |

No Critical findings. No open High findings.

## 2. Review by area (OWASP Top 10 2021)

### A01 Broken access control
- Every `/api` route is behind `requireAuth`; permissions are checked by `requirePermission` and again inside the
  services (project scope, team scope, past dates, overrides, executive access). Access is reloaded from the
  database on every request, so revocation and deactivation are immediate (tested in Phase 2 and again here).
- **Authorisation matrix** (`AUTHZ_MATRIX.md`, generated by a test): 69 endpoints × 6 roles + signed out. Every
  cell is asserted against the role defaults; signed-out callers are refused everywhere. A further test reads every
  route in `apps/server/src/routes/` and fails if one is missing from the matrix; "sign out everywhere"
  (`POST /api/me/sessions/revoke`) has its own per-role test (ends only the caller's sessions, needs CSRF).
- **Indirect escalation tests** (Phase 2 suite + Phase 7 matrix): a delegated user manager cannot change
  administrators or themselves, create administrators, grant permissions they lack, delegate `users.manage` or
  touch executive access; nobody changes their own executive access (P-48); the last active administrator cannot
  be removed or demoted, also under concurrency; bootstrap never reopens; a revoked session id is useless;
  changing request ids, project ids or team names does not widen scope (scope is computed on the server).
- IDOR: records are fetched by id and then checked against the caller's scope; there is no "owner id" taken from
  the request body.
- **Trusted administrator boundary.** A Super Administrator can grant any permission (including
  `bookings.override` and `bookings.edit_past`) to others, change organisation settings and see the activity log.
  They cannot: grant themselves executive access, deactivate themselves, remove the last administrator, edit or
  delete audit rows, read secrets, or run the recovery/retention/backup tools (server console only). A single
  rogue administrator can therefore change data and permissions but always leaves audit rows they cannot remove;
  executive access for themselves needs a second administrator.

### A02 Cryptographic failures
- Session ids are random 256-bit values; only an HMAC of the id is stored. Cookies are `HttpOnly`, `SameSite=Lax`,
  `Secure` in production. No passwords exist (Google only). No Google access/refresh tokens are stored.
- Backups are AES-256 encrypted (PBKDF2, 200 000 iterations) with a passphrase read from a file; checksums detect
  tampering. TLS is the host's responsibility (Phase 8; HSTS header already sent by helmet in production).

### A03 Injection
- SQL: Prisma queries and tagged-template `$queryRaw` (parameterised). The single `$queryRawUnsafe` builds its SQL
  from constant table names only (state fingerprint).
- XSS: React escapes all text. The three `dangerouslySetInnerHTML` uses insert constant icon paths and an SVG built
  from constant labels and numbers. CSP (`script-src 'self'`, no inline scripts) blocks injected scripts as a
  second line. Executive report Excel and MIS export write text cells only, with the formula guard (`safeText`).
- Spreadsheet formula injection: export text starting with `= + - @`, tab or CR is prefixed (P-37); conditional-
  format formulas escape quotes.

### A04 Insecure design
- Writes follow one pattern: zod validation → permission → transaction → row locks in id order → version check →
  audit row in the same transaction. Conflicting bookings need an explicit confirmed plan (409
  `NEEDS_CONFIRMATION`); overrides need permission and a reason.
- Imports are preview → apply once, re-checked against a fingerprint of the data they read (409 `PREVIEW_STALE`).
- Retention cleanup of audit, import history and snapshots is blocked until the policy is approved.

### A05 Security misconfiguration
- Configuration is validated at start-up (zod). In production the server refuses the mock identity provider,
  missing or short secrets, and non-HTTPS base URLs. `x-powered-by` disabled; helmet headers (CSP, HSTS,
  frame-ancestors none, referrer policy, no-sniff). Error responses carry a code, message and request id — never
  stack traces.
- Request body limits per route (1 MB JSON; MIS uploads up to the workbook limit), request/header timeouts.

### A06 Vulnerable and outdated components
- `npm audit`: **0 vulnerabilities** (all dependencies) and 0 in production dependencies. Exact versions, lockfile
  committed, overrides recorded in `DECISIONS.md`. Excel parsing uses ExcelJS behind `@pulse/xlsx` (SheetJS
  0.18.5 avoided). New in Phase 7: `@axe-core/playwright` 4.14.1 (dev only); `prisma` CLI moved to runtime
  (same version 7.10.1; its peer dependencies `typescript` and `dotenv` are installed on the server but not used
  by the application at run time).
- A clean audit is not treated as proof of security: the findings above were found by tests and review.

### A07 Identification and authentication failures
- Google OIDC with PKCE (S256), state and nonce, single-use login flows that expire; ID token signature (JWKS),
  issuer, audience, expiry, `email_verified` and the Workspace `hd` claim are checked; the e-mail must belong to an
  invited, active user and an allowed domain. Session id rotated at sign-in (fixation), idle and absolute
  timeouts, revocation by administrators, sign-out clears the server row.
- Sign-in rate limit per IP; API rate limit per IP.
- Re-verified in Phase 7 by the Phase 2 suites (all pass): approved/unapproved domains, unverified e-mail, invalid
  or tampered tokens, wrong nonce/state, inactive and uninvited users, fixation, expiry, revocation, CSRF.
  **Live Google sign-in is not claimed** until tested on staging with the company's OAuth client (S7-13).

### A08 Software and data integrity failures
- Lockfile with integrity hashes; CI runs `npm ci`. The release package carries a SHA-256 checksum and a manifest
  of every file's checksum. Workbooks: macros refused, formulas and external links never evaluated.

### A09 Logging and monitoring failures
- Structured JSON logs (pino) with redaction of cookies, authorisation headers, tokens and secrets; request ids.
- Activity log covers sign-in/out, failures, user and permission changes, every data write (before/after), MIS
  imports and exports, report access, refusals (new), retention runs (new). It is read-only in the interface.
- New: slow-request warnings and a periodic memory/event-loop summary. See `docs/operations/TROUBLESHOOTING.md`.

### A10 Server-side request forgery
- The only outbound requests go to Google's fixed discovery/JWKS/token endpoints. No user-supplied URL is fetched.

## 3. File uploads (MIS)

Re-verified by the Phase 5/6 suites (all pass): signature check (ZIP/OOXML), per-file size limit, uncompressed
size, entry count and cell limits (zip-bomb guard), macro refusal, no formula evaluation, workbooks processed in
memory and never written to disk or stored (B-09), previews hold only sanitised data and expire (24 h), contact
columns never read, raw workbook contents never logged or audited, path traversal impossible (no file names are
used as paths).

## 4. Personal data

Artists' contact details are never read or stored. Users hold name, e-mail, role and last sign-in. Audit rows
hold the actor's name and, for refusals and sign-in events, the IP address (S7-14). Exports exclude contact data,
credentials and session data.

## 5. Residual risk accepted for v1 (owner to confirm)

S7-11 (Low), S7-14 (Info), S7-15 (Info). S7-12 and S7-13 need a decision or Phase 8 respectively.
