# Phase 4 report — dashboard, bookings, studio load, idle analysis, leave and holidays

Date: 2026-12-16 · Branch: `claude/kind-darwin-c8121i` · Status: **complete, awaiting owner approval**.
Nothing is pushed, merged or deployed, and no production database was touched. Data in screenshots and tests is
synthetic: invented people, clients and projects.

## 1. Implementation summary

- **One calculation module for every planning screen:** `apps/web/src/lib/calc.ts`.
  - It is ported from the prototype's view helpers and uses the one engine matrix.
  - The dashboard, booking grid, studio load, idle analysis, leave board, timelines and search therefore always agree.
  - No screen has its own formula, and the engine (`@pulse/core`) is unchanged.
- **Screens built:**
  - Dashboard.
  - Bookings in six views: day, week, month, date range, 6 weeks and timeline.
  - Timelines on resource and project pages, and a six-week table on client pages.
  - Studio load: producers, leads, artists and animators.
  - Idle analysis.
  - Leave board and leave list.
  - National holidays.
  - Global search.
- **Shell:** a saved working date with keyboard shortcuts, a Back button and a sound toggle.
- **Server:**
  - Training, internal work and idle limited to the user's teams, under a new permission `bookings.edit_team` (P-12).
  - Leave: create, edit and cancel.
  - National holidays.
  - Per-user preferences.
  - The amount of past booking data sent to the browser is now capped (P-26).
- **Every write from the grid reuses the Phase 3 safeguards:**
  - The server builds the plan.
  - Anything that changes someone's work is shown and confirmed.
  - Overrides need permission and a reason.
  - Past dates need `bookings.edit_past` and a reason.
  - Versions are checked.
  - Every change is audited.
- **Performance:** measured with 140 synthetic people. Two optimisations came out of the measurements (§17).

## 2. Dashboard

| Feature | Notes |
|---|---|
| Date scrubber with idle strip | Drag or step through the loaded period; the cards, chart and lists all follow |
| Status cards | Total resources (joined), Resources booked (client + internal), Idle, Training, Leave (with upcoming count). Each card opens the matching booking view or the leave board |
| Capacity cards | Artist load and animator load: the average of each person's load % over the next 4 weeks. Also active projects, clients booked today, and booked resource-days over capacity in **working days** (with idle days) |
| Studio over time | Six chart styles from the prototype: weekly, daily bars, area, idle spotlight, lanes, idle calendar. Ranges: last 3 months, all, next 3 months. Hover shows numbers; click picks a day. The chosen style is saved per user |
| Who is idle / on leave | Day, week or 4 weeks |
| Side lists | Becoming free, upcoming leave, needs attention (engine warnings), joining soon (X4), serving notice with "Leaving on" (X3) |
| Department filter | Applies to the cards and lists |

Headcount (people), utilisation (load %) and working-day capacity (resource-days) are labelled separately on the cards.

## 3. Booking grid and supported views

| View | What it shows |
|---|---|
| Day | Everyone on the selected date: status, booking, producer/lead, booking end, available from |
| Week / Month / Date range | Day cells with the client colour and status markers. Date range: from–to (up to 92 days) with presets |
| 6 weeks | Dominant booking per week with daily ticks, and "Available from" (prototype `sixWeekTable`) |
| Timeline | The whole loaded period in day, week or month zoom. Names and date headers are sticky; weekends and holidays are shaded; today and the selected date are marked |

**Filters:**
- Search by person or skill.
- Client, project, role and department.
- Status chips with counts: booked, idle, not booked, leave, training, internal.

**Display:**
- Legend: booked (client colour), idle, training, leave, holiday/weekend, not booked, double-booked.
- Joining and exit dates are shown as "Not joined" or "Left" bars.

**Clicking a day opens the pop-over:**
- Booking details and Edit.
- Assign to project, enabled only with `bookings.edit_any` (P-11).
- Set this day to Leave, Training or Idle.
- Allocate from this day.
- Each action appears only when the server would allow it. The server still decides.

