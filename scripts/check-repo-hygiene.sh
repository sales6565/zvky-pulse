#!/usr/bin/env bash
# Fails if confidential or forbidden files are tracked by git (CLAUDE.md rule 3).
# Runs in CI and can be run locally before a push: bash scripts/check-repo-hygiene.sh
set -euo pipefail
fail=0
tracked=$(git ls-files)

check() { # $1 = description, $2 = extended regex on tracked paths, $3 = allow regex (optional)
  local hits
  hits=$(printf '%s\n' "$tracked" | grep -E "$2" | { if [ -n "${3:-}" ]; then grep -vE "$3"; else cat; fi; } || true)
  if [ -n "$hits" ]; then echo "::error::$1:"; printf '  %s\n' $hits; fail=1; fi
}

check "Handoff package files are tracked" '^handoff/'
check "Archives are tracked" '\.(zip|7z|rar|tar|tgz|gz)$'
check "Environment files are tracked" '(^|/)\.env($|\.)' '(^|/)\.env\.example$'
check "Spreadsheets outside the synthetic fixtures are tracked" '\.(xlsx|xlsm|xlsb|xls|csv)$' '^tests/fixtures/synthetic/'
check "SQL dumps outside prisma/migrations are tracked" '\.sql$' '^prisma/migrations/'
check "Key or certificate files are tracked" '\.(pem|key|p12|pfx|ppk)$|(^|/)id_(rsa|ed25519|ecdsa)'
check "Backups are tracked" '(^|/)(pulse-)?backups?/|\.(bak|dump|enc)$|\.sql\.gz|(^|/)pulse-[a-z0-9_]+-[0-9]{8}T[0-9]{6}Z'
check "Prototype data files are tracked" '(^|/)(seed\.js|Pulse\.html|expected-[0-9-]+\.json)$'

if [ "$fail" -ne 0 ]; then echo "Repository hygiene check FAILED"; exit 1; fi
echo "Repository hygiene check passed ($(printf '%s\n' "$tracked" | wc -l) tracked files)."
