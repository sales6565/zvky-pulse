# Security

Status: **Design; Phase 1 controls implemented** (see the table at the end). Remaining controls are implemented in Phase 2–3 and reviewed in
Phase 7. Risk assessment: `docs/phase-0/PHASE0_REPORT.md` §5.

## Authentication
- Google Workspace OIDC (authorization code + PKCE + state + nonce) via `openid-client`.
- Accept only verified emails whose ID-token `hd` claim is an approved domain (B-15),
  **and** who exist as invited/active rows in `users` (invite-only, A-12).
- No passwords stored. Backup admin per B-06.

## Sessions
- Opaque session id in an `httpOnly`, `Secure`, `SameSite=Lax` cookie; data in MariaDB.
- Regenerate id on login; idle timeout (proposed 8 h) and absolute timeout (proposed 7 d).
- Logout and admin "deactivate user" destroy all of that user's sessions.

## Authorisation
- Role → permission map in code; checked by middleware **and** inside services.
- No salary, cost or rate data exists in Pulse (A-15). The restricted dataset is the
  **executive report**: JSON/PDF/Excel produced only for users on its access list; the
  access list is changed only by the report owner and every change is logged.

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
- CSRF token required on POST/PUT/PATCH/DELETE; Origin header checked.
- Uploads: size limit, type and magic-byte check, parsed in memory, never stored in
  web root; spreadsheet export neutralises formula injection.

## Abuse and integrity
- Rate limits: auth endpoints strict, API general, uploads strict (DB-backed store).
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

## Reporting a vulnerability
Contact the ZVKY PULSE technical owner (to be named) — do not open a public issue.
