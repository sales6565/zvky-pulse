# Release manifest — staging candidate

Built by `scripts/build-release.sh` (git-ignored output in `release/`). Not deployed. A package is a staging
candidate only when it is built from a **pushed, CI-green** commit; the checksum below is the value to check on the
server (runbook step 9).

## Current candidate

The package name carries the source commit, and the package contains this file, so the checksum cannot be written
into the commit it is built from. Each build writes `release/<name>.tar.gz.sha256`; the owner's approval message for
a deployment must quote that value, and runbook step 9 checks it on the server.

| Field | Value |
|---|---|
| File | `zvky-pulse-0.1.0-<commit10>.tar.gz` (and `.tar.gz.sha256`) |
| Version | 0.1.0 (`VERSION.json` inside: version, full commit, build time, Node version) |
| Source commit | the head of `claude/kind-darwin-c8121i` once pushed and CI-green; a package built from an unpushed commit is a trial only |
| Size | ≈ 1.6 MB compressed; ≈ 405 MB and ≈ 16,000 files after `npm ci --omit=dev` |
| Built with | Node 22 LTS, exact versions from `package-lock.json` |
| Self-checks (every build) | production-only install; `npm audit --omit=dev --audit-level=high`; no dev tools present; server starts and serves the web app; admin-recovery dry run; **production mode**: starts, mock IdP not mounted, `AUTH_MOCK_ENABLED=true` refused, wrong `EXPECTED_DATABASE_NAME` refused (server and retention CLI); with `VERIFY_DATABASE_URL`: `prisma migrate deploy` + retention dry run against a disposable `_test` database |

## Contents

| Path | What |
|---|---|
| `package.json`, `package-lock.json`, `.npmrc` | workspace root, exact versions |
| `apps/server/dist/` | compiled Express server, compiled Prisma client, CLIs `cli/admin-recover.js`, `cli/retention.js` (server source maps kept for stack traces; no source) |
| `apps/web/dist/` | built SPA, self-hosted fonts (OFL), logos; **no** source maps |
| `packages/{core,xlsx,shared,calc}/dist/` | compiled engine and shared packages |
| `prisma/schema.prisma`, `prisma/migrations/` | schema and all forward-only migrations |
| `prisma.config.ts` | reads `MIGRATION_DATABASE_URL` / `DATABASE_URL` from the environment; no dev imports |
| `scripts/db-backup.sh`, `db-backup-verify.sh`, `db-restore.sh` | operations scripts |
| `docs/operations/`, `docs/phase-8/*.md`, `DEPLOYMENT.md`, `CHANGELOG.md` | runbooks shipped with the code |
| `.env.example` | variable names and comments only, no values |
| `VERSION.json`, `MANIFEST.txt` | version record; SHA-256 of every file in the package |

## Excluded (enforced by the script)

`.env*` (except the example), the handoff package and anything from it, MIS workbooks (`*.xlsx`), database dumps
(`*.sql.gz*`), `seed.js`, `Pulse.html`, private reference fixtures, `tests/`, the synthetic seed, TypeScript sources,
web source maps, private keys (scanned), and development tools (tsx, vite, vitest, eslint, prettier, Playwright —
checked absent after the production install). `typescript` and `dotenv` do appear in `node_modules` because Prisma
declares them as peer dependencies; they are not used at run time by Pulse.

## Commands on the server

```bash
sha256sum -c zvky-pulse-<ver>.tar.gz.sha256
```

```bash
tar -xzf zvky-pulse-<ver>.tar.gz && cd zvky-pulse-<ver>
```

```bash
npm ci --omit=dev --ignore-scripts --no-audit
```

```bash
MIGRATION_DATABASE_URL='<DDL user URL>' npm run db:migrate:deploy
```

```bash
npm start
```

(`npm start` = `node apps/server/dist/index.js`; under systemd or Passenger the same file is the entry point.)

Operations, from the release directory with the app's environment loaded:

```bash
npm run admin:recover -- --email <work e-mail> --name "<name>"
```

```bash
npm run retention
```

```bash
bash scripts/db-backup.sh
```

Requirements: Node 22.12+ or 24 LTS; MariaDB 10.6+ (10.11 recommended); ≈ 405 MB and ≈ 16,000 files after install;
outbound HTTPS to `accounts.google.com`, `oauth2.googleapis.com`, `www.googleapis.com` and the npm registry (install
only). Details: `HOSTING_REQUIREMENTS.md`.

## Rebuild

```bash
VERIFY_DATABASE_URL=mysql://<user>@127.0.0.1:3306/pulse_release_test bash scripts/build-release.sh
```

The script refuses a dirty working tree, so the commit in the file name is exactly the source.
