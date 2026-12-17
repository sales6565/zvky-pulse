# Operations: monitoring and troubleshooting

For the person looking after Pulse on the server (an administrator with hosting access). Pulse is one Node.js
process serving the web app and the API, plus a MariaDB database. No external monitoring service is used
(owner instruction); everything below uses the application's own endpoints and logs.

## 1. Health signals

| Signal | Where | Healthy |
|---|---|---|
| Liveness | `GET /api/health` | `200 {"status":"ok", …}` — the process is up |
| Readiness | `GET /api/health/ready` | `200 {"status":"ready","database":"ok","migrationsApplied":N}`; `503` when the database is unreachable or migrations are missing |
| Runtime summary | log line `runtime stats` every 15 min (`MONITOR_INTERVAL_MINUTES`) | `rssMb`, `heapUsedMb`, event-loop `p99Ms`/`maxMs`, uptime. Logged as `runtime stats (attention)` at warn level when the event-loop p99 is above 500 ms or memory above 1 GB |
| Slow requests | log line `slow request` (warn) with route pattern, status and ms | Requests over `SLOW_REQUEST_MS` (2 s). A few during an MIS import are normal |
| Server errors | log line `request failed` (error) with request id and stack | None. Users see the request id in the error message |
| Sign-in problems | Activity log → `auth.login` with outcome failure (reason recorded) | Occasional failures are normal (wrong account) |
| Refusals / probing | Activity log → `access.denied` (route, missing permission, IP) | Rare; repeated rows from one user or IP deserve a look |
| Imports | Activity log `mis.import.*`, MIS import → History | `applied` or `discarded`; `failed` needs a look |
| Report generation | Activity log `report.executive.*` | Failures appear as `request failed` in the log |
| Backups | `logs/backup.log` (cron) — one `backup ok` line a day | A day without it, or `FAILED`, needs action |
| Disk | Host control panel | Keep ≥ 2 GB free: logs + rotated backups grow (≈ 1 MB per encrypted backup at today's size) |

An external uptime check (e.g. the host's own monitor) can poll `/api/health/ready` every 5 minutes; this needs
no new service and is the recommended alert for staging and production (Phase 8 confirms what the host offers).

## 2. Logs

- JSON lines on standard output (pino). The host's Node.js application log captures them (path confirmed in
  Phase 8). Every request has a request id (`reqId`), also returned to the browser in error responses.
- Redacted automatically: cookies, authorisation headers, CSRF tokens, OAuth codes, tokens, secrets. Request
  bodies are not logged.
- Find one user's failed request: ask for the request id shown in the error message, then search the log for it.
- `LOG_LEVEL=debug` temporarily for more detail; set back to `info` afterwards.

## 3. Common incidents

### The site does not load
1. `GET /api/health` — no answer: the process is down. Restart the application from the control panel. Check the
   log for `fatal` lines (the process exits on an unexpected error so the host restarts it).
2. Health OK but `/api/health/ready` is 503: the database. Check MariaDB is running and `DATABASE_URL` is right;
   `"migrations missing"` → run `npm run db:migrate:deploy`.
3. Both OK but the browser shows an error page: check TLS/domain settings at the host (Phase 8).

### Everybody is slow
1. Look for `runtime stats (attention)` and `slow request` lines. An MIS import apply (a few seconds) or Excel
   exports during busy times cause short spikes; they pass.
2. Memory above 1 GB for a long time or growing every 15 minutes → restart the application at a quiet moment
   and report it (with the log lines) for investigation.
3. Check the database server's own load in the control panel.

### A user cannot sign in
The screen they see names the reason; the activity log (`auth.login`, outcome failure) records it too.
- **"You don't have access yet"** → not invited: Admin → Users → Invite.
- **"Your access is switched off"** → deactivated: an administrator reactivates them.
- **"Use your work account"** → wrong Google account or a domain not in `GOOGLE_ALLOWED_DOMAINS`.
- **"Email not verified"** → a personal or unverified Google account.
- **"Account doesn't match"** → the e-mail is linked to a different Google account (e.g. re-created account):
  an administrator checks the user and contacts support for the Google identity link.
- **"Too many attempts"** → sign-in rate limit for their network; wait for the window (`RATE_LIMIT_WINDOW_MINUTES`).
- **"Sign-in timed out" / "couldn't be checked"** → start again; if it repeats for everyone, check the server
  clock, `APP_BASE_URL` and the Google OAuth redirect URI (Phase 8 staging checklist).

### Nobody can administer Pulse (last administrator left or locked out)
Use the server-console recovery (`DEPLOYMENT.md` "First administrator"): `npm run admin:recover -- --email
<address> --name "<name>" --confirm`. It is audited and does not reopen the first-administrator bootstrap.

### "Someone else changed this — reload" (409 STALE / CONFLICT / PREVIEW_STALE)
Expected behaviour (no last-save-wins). The user reloads and repeats the change. `PREVIEW_STALE` on an import
means data changed after the preview: refresh the preview and apply again.

### An import failed
The activity log and MIS import → History show the reason. Nothing was saved (imports are all-or-nothing). Common
reasons: the workbook is too large or contains macros (limits in `.env`, P-40), a past date needs
`bookings.edit_past` and a reason, or the preview expired (24 h).

### A backup failed
Read `logs/backup.log`. Typical causes: disk full (free space, then rerun), wrong credentials in `DATABASE_URL`,
passphrase file missing or unreadable (`chmod 600`, owner = the app user). A file renamed `*.failed` did not pass
verification — never use it. Run the backup manually after fixing; then `db-backup-verify.sh` on it.

### Data looks wrong
1. Activity log: filter by the person, project or client and the date — every change has who, when, before and
   after, and the reason where required.
2. If an MIS import caused it: MIS import → History → detail, and "What changed".
3. Correct it in the application (audited). Restoring a backup is the last resort
   (`BACKUP_AND_RESTORE.md` §5.2).

## 4. Routine tasks

| When | Task |
|---|---|
| Daily (automatic) | Backup (`db-backup.sh` via cron); housekeeping inside the app every 15 minutes |
| Weekly | Glance at the log for `error`, `attention` and `slow request`; verify the newest backup (`db-backup-verify.sh`) |
| Monthly | `npm run retention` (dry run) and keep its output; check disk space; review `access.denied` rows |
| Quarterly | Test-restore the newest backup into a scratch database (`*_restore`) and compare counts |
| Before each deployment | Manual backup; follow `DEPLOYMENT.md` checklist |
