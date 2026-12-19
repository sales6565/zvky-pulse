# Deployment

Status: **Requirements only (updated after Phase 1).** Nothing here is final until the GoDaddy
hosting specifications are confirmed. No root, Docker, PM2, Nginx or unrestricted
SSH is assumed.

## Target
- Production: `https://pulse.zvky.com` (B-17). Staging: proposed
  `https://pulse-staging.zvky.com` with a separate database (B-17).
- One Node.js application serving SPA + API; MariaDB on the same host or GoDaddy-managed.

## Compatibility requirements (from the audit)
- Node.js **22 LTS (≥ 22.12) or 24 LTS** preferred (A-20). The code base declares
  `engines: ^22.12.0 || ^24.0.0`; Prisma 7 and Vite 8 also accept ^20.19, but Node 20 reaches end of life
  in April 2026 and must not be used for production. Node 18 is end-of-life: not supported.
- MariaDB **≥ 10.6**, utf8mb4; a DB user able to run DDL for migrations.
- ~512 MB RAM for the Node process (MIS import parse peaks at ~170 MB in tests).
- Outbound HTTPS to Google OIDC endpoints.
- No headless Chromium, Redis or Docker required.
- Runtime needs **no native binaries**: Prisma 7 uses the pure-JS MariaDB driver adapter and the
  query compiler. Only the migration CLI (`prisma migrate deploy`) uses a native schema-engine
  binary for the host platform (linux-x64 glibc/musl, downloaded at install). If it can't run on the
  host, migrations are applied from GitHub Actions over an SSH tunnel, or the migration SQL files
  (`prisma/migrations/*/migration.sql`, plain MariaDB DDL) are applied manually via phpMyAdmin/CLI
  and recorded — decided once hosting is known.
- Production start: `node apps/server/dist/index.js` (Passenger-compatible: listens on `PORT`,
  graceful shutdown on SIGTERM/SIGINT). Built artefacts: `apps/server/dist`, `apps/web/dist`,
  `packages/*/dist`, production `node_modules`, `prisma/`.
