#!/usr/bin/env bash
# ZVKY PULSE — verify a backup file without restoring it (Phase 7).
#   BACKUP_PASSPHRASE_FILE=… bash scripts/db-backup-verify.sh <backup file>
# Checks: the .sha256 next to it matches; the file decrypts (if .enc) and decompresses; the SQL dump ended
# normally ("Dump completed"); it contains the migration history and the core tables. Exit 0 = usable.
set -euo pipefail
F="${1:?usage: db-backup-verify.sh <backup file>}"
[[ -f "$F" ]] || { echo "No such file: $F" >&2; exit 2; }
( cd "$(dirname "$F")" && sha256sum --quiet -c "$(basename "$F").sha256" ) || { echo "checksum mismatch" >&2; exit 1; }

stream() {
  if [[ "$F" == *.enc ]]; then
    : "${BACKUP_PASSPHRASE_FILE:?BACKUP_PASSPHRASE_FILE is needed to read an encrypted backup}"
    openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass "file:$BACKUP_PASSPHRASE_FILE" < "$F" | gunzip -c
  else
    gunzip -c < "$F"
  fi
}

# Read the whole dump once (grep -q would stop early and break the decode pipeline). A wrong passphrase, a
# truncated or corrupted file makes the pipeline fail here.
if ! INDEX=$(stream | grep -E '^(CREATE TABLE `|-- Dump completed)'); then
  echo "backup cannot be read (wrong passphrase, corrupted or empty file)" >&2; exit 1
fi
grep -q -- '-- Dump completed' <<< "$INDEX" || { echo "dump is incomplete (no completion marker)" >&2; exit 1; }
TABLES=$(grep -c '^CREATE TABLE' <<< "$INDEX" || true)
for t in _prisma_migrations users resources allocations projects clients activity_log settings; do
  grep -q "^CREATE TABLE \`$t\`" <<< "$INDEX" || { echo "table $t missing from dump" >&2; exit 1; }
done
echo "verified: $F ($TABLES tables, checksum ok, dump complete)"