**Allocation and conflicts:**
- Allocate, edit, cancel and move use the Phase 3 drawer.
- Conflicts, replacement, override and past-date reasons use the Phase 3 confirmation panel.
- If the data changed in the meantime, the user is told to reload (409 `STALE`).

**Export for MIS** is shown but disabled until Phase 5 (P-29).

## 4. Resource and project timelines

- **Resource profile:**
  - Compact timeline from 4 weeks back to the end of the loaded data.
  - Same cells, colours and pop-over as the grid.
  - Leave is added and edited from the profile.
- **Project page:**
  - "Team timeline" for the people on the project, from 2 weeks before the current week.
  - Next to it, the pool of people booked on the client without a project. Producers see it; mapping stays with edit-any users (P-11).
- **Client page:** "People · next 6 weeks" table, plus today's list by project.
- **Permissions:** every interaction checks the user's booking rights, and the server re-checks.

## 5. Studio load

- **Producers and Leads tabs:**
  - Open projects per person, with their clients.
  - "People today": people booked directly on their projects, plus people booked on the same client.
  - Clients shared with other producers are marked.
  - Sort and search.
  - Projects without a producer or lead are listed.
- **Artists and Animators tabs:**
  - Load % per person over 2, 4 or 6 weeks, or this month.
  - Load bands: Full / High / Part / Low / Free.
  - Average load, current booking, available from.
- **Formulas:** the same as the prototype. The reference test confirms the producer and lead project counts.

## 6. Idle analysis (X5)

- Open to every signed-in role, read-only.
- Shows:
  - Currently idle people, with available-from dates.
  - Idle days per person over the last 30 days, last month, this month, next 30 days, next 60 days or a custom range.
  - Department filter.
  - Idle charts.
- The Allocate shortcut appears only for people inside the user's booking scope.
- No contact or HR data exists to show.
- The Executive report tab is visible but locked: the report and its separate access list arrive in Phase 6.

## 7. Leave management

- **Leave board:** timeline of leave bars. Click a bar to edit it, or an empty day to add leave.
- **Leave list:** next 6 weeks, this month, 3 months or a custom range; working days counted per entry.
- **Add, edit and cancel:**
  - From the leave page, the profile and the day pop-over.
  - Uses the configurable leave types.
- **Bookings under leave:**
  - Leave **sits on top of bookings**: they are never removed.
  - When leave covers bookings, the confirmation lists them ("Stays booked under the leave").
- **Rules:**
  - Cancelling is always confirmed.
  - Past dates need `bookings.edit_past` and a reason.
  - Leave outside the joining and exit dates is refused.
  - `leave.edit` applies within the resource scope: producers studio-wide, leads their teams.
  - Every change is versioned and audited.
- **Not built:** approvals, leave balances and payroll; none of these are in the handoff.
- **Phase 5:** leave-tracker import (B-10, if approved).
- **Half-day leave (B-11, still open):**
  - Half-day leave is shown as a lighter bar.
  - It **counts as a working day**, exactly as the engine does.
  - Capacity calculations are unchanged until you decide.

| Option | Effect | Impact |
|---|---|---|
| A (current, recommended for now) | Half day counts as a working day; shown on the board only | No change to figures; reference baseline unchanged |
| B | Half day counts as 0.5 of a day in capacity and load % | Engine change. Reported figures change; needs a separately documented baseline next to the original one |
| C | Half day counts as a full day of leave | Engine change; overstates leave |

## 8. Holiday calendar

- National holidays list with year navigation.
- Add, rename, move and delete need `holidays.edit` (Super Administrator by default; can be granted).
- Changes are versioned, duplicate dates are refused, and every change is audited.
- **Past holidays:** changing one alters past figures, so it also needs `bookings.edit_past` and a reason (P-22).
- **Deleted or moved holidays:**
  - The removed date is remembered in `removedHolidays`, so an MIS import does not re-add it.
  - The audit log keeps the old value.
- **Weekends:** follow the `workDays` setting (the engine default, Mon–Fri).
- **Holiday data:** development uses synthetic holidays only. The official 2027 calendar is still needed (B-14).
- **Time zone:** Asia/Kolkata decides what "today" and "past" mean.

