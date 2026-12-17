# Phase 5 report — MIS import, export and reconciliation

Branch `claude/kind-darwin-c8121i`. Phase 5 commits are local only; nothing is pushed, merged or deployed, and no
production database was touched. All data in tests, screenshots and the sample workbooks is synthetic. Real MIS files
are used only by the private reference tests, which read them from the git-ignored `handoff/` folder.

Decision IDs refer to `DECISIONS.md`. "Doc NN" is a document in the handoff package.

---

## 1. Phase 4 CI

After the six Phase 4 commits were pushed, GitHub Actions run **49979925607** passed on MariaDB **10.6 and 10.11**:
migrations, synthetic seed, unit, database integration, production build and browser tests. The duplicate-setting seed
failure is fixed (commit `4117d2a`). No test was disabled and no assertion weakened.

## 2. MIS import — summary

Built from doc 05, the prototype import code and the engine's own parsers (`parsePlanner`, `parseRunning`,
`mergeImport`), which run unchanged on the server.

| Step | What happens |
|---|---|
| Upload | Reports → **Import MIS files** (users with `mis.import`). Drop the Studio Planner and the Running Project List. |
| Safety checks | Size, zip structure, decompression ratio, macros, entry and cell counts (§18). A refused file gets a clear reason. |
| Preview | The server parses both files in memory, runs the validated merge against current Pulse data and shows the result. **Nothing is saved.** |
| Decide | For each clash between a Pulse edit and MIS, keep Pulse or take MIS. Untick projects that should stay open; choose whether missing people become inactive. A reason is asked for if past dates change. |
| Apply | One transaction re-runs the merge on locked, current data and saves everything or nothing (§5). |
| Record | Import history row (file names, sizes, SHA-256, counts, decisions, outcome), a snapshot for What changed, and audit rows. The files themselves are discarded (B-09). |

## 3. Supported workbook types and formats

