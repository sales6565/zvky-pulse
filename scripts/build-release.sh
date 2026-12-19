#!/usr/bin/env bash
# ZVKY PULSE — build a versioned production artifact and prove it runs with production dependencies only
# (Phase 7). Nothing is deployed. See DEPLOYMENT.md and docs/phase-7/PRODUCTION_READINESS.md.
#
#   bash scripts/build-release.sh                         build + package + self-check (no database)
#   VERIFY_DATABASE_URL=mysql://…/pulse_release_test \
#     bash scripts/build-release.sh                       … and also run `prisma migrate deploy` from the package
#
# Output (git-ignored): release/zvky-pulse-<version>-<commit>.tar.gz, its .sha256 and a MANIFEST.txt inside.
# The package holds compiled code, the built web app, the Prisma schema and migrations, the operations scripts
# and .env.example — never .env, the handoff, test fixtures, real data or source maps of the web app.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [[ -n "$(git status --porcelain --untracked-files=no)" && "${RELEASE_ALLOW_DIRTY:-}" != "true" ]]; then
  echo "Working tree has uncommitted changes; commit first (or RELEASE_ALLOW_DIRTY=true for a trial)." >&2
  exit 2
fi
VERSION=$(node -p 'require("./package.json").version')
COMMIT=$(git rev-parse --short=10 HEAD)
NAME="zvky-pulse-${VERSION}-${COMMIT}"
OUT="$ROOT/release"
STAGE=$(mktemp -d)
CHECK=$(mktemp -d)
trap 'rm -rf "$STAGE" "$CHECK"' EXIT

echo "1. build ($NAME)"
npm ci --no-audit --ignore-scripts > /dev/null
npm run build > /dev/null

echo "2. stage"
P="$STAGE/$NAME"
mkdir -p "$P"
cp package.json package-lock.json .npmrc prisma.config.ts .env.example "$P/"
mkdir -p "$P/prisma" && cp -r prisma/schema.prisma prisma/migrations "$P/prisma/"
for w in packages/core packages/xlsx packages/shared packages/calc apps/server apps/web; do
  mkdir -p "$P/$w"
  cp "$w/package.json" "$P/$w/"
  cp -r "$w/dist" "$P/$w/dist"
done
# The server build includes the compiled Prisma client; drop declaration maps and the web app's source maps.
find "$P" -name '*.d.ts.map' -delete
find "$P/apps/web/dist" -name '*.map' -delete
mkdir -p "$P/scripts" "$P/docs"
cp scripts/db-backup.sh scripts/db-backup-verify.sh scripts/db-restore.sh "$P/scripts/"
cp DEPLOYMENT.md CHANGELOG.md "$P/"
printf '{"version":"%s","commit":"%s","builtAt":"%s","node":"%s"}\n' "$VERSION" "$(git rev-parse HEAD)" \
  "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(node -v)" > "$P/VERSION.json"