## 9. Global search

- **Where:** the header box. Press `/` to focus it; use the arrow keys, Enter and Escape.
- **What it searches:**
  - People by name, employee ID, department, skills, level and software.
  - Clients by name and code.
  - Projects by name, client and producer.
- **How it works:**
  - It searches only the data the user's session already received, in the browser.
  - It calls no external service.
- **Results:** open the profile, client or project page.

## 10. Prototype feature-parity checklist

| Prototype screen / action | Status |
|---|---|
| Dashboard (`VIEWS.dashboard`): scrubber, cards, graph (6 styles), who idle, side lists, department filter | ✅ |
| Bookings (`VIEWS.bookings`): day, week, month, range, 6 weeks, timeline (days/weeks/months), filters, chips, legend | ✅ |
| Day pop-over: edit range, map to project, set day (leave/training/idle), allocate from day | ✅ (permission-aware) |
| Allocate drawer: pick, free people, force (override), skip conflicted, save, delete, cancel confirmation | ✅ (Phase 3; override only with permission, X7) |
| Resource profile (`VIEWS.resource`) incl. timeline and leave | ✅ |
| Project (`VIEWS.project`): team timeline, client pool, map to project | ✅ (mapping edit-any only, P-11) |
| Client (`VIEWS.client`): projects, people · next 6 weeks | ✅ |
| Load (`VIEWS.load`): producers, leads, artists, animators | ✅ |
| Leave (`VIEWS.leave`): board, list, national holidays, add/edit leave and holidays | ✅ |
| Reports (`VIEWS.reports`): idle analysis | ✅ |
| Reports: executive report, report access, xlsx/pdf export | Phase 6 (access list already built in Phase 2) |
| Resources, lists, projects/clients lists and forms | ✅ Phase 3 |
| Header: working date, today, `[` `]` `t` keys, search, sound, theme, profile | ✅ |
| Back button | ✅ |
| Narrow-screen navigation toggle | ✅ (Phase 1 shell) |
| "Who are you" name picker, Supabase sign-in, local reset | Replaced by Google sign-in and server data (Phase 2), not applicable |
| MIS import, preview, decisions, export | Phase 5 |
| Tutorials | Placeholder: the prototype text names real people (P-28); role-based rewrite proposed for Phase 6 |

## 11. Database migration summary

**No new migration in Phase 4.** The new settings are JSON values in the existing `settings` table:
- `stateHistoryDays`: default 730, minimum 90.
- `removedHolidays`: now also records holidays removed in Pulse.

Per-user preferences use the Phase 2 `user_preferences` table. Holidays use the Phase 1 `holidays` table, which
already has a version column. Migrations are still forward-only and were verified by CI on MariaDB 10.6 and 10.11
for Phase 3. They are unchanged since.

## 12. API endpoint inventory (Phase 4 additions)

Full detail is in `API.md`, under "Implemented in Phase 4".

| Method | Path | Purpose |
|---|---|---|
| GET | /api/state | Adds `historyFrom` (history window) and holiday versions |
| POST | /api/resources/:id/day-status · /api/bookings | Training, internal and idle now allowed through `bookings.edit_team` for the user's own teams |
| POST · PATCH | /api/leave · /api/leave/:id | Add / edit leave |
| POST | /api/leave/:id/cancel | Cancel leave (confirmed) |
| GET · POST | /api/holidays | List / add |
| PATCH | /api/holidays/:d | Rename / move |
| POST | /api/holidays/:d/delete | Delete |
| PUT | /api/me/preferences | Partial: theme, working date, chart style, sound |

## 13–14. Screenshots (desktop and tablet, light and dark)

All screenshots are in `docs/phase-4/screenshots/` and were captured from a freshly seeded synthetic database.
- **Desktop light:**
  - `dashboard`
  - `bookings-day`, `bookings-week`, `bookings-month`, `bookings-6w`, `bookings-timeline`
  - `day-popover`, `set-day-status-confirm`
  - `load-producers`, `load-artists`
  - `idle-analysis`, `leave-board`, `holidays`
  - `project-timeline`, `resource-timeline`
  - `global-search`
