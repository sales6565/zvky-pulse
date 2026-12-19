# Phase 7 report — security, quality, performance and production readiness

Date: 2026-12-17 · Branch `claude/kind-darwin-c8121i` · Status: **complete, awaiting owner approval**.
Nothing from Phase 7 is pushed, merged or deployed, and no production database was used. All tests ran against
disposable local MariaDB 10.11 databases (`*_test`) with synthetic data; the private real-data tests ran from the
git-ignored handoff folder.

Phase 7 ran under the feature freeze. The only code changes are security fixes, two data-loss (lost-update) fixes,
accessibility fixes, database integrity constraints and operational tooling. No new screens or business rules.

Companion documents (this report summarises them):

| Document | Content |
|---|---|
| `docs/phase-7/SECURITY_REVIEW.md` | Security assessment by OWASP area and the findings register S7-01…S7-16 |
| `docs/phase-7/AUTHZ_MATRIX.md` | Generated authorisation matrix: every route × every role + signed out |
| `docs/phase-7/FEATURE_PARITY.md` | Prototype feature-parity register (F-01…F-50) |
| `docs/phase-7/LOAD_TEST_RESULTS.md` | Load and performance measurements, hosting sizing |
| `docs/phase-7/PRODUCTION_READINESS.md` | Readiness register R-01…R-44 |
| `docs/uat/UAT_TEST_CASES.md` | Role-specific UAT scenarios |
| `docs/uat/MANAGEMENT_ACCEPTANCE.md`, `docs/uat/MIS_ACCEPTANCE.md` | Acceptance checklists |
| `docs/operations/BACKUP_AND_RESTORE.md`, `docs/operations/TROUBLESHOOTING.md` | Runbooks |

---

## 1. Phase 6 GitHub push

The six approved Phase 6 commits (`1bc271c`, `dcb159a`, `506fe85`, `3350db3`, `8a3e8ea`, `b9a6c77`) were pushed
to `claude/kind-darwin-c8121i` after a review of the full staged diff (name scan and hygiene check clean). Nothing
was merged into `main`.

## 2. GitHub Actions CI

CI run **50062731740** on `b9a6c77` passed on **MariaDB 10.6 and 10.11**: hygiene check, `npm ci`, `npm audit`,
Prisma generate, lint, format, typecheck, `migrate deploy` (including the Phase 6 migration for the first time),
synthetic seed, Vitest (unit, database), production build and Playwright. The Phase 7 commits have not run in CI
yet (they are local); the Phase 7 migration runs there for the first time after the push.

## 3. Security assessment

Structured review of the whole application against the OWASP Top 10 (2021) plus file uploads, spreadsheet formula
injection, personal data and production configuration — full text in `SECURITY_REVIEW.md` §2–§5. In short:

- **Authentication:** Google OIDC with PKCE, state and nonce; signature checked against Google's JWKS; issuer,
  audience, expiry, `email_verified` and Workspace domain (`hd`) checked; invite-only; mock provider refused when
  `NODE_ENV=production` (tested). One-time administrator bootstrap cannot reactivate (tested again); console
  recovery works on the production install (release check).
- **Sessions:** HMAC-stored ids, rotation at sign-in (fixation), idle and absolute expiry, sign-out, sign out
  everywhere, administrator revocation, HttpOnly/SameSite=Lax/Secure-in-production cookies; access reloaded on every
  request so deactivation and permission changes apply immediately.
- **CSRF:** token + `Origin` on every non-GET `/api` call; no state-changing GET (verified by the route scan).
- **Injection / XSS:** Prisma parameterised queries only (no raw SQL with user input); React escaping, no
  `dangerouslySetInnerHTML`; strict CSP; zod validation on every input; Excel text through `safeText`.
- **Access control:** server-side on every route and inside services; authorisation matrix over every route (§5).
- **Uploads:** zip inspection (size, expansion ratio, entries, macros) before ExcelJS; in memory only; no
  formulas or external links evaluated.
- **Logging:** structured, redacted; refusals now audited at route level (§6); no bodies, cookies or tokens.
- **Dependencies:** `npm audit` 0 vulnerabilities (all and production-only) — see §28; not relied on alone.
- **Not yet verified:** live Google sign-in (mock-provider tests only) — Phase 8 staging (S7-13). I do **not**
  claim live Google authentication acceptance.

