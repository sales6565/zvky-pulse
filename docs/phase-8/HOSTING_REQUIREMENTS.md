# Phase 8 — hosting requirements and verification checklist

Status: **preparation only.** The GoDaddy plan is not yet known; nothing here selects the final deployment method.
Sizing figures are estimates from the Phase 7 load test on the development machine
(`docs/phase-7/LOAD_TEST_RESULTS.md`), not measurements on GoDaddy.

## 1. Exact application runtime requirements

| Requirement | Value | Where it comes from |
|---|---|---|
| Node.js | **22.12+ or 24.x LTS** (`engines` in `package.json`; CI and the release are built on 22). Node 20 and older are refused. | Prisma 7, `process.loadEnvFile`, ESM |
| Module type | ES modules (`"type": "module"`); entry `apps/server/dist/index.js` | build |
| Start command | `npm start` (= `node apps/server/dist/index.js`), from the release folder | `package.json` |
| Install | `npm ci --omit=dev --ignore-scripts` in the release folder (npm workspaces; creates symlinks for the 6 local packages under `node_modules/@pulse/`) | release check |
| Listening | one HTTP port from `PORT` (default 3000), plain HTTP behind the host's HTTPS proxy; set `TRUST_PROXY=1` behind one proxy | `config.ts` |
| Processes | **one** Node process (no cluster, no worker); in-memory caches assume a single process | architecture (P-57) |
| Database | MariaDB **10.6 or newer** (10.11 recommended; CI runs both), InnoDB, `utf8mb4_unicode_ci`, reachable by TCP | CI, migrations |
| DB connections | pool of 5 by default (`?connection_limit=` on `DATABASE_URL`); `max_connections` ≥ 20 recommended | load test |
| DB rights — app user | `SELECT, INSERT, UPDATE, DELETE` on the Pulse database only | runtime |
| DB rights — migration user | above plus `CREATE, ALTER, INDEX, REFERENCES, DROP` on the Pulse database (only `prisma migrate deploy` uses it, via `MIGRATION_DATABASE_URL`) | migrations: 23 CREATE TABLE, 40 ALTER, indexes, CHECKs |
| Memory | 1 GB for Node minimum, 2 GB recommended (peak 0.43–0.56 GB at 105 people; 1.06 GB at 500) | load test |
| CPU | 1 vCPU minimum, 2 recommended | load test |
| Disk | ≥ 2 GB (release ≈ 1.6 MB packed; **≈ 405 MB and ≈ 16,000 files installed** with production `node_modules`; keep 2–3 releases for rollback; logs); 10 GB recommended with 12 months of encrypted backups | measured from the release |
| Request body | MIS upload: up to 15 MB per workbook sent base64 in JSON → **≥ 25 MB** at the proxy (40 MB recommended) | P-40/P-41 |
| Request time | host/proxy timeout **≥ 60 s** (120 s recommended, = `REQUEST_TIMEOUT_SECONDS`) | import apply |
| Outbound HTTPS | `accounts.google.com`, `oauth2.googleapis.com`, `www.googleapis.com` (discovery, token, JWKS) on 443 | `oidc.ts` |
| Inbound | HTTPS 443 only, to the host's proxy; Node's port must not be public | security |
| Time | process clock UTC (`TZ=UTC`); studio time zone is the `studioTimeZone` setting (Asia/Kolkata) | settings |
| Tools for backups | `mariadb-dump` (or `mysqldump`), `gzip`, `openssl`, `sha256sum`, bash; a scheduler (cron) | `scripts/db-backup.sh` |
| Not needed | root access, Docker, Redis, PM2, Nginx, headless Chromium, any AI service, the handoff package, real-data fixtures | design |

## 2. Hosting verification checklist (to be answered by the owner / GoDaddy)

Fill in "Actual" and "Evidence" (screenshot of the control panel, command output). An item is only ticked with
evidence (readiness rule).

