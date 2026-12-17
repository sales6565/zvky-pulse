# Backup and restore

Applies to staging and production once the GoDaddy environment is known (Phase 8 adapts paths and scheduling).
Everything here was **tested only against disposable local databases** (§6). Never point these scripts at
production without the owner's approval for that operation.

## 1. What is backed up

The whole Pulse MariaDB database: people, clients, projects, bookings (including history), holidays, settings,
users and permissions, sessions, the activity log, import records and snapshots, and `_prisma_migrations` (so a
restore lands on the exact schema version). Uploaded MIS workbooks are never stored (B-09), so they are not in
backups. Application files are not backed up: they are rebuilt from Git tags / release packages.

## 2. Targets (provisional — B-18)

| | Proposed | Measured locally |
|---|---|---|
| Recovery point objective (RPO) | 24 hours (one backup a day; plus a manual backup before every deployment) | — |
| Recovery time objective (RTO) | 4 hours | Restore of a 500-person synthetic database (21 077 bookings, 1 301 audit rows): **0.8 s**; backup 0.4 s; verification 0.13 s. The RTO is dominated by people: noticing, deciding, copying the file. |

## 3. Taking a backup

```bash
DATABASE_URL='mysql://user:pass@host:3306/pulse' \
BACKUP_DIR=/home/<account>/pulse-backups \
BACKUP_PASSPHRASE_FILE=/home/<account>/.pulse-backup-passphrase \
bash scripts/db-backup.sh
```

- Consistent online dump (`--single-transaction`; users keep working), gzip, AES-256 (PBKDF2, 200 000 iterations).
- The passphrase is read from a file (create it once: `openssl rand -base64 48 > ~/.pulse-backup-passphrase;
  chmod 600 ~/.pulse-backup-passphrase`). **Store a copy of the passphrase off the server** (password manager of
  the two administrators). Without it no backup can be restored.
- Database credentials go to `mariadb-dump` through a private temporary option file, never on the command line.
- A `.sha256` file is written next to each backup and the backup is verified immediately; a backup that fails
  verification is renamed `*.failed` and the script exits non-zero.
- Rotation (hard links, stored once): daily copies kept 30 days, Sunday copies 12 weeks, 1st-of-month copies 12
  months (`BACKUP_DAILY_DAYS`, `BACKUP_WEEKLY_DAYS`, `BACKUP_MONTHLY_DAYS`).
- Output: one line `backup ok: <file> (<bytes> bytes, <s> s, encrypted=1)`.

**Schedule** (cron, if the host offers it — to be confirmed in Phase 8), for example 02:15 studio time:
`15 2 * * * cd /home/<account>/pulse && bash scripts/db-backup.sh >> logs/backup.log 2>&1 || echo FAILED >> logs/backup.log`

**Off-server copy (B-18, open).** A backup on the same server does not survive the loss of that server. Proposed:
copy the newest encrypted file daily to a company-controlled location (e.g. the company's Google Drive via the
administrator, or a second host). Encrypted files may be stored outside the company systems; the passphrase may not.

## 4. Checking a backup without restoring it

```bash
BACKUP_PASSPHRASE_FILE=… bash scripts/db-backup-verify.sh /path/pulse-pulse-20270104T021500Z.sql.gz.enc
```

Checks the checksum, that the file decrypts and decompresses, that the dump finished ("Dump completed"), and that
the migration history and core tables are present. Run it weekly on the newest backup and before any restore.

## 5. Restoring

```bash
TARGET_DATABASE_URL='mysql://user:pass@host:3306/pulse_restore_test' \
BACKUP_PASSPHRASE_FILE=… bash scripts/db-restore.sh <backup file> [--replace]
```

Safety built into the script:
- the backup is verified first; nothing is touched if verification fails;
- the target must be **empty**, unless `--replace` is given (then its tables are dropped first);
- a target whose name does not end in `_test`, `_restore` or `_staging` also needs `RESTORE_CONFIRM=<db name>` —
  restoring over production is a typed, deliberate decision;
- the dump's own database name is ignored, so a production backup can be restored into a scratch database for
  checking without touching production;