## 4. Security findings and remediation register

Full table with reproduction conditions, impact and regression tests: `SECURITY_REVIEW.md` §1.

| ID | Finding (short) | Severity | Status |
|---|---|---|---|
| S7-01 | First-ever change of a setting / list: two simultaneous saves could both win (lost update) | High (data loss) | **Fixed**, deterministic test |
| S7-02 | First change of a master-data list dropped the engine defaults | Medium | **Fixed**, test |
| S7-03 | `migrate deploy` impossible on a production-only install | High (deployment) | **Fixed**, release check |
| S7-04 | Route-level refusals not audited | Medium | **Fixed**, matrix + audit tests |
| S7-05 | Settings validated before the permission check (422 for refused users) | Low | **Fixed**, test |
| S7-06 | Duplicate unique values answered 500 | Medium | **Fixed** (409 `DUPLICATE`), test |
| S7-07 | Database did not enforce date order, % range, versions | Medium | **Fixed** (CHECK migration), test |
| S7-08 | Studio data recomputed on every request (CPU) | Medium (availability) | **Fixed** (fingerprint cache), staleness test |
| S7-09 | No request timeout, slow-request log or runtime signal | Low | **Fixed** |
| S7-10 | Accessibility defects (labels, keyboard, report in dark mode) | Medium | **Fixed**, axe sweep |
| S7-11 | Report / MIS export validate before the access check (422 vs 403) | Low | Open — accepted (no data disclosed) |
| S7-12 | Colour contrast of fixed design colours below AA | Low | Open — owner decision P-54 |
| S7-13 | Live Google OIDC not exercised | Medium | Open — Phase 8 staging |
| S7-14 | Refusal audit stores client IP | Info | Accepted (security-log retention) |
| S7-15 | Single process; slow at 250+ people with heavy use | Info | Accepted for v1; re-measure on staging |
| S7-16 | Backup verifier reported valid backups as broken | Medium | **Fixed** before commit, tested |

**No Critical findings; no open High findings.**

## 5. API authorisation matrix

`docs/phase-7/AUTHZ_MATRIX.md`, generated by `apps/server/test/authz-matrix.integration.test.ts`:
**69 endpoints × 6 roles + signed out**, every cell asserted against the role defaults (allowed = passed every
permission check; refused = 401/403). Requests carry empty bodies or ids that do not exist, so nothing changes.

- A second test reads every route in `apps/server/src/routes/` and **fails if any route is missing** from the
  matrix — a new route cannot ship without an access rule.
- "Sign out everywhere" (`POST /api/me/sessions/revoke`) ends the caller's own sessions, so it has a separate
  per-role test: needs CSRF and sign-in, ends only that user's sessions, other users stay signed in.
- Signed-out callers are refused on every endpoint except the public health checks.
- Project scope, team scope, past-date policy, override and executive-access rules (which depend on the record,
  not only the role) are covered by the planning, MIS and reports suites; indirect escalation (changing another
  user's permissions, creating administrators, delegated user managers, executive self-grant, project/team scope
  changes, settings, reused sessions after deactivation) by the Phase 2/6 suites, re-run here.
- **Trusted administrator boundary:** a Super Administrator can change roles, permissions, scopes and settings
  and nominate other administrators; they cannot change their own executive access (P-48), deactivate themselves
  (P-09) or remove the last active administrator. Granting executive access to oneself therefore needs a second
  administrator. Everything an administrator does is audited; the audit log has no edit or delete route.

## 6. Route-level audit coverage

Closed the known gap (S7-04, P-56). Every refusal from `requireAuth` / `requirePermission`, CSRF and origin checks
writes one `access.denied` row with the route pattern (ids replaced by `:id`), code, missing permission and client
IP; service-level refusals keep their own `denied` rows (no double row for the same request). Identical refusals
are de-duplicated for 60 s (counted on the first row) and capped at 300 rows a minute, so probing cannot fill the
disk. Never recorded: request bodies, cookies, tokens, passwords, workbook contents. Tested: one row per refusal,
de-duplication, the cap, and that the audit log is read-only (no update/delete route; matrix).