| # | Item | Needed | Actual | Evidence | Blocks |
|---|---|---|---|---|---|
| H-01 | Hosting plan type | VPS (approach A) or shared/managed with a Node.js app manager (approach B); plan name | | | Staging |
| H-02 | Operating system | Linux (AlmaLinux/CloudLinux/Ubuntu); version | | | Staging |
| H-03 | CPU | ≥ 1 vCPU (2 recommended); shared-hosting CPU limit (LVE "SPEED") if any | | | Staging |
| H-04 | RAM | ≥ 1 GB for Node (2 GB recommended); shared-hosting memory limit (LVE "PMEM") | | | Staging |
| H-05 | Storage | ≥ 2 GB free (10 GB recommended); inode/file-count limit (one installed release ≈ 16,000 files) | | | Staging |
| H-06 | Node.js versions | 22.12+ or 24.x selectable | | `node -v` | Staging |
| H-07 | MariaDB version | ≥ 10.6 (`SELECT VERSION();`); same server or remote host | | | Staging |
| H-08 | Separate databases and users | can create `pulse_staging` and `pulse_production` with separate users and per-database grants | | | Staging |
| H-09 | SSH access | available? key-based? account user or root? | | | Method |
| H-10 | Application process management | Passenger/"Setup Node.js App", systemd, or another; automatic restart after a crash or reboot | | | Staging |
| H-11 | Reverse proxy | Apache/LiteSpeed/Nginx in front of Node; can it forward to a local port; does it set `X-Forwarded-Proto`; number of proxy hops (`TRUST_PROXY`) | | | Staging |
| H-12 | Environment variables | can be set in the control panel (or a protected file outside the web root) and survive restarts | | | Staging |
| H-13 | SSL | AutoSSL / Let's Encrypt for `pulse-staging.zvky.com` and `pulse.zvky.com`; HTTP → HTTPS redirect | | | Staging |
| H-14 | DNS | who manages `zvky.com`; can `pulse-staging` and `pulse` records be created | | | Staging |
| H-15 | Request body limit | ≥ 25 MB at the proxy/app manager | | | Staging (MIS) |
| H-16 | Request execution timeout | ≥ 60 s | | | Staging (MIS) |
| H-17 | Database connection limit | `max_user_connections` / `max_connections` ≥ 10 for the Pulse user | | | Staging |
| H-18 | Scheduled jobs | cron available for the account; minimum interval | | | Backups |
| H-19 | Backup tools | `mariadb-dump`/`mysqldump`, `openssl`, `gzip`, `sha256sum` on PATH for the account; GoDaddy's own backup product and its retention | | | Backups |
| H-20 | Log access | where stdout/stderr of the Node process go; rotation; how long kept | | | Operations |
| H-21 | Outbound HTTPS to Google | `curl -sI https://accounts.google.com/.well-known/openid-configuration` from the server returns 200 | | | Sign-in |
| H-22 | GitHub deployment connectivity | can GitHub Actions reach the server by SSH (port, IP allow-listing); or only outbound from the server (pull) | | | Method |
| H-23 | Existing sites on the account | other apps or `.htaccess` that must not be disturbed | | | Staging |

## 3. Approach A — GoDaddy VPS with SSH and administration access

Suitable when H-01 = VPS and H-09 = SSH with sudo (or a dedicated account with systemd user services).

- **Layout:** a dedicated system user `pulse` (no login shell for others), `/srv/pulse/{releases,shared,backups}`;
  `/srv/pulse/current` → symlink to the active release; environment file `/srv/pulse/shared/staging.env`
  (mode 600, owner `pulse`), never in a release folder or Git.
- **Node:** install Node 22 LTS from the distribution's NodeSource/official packages or `nvm` for the `pulse`
  user; pin the major version.
- **Process:** a systemd unit (`Restart=on-failure`, `EnvironmentFile=/srv/pulse/shared/staging.env`,
  `WorkingDirectory=/srv/pulse/current`, `ExecStart=/usr/bin/node apps/server/dist/index.js`, `User=pulse`,
  `NoNewPrivileges=yes`, `ProtectSystem=strict`, `ReadWritePaths=/srv/pulse/backups`). Restart =
  `systemctl restart pulse-staging`. No PM2 needed.
- **Proxy:** the installed web server (Apache or Nginx) terminates HTTPS (Let's Encrypt/certbot or the panel's
  AutoSSL) and proxies to `127.0.0.1:3000`; body limit 40 MB; timeout 120 s; `X-Forwarded-Proto` passed;
  `TRUST_PROXY=1`. Port 3000 bound to localhost only (firewall closed).
- **Database:** local MariaDB 10.11; `pulse_staging` with `pulse_stg_app` and `pulse_stg_migrate`; production
  later with different users and passwords; bind to localhost.
- **Deploy:** GitHub Actions (manual, approval-gated environment) uploads the release tarball and checksum over SSH
  with a deploy key restricted to the `pulse` user (and, if possible, to one forced command), verifies the
  checksum, backs up, migrates, switches the symlink, restarts, checks readiness, rolls back on failure.