- **Desktop dark:** `dashboard-dark`, `bookings-timeline-dark`, `load-producers-dark`, `idle-analysis-dark`, `leave-board-dark`.
- **Tablet (1024 × 768):**
  - `dashboard-tablet`, `bookings-timeline-tablet`, `load-producers-tablet`, `idle-analysis-tablet`, `leave-board-tablet`
  - Dark: `dashboard-tablet-dark`, `bookings-timeline-tablet-dark`.

## 15. Test results

| Suite | Result |
|---|---|
| Unit | **107 passed**, including the synthetic screen-calculation test (7) and `bookings.edit_team` permission cases |
| Database integration (MariaDB 10.11 locally) | **86 passed**, including Phase 4 planning (14) |
| Private reference and legacy equivalence | **26 passed**, including the new screen-calculation reference test |
| End-to-end (Playwright) | **29 passed**, including the Phase 4 suite (7) |
| Lint, format, typecheck, build, repository hygiene | clean |

**How your list of test cases is covered:**
- **Dashboard and screen consistency:**
  - Dashboard accuracy: reference test and synthetic test.
  - Consistency between screens: synthetic status counts equal the booking filters; the e2e test reconciles the dashboard with Bookings.
- **Views and dates:**
  - All date-range views (e2e).
  - Working days, weekends and holidays.
  - Joining and exit boundaries, upcoming people and status indicators (synthetic test, server).
  - Time-zone boundary (database test).
- **Grid actions and permissions:**
  - Grid filters, and booking from the grid (e2e, Phase 3 drawer).
  - Set-day-status safeguards (e2e and database tests).
  - Training and internal permissions, including the team rule, a per-user deny, and other producers' client work.
  - Historical restrictions.
  - Idle analysis access for viewers.
  - Global search scope: the browser only searches data the server already scoped.
- **Leave:**
  - Create, edit and cancel.
  - Leave over bookings: the bookings stay.
- **Load and timelines:**
  - Producer and lead workload (reference and synthetic tests).
  - Resource and project timelines (e2e).
- **Integrity:**
  - Concurrent leave on one person: one saves, the other reloads.
  - Rollback and audit (database tests).
- **Desktop and tablet:** the tablet test checks there is no page overflow and that names stay sticky.
- **Regressions:** every Phase 1–3 suite passes.

Four existing e2e expectations changed because the approved behaviour changed. No test was skipped:
- The dashboard heading is the selected date, as in the prototype.
- Reports opens on Idle analysis.
- Viewers now see Reports (X5).
- The "Today" button is taken from the header.

## 16. Calculation regression comparison

| Figure | Expected (handoff baseline) | Engine (`@pulse/core`) | Phase 4 screens (`lib/calc.ts`) |
|---|---|---|---|
| People (individual failures) | 105 (0) | 105 (0) | 105 (0) |
| Booked / idle / leave / training today | 92 / 8 / 5 / 0 | 92 / 8 / 5 / 0 | 92 / 8 / 5 / 0 |
| Artist average load | 61 % | 61 % | 61 % |
| Animator average load | 74 % | 74 % | 74 % |
| Active projects / clients in use | 31 / 19 | 31 / 19 | 31 / 19 |
| Producer and lead project counts | expected JSON | match | match |
| Artist/animator group sizes, fully booked, under 50 % | expected JSON | match | match |

The test uses the same reference date (Mon 14 Dec 2026) and the same 4-week period. Expected values were not
edited. No approved Phase 4 decision required a calculation change.

## 17. Measured performance

- **Setup:** 140 synthetic people (above the expected 105) with 746 bookings, on the local production build.
- **Method:** Playwright, median of 5 runs (`tests/e2e/zz-perf.spec.ts`, run with `PHASE4_PERF_OUT`).