## 7. Database integrity assessment

Reviewed every table and migration (`db-integrity.integration.test.ts`):

- Every table has a primary key, InnoDB, utf8mb4.
- Planning history is protected by `RESTRICT` foreign keys — no cascade can delete bookings, people, projects,
  clients or audit rows.
- Unique keys hold: employee IDs (current and ever issued, `resource_emp_ids`), project match keys, team names, user
  e-mails; duplicates now answer 409 instead of 500.
- New forward-only migration `20261218090000_phase7_integrity_checks`: CHECK constraints on booking end ≥ start,
  allocation 1–100 %, and versions ≥ 0 (resources, projects, clients, holidays, settings, users). Added only rules
  every existing row satisfies (checked on the seed, the MIS round-trip data and the private reference import).
- The migrated database contains no rows that break application rules.
- Version columns, booking order (`ord`), mapping provenance (`mapping_source`), import idempotency (preview
  fingerprint + single apply), session cleanup and audit integrity re-verified by their suites.
- Known Prisma/MariaDB drift: only the harmless `prefs JSON` introspection difference (`DATABASE.md`); no earlier
  migration was edited.

## 8. Migration upgrade test results

`scripts/migration-upgrade-check.ts` builds a populated database at an earlier commit (its own migrations and seed),
records row counts and table checksums, upgrades with `prisma migrate deploy` to the current schema and compares.

| Upgraded from | Result |
|---|---|
| `323b490` (end of Phase 5) | Passed — 23 tables, 367 rows preserved, no schema drift |
| `132aeae` (end of Phase 4) | Passed |
| `7f3b6c9` (end of Phase 3) | Passed |
| Fresh MariaDB 10.11 (local) | Passed |
| Fresh MariaDB 10.6 | CI (runs after push) |

## 9. Concurrency test results

All pass. New in Phase 7 (`concurrency-phase7.integration.test.ts`, 9 tests), plus the Phase 3–6 suites re-run:

| Scenario | Result |
|---|---|
| Two users booking the same person at once (Phase 3) | one saves, the other gets 409 and reloads |
| Two simultaneous replacements over one booking | exactly one applies |
| Two simultaneous reassignments of one booking | one moves it, the other is told to reload |
| Concurrent edits to one project, one person, one holiday | one saves, the other 409 |
| Concurrent leave changes (Phase 4) / holiday changes | no lost update |
| Concurrent MIS imports (Phase 5) | one applies, the other `PREVIEW_STALE` |
| MIS import vs a manual booking or person edit after preview | import refused as stale; the manual edit is kept |
| Concurrent administrator operations, executive-access and settings changes | no last-save-wins |
| First-ever change of a setting / list (S7-01/S7-02), repeated ×8 / ×5 | never both succeed (before the fix both did) |
| Refused or failed writes | no partial change, never a 500 |
| Deadlocks / transient errors | locks taken in sorted id order; a database error answers a safe 5xx/409 and the transaction rolls back |

## 10. Calculation regression results

The original baseline is unchanged (private reference suite, 30 tests, original dates and assumptions):

| Figure | Expected | Result |
|---|---|---|
| People | 105, 0 individual failures | 105, 0 |
| Booked / idle / leave / training | 92 / 8 / 5 / 0 | 92 / 8 / 5 / 0 |
| Artist / animator average load | 61 % / 74 % | 61 % / 74 % |
| Active projects / clients in use | 31 / 19 | 31 / 19 |
| Producer and lead project counts | match | match |

The TypeScript engine still matches the original engine on identical inputs. The dashboard, grid, load, idle
analysis, executive report and MIS export figures come from the one `@pulse/calc` module on the engine matrix and
reconcile in the reference and end-to-end tests. New in Phase 7: 16 synthetic edge-case tests
(`tests/synthetic/calc-edge-cases.test.ts`): joining/exit dates, leap day, month and year boundaries, weekends,
holidays, studio time zone, partial allocations, training, internal work, overlapping leave, closed projects,
archived clients, historical bookings, upcoming people. The approved production behaviours (P-45 mapping, P-44
holidays) are tested separately from the original expectations; no expected value was changed.

## 11. MIS round-trip validation