- afterwards it prints the migration count and row counts of the core tables.

### 5.1 Restore after a failed deployment (rollback)

1. Stop the application (control panel → stop, or stop the Node process).
2. Take one more backup of the current (broken) state for investigation: `db-backup.sh` with a different
   `BACKUP_DIR`.
3. Restore the **pre-deployment backup** (taken by the deployment, see `DEPLOYMENT.md`) with `--replace` and
   `RESTORE_CONFIRM=<production db name>`.
4. Deploy the previous release package (the tag before the failed one) — its code matches the restored schema.
5. `npm run db:migrate:deploy` → must print "No pending migrations to apply".
6. Start the application; check `GET /api/health/ready` returns `{"status":"ready","database":"ok"}`.
7. Sign in as an administrator; check the dashboard figures and the activity log's last entries match the time
   of the backup. Record the incident and the data window lost (between the backup and the failure).

Data written between the pre-deployment backup and the rollback is lost; announce a short freeze before deploying.

### 5.2 Restore after data loss or corruption (point in time = last backup)

Restore the newest good backup into `pulse_restore` first, compare with production (row counts, the affected
records, the activity log), then decide: either restore over production (5.1 steps 1, 3, 5–7) or copy the affected
records back by hand with an audited correction in the application. Prefer the latter when only a few records are
affected — it keeps everything entered since the backup.

## 6. Local test log (Phase 7, 2026-12-17)

Disposable local MariaDB 10.11 databases only.

| Test | Result |
|---|---|
| Backup of a 500-person synthetic database (`pulse_load_test`) | ok, 651 KB encrypted, 0.4 s |
| Verify the backup | ok, 24 tables, 0.13 s |
| Restore into empty `pulse_restore_test` | ok, 0.8 s, 6 migrations, 500 people, 21 077 bookings, 1 301 audit rows |
| Compare source and restore (`CHECKSUM TABLE` on bookings, people, audit, projects, users, migrations, snapshots) | identical |
| Wrong passphrase | refused ("backup cannot be read") |
| One byte changed in the file | refused (checksum mismatch) |
| Truncated file with a recomputed checksum | refused (decrypt error) |
| Restore into a non-empty database without `--replace` | refused |
| Restore into a non-test database name without `RESTORE_CONFIRM` | refused |
| Simulated failed deployment: half-applied migration recorded as failed, a stray table and column, bookings deleted; then restore of the pre-deployment backup with `--replace` | all checksums back to the pre-deployment values; stray table/column gone; `migrate deploy`: no pending migrations |
| Application restarted on the restored database | `/api/health/ready` → ready, 6 migrations |

The script bug found during this test (the verifier stopped reading the dump early and reported every backup as
broken) was fixed before commit (security review S7-16).

## 7. Retention of data inside the database (B-19, provisional)

`npm run retention` (after `npm run build`) reports what the provisional policy would delete — **dry run by
default**. `npm run retention -- --apply --operator "<name>"` deletes only: expired sessions and sign-in flows,
old rate-limit records, and expired import previews (the import row is kept, its parsed data cleared). Activity
log, import history and snapshot deletion stays **blocked** until the owner approves the policy and
`RETENTION_POLICY_APPROVED=true` is set. Bookings, people, projects and clients are never deleted by it. Every
applied run writes a `retention.cleanup` audit row with the counts. Take a backup before the first applied run.

| Data | Provisional period | Cleaned by |
|---|---|---|
| Bookings, projects, clients, people | indefinite | never |
| Operational activity log | 24 months | retention (after approval) |
| Security / sign-in log (`auth.*`, `session.*`, `access.denied`) | 12 months | retention (after approval) |
| MIS import records | 24 months (never one a kept snapshot refers to) | retention (after approval) |
| Snapshots | 24 months (the two newest always kept) | retention (after approval) |
| Unconfirmed import previews | 24 hours | server housekeeping + retention |
| Original workbooks | never stored | — |
| Expired sessions | removed within 7 days | server housekeeping + retention |
| Rate-limit records | 1 day | retention |
| Backups | daily 30 days, weekly 12 weeks, monthly 12 months | `db-backup.sh` rotation |
