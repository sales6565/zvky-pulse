# Deployment

Status: **Requirements only (Phase 0; compatibility requirements updated from the audit).** Nothing here is final until the GoDaddy
hosting specifications are confirmed. No root, Docker, PM2, Nginx or unrestricted
SSH is assumed.

## Target
- Production: `https://pulse.zvky.com` (B-17). Staging: proposed
  `https://pulse-staging.zvky.com` with a separate database (B-17).
- One Node.js application serving SPA + API; MariaDB on the same host or GoDaddy-managed.

## Compatibility requirements (from the audit)
- Node.js **^20.19, ^22.12 or ≥ 24** (Prisma 7). If only Node 18 is offered, fall back to Prisma 6.
- MariaDB **≥ 10.6**, utf8mb4; a DB user able to run DDL for migrations.
- ~512 MB RAM for the Node process (MIS import parse peaks at ~170 MB in tests).
- Outbound HTTPS to Google OIDC endpoints.
- No headless Chromium, Redis or Docker required.

## Hosting questions (please answer before Phase 8)

1. Which GoDaddy product? (cPanel shared/"Web Hosting" with *Setup Node.js App*,
   Business Hosting, VPS, or Dedicated.) Plan name if possible.
2. Node.js versions offered (need 20 or 22 LTS) and how the app is started
   (Passenger/"Setup Node.js App", custom start command, or own process manager).
3. SSH access: available? Key-based? Can GitHub Actions connect inbound (any IP
   allow-listing)? Is `rsync` installed?
4. MariaDB: version, host (localhost or remote), max DB size, can we create separate
   users with different grants (migration user vs app user), remote access allowed?
5. Resource limits: RAM, CPU, process count, inodes, disk; can `npm ci` run on the
   server, or must we ship `node_modules`?
6. Can environment variables be set in the control panel (needed for secrets)?
7. SSL: AutoSSL / Let's Encrypt available for the subdomain? Who controls DNS for
   `zvky.com` (GoDaddy or elsewhere)?
8. Cron jobs available (for nightly `mysqldump` backups)? Is `mysqldump` on PATH?
9. Where do stdout/stderr logs go, and is there log rotation?
10. Outbound HTTPS allowed (needed to reach Google OIDC endpoints)?
11. Any existing site on the same account whose `.htaccess` or Node config we must
    not disturb?

## Planned pipeline (to be adapted to answers)

1. **CI (every push/PR):** install → lint → typecheck → Vitest → MariaDB service
   container → `prisma migrate deploy` → Playwright → build → gitleaks.
2. **Release:** tag `vX.Y.Z` on `main` → GitHub Actions builds a release artefact
   (server bundle + `web/dist` + production `node_modules` + `prisma/migrations`).
3. **Deploy (manual approval gate via GitHub Environments):** SSH → upload to
   `releases/<version>/` → backup database → `prisma migrate deploy` → switch
   `current` symlink (or copy) → restart (e.g. `touch tmp/restart.txt` on Passenger)
   → hit `/api/health/ready` → mark success or roll back.
4. Fallback if no SSH from Actions: Actions produces the artefact; a cPanel Git /
   manual upload procedure is documented.

## Rollback
- Keep the last 3 releases on disk; rollback = point `current` at the previous
  release and restart.
- Migrations are expand-only per release, so the previous code runs on the new schema.
  If a migration itself must be undone, restore the pre-deploy backup (data entered
  since is re-applied from audit log or re-keyed — documented case by case).

## Backups
- Nightly `mysqldump --single-transaction` via cron, compressed, 14 daily + 8 weekly
  kept, copied off-server (destination per B-18). Pre-deploy dump on every release.
- Quarterly restore test into staging, recorded in `PROGRESS.md`.

## Verification checklist (per deploy)
To be written in Phase 8: health endpoints, login, role checks, sample read/write,
MIS import dry run, report export, logs clean, backup present.
