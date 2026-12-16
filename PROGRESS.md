# Progress

## Current phase: 1 (foundation) — complete, awaiting owner approval

Phase 0 approved 2026-12-16. Phase 1 report: `docs/phase-1/PHASE1_REPORT.md`.

### 2026-12-16 — session 1 (Phase 0)
- Phase 0 docs and audit; commits `f4338cf` and `4f48992` **pushed** to `claude/kind-darwin-c8121i`
  with owner approval. Handoff reference test: 105 people, 0 failures.

### 2026-12-16 — session 1, continued (Phase 1)
- Owner approved Phase 0, business decisions B-03/04/05/06/09/12/15/20 and the discrepancy principles;
  authorised Phase 1 (recorded in `DECISIONS.md`).
- Built the monorepo, engine port (`packages/core`), ExcelJS reader (`packages/xlsx`, replaces SheetJS —
  T-13), shared schemas, Prisma 7 schema + init migration + guarded synthetic seed, Express foundation
  (config, logging, errors, health/readiness, SPA serving), React shell with the prototype design, CI.
- Tests: unit 53, private reference/equivalence 25, e2e 5 — all pass. Lint/format/typecheck/build clean.
  `npm audit`: 0 high/critical, 5 moderate (glob via ExcelJS archiver).
- X1–X12 decision matrix written in `DECISIONS.md`.
- 8 local commits; **nothing from Phase 1 pushed** (needs approval).

### Next
1. Owner reviews the Phase 1 report; approves pushing the Phase 1 commits.
2. Owner answers: B-15a (domains), B-21 (override grant), B-22 (first-admin bootstrap); confirms T-13
   and the X1–X12 recommendations.
3. Owner sends GoDaddy hosting specifications (`DEPLOYMENT.md`).
4. On approval, Phase 2 (auth, users, permissions) — proposal in the Phase 1 report §13.

### Environment notes for future sessions
- The handoff is not in Git. A new session needs the ZIP again (owner upload) → unzip to `handoff/`.
  Without it, reference tests skip; everything else runs.
- Local MariaDB in a cloud session: `apt-get update && apt-get install -y mariadb-server`, start
  `mariadbd --user=mysql --bind-address=127.0.0.1 --port=3306 &`, create `pulse_dev`, `pulse_test`,
  `pulse_shadow` (utf8mb4_unicode_ci) and a local user; put the URLs in a git-ignored `.env`.
  Then `npm run db:migrate:deploy` (and against `pulse_test`), `npm run db:seed`.
- `cdn.sheetjs.com` is blocked by the network policy; not needed any more (T-13).
- Playwright uses the preinstalled Chromium (@playwright/test 1.63.0 matches it).
