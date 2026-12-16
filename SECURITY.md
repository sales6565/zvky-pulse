# Security

Status: **Design (Phase 0).** Controls are implemented from Phase 1–2 and reviewed in
Phase 7. Risk assessment: `docs/phase-0/PHASE0_REPORT.md` §5.

## Authentication
- Google Workspace OIDC (authorization code + PKCE + state + nonce) via `openid-client`.
- Accept only verified emails whose ID-token `hd` claim is an approved domain (D-03),
  **and** who exist as active rows in `users` (Q-03).
- No passwords stored. Break-glass admin access: to be decided (Q-03).

## Sessions
- Opaque session id in an `httpOnly`, `Secure`, `SameSite=Lax` cookie; data in MariaDB.
- Regenerate id on login; idle timeout (proposed 8 h) and absolute timeout (proposed 7 d).
- Logout and admin "deactivate user" destroy all of that user's sessions.

## Authorisation
- Role → permission map in code; checked by middleware **and** inside services.
- Sensitive fields (cost rates, salaries, financials) stripped server-side for
  roles without permission — never hidden only in the UI.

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
- Synthetic data in development, CI and staging (unless the owner approves otherwise).
- Backups encrypted at rest when stored off-server; access limited to named admins.
- Retention per Q-08.

## Reporting a vulnerability
Contact the ZVKY PULSE technical owner (to be named) — do not open a public issue.