- `TRUST_PROXY` must equal the number of proxies in front of Node (for correct client IPs and
  secure cookies behind GoDaddy's proxy).

## Phase 1 compatibility status
| Item | Status |
|---|---|
| Node 22.23 (local), engines ^22.12 \|\| ^24 | Verified locally |
| MariaDB 10.11 (local), 10.6 + 10.11 (CI matrix) | Migration applies on 10.11 locally; CI covers 10.6 |
| Prisma 7.10.1 runtime with MariaDB adapter | Verified (health/readiness, seed) |
| Single Node process serving SPA + API | Verified (`npm run build && npm start`) |
| GoDaddy plan, Node versions, SSH, DB grants, env vars, SSL, cron | **Unknown — waiting for hosting specs** |
| Phase 2 additions | Two pure-JS packages (`openid-client`, `jose`) and `cookie`; no native modules, no Redis. Sessions, sign-in flows and rate limits live in MariaDB. Outbound HTTPS to `accounts.google.com`, `oauth2.googleapis.com` and `www.googleapis.com` (JWKS) must be allowed from the host. A 15-minute in-process housekeeping timer replaces a cron job |

## Google Workspace sign-in (Phase 2)

Pulse uses "Sign in with Google" (OpenID Connect). It asks only for `openid email profile`; no Gmail, Drive
or other Google API permission. One OAuth client per environment (staging, production).

1. **Google Cloud project** owned by the ZVKY Workspace (a Workspace super-admin or delegated GCP admin):
   console.cloud.google.com → create project *ZVKY Pulse*.
2. **OAuth consent screen** → User type **Internal** (only users of the ZVKY Workspace can even reach the
   consent step). App name *Pulse*, support e-mail = a ZVKY admin mailbox, logo optional, authorised domain
   = the Pulse domain (e.g. `zvky.com`). Scopes: `openid`, `.../auth/userinfo.email`,
   `.../auth/userinfo.profile` — nothing else.
3. **Credentials → Create OAuth client ID** → *Web application*.
   - Authorised JavaScript origins: not needed (Pulse uses the server-side code flow; no Google script runs in the
     browser). Leave empty.
   - Authorised redirect URI: `https://pulse.zvky.com/api/auth/callback` — exactly `APP_BASE_URL` +
     `/api/auth/callback` (fixed in `apps/server/src/auth/oidc.ts`). Full steps: `docs/phase-8/GOOGLE_OAUTH_SETUP.md`.
4. Put the values in the **host's environment settings** (never in Git):
   `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_ALLOWED_DOMAINS` (comma-separated Workspace domains —
   B-15a, to be supplied by the owner), `APP_BASE_URL=https://pulse.zvky.com`, `SESSION_SECRET`
   (`openssl rand -base64 48`), `AUTH_MOCK_ENABLED` unset/false, `OIDC_ISSUER` unset.
   The server refuses to start in production if any of these is missing, if the base URL is not https, or
   if the mock is enabled.
5. Rotate the client secret in Google Cloud if it is ever exposed; update the host setting and restart.

If several domains are allowed, Google's account chooser shows all accounts; Pulse still checks the
Workspace (`hd`) claim and the e-mail domain on the server.

## First administrator (B-22)

1. Before the first start, set `BOOTSTRAP_ADMIN_EMAILS` to the work e-mail of the person who will be the
   first Super Administrator (comma-separated if a choice of people is wanted; only the **first** to sign in
   becomes admin). The domain must be in `GOOGLE_ALLOWED_DOMAINS`.
2. Deploy (the migration sets `meta.admin_bootstrap = 'pending'`), open Pulse, *Sign in with Google* with
   that account. Pulse creates the account as an active **Super Administrator** and owner of the executive
   report access list, records `admin.bootstrap` in the audit log and sets the bootstrap to `done`.
3. Remove `BOOTSTRAP_ADMIN_EMAILS` from the host settings (it is ignored from now on anyway).
4. In **Users & access**, invite the second administrator (B-06) and the other users, and set their role,
   permissions, projects, teams and executive-report access. Users sign in with Google once invited; Pulse
   sends no e-mail, so tell them.

The first administrator is also the executive report owner and keeps access. Nobody can change their own
executive report access (P-48), so a second administrator who needs the report is added to the list by the owner.

The bootstrap works **once**. Deactivating or demoting administrators later never re-opens it, and the
last active administrator can be neither deactivated nor demoted.

### Administrator recovery (all administrators locked out)

Only someone with shell access to the server and its environment can do this; it cannot be done from the web.

```bash
npm run admin:recover -- --email someone@<allowed-domain> --name "Full Name"
```

(The same as `node apps/server/dist/cli/admin-recover.js …`.) The command is part of the compiled server build
and needs **production dependencies only** — no `tsx`, no dev tools — so it works on the hosting server after a
normal production install and `npm run build` (verified in Phase 3 with `npm ci --omit=dev`). It reads
`DATABASE_URL` and `GOOGLE_ALLOWED_DOMAINS` from the environment (a local `.env` is loaded if present).

This is a **dry run** and prints what would change. Add `--confirm` to apply it. In one transaction it creates
the account as an *invited* Super Administrator, or promotes and re-activates the existing account, and
writes an `admin.recovery` audit row attributed to "server console (admin recovery)". The person then signs
in with Google as usual. Without SSH (shared hosting), run it with the hosting provider's terminal or
"run script" feature, or ask the developer to do it during a supervised session.

## Executive report PDF (Phase 6)
"Export PDF" uses the browser's print dialog ("Save as PDF"); the server needs no PDF library, fonts or headless
browser. Page numbers print in Chromium-based browsers (Chrome, Edge); Firefox and Safari may omit them.

## Phase 7 operations readiness
- **Release package:** `bash scripts/build-release.sh` builds `release/zvky-pulse-<version>-<commit>.tar.gz` plus a
  SHA-256 file from a clean commit, installs production dependencies only, and (with `VERIFY_DATABASE_URL` pointing
  at an empty `_test` database) checks start-up, the web app, `migrate deploy`, admin recovery (dry run) and the
  retention dry run. No development tools are needed on the server.
- **Backups:** `docs/operations/BACKUP_AND_RESTORE.md` (encrypted, verified, rotated daily 30 / weekly 12 /
  monthly 12; restore tested locally: 500 people restored in under a second, checksums identical).
- **Retention:** `npm run retention` (dry run by default); see `.env.example` `RETENTION_*`.
- **Monitoring:** `docs/operations/TROUBLESHOOTING.md`; health `/api/health`, readiness `/api/health/ready`,
  structured logs with `slow request`, `monitor` and `access.denied` entries.
- **Sizing (measured locally, not on GoDaddy):** Node minimum 1 vCPU / 1 GB RAM, recommended 2 vCPU / 2 GB RAM;
  disk 2 GB minimum, 10 GB recommended with rotated backups; host request timeout ≥ 60 s (120 s recommended). See `docs/phase-7/LOAD_TEST_RESULTS.md`.
- **Readiness register:** `docs/phase-7/PRODUCTION_READINESS.md`. Production deployment stays disabled.

## Phase 8 (staging) documents

Phase 8A prepared, Phase 8B not started (needs the hosting details and explicit authorisation):
`docs/phase-8/HOSTING_REQUIREMENTS.md` (checklist H-01…H-23, approach A VPS / B shared hosting) ·
`STAGING_DEPLOYMENT_PLAN.md` (environments, database guards, variable inventory, rollback, backups, workflow) ·
`GOOGLE_OAUTH_SETUP.md` · `STAGING_RUNBOOK.md` · `STAGING_ACCEPTANCE.md` · `RELEASE_MANIFEST.md` ·
`deploy-staging.workflow.yml` (inactive template). The sections below are the earlier summary; where they differ,
the Phase 8 documents win.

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
12. (Phase 5) Request timeout and request-body limit at the proxy in front of Node: an MIS import request can be up to
    44 MB of JSON (two 15 MB workbooks, base64), and a first import of 250 people commits in about 6 s (105 people: about 3 s).
13. (Phase 5) Memory per Node process: the MIS measurements peaked at 280–580 MB in one process (report §19).
    The `MIS_*` limits in `.env.example` can be lowered if the host is smaller.

## Planned pipeline (to be adapted to answers)

1. **CI (every push/PR) — implemented in Phase 1** (`.github/workflows/ci.yml`): hygiene check →
   `npm ci` → audit → prisma generate → lint → format → typecheck → MariaDB 10.6/10.11 service →
   `migrate deploy` → seed → Vitest → build → Playwright. No deploy steps. gitleaks added in Phase 7.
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
To be written in Phase 8: health endpoints, Google sign-in with an invited account, refusal of an
uninvited account, sign-out, role checks, sample read/write,
MIS import dry run, report export, logs clean, backup present.