Re-run on the private real data: import → MariaDB → export → re-import; people, ranges, order, statuses, project and
client relations, leave, holidays, colours and calculated figures preserved. P-44: **5 unplanned/idle weekdays
flagged for confirmation, no holiday added.** P-45 (confirmed mappings only), P-35 (closure off by default) and the
upload safety tests pass. Synthetic round trips run in CI. **MIS export acceptance is still pending the MIS team
review (B-08)**; the second Producers table (B-07) is still read as co-producers, its meaning not invented.

## 12. Performance and load measurements

Full results: `LOAD_TEST_RESULTS.md`. Development container (4 CPU, 16 GB), built server, MariaDB 10.11, synthetic
data, virtual users with **no thinking time** (40 virtual users is a stress test, far more than 40 people).

| People | 1 user p95 | 10 users p95 | 40 users p95 | Peak memory | Errors |
|---:|---:|---:|---:|---:|---:|
| 105 | 80 ms | 291 ms | 642 ms | 554 MB | 0 |
| 150 | 111 ms | 579 ms | 429 ms | 562 MB | 0 |
| 250 | 167 ms | 2.0 s | 2.5 s | 690 MB | 0 |
| 500 | 311 ms | 2.2 s | 9.0 s | 1056 MB | 0 |

MIS import at 105 people: preview 0.4 s, apply 1.9 s; at 500 people 1.2 s / 7.9 s. Database connections never
exceeded the pool of 5. At today's size every operation is well under a second at realistic load; the limit is one
CPU core (single Node process). No Redis, queue or extra infrastructure is justified by these figures.

## 13. Minimum and recommended hosting

Estimates from the measurements above, **not** measured on GoDaddy (Phase 8 re-runs the script on staging):

| | Minimum | Recommended |
|---|---|---|
| Node | 1 vCPU, 1 GB RAM, Node 22 or 24 LTS | 2 vCPU, 2 GB RAM |
| MariaDB | 10.6+, 1 GB RAM, 5 connections | 10.11, 2 GB RAM, `max_connections` ≥ 20 |
| Disk | 2 GB | 10 GB including rotated encrypted backups and logs |
| Host request timeout | ≥ 60 s | 120 s |
| Host request body limit | ≥ 25 MB | 40 MB |
| Other | HTTPS, outbound HTTPS to Google, environment variables in the panel, cron + `mariadb-dump` | SSH for GitHub Actions deploys |

## 14. Browser compatibility

| Browser | Result |
|---|---|
| Chrome (Chromium) | All 45 browser tests pass, desktop 1440 px and tablet 1024 px, light and dark |
| Microsoft Edge | Same engine as Chrome (Chromium); covered by the Chromium runs, to be spot-checked in UAT |
| Firefox | **Not tested** — cannot be installed in this environment (network policy). UAT X-01 |
| Safari | **Not tested** — not available on Linux. UAT X-01 |

Reviewed in the Chromium runs: navigation, keyboard shortcuts, forms, dialogs, drawers, sticky grid headers,
horizontal scrolling, long names and Unicode, loading/empty/error/denied states, concurrent-edit messages, session
expiry, print layout of the executive report.

## 15. Accessibility findings

Automated axe-core sweep (`tests/e2e/zzzzz-a11y.spec.ts`) over 15 screens in desktop-light, desktop-dark and
tablet-light; it fails on any critical or serious finding except colour contrast. Fixed (S7-10): labels that did not
match visible text, an unnamed select, scroll areas not reachable by keyboard, activity-log rows openable only by
mouse, executive report unreadable in dark mode (297 → 16 contrast nodes). Remaining: colour contrast of some fixed
design colours (status pill green 3.4:1, muted grey 3.7:1, idle red on grey 4.49:1) — needs the owner's decision
(P-54) because the palette is fixed. Results: `docs/phase-7/a11y-results.json`. **This is not an accessibility
certification**; no screen-reader testing was done.

## 16. Prototype feature-parity register

`FEATURE_PARITY.md`, re-audited against the handoff docs and prototype: **50 features** — 24 complete, 24 complete
with an approved difference, **2 require a decision** (F-49 brand fonts not bundled → P-55; F-50 colour contrast →
P-54), plus 3 not applicable (prototype-only mechanisms such as browser storage and the in-browser engine import).
The doc 10 manual acceptance checks are mapped to UAT scenario IDs. **Full parity is not claimed** while F-49 and
F-50 are open.