| Measure | Result |
|---|---|
| `GET /api/state` | median 36 ms, max 48 ms, 167 KB |
| Dashboard ready (graph drawn) | 153 ms |
| Bookings day view | 172 ms |
| Bookings timeline (all 140 rows) | 379 ms |
| Bookings 6 weeks | 236 ms |
| Studio load | 150 ms |
| Idle analysis | 146 ms |
| Step the working date on the timeline | 131 ms (393 ms before optimisation) |
| JS heap after the run | about 106 MB |

**Optimisations from the measurements:**
- The matrix is built only when the data or the loaded period changes.
- Timeline rows are memoised.
- The timeline scrolls only when the selected date is off-screen, which avoids a full layout on each step.
- Stale `/api/state` responses are dropped.
- The amount of past booking data loaded is capped (P-26).

No Redis, WebSockets or other infrastructure is needed at this scale.

## 18. Dependency security report

- `npm audit --audit-level=high` passes: 0 high or critical advisories.
- The same 5 moderate advisories remain: `glob` through ExcelJS's `archiver`. ExcelJS uses that path only when **writing** workbooks; Pulse does not write workbooks yet.
- No new runtime dependencies were added in Phase 4.
- **Before Phase 5 MIS export:**
  - Re-check whether an ExcelJS or `archiver` release has cleared the advisory.
  - Otherwise, evaluate an `overrides` pin, record it in DECISIONS, and test the export with it.

## 19. P-13 to P-20 interpretations (built as described, still awaiting your confirmation)

None of these blocks Phase 4; the screens use them as built. Each is a small change if you choose differently.

| ID | Current implementation | Recommended | Alternatives | Operational impact | Approval needed before |
|---|---|---|---|---|---|
| P-13 | A producer edits a project only if it is assigned to them (as producer, co-producer or lead, or by explicit grant), or with `projects.edit_any`. Anyone with `clients_projects.edit` can create a project, and a producer who creates one becomes its producer | Keep | Producers edit every project | Producers can't change colleagues' projects by accident | Phase 5 (import updates projects) |
| P-14 | A project is archived only after it is closed or completed; reopening clears the archive. A client is archived only with no open projects; archived clients take no new work | Keep | Archive at any time, with a warning | Prevents archiving live work | Phase 5 |
| P-15 | Bookings on a closed or archived project can still be shortened, cancelled or have notes changed. Moving a booking onto such a project, or creating one there, is refused | Keep | Freeze those bookings completely | Corrections stay possible; no new work on closed projects | Phase 5 |
| P-16 | Skill and software proficiency: configurable list, default Beginner / Intermediate / Advanced / Expert | Keep, or send your own list | Free text; numeric 1–5 | None on figures | UAT |
| P-17 | Teams table with members; every department is a team, kept in step; cross-department teams can be added later | Keep | Teams as free labels | Supports future cross-department teams | Before custom teams are needed |
| P-18 | "Mark as left" asks for the exit date (default today); Reactivate clears it | Keep | Separate "notice" status | Matches X3 | Phase 5 (import sets statuses) |
| P-19 | New permissions `bookings.edit_past` (MIS, Super Administrator) and `projects.edit_any` (Super Administrator); `idle.view` for every role | Keep | Give `bookings.edit_past` to Management too | Past changes stay with MIS and administrators | Now (used in Phase 4) |
| P-20 | New bookings must name a project; "Client (no project yet)" remains only for editing existing client-level bookings. The drawer has an allocation % field (default 100 %) | Keep | Allow client-level drafts | Enforces B-01 | Phase 5 (import keeps client-level history) |

## 20. New interpretations and outstanding decisions

**New in Phase 4** (in `DECISIONS.md`; each easy to change):
- P-21: training, internal and idle need explicitly assigned teams.
- P-22: holiday permissions and past-date protection.
- P-23: leave rules.
- P-24: preferences are stored on the server.
- P-25: Reports opens on Idle analysis.
- P-26: history window for `/api/state`.
- P-27: the booked card counts client + internal work; its link filters to client work, as in the prototype.
- P-28: Tutorials stays a placeholder.
- P-29: Export for MIS is disabled until Phase 5.
- P-30: the working date is restored at sign-in.

