# Phase 8 — staging deployment plan (Phase 8A: preparation only)

Status: **prepared, not executed.** Nothing has been deployed, no deployment workflow is active, no production
database has been touched. Phase 8B (the actual staging deployment) starts only after the owner supplies the
hosting details and explicitly authorises it.

Related documents: `HOSTING_REQUIREMENTS.md` (checklist, approaches A and B) · `GOOGLE_OAUTH_SETUP.md` ·
`STAGING_RUNBOOK.md` (21 steps) · `STAGING_ACCEPTANCE.md` · `RELEASE_MANIFEST.md` · `CONTRAST.md` (P-54) ·
`deploy-staging.workflow.yml` (inactive template) · `../operations/BACKUP_AND_RESTORE.md`.

## 1. Environments

| | Local / CI | Staging | Production |
|---|---|---|---|
| URL | `http://localhost:3000` | `https://pulse-staging.zvky.com` | `https://pulse.zvky.com` |
| `NODE_ENV` | development / test | **production** | production |
| Database | `pulse_dev`, `pulse_test` (disposable) | `pulse_staging` (name to confirm with host) | `pulse_prod` (name to confirm) |
| DB users | root (local only) | `pulse_stg_app` (DML) + `pulse_stg_migrate` (DDL) | `pulse_prd_app` + `pulse_prd_migrate` |
| Google client | none (mock provider) | *Pulse staging* client | *Pulse production* client |
| Sign-in | mock IdP | live Google only | live Google only |
| Data | synthetic seed | synthetic only; real MIS only after explicit owner approval | real data (Phase 10) |
| Deployment | — | manual, approval-gated | **disabled** until Phase 10 is approved |

Staging and production never share a database, a database user, a Google client, a session secret, a backup
passphrase or a deploy key.

## 2. Guards that stop the wrong database being used

| Guard | Where | What it stops |
|---|---|---|
| `EXPECTED_DATABASE_NAME` (P-63, new) | `config.ts`, used by the server, `retention` and `admin:recover` | Staging configured with the production `DATABASE_URL` (or vice versa): the process refuses to start and names only the two database names, never the URL. Set it to `pulse_staging` on staging and `pulse_prod` on production. |
| Seed guard | `prisma/seed` `assertSeedTarget` | The synthetic seed runs only when the database name ends `_dev`, `_test` or `_local` and `NODE_ENV` is not production. `pulse_staging` and `pulse_prod` are refused. |
| Test-table guard | `apps/server/test/support/planning-tables.ts`, E2E reset | Test suites touch only databases whose name ends `_test`. |
| Restore guard | `scripts/db-restore.sh` | Restores only into an empty database, or with `--replace`; any name not ending `_test` also needs `RESTORE_CONFIRM=<database name>`. |
| Mock refusal | `config.ts` | `AUTH_MOCK_ENABLED=true` with `NODE_ENV=production` stops the server; the mock routes are never mounted in production. |
| Database grants | MariaDB | Each environment's users have rights on their own database only (`HOSTING_REQUIREMENTS.md` §1). |
| Release check | `scripts/build-release.sh` | Every package is started in production mode and must refuse the mock and a wrong database name before it is accepted. |

**Synthetic data on staging.** Because the seed refuses non-test names, staging demonstration data is loaded by
importing the committed **synthetic MIS workbooks** (`tests/fixtures/synthetic/mis-export-sample/`, or fresh ones from `scripts/generate-synthetic-mis.ts`)
through the normal MIS import screen, as the first administrator. This also exercises the import path on the real
host. (Alternative, if the owner prefers the full seed with users and permissions: seed a local `pulse_staging_local`
database and restore it on staging with `db-restore.sh` — needs `RESTORE_CONFIRM`. Decision P-65, below.)

## 3. Deployment flow (both hosting approaches)

```
CI green on the release commit ─▶ build-release.sh (versioned .tar.gz + .sha256, self-checked)
   ─▶ owner approves "deploy <version> to staging"
   ─▶ transfer package + checksum ─▶ verify checksum on the server
   ─▶ backup staging database (db-backup.sh, verified)
   ─▶ unpack into releases/<version> ─▶ npm ci --omit=dev --ignore-scripts
   ─▶ npm run db:migrate:deploy  (MIGRATION_DATABASE_URL, forward-only)
   ─▶ switch "current" to the new release ─▶ restart
   ─▶ /api/health and /api/health/ready ─▶ smoke tests (STAGING_ACCEPTANCE.md §B)
   ─▶ record the deployment (version, commit, checksum, operator, time) in DEPLOYMENTS.log on the server
       and in the GitHub Environment deployment history
   failure at any step ─▶ rollback (§5)
```

