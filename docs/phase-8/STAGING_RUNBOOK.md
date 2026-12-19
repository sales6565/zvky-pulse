# Staging deployment runbook — `pulse-staging.zvky.com`

**Do not start until the owner has (1) supplied the hosting details and (2) explicitly authorised Phase 8B.**
Production is out of scope; nothing here touches a production database.

Notation: **A** = VPS with SSH (`HOSTING_REQUIREMENTS.md` §3), **B** = shared/managed hosting with cPanel
*Setup Node.js App* (§4). **PENDING** = depends on the host's answers; the exact command is filled in once known, not
guessed. Placeholders: `<ver>` release version-commit (e.g. `0.1.0-abc1234567`), `<app>` application directory,
`<acct>` hosting account. Secrets are typed into the host's own forms or files, never into chat or Git.

## 0. Before starting — information and approvals

| Needed | From | Status |
|---|---|---|
| Hosting answers H-01…H-23 | Owner / GoDaddy | open |
| Approach chosen (A or B) | Dev proposes, owner approves | open (after H-answers) |
| Google Workspace domain(s) (B-15a) | Owner | open |
| Google Cloud project + staging OAuth client | Workspace admin (`GOOGLE_OAUTH_SETUP.md`) | open |
| First and backup administrator (B-06/B-22) | Owner | open |
| DNS control for `zvky.com` (B-17) | Owner | open |
| Off-server backup destination (B-18) | Owner | open |
| Release commit pushed, CI green, package rebuilt from it | Dev | after push approval |
| Written Phase 8B authorisation | Owner | open |

Keep a deployment log (date, step, operator, result) — it becomes the staging evidence.

---

### 1. Verify hosting compatibility
- **Action:** go through `HOSTING_REQUIREMENTS.md` §2 (H-01…H-23) with the hosting answers; on the server:
  `node -v` (22.12+ or 24), `npm -v`, `mariadb --version` (or the cPanel *MySQL Databases* page), `df -h ~`,
  `which mariadb-dump mysqldump openssl gzip crontab`, `curl -sI https://accounts.google.com/.well-known/openid-configuration`.
- **Expected:** every *must* item satisfied; Google reachable (HTTP 200).
- **Verify:** fill the "Answer/evidence" column of the checklist.
- **Failure:** any *must* item missing → stop; report the gap and the options (§5 of the requirements).
- **Rollback:** nothing changed.

