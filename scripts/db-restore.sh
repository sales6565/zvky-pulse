#!/usr/bin/env bash
# ZVKY PULSE — restore a backup into a database (Phase 7). See docs/operations/BACKUP_AND_RESTORE.md.
#
#   TARGET_DATABASE_URL=mysql://user:pass@host:3306/pulse_restore_test \
#   BACKUP_PASSPHRASE_FILE=… bash scripts/db-restore.sh <backup file> [--replace]
#
# Safety:
#   * the backup is verified first (checksum, decrypt, complete dump) — nothing is touched if that fails;
#   * the target must be EMPTY, unless --replace is given;
#   * a target whose name does not end in _test, _restore or _staging also needs RESTORE_CONFIRM=<db name>
#     (restoring over production is a deliberate, typed decision — see the runbook);
#   * the dump's own database name is rewritten to the target, so a production dump can be restored into a
#     scratch database for checking without touching production.
# After loading it prints the migration count and row counts of the core tables for comparison with the
# backup log. Then run `npm run db:migrate:deploy` (no-op when the versions match) and start the app.
set -euo pipefail
umask 077
F="${1:?usage: db-restore.sh <backup file> [--replace]}"
REPLACE="${2:-}"
: "${TARGET_DATABASE_URL:?TARGET_DATABASE_URL is not set}"
HERE="$(dirname "$0")"

bash "$HERE/db-backup-verify.sh" "$F"

read -r DB_USER DB_PASS DB_HOST DB_PORT DB_NAME < <(node -e '
  const u = new URL(process.argv[1]); const d = decodeURIComponent;
  console.log([d(u.username), d(u.password) || "-", u.hostname, u.port || "3306", u.pathname.slice(1)].join(" "));
' "$TARGET_DATABASE_URL")
[[ "$DB_PASS" == "-" ]] && DB_PASS=""
[[ "$DB_NAME" =~ ^[A-Za-z0-9_]+$ ]] || { echo "Unsafe database name." >&2; exit 2; }
if [[ ! "$DB_NAME" =~ _(test|restore|staging)$ && "${RESTORE_CONFIRM:-}" != "$DB_NAME" ]]; then
  echo "Refusing to restore into '$DB_NAME' without RESTORE_CONFIRM=$DB_NAME." >&2
  exit 2
fi

CNF=$(mktemp)
trap 'rm -f "$CNF"' EXIT
printf '[client]\nuser=%s\npassword=%s\nhost=%s\nport=%s\n' "$DB_USER" "$DB_PASS" "$DB_HOST" "$DB_PORT" > "$CNF"
CLIENT=$(command -v mariadb || command -v mysql)
q() { "$CLIENT" --defaults-extra-file="$CNF" -N -B "$DB_NAME" -e "$1"; }

N=$(q "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()")
if [[ "$N" != "0" ]]; then
  if [[ "$REPLACE" != "--replace" ]]; then
    echo "Target '$DB_NAME' has $N tables. Re-run with --replace to drop them first." >&2
    exit 2
  fi
  echo "dropping $N tables in $DB_NAME"
  DROPS=$(q "SELECT GROUP_CONCAT(CONCAT('\`', TABLE_NAME, '\`')) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()")
  q "SET FOREIGN_KEY_CHECKS = 0; DROP TABLE $DROPS; SET FOREIGN_KEY_CHECKS = 1;"
fi

stream() {
  if [[ "$F" == *.enc ]]; then
    openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass "file:$BACKUP_PASSPHRASE_FILE" < "$F" | gunzip -c
  else
    gunzip -c < "$F"
  fi
}

START=$(date +%s)
# Drop the dump's CREATE DATABASE / USE lines so it loads into the target database only.
stream | sed -E '/^CREATE DATABASE /d; /^USE `/d' | "$CLIENT" --defaults-extra-file="$CNF" --default-character-set=utf8mb4 "$DB_NAME"
echo "restored into $DB_NAME in $(( $(date +%s) - START )) s"
echo "migrations applied: $(q "SELECT COUNT(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL")"
for t in users resources allocations projects clients holidays activity_log imports snapshots; do
  printf '  %-14s %s rows\n' "$t" "$(q "SELECT COUNT(*) FROM \`$t\`")"
done