## 17. Backup and restore test results

Scripts: `scripts/db-backup.sh` (dump `--single-transaction` → gzip → AES-256 with a passphrase file → SHA-256 →
verification → rotation daily 30 / weekly 12 / monthly 12), `db-backup-verify.sh`, `db-restore.sh`. Tested on a
disposable database with 500 people and 21,077 bookings:

| Test | Result |
|---|---|
| Backup / verify / restore to a fresh database | 0.4 s (651 KB) / 0.13 s / 0.8 s; `CHECKSUM TABLE` identical |
| Wrong passphrase, tampered file, truncated file | refused |
| Restore into a non-empty database without `--replace`; non-test name without `RESTORE_CONFIRM` | refused |
| Simulated failed deployment → restore with `--replace` | original checksums back; `migrate deploy` reports nothing pending; app restarts; `/api/health/ready` ready |
| Audit and allocation history | preserved (checksums) |

RPO 24 h / RTO 4 h are proposals (well within these locally); they need approval and confirmation on the real host
(B-18). Runbook: `docs/operations/BACKUP_AND_RESTORE.md`.

## 18. Production build verification

`scripts/build-release.sh` builds `release/zvky-pulse-<version>-<commit>.tar.gz` and a SHA-256 file from a clean
commit, then in a scratch directory installs **production dependencies only** and checks: no dev tools present,
server starts with production config (mock sign-in refused), web app served, `migrate deploy`, admin recovery dry
run and retention dry run against an empty `_test` database. Fixed for this: `prisma` is now a runtime dependency
and `prisma.config.ts` uses Node's built-in env loader (S7-03). Also verified: config validation at start-up,
health and readiness, graceful shutdown, secure cookies behind HTTPS, body-size limits, request timeout,
connection limit (`?connection_limit=`), no dependency on Claude, AI APIs, the handoff or real-data fixtures.
The package is rebuilt from the final commit (see §29); **it is not deployed**.

> **Correction (Phase 8A, 2026-12-19):** the Phase 7 self-check started the packaged server with
> `NODE_ENV=development`, so "production config (mock sign-in refused)" above was not actually exercised by the
> script (the refusal was covered by unit tests only). The release script now also starts the package with
> `NODE_ENV=production` and dummy settings, checks that the mock provider is not mounted, and that
> `AUTH_MOCK_ENABLED=true` and a wrong `EXPECTED_DATABASE_NAME` are refused. See `docs/phase-8/RELEASE_MANIFEST.md`.
> Feature-parity entry F-49 (fonts "not bundled") was also wrong; see `FEATURE_PARITY.md`.

## 19. Operational monitoring and troubleshooting

Built in, no external service: `/api/health` and `/api/health/ready`; structured redacted JSON logs; `slow request`
warnings (`SLOW_REQUEST_MS`); a monitor every `MONITOR_INTERVAL_MINUTES` logging memory, event-loop delay and
database reachability; `access.denied`, sign-in failures, import and report failures in the activity log; backup
success/failure in the backup log. `docs/operations/TROUBLESHOOTING.md` covers sign-in problems, slow screens,
import failures, report errors, database connection loss, disk and memory, backups, and how to search the logs.
An uptime alert on the readiness URL depends on the host (R-42).

## 20. Data retention implementation (B-19, provisional)

`npm run retention` (built; also in the release package):

- Defaults = your provisional periods: operational audit 24 months, security/auth logs 12 months, import history 24
  months, snapshots 24 months, unconfirmed previews 24 hours, expired sessions 7 days, rate-limit rows ≤ 7 days.
  Periods can be overridden by `RETENTION_*` within minimum floors.
- **Dry run by default** with counts per category. `--apply` needs `--operator "<name>"` and writes a
  `retention.cleanup` audit row.
- **Deletion of audit rows, import history and snapshots stays blocked** until `RETENTION_POLICY_APPROVED=true`
  (after your final B-19 approval). Sessions, rate-limit rows and expired previews (cleared, not deleted) are
  housekeeping and run automatically.
