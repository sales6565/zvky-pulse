# Security

Status: **Design (Phase 0).** Controls are implemented from Phase 1–2 and reviewed in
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
- SheetJS from npm (0.18.5) has two high-severity advisories (prototype pollution, ReDoS);
  use the vendor's fixed release (≥ 0.20.3) pinned by checksum. Upload size limited before parsing.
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
- `.env.example` documents names only. gitleaks runs in CI.

## Data protection
- Synthetic data in development and CI; pseudonymised fixture only if B-12 approved.
- Backups encrypted at rest when stored off-server; access limited to named admins.
- Retention per B-19.

## Reporting a vulnerability
Contact the ZVKY PULSE technical owner (to be named) — do not open a public issue.