mkdir -p "$P/docs/phase-8" && cp docs/phase-8/*.md "$P/docs/phase-8/" 2>/dev/null || true
cp -r docs/operations "$P/docs/" 2>/dev/null || true
{
  echo "ZVKY PULSE $VERSION ($COMMIT) built $(date -u +%Y-%m-%dT%H:%M:%SZ) with Node $(node -v)"
  echo "Requires: Node 22 or 24 LTS, MariaDB 10.6+ (see docs/phase-8/HOSTING_REQUIREMENTS.md)"
  echo "Install: npm ci --omit=dev --ignore-scripts ; migrate: npm run db:migrate:deploy ; start: npm start"
  echo
  (cd "$P" && find . -type f ! -name MANIFEST.txt | sort | xargs sha256sum)
} > "$P/MANIFEST.txt"

# Nothing confidential may be in the package.
if find "$P" \( -name '.env' -o -name '*.xlsx' -o -name '*.sql.gz*' -o -name 'seed.js' -o -name 'Pulse.html' \) | grep -q .; then
  echo "Confidential or forbidden file in the package." >&2; exit 1
fi
if grep -rIl --exclude=MANIFEST.txt -e 'BEGIN .*PRIVATE KEY' "$P" | grep -q .; then echo "Key material in the package." >&2; exit 1; fi

echo "3. self-check: production-only install from the package"
tar -C "$STAGE" -czf "$CHECK/pkg.tgz" "$NAME"
tar -C "$CHECK" -xzf "$CHECK/pkg.tgz"
(cd "$CHECK/$NAME" && npm ci --omit=dev --ignore-scripts --no-audit > /dev/null)
(cd "$CHECK/$NAME" && npm audit --omit=dev --audit-level=high > /dev/null) || { echo "npm audit (production) failed" >&2; exit 1; }
# typescript and dotenv are allowed: they arrive as peer dependencies of prisma (migrate deploy needs prisma at run time).
for dev in tsx vite vitest eslint prettier @playwright/test; do
  [[ ! -e "$CHECK/$NAME/node_modules/$dev" ]] || { echo "dev dependency $dev present in production install" >&2; exit 1; }
done
PORT=3998
(cd "$CHECK/$NAME" && NODE_ENV=development PORT=$PORT LOG_LEVEL=warn node apps/server/dist/index.js) &
PID=$!
ok=0
for _ in $(seq 1 50); do
  if curl -fsS "http://127.0.0.1:$PORT/api/health" > /dev/null 2>&1; then ok=1; break; fi
  sleep 0.2
done
INDEX=$(curl -fsS "http://127.0.0.1:$PORT/" || true)
kill $PID; wait $PID 2>/dev/null || true
[[ $ok == 1 ]] || { echo "server did not start from the package" >&2; exit 1; }
grep -q '<div id="app">' <<< "$INDEX" || { echo "web app not served from the package" >&2; exit 1; }
(cd "$CHECK/$NAME" && node apps/server/dist/cli/admin-recover.js --email someone@example.test > /dev/null)

# Production mode (Phase 8): dummy, non-secret values; Google is contacted only at the first sign-in, so this runs
# offline. Proves: the server starts with NODE_ENV=production, the mock identity provider is not mounted, and the
# configuration guards refuse mock sign-in and a database other than EXPECTED_DATABASE_NAME.
PROD_ENV=(NODE_ENV=production PORT=$PORT LOG_LEVEL=warn APP_BASE_URL=https://pulse-staging.example.test
  SESSION_SECRET="$(head -c 48 /dev/urandom | base64 | tr -d '\n')" GOOGLE_CLIENT_ID=release-check
  GOOGLE_CLIENT_SECRET=release-check GOOGLE_ALLOWED_DOMAINS=example.test
  DATABASE_URL="${VERIFY_DATABASE_URL:-mysql://release-check@127.0.0.1:1/pulse_release_check}")
(cd "$CHECK/$NAME" && env "${PROD_ENV[@]}" node apps/server/dist/index.js) &
PID=$!
ok=0
for _ in $(seq 1 50); do
  if curl -fsS "http://127.0.0.1:$PORT/api/health" > /dev/null 2>&1; then ok=1; break; fi
  sleep 0.2
done
MOCK=$(curl -s "http://127.0.0.1:$PORT/__mock-idp/.well-known/openid-configuration" || true)
kill $PID; wait $PID 2>/dev/null || true
[[ $ok == 1 ]] || { echo "server did not start in production mode" >&2; exit 1; }
if grep -q '"issuer"' <<< "$MOCK"; then echo "mock identity provider is reachable in production" >&2; exit 1; fi
# A refusal is a prompt non-zero exit; 0 or 124 (still running after 20 s, killed by timeout) means it started.
refused() {
  local rc=0
  (cd "$CHECK/$NAME" && env "${PROD_ENV[@]}" "$@" > /dev/null 2>&1) || rc=$?
  [[ $rc -ne 0 && $rc -ne 124 ]]
}
refused AUTH_MOCK_ENABLED=true timeout 20 node apps/server/dist/index.js \
  || { echo "server started in production with AUTH_MOCK_ENABLED=true" >&2; exit 1; }
refused EXPECTED_DATABASE_NAME=pulse_other timeout 20 node apps/server/dist/index.js \
  || { echo "server started against a database other than EXPECTED_DATABASE_NAME" >&2; exit 1; }
refused EXPECTED_DATABASE_NAME=pulse_other timeout 20 node apps/server/dist/cli/retention.js \
  || { echo "retention ran against a database other than EXPECTED_DATABASE_NAME" >&2; exit 1; }
echo "   production mode: starts; mock sign-in not mounted; mock and wrong-database configurations refused: ok"
if [[ -n "${VERIFY_DATABASE_URL:-}" ]]; then
  [[ "$VERIFY_DATABASE_URL" =~ _test$ ]] || { echo "VERIFY_DATABASE_URL must name a _test database" >&2; exit 2; }
  (cd "$CHECK/$NAME" && DATABASE_URL="$VERIFY_DATABASE_URL" npx --no-install prisma migrate deploy > /dev/null)
  (cd "$CHECK/$NAME" && DATABASE_URL="$VERIFY_DATABASE_URL" node apps/server/dist/cli/retention.js > /dev/null)
  echo "   migrate deploy + retention dry run from the package: ok"
fi
echo "   production install, start, web app, admin-recovery dry run: ok"

echo "4. package"
mkdir -p "$OUT"
tar -C "$STAGE" -czf "$OUT/$NAME.tar.gz" "$NAME"
(cd "$OUT" && sha256sum "$NAME.tar.gz" > "$NAME.tar.gz.sha256")
echo "release/$NAME.tar.gz ($(stat -c %s "$OUT/$NAME.tar.gz") bytes)"
cat "$OUT/$NAME.tar.gz.sha256"