- Never touched: bookings, people, projects, clients, holidays. The two newest snapshots and any import a kept
  snapshot refers to are protected (P-58).
- Backups rotate 30 daily / 12 weekly / 12 monthly in `db-backup.sh`. Original MIS workbooks are never stored.

## 21. Outstanding decision matrix

### Approved since Phase 6 (recorded in `DECISIONS.md`)
P-46 print-to-PDF · P-47 report follows the working date · P-48 no self-granted executive access · P-49 four
organisation settings · P-50 activity-log limits · P-51 role tutorials · P-52 Settings in the profile menu ·
P-53 renamed master data shows the current name. Earlier: P-21, P-27 (corrected), P-35 (changed), P-44, P-45.
P-28 and P-29 are superseded.

### Awaiting your review — P-22 to P-43 (built as described; none blocks staging unless marked)

| ID | Current behaviour | Recommendation | Alternative | Impact | Needed before |
|---|---|---|---|---|---|
| P-22 | Holidays need `holidays.edit`; past holiday changes also need `bookings.edit_past` + reason; removed dates are remembered | Keep | Let MIS edit holidays by default | Holidays change everyone's figures | UAT |
| P-23 | Leave within resource scope; leave over bookings is confirmed and keeps them; outside employment dates refused | Keep | Leads limited to own team only (already) / no confirmation | Matches doc 04 | UAT |
| P-24 | Working date, chart style, sound saved per user on the server | Keep | Reset to today at each sign-in | Consistent across devices | UAT |
| P-25 | Reports menu lands on Idle analysis for everyone; executive tab behind its list | Keep | Separate menu item (nav would exceed 8) | Nav stays at 8 | UAT |
| P-26 | Browser loads bookings that ended ≤ 730 days ago (setting, min 90) | Keep | Unlimited | Speed; older data still in DB/exports | Staging |
| P-30 | Working date restores from the saved preference at sign-in | Keep | Always today | Users may see an old date after a holiday break | UAT |
| P-31 | MIS colour rules stored as data, learned from an MIS planner | Keep | Commit the prototype rules (contain client names — not allowed) | Needs one real planner upload on staging | Staging |
| P-32 | MIS ranges replaced only inside the new planner's window | Keep | Prototype: replace all (loses history) | History kept | Staging |
| P-33 | Imports touching past dates need `bookings.edit_past` + reason | Keep | Let imports bypass | MIS has the permission by default | Staging |
| P-34 | Apply re-checks a fingerprint of the preview; stale → refresh | Keep | Apply blindly | Prevents overwriting later edits | Staging |
| P-36 | Imported EMP IDs never merge people; conflicts listed | Keep | Overwrite | Protects identities (B-24) | Staging |
| P-37 | Export text with formula guard (leading apostrophe) | Keep | None safe | MIS sees an apostrophe on such cells | MIS review |
| P-38 | Leave-tracker import: preview, name/alias matching, duplicates skipped | Keep | Fuzzy matching | Unmatched names listed | UAT |
| P-39 | What changed compares the two newest snapshots (or chosen ones) | Keep | Only last two | — | UAT |
| P-40 | Upload limits: 15 MB, 150 MB expanded, 3,000 entries, 2 M cells, no macros | Keep | Raise if real files are bigger | Host body limit must allow it (R-07) | Staging |
| P-41 | Workbooks sent as base64 JSON, no temp files | Keep | Multipart upload | ~33 % larger requests | Staging |
| P-42 | Applying an import also needs the edit permissions it implies | Keep | `mis.import` alone suffices | MIS role has them by default | Staging |
| P-43 | Export writes "Lead" in the seniority column (export difference E-1) | Keep | Leave empty as the prototype | Leads survive a round trip | MIS review |

### New in Phase 7 — P-54 to P-62