Approach A (VPS, SSH) can run this from GitHub Actions; approach B (shared hosting) is done by hand in cPanel, or
by Actions over SSH if the plan allows SSH. See `HOSTING_REQUIREMENTS.md` §3–4. The final approach is **not chosen**
until the hosting details are confirmed.

## 4. Environment variable inventory (no values)

Set in the host (cPanel *Setup Node.js App → Environment variables*, or `/etc/pulse/staging.env`, mode 600, owner
the app user, on a VPS). Never in Git, never in the release package. **S** = secret.

| Variable | Required on staging | Staging value / rule | Read by |
|---|---|---|---|
| `NODE_ENV` | yes | `production` | all |
| `PORT` | host-dependent | VPS: `3000` (behind the proxy); Passenger sets it itself | server |
| `APP_BASE_URL` | yes | `https://pulse-staging.zvky.com` (https enforced) | server |
| `TRUST_PROXY` | yes | `1` (one proxy hop) — confirm with host (H-11) | server |
| `DATABASE_URL` **S** | yes | `mysql://pulse_stg_app:<pw>@<host>:3306/pulse_staging` | server, CLIs |
| `MIGRATION_DATABASE_URL` **S** | recommended | same database, DDL user; not in the app environment — kept in its own file (e.g. `/etc/pulse/staging.migrate-url`, mode 600) and passed only to the migration step | `prisma migrate deploy` |
| `EXPECTED_DATABASE_NAME` | yes | `pulse_staging` | server, CLIs |
| `LOG_LEVEL` | no | `info` | server |
| `GOOGLE_CLIENT_ID` | yes | staging client id | server |
| `GOOGLE_CLIENT_SECRET` **S** | yes | staging client secret | server |
| `GOOGLE_ALLOWED_DOMAINS` | yes | approved Workspace domain(s) (B-15a) | server |
| `OIDC_ISSUER` | no | leave unset | server |
| `AUTH_MOCK_ENABLED` | no | unset / `false` (true is refused) | server |
| `BOOTSTRAP_ADMIN_EMAILS` | first start | first administrator's work e-mail | server |
| `SESSION_SECRET` **S** | yes | ≥ 32 chars, `openssl rand -base64 48`, unique to staging | server |
| `SESSION_IDLE_TIMEOUT_MINUTES` | no | default 480 | server |
| `SESSION_ABSOLUTE_TIMEOUT_HOURS` | no | default 168 | server |
| `RATE_LIMIT_WINDOW_MINUTES`, `RATE_LIMIT_AUTH_MAX`, `RATE_LIMIT_API_MAX` | no | defaults | server |
| `MIS_UPLOAD_MAX_MB`, `MIS_UNCOMPRESSED_MAX_MB`, `MIS_MAX_ZIP_ENTRIES`, `MIS_MAX_CELLS` | no | defaults; keep `MIS_UPLOAD_MAX_MB` below the host's body limit (H-15) | server |
| `REQUEST_TIMEOUT_SECONDS` | no | default; keep below the host's timeout (H-16) | server |
| `SLOW_REQUEST_MS`, `MONITOR_INTERVAL_MINUTES` | no | defaults | server |
| `WEB_DIST_DIR` | no | unset (built-in path) | server |
| `TZ` | recommended | `UTC` (server clock; the studio zone is a setting) | Node |
| `RETENTION_POLICY_APPROVED` | no | **unset** until B-19 is approved | retention CLI |
| `RETENTION_*_DAYS/HOURS` | no | provisional B-19 defaults built in | retention CLI |
| `BACKUP_DIR` | for backups | private directory outside the web root | backup scripts |
| `BACKUP_PASSPHRASE_FILE` | for backups | path to a mode-600 file; the passphrase itself also in the company password manager | backup scripts |
| `BACKUP_DAILY_DAYS` / `WEEKLY_DAYS` / `MONTHLY_DAYS` | no | 30 / 84 / 365 | backup scripts |
| `RESTORE_CONFIRM` | only when restoring | the target database name | restore script |
| `SHADOW_DATABASE_URL`, `BACKUP_ALLOW_UNENCRYPTED`, `TEST_DATABASE_URL`, `E2E_DATABASE_URL` | **never on staging/production** | — | development only |

## 5. Rollback

| Failure point | Action |
|---|---|
| Checksum mismatch, install fails | stop; the old release keeps running; nothing changed |
| Migration fails | MariaDB DDL is not transactional, so a half-applied migration can remain: stop the app, restore the pre-deploy backup with `db-restore.sh --replace` (`RESTORE_CONFIRM=pulse_staging`), keep the old release |
| App does not become ready, or smoke tests fail, **no migration in this release** | switch `current` back to the previous release, restart |
| Same, **with a migration** | migrations are forward-only and additive by policy; first try the previous release on the migrated schema (designed to work); if not, stop, restore the pre-deploy backup, previous release |
| Data problem found later | restore is a decision for the owner (it loses work done since the backup) |

