# Phase 6 report — executive reporting, administration and help

Status: **complete, awaiting owner approval.** Branch `claude/kind-darwin-c8121i`, local commits only (§29). Nothing
pushed, merged or deployed; no production database touched. All data shown or committed is synthetic.

## 1. Phase 5 push

The six approved Phase 5 commits (`8577b51`, `b6c01fe`, `524dea7`, `8c7b59e`, `4865a3e`, `323b490`) were pushed to
`claude/kind-darwin-c8121i` after a review of the complete diff and a name scan. Nothing was merged into `main`.

## 2. GitHub Actions CI

Phase 5: run **49995461200** passed on **MariaDB 10.6 and 10.11** — migrations, synthetic seed, unit, database
integration, production build, browser tests, repository hygiene and `npm audit` all green. Phase 6 adds one
migration (`20261217120000_phase6_mapping_provenance`); it runs in CI for the first time after the Phase 6 push.

## 3. P-44 — no false holidays on export and re-import

- **Problem:** the legacy rule treats a weekday where every person is `Idle` (or where nobody has an entry) as a studio
  holiday, and the doc 06 export writes "Not booked" as `Idle`. A fully unplanned week therefore came back as holidays.
- **Evaluated:** exporting fully unplanned day columns as blank cells. Rejected: a blank column also triggers the
  legacy "no entries" holiday rule, and it changes the doc 06 format the MIS team uses.
- **Built:** the parser's holiday rule is unchanged (legacy interpretation preserved), but the import no longer adds such
  days silently. Days that are only "everyone Idle" or "no entries" (no red header, not an approved holiday) are listed
  in the preview under **Possible holidays — confirm**; the holiday calendar changes only for the days the user ticks.
  Approved holidays, weekends, explicit idle, leave, training and unplanned days are preserved.
- **Tests:** a fully unplanned future weekday and a working weekday where everyone is explicitly Idle (both: flagged,
  not added; added only when confirmed); real-data round trip on the 8 Dec files: **5 weekdays flagged, 0 added,
  0 status differences over 56 days**.
- **Workbook differences:** none new in Phase 6 (E-1 from Phase 5: Lead level in the Info sheet). Round-trip
  acceptance is not claimed until the MIS team reviews the export (B-08).

## 4. P-45 — project mapping with provenance

- Every booking now records how it got its project (`allocations.mapping_source`): **manual** (assigned or confirmed
  by a person in Pulse), **carried** (reused from a confirmed mapping at import), **review** (an earlier automatic or
  unknown mapping — needs a person) or **none** (client-level).
- An imported client-only booking reuses a project **only** when the previous mapping was manual or carried, the
  project still belongs to the same client and is open. Inferred mappings are never carried forward. A client with
  one open project is offered as a **suggestion** in the import preview, never applied.
- Existing records: rows auto-mapped by the engine became **review**; rows with a project and no flag became manual
  (they were assigned in Pulse). Nothing was guessed.
- Screens: "Assign to project" (none), "Confirm project" (review) on the booking pop-over, drawer and profile;
  confirming or changing a mapping is permission-checked (P-11/P-12), follows the past-date rule and is audited.
- The original engine and its reference tests are unchanged; the production rule wraps the engine and has its own
  tests (7 database tests + the private Nov → Dec test).

## 5. P-35 — projects missing from the Running Project List

Automatic closure is **off by default**. The preview lists each missing project with status, producers and current
bookings; closing needs a tick per project (or "select all") **and** a confirmation checkbox, otherwise apply is
refused (422 `CONFIRM_REQUIRED`). Closing never cancels bookings and follows the normal close rules and audit.

## 6. Executive reporting

Reports → **Executive report** (doc 02 pages, prototype layout and branding):
1. **Current status:** total people, booked (client + internal), idle, training, leave; "Idle now" names; capacity by
   week — average people per working day booked / idle / leave / not booked (headcount, not person-days).
2. **Booking grid** for the period (client colours, mixed weeks, available-from).
3. **Upcoming availability.**
4. **Upcoming leave and holidays** (half days marked).
5. **Capacity changes / needs attention:** joiners, leavers, long idle, ending soon, and this period vs the previous
   one in **working days** (allocated vs available), marked *partial* where older than the loaded history.