| ID | Current behaviour | Recommendation | Alternative | Impact | Needed before |
|---|---|---|---|---|---|
| **P-54** | Some text colours below WCAG AA (not changed) | Darken only text uses of these colours; fills and status colours unchanged | Keep as is | Small visual change; better readability | Production (or post-launch) |
| **P-55** | Brand fonts not bundled; system fonts show | Self-host the two open-licence fonts as pinned packages | Keep system fonts | Closer to the prototype look | Production (or post-launch) |
| P-56 | Refusal audit as in §6 | Keep | Audit only admin routes | Bounded storage | Staging |
| P-57 | `/api/state` cached per data fingerprint, never stale | Keep | No cache | ~4× lower CPU per screen load | Staging |
| P-58 | Retention categories and protections as in §20 | Keep | — | — | With B-19 |
| P-59 | Settings/list row pre-created at version 0 before locking | Keep (fix) | — | Fixes S7-01/S7-02 | — |
| P-60 | Backup method as in §17 | Keep | Host's own backups only | Needs `mariadb-dump`, cron, `openssl` | Staging |
| P-61 | `prisma` CLI installed in production for `migrate deploy` | Keep | Run migrations from GitHub Actions | Needs DB reachable from Actions | Staging |
| P-62 | Accessibility gate excludes contrast until P-54 | Keep | Gate on contrast too | — | With P-54 |

### Open business items

| ID | Item | Owner | Needed before |
|---|---|---|---|
| B-19 | Final retention periods (provisional defaults built) | Owner | Production |
| B-18 | RPO 24 h / RTO 4 h and off-server backup location | Owner | Staging |
| B-15a | Google Workspace domains | Owner | Staging |
| B-17 | Staging and production DNS names | Owner | Staging |
| B-14 | Official 2027 holiday calendar | Owner / HR | UAT |
| B-08 | MIS export acceptance | MIS team | Production |
| B-07 | Second Producers table meaning | MIS team | UAT |
| B-16, B-10 | Go-live data source; historical leave | Owner | Before go-live data load |
| B-02 | Whether two clients are related (kept separate) | Owner | Any time |

## 22. Role-specific UAT scenarios

`docs/uat/UAT_TEST_CASES.md` — 46 scenarios, each with ID, role, preconditions, synthetic test data, steps,
expected outcome and blank actual / pass-fail / severity / reviewer / approval fields:
Super Administrator A-01…A-10 (first sign-in and bootstrap, invite, roles, permissions, deactivation, sessions,
executive access, settings, master data, audit), Management M-01…M-07, Producer P-01…P-08, Lead L-01…L-04,
MIS MIS-01…MIS-10 (import, reconciliation, mapping, leave import, export, history, snapshots), Viewer V-01…V-03 and
cross-cutting X-01…X-04 (Chrome/Edge/Firefox/Safari and tablet, keyboard only, session expiry, print to PDF).

## 23. Management acceptance checklist

`docs/uat/MANAGEMENT_ACCEPTANCE.md`: dashboard figures, utilisation and capacity, idle analysis, studio load,
executive report (periods, print/PDF, Excel, access list), period comparison, read-only access by default,
sign-off block.

## 24. MIS acceptance checklist

`docs/uat/MIS_ACCEPTANCE.md`: import of the real pair on staging, preview and conflicts, manual-edit protection,
project mapping, holiday confirmation, missing-project closure, leave import, export layout and colours against
doc 06 (intentional difference E-1 listed), formula guard, no contact details, round trip, B-07 question,
sign-off block. Acceptance is the MIS team's, not claimed by development.

## 25. Production readiness register

`PRODUCTION_READINESS.md`: 21 external items (R-01…R-21) and 15 application items (R-30…R-44).

- **Critical open (all external or staging):** R-01 hosting plan, R-02 Node runtime, R-03 MariaDB version, R-08
  SSL, R-10 production DNS, R-11 Google domains, R-12 Google OAuth client, R-34 live Google sign-in test.
- **High open:** R-04 RAM/disk, R-05 SSH, R-09 staging DNS, R-13 administrators, R-14 holidays, R-15 MIS
  acceptance, R-17 retention, R-18 backup targets, R-19 cron/`mariadb-dump`, R-40 release package from the approved
  commit, R-41 deployment workflow.
- **No Critical or High application defect is open.** No external item is marked complete without evidence.

## 26. Known issues and blockers

- **Blockers for staging:** hosting details, Google domains and OAuth client, DNS, SSL (R-01…R-12).
- Live Google sign-in untested (staging, S7-13).
- Firefox and Safari not tested (UAT X-01).
- Colour contrast and brand fonts await P-54 / P-55.
- S7-11: report and MIS export answer 422 instead of 403 for malformed queries from users without access (no data
  disclosed; accepted Low).
