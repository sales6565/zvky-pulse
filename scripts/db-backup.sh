#!/usr/bin/env bash
# ZVKY PULSE — MariaDB backup (Phase 7). See docs/operations/BACKUP_AND_RESTORE.md.
#
#   DATABASE_URL=mysql://user:pass@host:3306/dbname \
#   BACKUP_DIR=/home/<account>/pulse-backups \
#   BACKUP_PASSPHRASE_FILE=/home/<account>/.pulse-backup-passphrase \
#   bash scripts/db-backup.sh
#
# What it does:
#   * a consistent online dump (InnoDB, --single-transaction: no locks, the app keeps running) of the whole
#     database, including _prisma_migrations, so a restore lands on the exact schema version;
#   * gzip, then AES-256 encryption with a passphrase read from a file (never from the command line);
#   * a SHA-256 checksum file next to the backup, and an integrity check of what was written;
#   * rotation: daily copies kept 30 days, Sunday copies kept 12 weeks, 1st-of-month copies kept 12 months
#     (hard links, so a backup kept in several sets is stored once);
#   * credentials go to mariadb-dump through a private temporary option file, never on the command line.
# Exit status is non-zero on any failure (use it to alert from the cron job). Prints one summary line.
set -euo pipefail
umask 077

: "${DATABASE_URL:?DATABASE_URL is not set}"
: "${BACKUP_DIR:?BACKUP_DIR is not set}"
DAILY_DAYS="${BACKUP_DAILY_DAYS:-30}"
WEEKLY_DAYS="${BACKUP_WEEKLY_DAYS:-84}"
MONTHLY_DAYS="${BACKUP_MONTHLY_DAYS:-365}"
ENCRYPT=1
if [[ -z "${BACKUP_PASSPHRASE_FILE:-}" ]]; then
  if [[ "${BACKUP_ALLOW_UNENCRYPTED:-}" == "true" ]]; then ENCRYPT=0; else
    echo "BACKUP_PASSPHRASE_FILE is not set (set BACKUP_ALLOW_UNENCRYPTED=true only for local test databases)." >&2
    exit 2
  fi
elif [[ ! -r "$BACKUP_PASSPHRASE_FILE" ]]; then
  echo "Cannot read BACKUP_PASSPHRASE_FILE." >&2
  exit 2
fi

DUMP=$(command -v mariadb-dump || command -v mysqldump || true)
[[ -n "$DUMP" ]] || { echo "mariadb-dump / mysqldump not found." >&2; exit 2; }

# Parse mysql://user:pass@host:port/db (percent-decoding user and password).
read -r DB_USER DB_PASS DB_HOST DB_PORT DB_NAME < <(node -e '
  const u = new URL(process.argv[1]);
  const d = decodeURIComponent;
  console.log([d(u.username), d(u.password) || "-", u.hostname, u.port || "3306", u.pathname.slice(1)].join(" "));
' "$DATABASE_URL")
[[ "$DB_PASS" == "-" ]] && DB_PASS=""

CNF=$(mktemp)
trap 'rm -f "$CNF" "${TMP_OUT:-}"' EXIT
printf '[client]\nuser=%s\npassword=%s\nhost=%s\nport=%s\n' "$DB_USER" "$DB_PASS" "$DB_HOST" "$DB_PORT" > "$CNF"

mkdir -p "$BACKUP_DIR/daily" "$BACKUP_DIR/weekly" "$BACKUP_DIR/monthly"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
NAME="pulse-${DB_NAME}-${STAMP}.sql.gz"
[[ $ENCRYPT == 1 ]] && NAME="${NAME}.enc"
OUT="$BACKUP_DIR/daily/$NAME"
TMP_OUT="$OUT.partial"

START=$(date +%s)
if [[ $ENCRYPT == 1 ]]; then
  "$DUMP" --defaults-extra-file="$CNF" --single-transaction --quick --routines --triggers --events \
    --hex-blob --default-character-set=utf8mb4 --databases "$DB_NAME" \
    | gzip -6 \
    | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass "file:$BACKUP_PASSPHRASE_FILE" > "$TMP_OUT"
else
  "$DUMP" --defaults-extra-file="$CNF" --single-transaction --quick --routines --triggers --events \
    --hex-blob --default-character-set=utf8mb4 --databases "$DB_NAME" | gzip -6 > "$TMP_OUT"
fi
mv "$TMP_OUT" "$OUT"
( cd "$BACKUP_DIR/daily" && sha256sum "$NAME" > "$NAME.sha256" )

# Integrity: checksum matches, the archive decrypts and decompresses, and the dump finished.
if ! bash "$(dirname "$0")/db-backup-verify.sh" "$OUT" > /dev/null; then
  mv "$OUT" "$OUT.failed"; rm -f "$OUT.sha256"
  echo "backup FAILED verification: $OUT.failed (not counted as a backup)" >&2
  exit 1
fi

# Rotation sets (hard links: no extra space).
DOW=$(date -u +%u); DOM=$(date -u +%d)
if [[ "$DOW" == "7" ]]; then ln -f "$OUT" "$BACKUP_DIR/weekly/$NAME"; ln -f "$OUT.sha256" "$BACKUP_DIR/weekly/$NAME.sha256"; fi
if [[ "$DOM" == "01" ]]; then ln -f "$OUT" "$BACKUP_DIR/monthly/$NAME"; ln -f "$OUT.sha256" "$BACKUP_DIR/monthly/$NAME.sha256"; fi
find "$BACKUP_DIR/daily" -name 'pulse-*' -type f -mtime "+$DAILY_DAYS" -delete
find "$BACKUP_DIR/weekly" -name 'pulse-*' -type f -mtime "+$WEEKLY_DAYS" -delete
find "$BACKUP_DIR/monthly" -name 'pulse-*' -type f -mtime "+$MONTHLY_DAYS" -delete

SIZE=$(stat -c %s "$OUT")
echo "backup ok: $OUT ($SIZE bytes, $(( $(date +%s) - START )) s, encrypted=$ENCRYPT)"