**Still open:**
- B-11: half-day leave, options in §7.
- B-14: 2027 holidays and job titles.
- B-02: client relationship (kept separate meanwhile).
- B-07, B-08, B-10: needed for Phase 5.
- B-15a: Google Workspace domains.
- GoDaddy hosting details.

**Known issues:**
- Route-level permission refusals return 403 without an audit row; refusals inside services are audited. Proposed fix in Phase 7: audit them centrally.
- The executive report tab is a locked placeholder until Phase 6.
- Leave entry has no "half day" capacity effect (B-11).
- Synthetic screenshots show a small studio (40 people). The performance figures use 140.

## 21. Git commit summary (local only, on `claude/kind-darwin-c8121i`)

| Commit | Content |
|---|---|
| `4117d2a` | fix(seed): upsert settings so seeding works on a freshly migrated database (fixes the Phase 3 CI failure) |
| `23a44e4` | docs(decisions): Phase 4 approvals and interpretations P-21–P-26 |
| `a0d9e96` | feat(server): team-scoped training/internal/idle, leave, national holidays, preferences, history window |
| `1615b0b` | feat(web): Phase 4 planning screens on one shared calculation module |
| `6b5a319` | test: Phase 4 unit, reference, e2e, performance and screenshot suites |
| this commit | docs: Phase 4 report, screenshots and project documentation |

Before every commit, I scanned the staged diff for real names from the handoff and ran the repository hygiene check.

## 22. Phase 5 proposal — MIS import, export and reconciliation

**Import** (`mis.import`; MIS and Super Administrator by default):
- **Reading files:**
  - Upload the Studio Planner and Running Project List.
  - Read them in memory through `@pulse/xlsx`. Temporary files are deleted in `finally`, also on failure.
  - Never read the Info sheet's contact columns.
  - Store only metadata: names, sizes, SHA-256 checksums, counts and validation errors (B-09).
- **Building the result:**
  - Engine `parsePlanner` / `parseRunning` / `incomingFrom` / `mergeImport`, unchanged.
  - Respect the `edited` map and manual ranges.
  - Keep `removedHolidays`.
  - Do not re-create deleted projects or merge clients (B-02).
- **Preview before applying:**
  - New, changed and closed people, projects and clients.
  - Booking differences per person.
  - Unmapped client-level bookings.
  - Decisions to take: close missing projects, B-07 co-producers.
- **Applying:**
  - One transaction, with the Phase 3 locking order and version checks.
  - A sanitised snapshot.
  - An audit row with counts.
  - Imported client-level history stays as it is (B-01); nothing is mapped by guessing.

**Export** (`mis.export`):
- Write the MIS-format planner and running list with ExcelJS (handoff doc 06), from Pulse data.
- Use the MIS row order (`misOrder`), status labels and client colours.
- Round-trip test: export → import gives the same matrix.
- Re-assess the moderate advisories first (§18). MIS signs off the format (B-08).

**Reconciliation** (`mis.reconcile`):
- Compare a new MIS pair with Pulse without applying it. Differences per person and day (status, client, project) and per project (producer, leads, status).
- Choose "take MIS" or "keep Pulse" per difference, with an audit trail.
- "What changed since last import" view, from the snapshots.

**Leave-tracker import (B-10, if approved):** a one-off, preview-first import into leave ranges.

**Tests:**
- Synthetic MIS pairs (existing generator) for the parser, merge, preview and apply, and for rollback on failure.
- Temporary-file cleanup on success and on failure.
- Contact columns never read.
- Permission and audit cases.
- Concurrent import against grid edits (version conflict).
- Export round-trip.
- Private legacy-equivalence test: the server import pipeline gives the engine's output on the real 8 Dec pair.
- Optionally a pseudonymised fixture (B-12 approved), with no confidential commercial allocations unless you approve.

**Decisions needed for Phase 5:**
- B-07: the second producer table.
- B-08: MIS export sign-off.
- B-10: leave-tracker import.
- Confirmation of P-13…P-20 where marked "Phase 5".