- Single Node process: above ~200 people with heavy concurrent use, responses slow to 2 s+ (S7-15).
- PDF page numbers may be missing in Firefox/Safari (P-46).
- MIS export acceptance (B-08) and the second Producers table (B-07) are with the MIS team.

## 27. Automated test results

| Suite | Result |
|---|---|
| Unit | **134 passed** |
| Database integration | **153 passed**, 2 skipped (on-request performance runs) |
| Reference (private real data) | **30 passed** |
| End-to-end (Chromium) | **45 passed**, 5 skipped (screenshot/performance jobs); includes the accessibility sweep |
| Lint, Prettier, typecheck, production build | clean |
| Repository hygiene | passed |
| `npm audit` (all / `--omit=dev`) | 0 vulnerabilities |
| Migration upgrade, load test, backup/restore, release self-check | passed (scripts, §8, §12, §17, §18) |

No test was disabled and no assertion weakened. Two new tests failed before their fixes (S7-01, S7-02) and pass
after.

## 28. Dependency security report

- `npm audit`: **0 vulnerabilities** for all dependencies and for production dependencies only. The Phase 5
  `glob` override (15.0.5) and the earlier `unzipper` / `uuid` / `effect` overrides remain; all versions exact.
- Added in Phase 7: `@axe-core/playwright` 4.14.1 (**dev only**). `prisma` moved from dev to runtime (same exact
  version, S7-03); its peers `typescript` and `dotenv` are installed on the server but not used by the app (P-61).
- No new runtime dependency otherwise; no external services.
- ExcelJS write path reassessed in Phase 5; unchanged.
- A clean audit is not treated as proof of security; the review in §3–§4 is the basis.

## 29. Git commit summary (local, on `claude/kind-darwin-c8121i`, not pushed)

| Commit | Content |
|---|---|
| `6e8532b` | `db:` CHECK-constraint migration and database integrity tests |
| `469aa7d` | `fix(server):` refusal audit, permission-before-validation, 409 `DUPLICATE`, lost-update fixes, state cache, timeouts/monitor, retention, matrix and concurrency tests |
| `e1359c6` | `fix(web):` accessibility fixes and the axe sweep |
| `c724363` | `chore(ops):` release, backup/verify/restore, load-test and migration-upgrade scripts; prisma at run time; calculation edge cases |
| (next) | `test(server):` route-coverage check and own-session sign-out tests in the authorisation matrix |
| (next) | `docs:` Phase 7 report, security review, parity, load, readiness, UAT, operations and project docs |

Every commit passed the name scan and the confidential-file check.

## 30. Phase 8 proposal — GoDaddy staging deployment

Starts only after your approval of this report **and** the hosting details.

1. **Confirm the host** (R-01…R-07, R-19): plan type, Node 22/24, MariaDB version, SSH, limits, cron, timeouts.
   Re-check the compatibility notes in `DEPLOYMENT.md`.
2. **Prepare staging:** DNS name and SSL (B-17, R-08/R-09); staging database with separate migration and app users
   if the host allows; environment variables in the control panel; Google OAuth client with the staging redirect
   URI and the approved domains (B-15a).
3. **Deployment method:** GitHub Actions over SSH if available (release package → `releases/<version>/` →
   pre-deploy backup → `migrate deploy` → switch → restart → readiness check, with automatic rollback); otherwise
   a documented manual upload of the same package. Production deployment stays disabled.
4. **First run:** bootstrap the first administrator (B-22) with a real Google account; verify live sign-in,
   refusal of uninvited and wrong-domain accounts, sign-out and revocation (closes S7-13 / R-34).
5. **Operations on the real host:** schedule backups and run one restore into a scratch database; re-run the load
   script against staging to replace the estimates in §13; configure an uptime check if the host offers one.
6. **Data:** load the agreed go-live data (B-16) through the import path on staging; MIS team reviews a
   generated export there (B-08).
7. **Deliverables:** staging URL, deployment and rollback runbook proven on the host, verification checklist
   results, measured performance, updated readiness register; then Phase 9 UAT with the scenarios in §22.