6. **Utilisation and workload:** artist and animator average load % (mean of per-person %), producer and lead project
   counts, active projects and clients in use.

Period 4 / 6 / 8 weeks (default 6) from the working date's Monday (P-47). Figures come only from `@pulse/calc`
`executiveReport`, the same module and matrix as the dashboard, bookings, load and idle analysis; the server test
reconciles every card with `/api/state`. No financial figures of any kind.

## 7. Executive report permission model

- Access = being on the **executive access list** (`report_access`), checked on the server on every request for the
  screen data, the print (PDF) fetch, the Excel export and the list itself. Roles do not grant it — a Super
  Administrator not on the list gets the lock screen and 403 `REPORT_LOCKED` (no report data in the body), audited.
- Grants and revocations take effect on the next request (access reloaded per request) and are audited.
- Super Administrators manage the list for other people; **nobody can change their own access** (P-48 — fixed in this
  phase: an administrator could previously add themselves). The owner (first administrator) keeps access.
- No alternative route exposes report data: Excel and print use the same check; direct URLs show the lock.

## 8. Report export and PDF

- **Excel:** 7 sheets (Snapshot, Next N weeks, Capacity by week, Availability, Upcoming leave, Capacity changes,
  Utilisation and workload), text cells through `safeText`, no formulas, client fills. Audited (`xlsx`).
- **PDF:** "Export PDF" re-fetches the report as a print (audited `pdf`) and opens the browser's print dialog; pages are
  A4 landscape with Pulse and ZVKY logos, title, period, filters, generation time and page numbers (P-46). Unicode is
  rendered by the browser. Limitations: page numbers appear in Chrome/Edge, possibly not in Firefox/Safari; Pulse
  cannot know whether the user saved the PDF. No server-side renderer or headless Chromium is needed.

## 9. Activity log viewer

Profile menu → **Activity log** (`audit.view`). Filters: date range, person, action group, entity type, resource,
client, project, outcome. Rows expand to show before/after values, reason, override details and a link to the
import. 50 per page, newest first, keyset paging; client/project filters need a range ≤ 1 year (P-50). Read-only —
there is no edit or delete route. Values were sanitised when written (no tokens, secrets or workbook contents).

## 10. MIS import history detail panel

Click a history row (or `/import?history=<id>`): files, sizes, SHA-256 checksums, uploader and applier, dates,
status, reason for past changes, error, counts, rows written, warnings, decisions (conflicts kept / took MIS, keep
open, keep active, confirmed holidays), snapshot and the audit trail. The workbook is not offered (never stored);
the parsed payload and fingerprint are never returned. No undo or rollback.

## 11. Administration

Users & access (Phase 2) is unchanged and remains the place for users, roles, permissions, project and team scopes,
conflict override, sessions and administrator nomination. Phase 6 adds the activity log, the import detail and the
Settings page, all reached from the profile menu so the navigation stays at 8 items (P-52).

## 12. Application settings