### 2. Configure staging DNS
- **Action:** in the DNS zone for `zvky.com` (GoDaddy *DNS → Manage*, or the company's DNS provider): A record
  `pulse-staging` → the server IP (A), or the record the hosting panel specifies for an addon/subdomain (B). TTL 600.
  **PENDING** (IP / target from the host).
- **Expected:** `dig +short pulse-staging.zvky.com` returns the server address.
- **Verify:** from two networks; wait for the TTL.
- **Failure:** wrong target → correct the record; no traffic reaches anything else meanwhile.
- **Rollback:** delete the record.

### 3. Configure HTTPS
- **Action:** A: certificate via the host's tooling (e.g. certbot) on the reverse proxy — **PENDING** (proxy type).
  B: cPanel *SSL/TLS Status* → run AutoSSL for `pulse-staging.zvky.com`.
- **Expected:** valid certificate, HTTP redirects to HTTPS.
- **Verify:** `curl -sI http://pulse-staging.zvky.com` → 301 to https; `curl -sI https://pulse-staging.zvky.com` → no TLS error;
  certificate subject and expiry in the browser.
- **Failure:** AutoSSL pending → wait/retry, check DNS; never run Pulse over plain HTTP (it refuses: `APP_BASE_URL` must be https, cookies are `__Host-`/`Secure`).
- **Rollback:** none needed.

### 4. Create the staging database and restricted users
- **Action:** create database `pulse_staging` (B: cPanel prefixes names — the real name becomes `<acct>_pulse_staging`;
  use that everywhere below). Users: `pulse_stg_app` (SELECT, INSERT, UPDATE, DELETE, CREATE TEMPORARY TABLES,
  EXECUTE on `pulse_staging` only) and `pulse_stg_migrate` (ALL on `pulse_staging` only). Character set `utf8mb4`,
  collation `utf8mb4_unicode_ci`. Strong generated passwords stored in the company password manager.
  A (SQL as DB admin):
  ```sql
  CREATE DATABASE pulse_staging CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  CREATE USER 'pulse_stg_app'@'localhost' IDENTIFIED BY '<typed on the server>';
  GRANT SELECT, INSERT, UPDATE, DELETE, CREATE TEMPORARY TABLES, EXECUTE ON pulse_staging.* TO 'pulse_stg_app'@'localhost';
  CREATE USER 'pulse_stg_migrate'@'localhost' IDENTIFIED BY '<typed on the server>';
  GRANT ALL PRIVILEGES ON pulse_staging.* TO 'pulse_stg_migrate'@'localhost';
  ```
  B: cPanel *MySQL Databases* (privileges chosen per user in the form; if only "ALL" is offered, record it as a
  limitation — P-66 candidate).
- **Expected:** the app user cannot create or drop tables.
- **Verify:** `mariadb -u pulse_stg_app -p pulse_staging -e "SELECT VERSION(); SHOW GRANTS;"`; check `@@version` ≥ 10.6.
- **Failure:** wrong grants → fix before continuing.
- **Rollback:** `DROP DATABASE pulse_staging; DROP USER …` (empty database; nothing lost).

### 5. Configure the Node.js runtime
- **Action:** A: install Node 22 or 24 LTS for the app user (distribution package or official binaries) — **PENDING**
  (OS, rights). Create a system user `pulse` and directories `<app>/releases`, `<app>/shared`. B: cPanel *Setup Node.js
  App* → *Create application*: Node 22/24, mode *Production*, application root `<app>/current`, URL
  `pulse-staging.zvky.com`, startup file `apps/server/dist/index.js` (see requirements §4 for the ESM loader note).
- **Expected:** `node -v` in the app's environment shows 22.12+ or 24.
- **Verify:** A: `sudo -u pulse node -v`; B: the panel and *Enter to the virtual environment* command.
- **Failure:** only Node ≤ 20 available → stop (Prisma 7 needs ≥ 20.19 and the release targets 22/24); report.
- **Rollback:** remove the app definition / directories.

### 6. Configure secure environment variables
- **Action:** set the variables in `STAGING_DEPLOYMENT_PLAN.md` §4 — A: `/etc/pulse/staging.env` (owner root, group
  pulse, mode 640) loaded by the systemd unit (`EnvironmentFile=`); B: *Setup Node.js App → Environment variables*.
  Generate `SESSION_SECRET` on the server: `openssl rand -base64 48`. Set `EXPECTED_DATABASE_NAME` to the real database
  name from step 4. Do **not** set `AUTH_MOCK_ENABLED`, `TEST_DATABASE_URL`, `SHADOW_DATABASE_URL`, `RETENTION_POLICY_APPROVED`.
- **Expected:** values present only in the host; nothing in the release directory.
- **Verify:** A: `sudo stat -c '%a %U:%G' /etc/pulse/staging.env`; both: `grep -r GOOGLE_CLIENT_SECRET <app>` finds nothing.
- **Failure:** a secret ended up in a file under `<app>` or in a log → delete it, rotate it (`GOOGLE_OAUTH_SETUP.md` §9).
- **Rollback:** remove the variables.

### 7. Configure Google OAuth
- **Action:** follow `GOOGLE_OAUTH_SETUP.md` §2–5: Internal consent screen, Web client *Pulse staging*, redirect URI
  `https://pulse-staging.zvky.com/api/auth/callback`; client id and secret typed into step 6's settings; set
  `GOOGLE_ALLOWED_DOMAINS` and `BOOTSTRAP_ADMIN_EMAILS`.
- **Expected:** client created with exactly that redirect and only `openid email profile`.
- **Verify:** screenshot of the client page (no secret visible) into the deployment log.
- **Failure:** `redirect_uri_mismatch` later → compare character by character with `APP_BASE_URL` + `/api/auth/callback`.
- **Rollback:** delete the client.

### 8. Transfer the approved release artifact
- **Action:** the owner-approved package `zvky-pulse-<ver>.tar.gz` and `zvky-pulse-<ver>.tar.gz.sha256` (built by
  `scripts/build-release.sh` from the pushed, CI-green commit). A: `scp` with a pinned host key, or the workflow
  (`deploy-staging.workflow.yml`, once activated). B: cPanel *File Manager → Upload* to `<app>/releases/`.
- **Expected:** both files in `<app>/releases/`.
- **Verify:** sizes match `RELEASE_MANIFEST.md`.
- **Failure:** retry; never take a package from anywhere else.
- **Rollback:** delete the uploaded files.

### 9. Verify the artifact checksum
- **Action:** `cd <app>/releases && sha256sum -c zvky-pulse-<ver>.tar.gz.sha256`
  (B without a terminal: compare the File Manager checksum, or ask GoDaddy — **PENDING**).
- **Expected:** `zvky-pulse-<ver>.tar.gz: OK`, and the value equals the one in the approval message / `RELEASE_MANIFEST.md`.
- **Failure:** mismatch → stop, delete, re-transfer; report if it repeats.
- **Rollback:** delete the files.

### 10. Install production dependencies
- **Action:** `cd <app>/releases && tar -xzf zvky-pulse-<ver>.tar.gz && cd zvky-pulse-<ver> && npm ci --omit=dev --ignore-scripts --no-audit`
  then `npm audit --omit=dev --audit-level=high`. B: in the panel's virtual environment, or *Run NPM Install*
  (check it uses `--omit=dev`; Passenger's `node_modules` symlink behaviour: requirements §4).
- **Expected:** install succeeds (~405 MB, ~16,000 files); audit reports no high/critical.
- **Verify:** `node -e "require('fs').accessSync('apps/server/dist/index.js')"`; `cat VERSION.json`.
- **Failure:** registry unreachable / out of disk / inode limit → report (H-05; npm registry reachable from the server); the old release is untouched.
- **Rollback:** delete `zvky-pulse-<ver>/`.

### 11. Apply database migrations
- **Action:** take a backup first if the database is not empty (step 19 tools). Then, from the release directory:
  `MIGRATION_DATABASE_URL='<typed in this shell only>' npm run db:migrate:deploy`
  (export the app's other variables first: A `set -a; . /etc/pulse/staging.env; set +a`; B the panel's environment).
- **Expected:** "All migrations have been successfully applied" (first time: every migration listed).
- **Verify:** `npx prisma migrate status` → "Database schema is up to date"; `/api/health/ready` (after step 12) shows `migrationsApplied`.
- **Failure:** stop; read the error; with a non-empty database restore the pre-migration backup (`STAGING_DEPLOYMENT_PLAN.md` §5). Never use `migrate dev`, `db push` or `migrate reset`.
- **Rollback:** empty first-time database → drop and recreate it (step 4).

### 12. Start the application
- **Action:** A: point `<app>/current` at the release (`ln -sfn releases/zvky-pulse-<ver> <app>/current`), then
  `sudo systemctl restart pulse-staging` (unit in requirements §3). B: set the application root to the release
  directory (or update the `current` link) and press *Restart* in *Setup Node.js App*.
- **Expected:** one Node process; JSON log line "ZVKY PULSE server started" with `env: production`.
- **Verify:** A: `systemctl status pulse-staging`, `journalctl -u pulse-staging -n 50`; B: the panel's log file / `stderr.log`.
- **Failure:** "Invalid configuration" → the message names the variable (never its value); fix step 6. Database name mismatch → wrong `DATABASE_URL` or `EXPECTED_DATABASE_NAME` — fix, do not remove the guard.
- **Rollback:** previous release link + restart (first deployment: stop the app).

### 13. Verify health and readiness
- **Action:** `curl -fsS https://pulse-staging.zvky.com/api/health` and `curl -fsS https://pulse-staging.zvky.com/api/health/ready`.
- **Expected:** `{"status":"ok",…,"version":"0.1.0"}` and `{"status":"ready","database":"ok",…}` (HTTP 200).
- **Verify:** response headers include `Strict-Transport-Security`, `Content-Security-Policy`, `X-Content-Type-Options`.
- **Failure:** 503 → database credentials/grants/migrations; 502/504 → proxy or Passenger config (**PENDING**).
- **Rollback:** as step 12.

### 14. Verify production rejection of mock authentication
- **Action:** `curl -s https://pulse-staging.zvky.com/__mock-idp/.well-known/openid-configuration | head -c 200`; and
  `curl -sI https://pulse-staging.zvky.com/api/auth/login`.
- **Expected:** the first returns the web app's HTML (no `"issuer"`); the second redirects (302) to `https://accounts.google.com/…` with `redirect_uri=https%3A%2F%2Fpulse-staging.zvky.com%2Fapi%2Fauth%2Fcallback`, `scope=openid+email+profile`, `code_challenge_method=S256`.
- **Failure:** any mock response → stop the app immediately; investigate `NODE_ENV`.
- **Rollback:** stop the app.

### 15. Sign in as the approved first administrator
- **Action:** the person named in `BOOTSTRAP_ADMIN_EMAILS` opens the site and signs in with Google.
- **Expected:** lands on the dashboard as Super Administrator; activity log shows `admin.bootstrap` and `auth.login`.
- **Verify:** Admin → Users shows one active Super Administrator; a second bootstrap attempt (another listed e-mail) is refused.
- **Failure:** "access denied" → check domain list, `email_verified`, the e-mail spelling; see `TROUBLESHOOTING.md`.
- **Rollback:** none needed (a wrong first admin is corrected with `admin:recover` + deactivation, both audited).

### 16. Configure authorised staging users
- **Action:** invite the backup Super Administrator, then a small UAT group (one per role: Management, Producer, Lead,
  MIS, Viewer), with projects/teams; grant executive report access only to those approved (P-48).
- **Expected:** each can sign in; navigation matches their role.
- **Verify:** activity log rows for each invite/role change.
- **Failure:** fix in Admin → Users.
- **Rollback:** deactivate the user (no hard deletes).

### 17. Load approved synthetic demonstration data
- **Action:** (per P-65) as administrator/MIS, import the committed synthetic workbooks
  `tests/fixtures/synthetic/mis-export-sample/sample-planner.xlsx` and `sample-running.xlsx` via MIS → Import:
  preview, then apply. Add a few synthetic projects/bookings by hand. **No real MIS files.**
- **Expected:** preview counts shown; apply succeeds; dashboard shows the synthetic studio.
- **Verify:** import history row with checksum; no file kept on disk (`ls` of the tmp directory unchanged).
- **Failure:** read the import errors; nothing is saved before apply.
- **Rollback:** restore the pre-import backup (staging only, with `RESTORE_CONFIRM`), or simply re-create the staging database while it holds only synthetic data.

### 18. Run the staging smoke tests
- **Action:** `STAGING_ACCEPTANCE.md` §B (S-01…S-25), plus the live sign-in tests G-1…G-9.
- **Expected:** all pass; no 5xx in the log.
- **Verify:** results and screenshots in `STAGING_ACCEPTANCE.md`.
- **Failure:** log a defect; fix only under the feature freeze rules; redeploy through steps 8–14.
- **Rollback:** previous release.

### 19. Test backup and restoration
- **Action:** set `BACKUP_DIR` (outside the web root, mode 700) and `BACKUP_PASSPHRASE_FILE` (mode 600). Run
  `bash scripts/db-backup.sh` then `bash scripts/db-backup-verify.sh <file>`. Create an empty `pulse_staging_restore`
  database, restore: `RESTORE_CONFIRM=pulse_staging_restore DATABASE_URL=…/pulse_staging_restore bash scripts/db-restore.sh <file>`;
  start a second instance (or temporarily point staging) at it, check readiness and counts; time everything.
  Schedule the daily cron (**PENDING**: cron availability H-18) and the off-server copy (**PENDING**: destination B-18).
- **Expected:** backup encrypted and verified; restore identical (counts and checksums per `BACKUP_AND_RESTORE.md` §6); restart works.
- **Verify:** record times → evidence for RPO 24 h / RTO 4 h on this host. Only now may the targets be called met for staging.
- **Failure:** missing `mariadb-dump`/`openssl`/cron → report, agree an alternative (requirements §5).
- **Rollback:** drop the restore database.

### 20. Review logs and performance
- **Action:** read a day of logs (errors, `slow request`, monitor lines with memory/event-loop); run a short
  synthetic load check from a workstation if the owner agrees (`scripts/load-test.ts` against staging, 10 users).
- **Expected:** no unexpected 5xx; p95 within `LOAD_TEST_RESULTS.md` order of magnitude; memory stable.
- **Verify:** numbers into `STAGING_ACCEPTANCE.md` §C.
- **Failure:** resource limits hit → report with figures (R-04).
- **Rollback:** none.

### 21. Obtain approval before importing real MIS data
- **Action:** present the staging evidence (sections A–D of `STAGING_ACCEPTANCE.md`) to the owner and ask in writing
  whether real MIS files may be imported into staging. **Stop here until that approval.**
- **Expected:** written approval or refusal.
- **Rollback:** n/a.