Each rollback is recorded in `DEPLOYMENTS.log` with the reason.

## 6. Backup and recovery plan (provisionally approved targets)

- **Targets (provisional, owner-approved for planning):** RPO 24 h, RTO 4 h. **Not yet shown on GoDaddy** — they are
  claimed only after the staging restore test (runbook step 19) succeeds and is timed.
- **Daily** encrypted backup by cron (`scripts/db-backup.sh`, e.g. 02:15 studio time), verified (`db-backup-verify.sh`), rotated
  30 daily / 12 weekly / 12 monthly. Plus a backup before every deployment.
- **Off-server copy:** destination to be supplied by the owner (B-18). The copy job must use its own least-privilege
  credential stored on the server (not in Git), copy the encrypted file and its `.sha256`, and verify the checksum
  at the destination. Until a destination exists, the 24 h RPO only covers loss of the database, not of the server.
- **Passphrase:** a file readable only by the app user, plus a copy in the company password manager held by two
  people. Losing it makes every backup unreadable.
- **Restore test:** at least once on staging during Phase 8B and then quarterly: restore the latest off-server copy
  into an empty database, start a release against it, check readiness and the counts in `BACKUP_AND_RESTORE.md`.
  Local measurements (Phase 7, 500-person synthetic database): backup 0.4 s, verification 0.13 s, restore 0.8 s; host figures are pending.
- **Needs on the host:** `mariadb-dump` (or `mysqldump`), `openssl`, `gzip`, cron, and storage for about 30 + 12 + 12
  backups (expected well under 1 GB for the studio's size).

## 7. GitHub deployment workflow (proposal; not active)

The template is `docs/phase-8/deploy-staging.workflow.yml`. It is deliberately **outside** `.github/workflows/`, so
GitHub cannot run it. To activate it in Phase 8B (after approval) it is copied into `.github/workflows/` in its own
reviewed commit.

| Requirement | How the template meets it |
|---|---|
| Manual start only | `workflow_dispatch` with a `version` input; no push or schedule trigger |
| CI must be green | it looks up the CI run for the exact commit and refuses unless it succeeded |
| Approval gate | job uses the GitHub Environment `staging` with *required reviewers* (the owner); production has no job at all |
| Protected source | runs only from a `v*` tag or the approved branch; the Environment restricts deployment branches/tags |
| Versioned artifact + checksum | builds with `scripts/build-release.sh`, uploads the `.tar.gz` and `.sha256`, verifies again on the server |
| Least privilege | deploy SSH key only for the app account, restricted in `authorized_keys`; DB migration credential lives on the server, not in GitHub |
| Host verification | `known_hosts` pinned from an Environment secret; `StrictHostKeyChecking` stays on |
| Backup before migration | runs `db-backup.sh` and refuses to continue if it fails |
| Forward-only migrations | `npm run db:migrate:deploy` only |
| Restart, readiness, smoke | restart command for the chosen approach; polls `/api/health/ready`; runs `curl` smoke checks |
| Rollback | on failure switches `current` back and restarts; database restore stays a manual, approved step |
| Audit | GitHub deployment history + `DEPLOYMENTS.log` on the server |

GitHub Environment secrets needed (names only): `STAGING_SSH_HOST`, `STAGING_SSH_USER`, `STAGING_SSH_KEY`,
`STAGING_KNOWN_HOSTS`, `STAGING_APP_DIR`. No database, Google or session secrets go to GitHub.

## 8. New decisions raised in Phase 8A

| ID | Question | Recommendation |
|---|---|---|
| P-63 | `EXPECTED_DATABASE_NAME` required on staging/production | Yes; implemented (optional in dev/test). |
| P-64 | Text on client-coloured cells: dark, white or black, whichever passes 4.5:1 (`readableInk`) | Yes; implemented as part of P-54. |
| P-65 | How staging gets demonstration data | Import the committed synthetic MIS workbooks through the UI (recommended), or restore a seeded `_local` database. |

## 9. Blockers and information needed from the owner

See `STAGING_RUNBOOK.md` §0 and the readiness register (`docs/phase-7/PRODUCTION_READINESS.md`). In short: the hosting
answers H-01…H-23, the Google Workspace domain(s), who creates the Google Cloud project, the first and backup
administrators, DNS for `pulse-staging.zvky.com`, the off-server backup destination, and the explicit Phase 8B
authorisation.