| Workbook | Recognised by | Read |
|---|---|---|
| **Studio Planner** (weekly MIS) | Sheets `Studio Planner` and `Info`, as in doc 05 | One row per person, one column per day; cell text → client / Idle / Leave / training / internal label; red header fill = holiday; Info sheet: Emp ID, department, skills, software, designation, seniority, joining date. **Contact columns are never read.** |
| **Running Project List** (weekly MIS) | Sheets `Producers` and `Lead` | Projects per producer (both tables; B-07 open) and per lead and discipline; column order kept for the export. |
| **Leave tracker** (doc 08 #10) | Sheet `LEAVE` with employee, start, end, type columns; optional `Settings` sheet with holidays | Leave ranges per person, half-day types kept in the leave type (B-11). |
| **MIS planner for "learn format"** (P-31) | Same as the Studio Planner | Only the conditional-format rules, client fills and the List sheet are read and stored. |

Only `.xlsx` is accepted. `.xls`, `.xlsb`, `.xlsm` (macros), CSV, encrypted and damaged files are refused with a
message saying why. Unsupported layouts are refused, never reinterpreted. Formulas are never evaluated: Pulse reads
the cached values Excel saved. External links and embedded objects are ignored.

## 4. Field-level data ownership matrix

"Engine rule" means the validated `mergeImport` behaviour (doc 04, doc 05), unchanged. A field is **protected** once a
Pulse user edits it (`edited` map): later imports never overwrite it.

| Data | Owner | On import |
|---|---|---|
| Person: name, aliases | Pulse (match key) | Used only to match. New names create a person (`src = mis`). Renames in Pulse add the old name as an alias. |
| Person: department, primary skill, level | MIS, until edited in Pulse | Updated from MIS unless protected; changes listed in the preview. |
| Person: secondary skills, software | Both | MIS adds new values unless protected; never removes. |
| Person: Emp ID | HR/MIS | Filled only when the person has none **and** the ID is not registered to anyone else (P-36, B-24). |
| Person: designation, joining date | HR/MIS | Filled only when empty and not protected. |
| Person: proficiency, notes, exit date, status | Pulse | Never changed by an import, except "mark missing people inactive" when you tick it (off by default). |
| Contact details (phone, personal e-mail) | — | **Never read, never stored, never exported.** |
| Client: name | Both | New clients are added. Clients are never renamed, merged (B-28) or archived by an import. |
| Client: colour | Pulse | Kept. New clients get a free colour; red and orange stay reserved. |
| Project: name, client | MIS (match key) | New projects are added with `src = mis`. |
| Project: producer, co-producers, leads | MIS, until edited in Pulse | Updated unless protected; listed as "Producer / lead changes". |
| Project: status | Pulse | MIS projects missing from the Running List are **closed only if you leave them ticked** (doc 05 default on, P-35). A project closed by an import reopens if it comes back. Never archived. |
| Project: dates, priority, headcount, notes | Pulse | Never changed. |
| Bookings from MIS (`src = mis`) | MIS | Replaced by the new planner **inside its date window only** (P-32). History outside the window stays. |
| Bookings made in Pulse | Pulse | Kept. Where MIS disagrees, the clash is shown and you choose; the default is keep Pulse. |
| Leave made in Pulse | Pulse | Kept; leave sits on top of bookings. |
| Client-only bookings | — | Stay unmapped ("Assign to project") except the doc 04/05 inheritance and single-open-project rule — **see P-45, open**. |
| Holidays | Pulse, with MIS detection | Holidays found in the planner header are added (listed in the preview); dates removed in Pulse (`removedHolidays`) are never re-added. |
| MIS lists (departments, skills, software, levels) | Both | New values added. |
| Users, roles, permissions, scopes, audit log, application settings | Pulse | **Never touched by any import.** |

## 5. Import preview and reconciliation

The preview shows, before anything is saved:
- Counts: new people, projects and clients; people whose bookings change; potential conflicts; projects to close;
  people missing from the planner; producer/lead changes; client-only bookings to assign.
- Detail lists for each count, with incoming MIS value, current Pulse value and the proposed result.
- Protected fields (edited in Pulse) are reported as kept.
- Notes: weekend cells written as Idle (not counted as idle), stray numeric cells ignored, holidays detected,
  Emp IDs skipped because they belong to someone else.

**Commit safety (P-34):**
- A fingerprint of everything the merge reads (person and booking-list versions, projects, clients, holidays,
  settings) is stored with the preview. If anything changed before Apply, the answer is `PREVIEW_STALE` and the screen
  offers **Refresh preview**. Nothing is saved.
- Apply locks every person row in id order and the affected projects, re-runs the merge on current data and writes
  everything in one transaction. Any failure rolls back everything (tested with a forced database error).
- An import can be applied once; a second Apply (or a double click) gets 409.
- A snapshot date can hold one import; replacing it needs an explicit tick (`SNAPSHOT_EXISTS`).
- Previews expire after 24 hours (`misPreviewHours`); their parsed data is deleted, the metadata stays.
- After success, the planning screens reload the studio data.

## 6. Conflict-resolution workflow

| Situation | Choices | Default | Rules that still apply |
|---|---|---|---|
| Pulse booking and MIS booking for different work on the same days | Keep Pulse / Take MIS, per clash | Keep Pulse | Applying booking changes needs `bookings.edit_any`; past dates need `bookings.edit_past` and a reason of 10+ characters (P-33). |
| MIS project missing from the Running List | Close / keep open, per project | Close (doc 05) | Closing never deletes bookings (P-15). |
| MIS person missing from the planner | Mark inactive / keep active | Keep active | Nothing is deactivated unless you tick it. |
| Emp ID already used by someone else | — | Skipped, warned | B-24, P-36. |
| Client-only booking | — | Stays "Assign to project" | Mapping needs `bookings.edit_any` (P-12); see P-45. |

The import permission does not bypass booking, past-date or authorisation rules (P-42).

## 7. Manual edit protection

- Field level: the `edited` map on people and projects (§4).
- Booking level: Pulse-made bookings (`src ≠ mis`) are never replaced silently; every clash is a listed decision.
- Leave: never removed by an import.
- Holidays: removed holidays are remembered and not re-added.
- Tested in `apps/server/test/mis.integration.test.ts` (conflicts, idempotent re-import, keep-open, no
  auto-deactivation) and in the private Nov → Dec reference test.

## 8. Import history and snapshots

- **History** (Import page): when, type (MIS pair or leave tracker), file names and sizes, snapshot date, status
  (Preview (not applied) / Applied / Discarded / Failed), who, and a one-line summary. The full record (counts,
  validation messages, decisions) is returned by `GET /api/mis/imports/:id`; a detail panel on the screen is not built
  yet. Refused uploads are audited (`mis.import.preview`, failure) but create no history row.
- **Kept per import:** file name, size and SHA-256 of each file, workbook type, user, times, status, counts,
  validation errors, decisions, reason for past changes, outcome. Never the workbook.
- **Snapshots:** one per applied MIS import (by planner date), holding the engine's day grid and master lists —
  names, departments, skills, clients and projects only; no contact details, no user or security data.
- No "undo import" or database rollback is offered in the interface, as instructed.

## 9. What changed since last import

Reports → **What changed** (users with `reports.view`, `mis.reconcile` or `mis.import`). Compares the last two
snapshots or any two you pick, counted from a chosen date, using the engine's `diffGrids` / `diffMasters`:
- Moves between clients, becoming idle, no longer idle, extensions, reductions.
- People joining and leaving; new and closed projects.
- Capacity over the window in resource-days: booked, idle, leave, training (before → after).
- A detail list for every count.

## 10. Leave-tracker import

Leave board → **Import leave tracker** (needs `mis.import` and `leave.edit`). Preview first:
- Matched rows, unmatched names, duplicates already in Pulse, rows without a valid date, unknown leave types
  (accepted with a warning), holidays in the Settings sheet.
- Apply adds leave with the engine's leave rule: it sits on top of bookings and never removes them.
- Scope per person (`canEditLeave`); past dates need `bookings.edit_past` + reason; holidays need `holidays.edit` and
  skip removed dates. Half-day types are kept in the leave type and count as in v1 (B-11).
- No balances, approvals or payroll.

## 11. MIS export

Bookings (and Reports) → **Export for MIS** (needs `mis.export`). Pick a start week and 4, 6 or 8 weeks, then download
either file. Built on the server from the prototype's export (doc 06) and written with ExcelJS.

| File | Contents |
|---|---|
| `Zvky_Studio Planner_FY<yyyy - yyyy> - <MM_DD>.xlsx` | Sheets Summary, Studio Planner, List, Info, in that order. One column per day, MIS date format, red header fills on weekends and holidays, Idle in weekend/holiday cells (as MIS does), client colours and the MIS conditional-format rules (learned format, P-31), data validation from the List sheet. Info sheet without any contact columns. |
| `Zvky_ Running project List_<MM_DD>.xlsx` | Sheets Producers and Lead with the MIS column order and counts. |

Text is always written as text; anything that could start a formula gets a leading apostrophe (P-37). The download is
audited (`mis.export`).

## 12. Export compatibility checklist

| Item | Status |
|---|---|
| File names, sheet names and order, column order and headers | Same as the prototype export (doc 06) |
| Date header format, weekend/holiday red fills | Same |
| Client fills and conditional-format rules | Same once the format is learned from an MIS planner; the private test checks the learned rules equal the prototype's built-in rules exactly |
| Info sheet columns | Same, contact columns left out; **E-1:** `Lead` written in the seniority column (P-43) |
| "Not booked" days | Written as `Idle`, as doc 06 says (MIS has no "not booked") |
| Fully unplanned weekdays | Re-import reads them as holidays — **P-44, open** |
| Formula injection | Guarded (P-37) |
| **Acceptance by the ZVKY MIS team** | **Not claimed. B-08 stays open until MIS reviews a generated workbook.** |

## 13. Excel round-trip results

| Test | Data | Result |
|---|---|---|
| Synthetic round trip (database test) | Synthetic planner → MariaDB → export → re-import | Every person and day has the same status. The only accepted difference is "Not booked" → Idle (doc 06). Levels survive (after P-43). |
| Real-data round trip (private) | 8 Dec MIS pair → MariaDB → export → re-import | Same statuses for all 105 people, except the five weekdays of the last exported week, which are entirely unplanned and therefore read back as holidays (P-44). The test accepts only the holidays the preview lists. |
| Byte-for-byte | — | Not expected or claimed: ExcelJS writes different XML than Excel. Equivalence is semantic (statuses, people, clients, projects, holidays, sheet structure, fills). |

## 14. MariaDB persistence validation

The private test `tests/reference/mis-import-db-reference.test.ts` imports the real 8 Dec pair **through the HTTP
upload, MariaDB and `/api/state`**, then computes the figures with the same `calc.ts` module the screens use:

| Figure | Expected | Through MariaDB |
|---|---|---|
| People | 105 | **105** |
| Booked / idle / leave / training | 92 / 8 / 5 / 0 | **92 / 8 / 5 / 0** |
| Individual failures | 0 | **0** |
| Artist / animator average load | 61% / 74% | **61% / 74%** |
| Active projects / clients in use | 31 / 19 | **31 / 19** |
| Producer and lead project counts | reference | **match** |

The Nov → Dec sequence through MariaDB equals the engine-only oracle (108 people, 94/9/5/0; three people missing from
the December planner stay active by default). With "mark missing inactive" ticked it equals the fresh baseline.

## 15. Calculation regression

- Engine-only baseline: 105 people, 0 failures, 92/8/5/0, 61%/74%, 31 projects, 19 clients, matching producer and
  lead counts. Unchanged.
- Legacy equivalence (original JavaScript vs TypeScript): unchanged, identical.
- Screen calculation reference test: unchanged.
- No engine file changed in Phase 5. No expected value changed.

## 16. Automated test results

| Suite | Phase 4 | Phase 5 |
|---|---|---|
| Unit | 107 | **116 passed** (+9: workbook safety, cell limit, formula guard, writers, file names) |
| Database integration (MariaDB 10.11 locally) | 86 | **100 passed** (+14 MIS), 1 skipped (performance measurement, runs on request) |
| Private reference and legacy equivalence | 26 | **30 passed** (+4 MIS through MariaDB) |
| Browser (Playwright) | 29 | **35 passed** (+5 MIS, +1 P-27), 5 skipped (screenshot-only and performance runs) |
| Lint, format, typecheck, build, repository hygiene, `npm audit` | clean | clean |

**Your list, and where each is tested:**
- Valid imports, preview, apply, metadata, snapshot: database + browser.
- Invalid, malformed, unsupported, oversized, zip bombs, macros, too many entries or cells: unit (hand-built
  hostile zips) + database (422 with a reason).
- Required sheets and columns: unit + database.
- Duplicate people and bookings, employee matching, Emp ID clash: database + private reference.
- Manual-edit protection, ownership, conflict resolution: database + private reference.
- Unauthorised import/export (viewer, producer, manager): database (403, audited as denied) + browser.
- Past-date rules: database (`REASON_REQUIRED`, `PAST_LOCKED`).
- Concurrent imports, duplicate submissions: database (two parallel applies → one 200, one 409).
- Concurrent manual edit after preview, stale preview: database (`PREVIEW_STALE`, then refresh and apply).
- Rollback: database (forced failure → 500, nothing written).
- Snapshot comparison, leave tracker, holiday parsing: database + browser.
- Formula injection: unit + database.
- Temporary files: none are written (in-memory processing); tested by design review and the upload path.
- MIS formatting, round trip, persistence, baseline: §12–15.
- Dashboard drill-down (P-27): browser.
- Desktop and tablet: screenshots below.

## 17. Dependency security report

- `npm audit` (all dependencies): **0 vulnerabilities** of any severity; same with `--omit=dev`.
- The five moderate advisories from Phases 1–4 came from `glob` via `exceljs → archiver → archiver-utils`. Because
  Phase 5 writes workbooks, it was reassessed: ExcelJS writes from memory (`archiver.append`) and never calls the
  affected glob functions, so it was not reachable. It is now removed anyway by pinning `glob` **15.0.5** in root
  `overrides` (T-31). Reading and writing were re-tested after the change.
- Pinned: exceljs 4.4.0, archiver 5.3.2, unzipper 0.12.5, glob 15.0.5 (exact versions, lockfile committed).
- No new runtime dependency was added for Phase 5 (no upload library: P-41).

## 18. File upload security review

| Control | Implementation |
|---|---|
| Who may upload | `mis.import` (imports), `mis.import` + `leave.edit` (leave), `mis.export` (learn format). Checked per request; refusals audited. |
| Size | 15 MB per workbook (`MIS_UPLOAD_MAX_MB`), per-route JSON body limit; other routes keep the small default. |
| Real format | Zip signature and central directory checked before ExcelJS sees the file; `.xls` and non-zip refused. |
| Decompression bombs | Total uncompressed limit 150 MB, ratio limit 400 above 1 MB, each entry inflated with a hard output cap; ZIP64 and unknown compression refused. |
| Complexity | 3 000 archive entries, 2 million cells. |
| Macros, encryption | `vbaProject.bin` and encrypted archives refused. |
| Path traversal | Entry names with `..`, absolute paths or backslashes refused; nothing is ever written to disk. |
| Formulas, links | Never evaluated; cached values only; external links ignored. |
| Storage | Files processed in memory and dropped; only metadata, sanitised parsed data (until apply or expiry) and snapshots stored. No temporary files, no public URL. |
| Logs and audit | No workbook contents, contact details or tokens; validation messages name sheets and rows, not personal data. |
| Previews and snapshots | Behind the same permissions as the screens; expired previews purged. |

## 19. Performance and memory

Measured locally (Node 22, MariaDB 10.11, one process; `apps/server/test/mis-perf.integration.test.ts`, raw results in
`docs/phase-5/perf-results.json`). Synthetic planners with **a full year (365 day columns)** — larger than a weekly MIS
file — imported into an empty studio, which is the worst case (every booking is new).

| People | Planner size | Stored ranges | Upload + parse + preview | Apply (DB commit) | Export (both files, 8 weeks) | `/api/state` idle / during apply (median) |
|---|---|---|---|---|---|---|
| 105 | 114 KB | 4 372 | 0.5 s | **3.3 s** | 0.5 s | 157 ms / 325 ms |
| 150 | 163 KB | 6 272 | 0.5 s | **3.4 s** | 0.6 s | 179 ms / 213 ms |
| 250 | 272 KB | 10 470 | 0.7 s | **5.7 s** | 0.9 s | 272 ms / 248 ms |

- Apply was 5.8 s / 10.5 s (105 / 250 people) before batching inserts per person in this phase.
- Memory: process peak 280–580 MB in the measurement process (test runner, server and data together); the extra heap
  per step is 30–130 MB. The GoDaddy memory limit is not known yet; this is the number to compare with it.
- Other users keep reading while an import is applied (reads are not blocked). A weekly re-import, where most bookings
  are unchanged, writes far fewer rows than this first-import case.
- The `/api/state` times are not comparable with Phase 4's 36 ms: these studios hold a full year of bookings
  (4 372–10 470 ranges against 746) and the server shares the process with the test runner.
- No queue, Redis or background worker is needed at this scale.

## 20. Screenshots (synthetic data)

In `docs/phase-5/screenshots/`:

| File | Shows |
|---|---|
| `import-preview.png` | Import centre with both files and the preview |
| `import-done.png` | Import applied, the explanation box and the history |
| `import-preview-tablet.png` | Preview on a tablet (1024 px) |
| `import-history-dark.png` | History in dark mode |
| `what-changed.png`, `what-changed-tablet.png`, `what-changed-dark.png` | What changed, desktop / tablet / dark |
| `mis-export.png` | Export for MIS dialog on Bookings |
| `leave-import.png` | Leave-tracker preview |

## 21. Synthetic sample MIS export

`tests/fixtures/synthetic/mis-export-sample/sample-planner.xlsx` and `sample-running.xlsx`: produced by the export API
from a synthetic import (30 invented people, invented clients, 6 weeks from 8 Mar 2027). Checked for real names: none.
Suitable to show the MIS team the layout before they review an export of real data (B-08).

## 22. Database migration summary

`20261217090000_phase5_mis_import` (forward-only), table `imports`:
- `kind` (`mis` / `leave`), `payload` (sanitised parsed model between preview and apply, then cleared),
  `fingerprint` (CHAR 64), `expires_at`, `reason` (past-change reason).
- Index `(status, expires_at)` for purging expired previews.
- Existing `snapshots` table reused (one per applied MIS import). Verified on MariaDB 10.6 and 10.11 in CI from Phase 4
  onward; this migration runs in the next CI run.

## 23. API endpoints (Phase 5)

All under `/api`, session required; non-GET calls need the CSRF header and same origin.

| Method and path | Permission | Purpose |
|---|---|---|
| `POST /mis/imports/preview` | `mis.import` | Upload both workbooks (base64 JSON), get a preview |
| `GET /mis/imports` | `mis.import` or `mis.reconcile` | Import history |
| `GET /mis/imports/:id` | same | One import with counts and decisions |
| `POST /mis/imports/:id/preview` | `mis.import` | Refresh a stale preview |
| `POST /mis/imports/:id/apply` | `mis.import` (+ edit rights, P-42) | Apply with decisions; once only |
| `POST /mis/imports/:id/discard` | `mis.import` | Discard a preview |
| `POST /mis/leave/preview` | `mis.import` + `leave.edit` | Leave-tracker preview |
| `POST /mis/leave/:id/apply` | same | Apply the leave import |
| `GET /mis/snapshots` | `reports.view`, `mis.reconcile` or `mis.import` | Snapshot list |
| `GET /mis/changes?base&target&from` | same | What changed |
| `GET /mis/export?which=planner|running&start&weeks` | `mis.export` | Download a workbook |
| `GET /mis/format` | `mis.export` | Learned MIS format status |
| `POST /mis/format` | `mis.export` | Learn the format from an MIS planner |
| `POST /mis/format/reset` | `mis.export` | Return to Pulse colours |

Audit actions: `mis.import.preview` and `mis.import.apply` (success / failure / denied), `mis.import.discard`,
`leave.import.preview`, `leave.import.apply`, `mis.export`, `mis.format.learn`, `mis.format.reset`, plus the per-record
rows each apply writes (person, project, client, holiday, setting, booking list).

## 24. P-21 to P-30 decision matrix

| ID | Current behaviour | Recommendation | Alternatives | Operational impact | Approval needed? |
|---|---|---|---|---|---|
| P-21 | Producers and leads need teams assigned before setting training, internal work or idle | **Approved** — keep | — | Admins assign teams to producers who plan training | No (approved) |
| P-22 | Holidays need `holidays.edit`; past holidays also need past-edit + reason; removed dates remembered | Keep | Let MIS edit holidays by default | Holiday changes stay with admins | Yes |
| P-23 | Leave within resource scope; overlap with bookings confirmed, bookings kept; past dates per B-27; outside joining/exit refused | Keep | Let leads enter leave only for their teams (already so) | Matches the leave rule | Yes |
| P-24 | Working date, chart style, sound saved per user on the server | Keep | — | Preferences follow the user | Yes |
| P-25 | Reports opens for everyone (idle analysis); executive tab in Phase 6 behind its list; nav stays 8 items | Keep | Hide Reports from viewers | Everyone can see idle analysis (X5) | Yes |
| P-26 | `/api/state` loads bookings ended up to 730 days ago (setting, minimum 90) | Keep | 365 days | Faster loading; older history still stored and exported | Yes |
| P-27 | Booked card and its drill-down both count client + internal under the same filters | **Approved and corrected** in Phase 5 | — | Numbers now match | No (approved) |
| P-28 | Tutorials is a placeholder (prototype text names real people) | Rewrite tutorials by role, no names, in Phase 6 | Leave as placeholder | Users get how-to help | Yes |
| P-29 | Was: Export for MIS disabled until Phase 5. **Now built and enabled for `mis.export`** | Close as superseded | — | — | No |
| P-30 | Working date restored from the saved preference at sign-in; Today button returns to today | Keep | Always start on today | Users return to the date they left | Yes |

## 25. New interpretations and outstanding decisions

**Phase 5 interpretations P-31 to P-43 (built as described, please confirm):**

| ID | In short |
|---|---|
| P-31 | MIS colour rules are stored as data, learned from an MIS planner (the prototype's built-in rules contain real client names) |
| P-32 | MIS bookings are replaced only inside the new planner's date window, so MIS history is kept |
| P-33 | Imports that change past dates need past-edit permission and a reason, or are refused whole |
| P-34 | Preview, then apply against the same data (fingerprint, locks, once only, 24 h expiry) |
| P-35 | "Close projects missing from the Running List" stays **on** by default as doc 05 says, but is listed and can be unticked. Recommendation: switch it off by default once bookings live in Pulse |
| P-36 | Emp IDs from MIS never merge people |
| P-37 | Formula-injection guard on export |
| P-38 | Leave-tracker import rules |
| P-39 | What changed: any two snapshots, engine diffs plus leave, joiners/leavers and capacity |
| P-40 | Upload limits (15 MB, 150 MB uncompressed, 3 000 entries, 2 M cells, no macros) |
| P-41 | Upload as base64 JSON, no upload library, no temp files |
| P-42 | Importer permissions (`mis.import` plus edit rights for what changes) |
| P-43 | Export writes `Lead` in the Info seniority column (export difference E-1) |

**Open — your decision needed:**
- **P-44, unplanned weekdays after a round trip.** Doc 06 writes "Not booked" as Idle; the engine reads a weekday on
  which everyone is Idle as a holiday. Options: (a) keep, and rely on the preview listing the holidays (current);
  (b, recommended) leave a day column that is entirely "Not booked" blank in the export; (c) skip the rule for files
  Pulse produced. (b) changes the doc 06 format slightly.
- **P-45, automatic project mapping on import.** Doc 04/05 and the engine map an imported client-only booking to a
  project when (a) last week's MIS booking had one, or (b) the client has exactly one open project. Your Phase 5
  instruction says never invent mappings. Not changed without your decision. Options: (1) keep the spec and mark
  auto-mapped bookings for confirmation; (2, recommended) keep (a) only — it carries a mapping a person made — and
  leave (b) cases as "Assign to project"; (3) no mapping on import.
- **P-35 default** (above).
- **B-08:** MIS team review of a generated export. **B-07:** meaning of the second Producers table.
- Still open from earlier: B-02, B-14 (2027 holidays), B-15a (Google domains), B-16, B-17, B-18, B-19, hosting details.

## 26. Known issues and blockers

- MIS export acceptance is pending the MIS team's review (B-08); P-44 affects re-importing Pulse exports.
- P-45 is open; until decided, the spec behaviour runs, and auto-mapped bookings are not marked on screen.
- Route-level permission refusals outside the MIS endpoints are still not audited (MIS endpoints now are); the
  application-wide audit review stays in Phase 7.
- Performance was measured on this machine; GoDaddy limits (memory, CPU, request timeout) are unknown. A 250-person
  first import takes about 6 s, which must fit the host's request timeout (Phase 8 check).
- The import history has no detail panel yet (the API has the data).
- No blockers for Phase 6.

## 27. Git commit summary (local only)

| Commit | Content |
|---|---|
| `8577b51` | P-27 drill-downs, glob override, Phase 5 decisions |
| `b6c01fe` | Workbook safety, MIS export writers, learned format, `imports` migration |
| `524dea7` | Server: import preview/apply, leave import, export, snapshots, What changed, tests |
| `8c7b59e` | Web: import centre, What changed, leave import, export dialog, browser tests |
| `4865a3e` | Batched import inserts, performance measurement, screenshots, sample workbooks |
| (this commit) | Phase 5 report and project documentation |

Each commit was scanned for real names from the handoff (none found) and passed the repository hygiene check.

## 28. Phase 6 proposal — executive reporting and administration

Based on doc 02 (Reports), doc 07 and the approved decisions (X10, P-06, P-25, P-28, B-19).

**Executive report** (only for users on its access list; the Super Administrator role does not bypass the list):
- Period: next 4, 6 or 8 weeks (default 6).
- Pages as in doc 02: status cards and who is idle now with capacity by week; the 6-week booking grid; upcoming
  availability; upcoming leave and holidays; important capacity changes ("needs attention").
- **Export PDF** (presentation-ready, ZVKY logo) and **Export Excel**, generated on the server. PDF approach to be
  chosen for GoDaddy (no headless Chrome assumed): a pure-Node PDF writer, measured first.
- **Manage access** screen for the access list, audited (P-06).
- All figures from the same `calc.ts`; reference test extended to the report.

**Administration:**
- Activity log viewer: filter by user, action, entity, date and outcome; read-only; export to Excel for admins.
- Settings screens for master lists (departments, skills, software, levels, leave types, proficiency levels),
  booking history policy, studio time zone, state history days, MIS preview hours — all versioned and audited.
- Import housekeeping: purge of expired previews (already automatic) shown in admin; retention settings once B-19 is
  decided.
- Tutorials rewritten by role without names (P-28).

**Tests:** access-list enforcement (including Super Administrator without access), report figures against the
baseline, PDF/Excel generation, settings validation and audit, log viewer filters and permissions, browser tests at
desktop and tablet.

**Needs your input before or during Phase 6:** B-19 (retention), who is on the executive access list at go-live,
whether the executive report should also be emailed (not in the handoff; would need approval).