- **Backups:** cron for the `pulse` user runs `scripts/db-backup.sh` nightly; copy off-server per B-18.
- **Pros:** full control of timeouts, body limits, process restart and logs; zero-downtime symlink switch.
- **Cons:** the server must be patched and monitored (OS updates, firewall, MariaDB updates) — an operational
  responsibility to assign.

## 4. Approach B — shared or managed hosting with a Node.js application manager (cPanel "Setup Node.js App")

Suitable when H-01 = cPanel hosting with the Node.js app feature (Phusion Passenger on CloudLinux).

- **App:** created in cPanel → *Setup Node.js App*: Node version 22 (if offered), mode *Production*, application
  root e.g. `pulse-staging/current`, URL `pulse-staging.zvky.com`, startup file (see compatibility note 1).
- **Environment:** variables entered in the same screen (stored by cPanel outside the web root); restart from the
  screen or `touch tmp/restart.txt` in the application root.
- **Install:** cPanel's *Run NPM Install* reads `package.json` in the app root, or `npm ci --omit=dev` from the
  cPanel Terminal after `source` of the app's virtual-environment activation command shown on the screen.
- **Database:** cPanel → *MySQL Databases*: create the database and users (cPanel prefixes names with the account
  name, e.g. `acct_pulse_stg`; set `EXPECTED_DATABASE_NAME` to that full name) and grant per-database rights.
- **Deploy:** if SSH is allowed (H-09), the same GitHub Actions upload as approach A, then `touch tmp/restart.txt`.
  If not: download the release tarball and checksum from the GitHub Release, upload in cPanel *File Manager*,
  verify the checksum in *Terminal* (`sha256sum -c`), extract into a new `releases/<version>` folder and point the
  app root to it (a manual, documented procedure; the runbook marks these steps).
- **Backups:** cPanel *Cron Jobs* runs `scripts/db-backup.sh`; off-server copy per B-18; GoDaddy's own account
  backups as a second layer.
- **Pros:** no server administration; SSL and DNS in the same panel.
- **Cons / limits:** CPU, memory and process limits (LVE) may be below the recommended sizing; Passenger may stop
  idle apps (first request after idle is slow and the runtime monitor/housekeeping timers pause); limited control
  of request timeout and body size; logs are less accessible.

### Compatibility notes for approach B (to verify on the real account; not assumed)

1. **ES-module startup file.** Older Passenger versions load the startup file with `require()`, which cannot load an
   ES module. If the app does not start, use a two-line CommonJS loader as the startup file
   (`app.cjs`: `import('./apps/server/dist/index.js');`) — to be added only if needed and tested on staging.
2. **Port.** Passenger tells the app which port/socket to use through `PORT`; Pulse already reads `PORT`.
3. **`node_modules` as a symlink.** CloudLinux's Node selector keeps `node_modules` in a virtual environment and
   links it into the app root. npm workspaces create links under `node_modules/@pulse/`; check they resolve after
   install (`node -e "import('@pulse/core').then(()=>console.log('ok'))"` from the app root).
4. **Idle shutdown.** If Passenger stops the app when idle, hourly housekeeping (session/rate-limit clean-up)
   runs only while the app runs; schedule `npm run retention -- --apply --operator cron` via cron as a backstop
   (only housekeeping categories run until B-19 is approved).
5. **Body/timeout limits** set by the host may be fixed; if below H-15/H-16, MIS imports of large workbooks fail and
   `MIS_UPLOAD_MAX_MB` must be lowered — a functional limitation to accept or a reason to choose a VPS.

## 5. Incompatibilities that would block Pulse

- Node below 22.12 (Prisma 7 and the build target) — a Prisma 6 fallback exists in the plan but is a code change.
- MariaDB below 10.6 or MySQL 5.7 (CHECK constraints, JSON, `utf8mb4` defaults).
- No way to set secret environment variables outside the web root.
- No outbound HTTPS to Google (sign-in impossible).
- No HTTPS in front of the app: production cookies are `Secure` and `__Host-` prefixed, so browsers drop them over
  plain HTTP and sign-in cannot complete. (`X-Forwarded-For`/`-Proto` are needed only for correct client IPs in rate
  limits and logs, with `TRUST_PROXY` set to the number of proxies.)
- Only PHP hosting without a Node.js application feature.