`/settings`, two clearly separate parts:
- **Your preferences (only you):** theme, dashboard chart style, sound, working date (saved on the server per user;
  never change anyone else's view or any figure).
- **Organisation:** studio time zone, past-day protection, planning history window, MIS preview expiry — editable by
  Super Administrators (`settings.manage`), validated, version-checked (409 on a concurrent change), audited with
  old and new values, applied to every screen at once. Working week, long-idle and ending-soon thresholds and status
  colours are shown **read-only** (core calculation rules). Links lead to the existing screens for departments/teams,
  skills, levels, software, leave types, holidays, client colours, users, executive access, MIS format and the
  activity log, each saying who can change it. No secrets are stored or shown (P-49).

## 13. Master data

Departments (= teams), skills, proficiency levels, resource levels, software and leave types are managed on
Skills & levels (Phase 3). Removal is refused while anyone uses the entry; renaming updates every resource and team;
every change is version-checked and audited. Clients are archived, projects closed/archived, people marked as left —
never deleted. Limitation (P-53): a rename shows the new name on past dates too (snapshots and the log keep the old).

## 14. Help and tutorials

Nav item 8 **Tutorials**: 22 topics grouped for Everyone, Management, Producers, Leads, MIS and Administrators
(colours, terms, keyboard shortcuts `/` `[` `]` `t` `Esc`, idle analysis, dashboard, utilisation, executive report,
projects, allocation, conflicts, training, team workload, leave, MIS import, holidays and missing projects, mapping,
leave tracker, export, history, users, scopes, settings, activity log). The reader's role is selected first; all
groups are readable by everyone. Written for this build — no prototype text and no real names (P-51).

## 15. Consolidated prototype feature-parity checklist

| Feature | Prototype screen | Production screen | Status | Tests | Approved differences / gaps |
|---|---|---|---|---|---|
| Header: working date, today, `[` `]` `t`, search `/`, sound, theme, profile | shell | shell | ✅ | e2e | Profile menu adds Settings / Activity log (P-52) |
| Navigation (8 items), back button, narrow-screen toggle | shell | shell | ✅ | e2e | — |
| Sign-in | name picker / Supabase | Google Workspace, invite-only | ✅ replaced | DB + e2e | Approved (Phase 2) |
| Dashboard: scrubber, cards, 6 chart styles, who idle, side lists, department filter, drill-downs | `VIEWS.dashboard` | Dashboard | ✅ | e2e, reference | P-27 drill-down corrected |
| Bookings: day, week, month, range, 6 weeks, timeline, filters, chips, legend | `VIEWS.bookings` | Bookings | ✅ | e2e | — |
| Day pop-over: edit, map project, set day status, allocate | bookings | Bookings | ✅ | DB + e2e | Permission-aware (X6, P-11/12/21) |
| Allocate drawer: pick, free people, conflicts, override, save, delete | drawer | drawer | ✅ | DB + e2e | Override needs permission + reason (X7) |
| Resources list, profile, timeline, add/edit, mark as left | `VIEWS.resources/resource` | Resources | ✅ | DB + e2e | No hard delete (X2/X3) |
| Projects / clients lists, forms, client colours, timelines, map to project | `VIEWS.projects/project/client` | Projects | ✅ | DB + e2e | Close/archive, no delete (X2) |
| Skills & levels lists | `VIEWS.lists` | Skills & levels | ✅ | DB + e2e | Rename limitation P-53 |
| Load: producers, leads, artists, animators | `VIEWS.load` | Load | ✅ | reference + e2e | — |
| Leave board, list, holidays, add/edit/cancel | `VIEWS.leave` | Leave | ✅ | DB + e2e | Half day stays a full day (B-11) |
| Idle analysis | `VIEWS.reports` | Reports | ✅ | e2e | Everyone may view (X5) |
| Executive report (5 pages), periods, Excel, PDF, Manage access | `VIEWS.reports` | Reports | ✅ | DB + reference + e2e | PDF via print (P-46); utilisation page added; any Super Admin manages access for others (P-06/P-48) |
| MIS import: upload, preview, decisions, apply, history | import | MIS import | ✅ | DB + reference + e2e | Preview → apply (P-34); P-35, P-44, P-45 |
| Import history detail | — | MIS import | ✅ new | DB + e2e | — |
| Leave-tracker import | engine only (no button) | MIS import | ✅ | DB + e2e | Exposed per doc 08 #10 |
| What changed (snapshots) | doc 08 #9 | What changed | ✅ | DB + e2e | — |
| Export for MIS (planner, running list) | bookings/reports | Bookings / Reports | ✅ built | DB + reference + e2e | **Acceptance pending MIS review (B-08)** |
| Activity log | admin | Activity log | ✅ | DB + e2e | Read-only |
| Settings (personal + organisation) | prototype local settings | Settings | ✅ | DB + e2e | Server-side; calc rules read-only |
| Tutorials | `VIEWS.tutorials` | Tutorials | ✅ rewritten | e2e | Role-based text, no names (P-51) |
| Local reset / browser storage | prototype | — | Not applicable | — | Forbidden (server is the source of truth) |

**Full parity is not claimed** while B-08 (MIS export acceptance) and B-07 (second Producers table) are open.

## 16. Database migration summary

`20261217120000_phase6_mapping_provenance` (forward-only): `allocations.mapping_source` ENUM(`manual`, `carried`,
`review`, `none`) NOT NULL DEFAULT `none`, back-filled (auto-mapped → `review`, mapped → `manual`). No other schema
change; organisation settings and executive access use the existing `settings` and `report_access` tables. Verified
locally on MariaDB 10.11; CI covers 10.6 and 10.11 after the push.

## 17. API endpoint inventory (Phase 6)

| Method and path | Permission | Purpose |
|---|---|---|
| `GET /api/reports/executive?weeks&date&purpose` | executive access list | Report data; `purpose=print` = PDF export (audited) |
| `GET /api/reports/executive/export?weeks&date` | executive access list | Excel workbook (audited) |
| `GET /api/reports/executive/access` | executive access or Super Administrator | The list |
| `PUT /api/admin/users/:id/executive-access` | Super Administrator, not self | Grant / revoke |
| `GET /api/admin/audit` (+ new filters) · `GET /api/admin/audit/actors` | `audit.view` | Activity log |
| `GET /api/admin/settings` · `PUT /api/admin/settings/:key` | signed in · `settings.manage` | Organisation settings |
| `GET /api/mis/imports/:id` (extended) | `mis.import` or `mis.reconcile` | Detail panel data |
| `POST /api/mis/imports/:id/apply` (extended) | as Phase 5 | `confirmCloseProjects`, `confirmHolidays` |
| `POST /api/bookings/:id/map` (extended) | as Phase 3 | Also confirms "review" mappings |

Details: `API.md` "Implemented in Phase 6".

## 18–19. Screenshots (synthetic data)

`docs/phase-6/screenshots/`, captured on a freshly seeded synthetic database at working date 10 Mar 2027:
- **Desktop, light:** `exec-report`, `exec-report-print` (print layout, full page), `exec-access`, `exec-locked`,
  `activity-log`, `import-detail`, `settings`, `tutorials`.
- **Tablet (1024 × 768):** `exec-report-tablet`, `settings-tablet`, `activity-log-tablet`.
- **Dark:** `exec-report-dark`, `settings-dark`, `tutorials-dark`.

## 20. Synthetic executive report sample

`tests/fixtures/synthetic/executive-report-sample/executive-report-synthetic.xlsx` (7 sheets, 0 formulas, synthetic
names only), and the print layout `docs/phase-6/screenshots/exec-report-print.png` as the PDF sample.

## 21. Automated test results

| Suite | Phase 5 | Phase 6 |
|---|---|---|
| Unit | 116 | **118 passed** (+ self-access rule, Excel writer: Unicode / no formulas / sheet names) |
| Database integration (MariaDB 10.11) | 100 (+1 perf) | **118 passed**, 2 skipped (performance runs on request) |
| Private reference and legacy equivalence | 30 | **30 passed** (executive report added to the baseline test) |
| Browser (Playwright) | 35 | **42 passed**, 5 skipped (screenshot / performance jobs) |
| Lint, format, typecheck, build, repository hygiene, `npm audit` | clean | clean |

Where your list is covered: report accuracy and consistency (reference + DB reconciliation with `/api/state`);
access control, direct API access, PDF and Excel refusals, revocation (DB + e2e); filters and periods (DB + e2e);
Unicode (unit); activity-log filters, paging, read-only (DB + e2e); import detail access (DB + e2e); settings
validation, authorisation, concurrency (DB + e2e); master-data integrity (Phase 3 DB tests, rerun); tutorials (e2e);
P-45 provenance, confirmed and unconfirmed mappings, closed projects (DB + reference); P-44 both cases and holiday
preservation (DB + reference); P-35 confirmation (DB + e2e); malicious parameters and long ranges (DB, 422);
authentication, authorisation and MIS regressions (all earlier suites rerun); desktop/tablet and light/dark (e2e).

## 22. Calculation regression

Engine baseline unchanged: **105 people, 0 failures, 92 booked / 8 idle / 5 leave / 0 training, artists 61 %,
animators 74 %, 31 active projects, 19 clients in use, producer and lead counts identical.** Legacy equivalence
identical. The executive report reproduces the same figures (status, active projects, producer counts, 61 % / 74 %).
No engine file or expected value changed. The P-45/P-44 production rules are tested separately from the baseline.

## 23. MIS round trip

Real data (private): export → re-import of the 8 Dec pair: 0 status differences over 56 days, 5 ambiguous weekdays
flagged and **none added**. Synthetic round trip (CI) unchanged. MIS acceptance still requires the MIS team (B-08).

## 24. Performance and memory

Synthetic studios imported through the real MIS path (a year of planner columns); activity log padded with 50,000
synthetic rows. One Node 22 process (server and test share memory, so absolute RSS is not meaningful; heap growth is).

| Measure | 105 people | 150 people | 250 people |
|---|---|---|---|
| Stored booking ranges | 4483 | 6296 | 10391 |
| Activity-log rows | 50,228 | 50,318 | 50,518 |
| Executive report, 6 weeks (first request) | 280 ms (307 KB JSON) | 253 ms (440 KB JSON) | 385 ms (735 KB JSON) |
| Executive report, 8 weeks | 211 ms | 254 ms | 483 ms |
| Repeat requests (median / max) | 195 / 204 ms | 261 / 315 ms | 444 / 449 ms |
| Print (PDF) fetch | 198 ms | 272 ms | 452 ms |
| Excel export | 245 ms (22 KB) | 265 ms (25 KB) | 499 ms (31 KB) |
| 10 simultaneous report requests (all done) | 1758 ms | 2502 ms | 4137 ms |
| Heap growth, one report / Excel | 30.7 / 42.5 MB | 48.2 / 53 MB | 82.5 / 67.9 MB |
| Heap growth, 10 simultaneous | 127.1 MB | 219.9 MB | 312.2 MB |
| Activity log: latest 50 | 35 ms | 35 ms | 32 ms |
| Activity log: by person / entity type | 15 / 18 ms | 18 / 16 ms | 17 / 13 ms |
| Activity log: by project over a year | 14 ms | 18 ms | 16 ms |
| Activity log: people list | 15 ms | 15 ms | 15 ms |

Reading: one report costs 0.2–0.5 s of CPU; requests are computed one after another in the single process, so ten
people opening it at the same moment wait up to ~1.8 s at today's size (~4 s at 250 people). Acceptable for < 10
concurrent users; Phase 7 can cache the report per data version if needed. Activity-log queries stay under 40 ms.
Raw numbers: `docs/phase-6/perf-results.json`.

## 25. Dependency security report

`npm audit`: **0 vulnerabilities** (all and `--omit=dev`). No new runtime dependency in Phase 6 (Excel via the pinned
ExcelJS 4.4.0; PDF via the browser). Overrides unchanged (`glob` 15.0.5, `unzipper`, `uuid`, `effect`). A clean audit
is not a security review — Phase 7 covers the application review.

## 26. P-21 to P-43 decision matrix

| ID | Current implementation | Recommendation | Alternatives | Operational impact | Approval needed before |
|---|---|---|---|---|---|
| P-21 | Producers/leads need assigned teams for training, internal, idle | **Approved** | — | Admins assign teams | — |
| P-22 | Holidays: `holidays.edit`; past dates also need past-edit + reason; removed dates remembered | Keep | Let MIS edit holidays by default | Only admins change holidays | Staging |
| P-23 | Leave: `leave.edit` within scope; overlap confirmed; bookings kept; past rule | Keep | Leave by MIS only | Leads/producers manage team leave | Staging |
| P-24 | Working date, chart style, sound saved per user on the server | Keep | — | Same view on any device | — |
| P-25 | Reports opens for everyone on Idle analysis; executive tab locked unless on the list | Keep | Hide the tab when locked | Everyone sees idle analysis (X5) | — |
| P-26 | Screens load bookings that ended ≤ 730 days ago (now editable in Settings) | Keep | Longer default | Older history only in exports/DB | — |
| P-27 | Booked card drill-down shows client + internal | **Approved** | — | Card and list match | — |
| P-28 | Tutorials not copied from the prototype | **Superseded** by P-51 (rewritten) | — | — | — |
| P-29 | Export button disabled | **Superseded** (export built) | — | — | — |
| P-30 | Working date restores from the saved preference | Keep | Always start at today | Users return where they left | Staging |
| P-31 | MIS colour rules learned from an MIS workbook (no client names in code) | Keep | Hand-entered rules | MIS uploads one planner once | Production |
| P-32 | MIS ranges replaced only inside the new planner's window | Keep | Replace all (prototype) | History survives imports | Production |
| P-33 | Imports touching past dates need past-edit + reason | Keep | Exempt MIS | Safer history | Production |
| P-34 | Preview then apply once; stale-preview check; 24 h expiry | Keep | Longer expiry (now a setting) | No lost updates | — |
| P-35 | Missing-project closure off; explicit selection + confirmation | **Approved** | — | No surprise closures | — |
| P-36 | MIS Emp IDs never merge people | Keep | — | Clash listed as a warning | — |
| P-37 | Export formula-injection guard | Keep | — | Safe workbooks | — |
| P-38 | Leave-tracker import: preview, matching, skip duplicates, keep bookings | Keep | — | One-off historic leave load (B-10) | Go-live |
| P-39 | What changed: last two (or chosen) snapshots | Keep | — | Weekly review | — |
| P-40 | Upload limits 15 MB / 150 MB / 3 000 entries / 2 M cells, no macros | Keep | Different limits | Real MIS files fit easily | Staging (confirm host memory) |
| P-41 | Uploads as base64 JSON | Keep | Multipart | No upload library | — |
| P-42 | Importer needs matching edit rights (bookings, resources, past) | Keep | Make `mis.import` all-powerful | MIS role has them by default | Staging |
| P-43 | Export writes the Lead level (difference E-1) | Keep | Leave blank (prototype) | Round trip keeps Leads | MIS review (B-08) |

## 27. New interpretations and outstanding decisions

New (please confirm): **P-46** PDF via the browser's print dialog · **P-47** report follows the working date, ±366
days · **P-48** nobody changes their own executive access · **P-49** editable organisation settings and read-only
calculation rules · **P-50** activity-log filters and limits · **P-51** role-based tutorials · **P-52** Settings and
Activity log in the profile menu · **P-53** master-data renames apply to past dates on screen.

Still open: B-02 (client relationship), B-07 (second Producers table — MIS), B-08 (MIS export acceptance), B-10,
B-14 (2027 holidays), B-15a (Google domains), B-16, B-17, B-18, **B-19 (retention — needed before production)**,
GoDaddy hosting specifications.

## 28. Known issues and production blockers

**Production blockers:** GoDaddy hosting specifications; Google Workspace domains (B-15a); MIS export acceptance
(B-08); official holidays (B-14); retention policy (B-19); backups (B-18); Phase 7 security review.

**Known issues:**
- Route-level permission refusals outside the MIS and report endpoints are still not audited (Phase 7).
- PDF page numbers depend on the browser (P-46).
- Simultaneous report requests are computed serially (§24); fine at the expected load.
- Master-data renames show the new name on past dates (P-53).
- The activity-log client/project filter searches recorded values; entries that never recorded the id are not found.

## 29. Git commit summary (local only, not pushed)

| Commit | Content |
|---|---|
| `1bc271c` | P-45 mapping provenance (migration), P-44 ambiguous holidays, P-35 confirmation, screens and tests |
| `dcb159a` | `@pulse/calc`, executive report, Excel export, print/PDF, access list, tests |
| `506fe85` | Activity log viewer, import history detail, Settings, Tutorials |
| `3350db3` | Browser tests, performance measurement, screenshots, synthetic sample; settings/theme fixes |
| `8a3e8ea` | Fix: nobody changes their own executive access |
| last commit (docs) | Decisions, documentation and this report |

Every commit was scanned for names from the handoff (none found) and passed the repository hygiene check.

## 30. Phase 7 proposal — security, performance and quality hardening

1. **Security review:** threat model; review of every route's authorisation (matrix test generated from
   `permissions.ts`), audit of route-level refusals, CSP and headers, session and CSRF re-tests, rate limits, error
   messages, log content; dependency and licence review; MariaDB privilege split (no UPDATE/DELETE on
   `activity_log` where the host allows).
2. **Retention (B-19):** scheduled purge of expired previews (exists), activity-log and import retention once decided.
3. **Performance:** cache the executive report and `/api/state` per data version; measure the browser on a typical
   office laptop; bundle-size budget.
4. **Accessibility and quality:** keyboard and screen-reader pass on the main screens, contrast in both themes,
   empty/error states review, remaining feature-parity gaps from §15.
5. **Operational readiness:** structured logging review, health check content, backup and restore rehearsal on a
   local MariaDB, deployment checklist — kept host-neutral until the GoDaddy details arrive.
