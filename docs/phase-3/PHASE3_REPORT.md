# Phase 3 report — resource master, clients, projects and allocations

Date: 2026-12-16 · Branch: `claude/kind-darwin-c8121i` · Status: **complete, awaiting owner approval**.
Nothing from Phase 3 has been pushed, merged or deployed. No production database was touched. All data
shown and used is synthetic.

## 1. Implementation summary
- **Decisions recorded** (`DECISIONS.md`): X1–X12, P-01…P-10, B-01 and the employee-ID, producer, lead,
  historical-editing and client rules as approved (B-24…B-28). Ten interpretations needed to implement them
  are listed as P-11…P-20 for confirmation (§13).
- **Database**: one forward-only migration adds teams, an employee-ID register, archive fields and the studio
  time-zone / history-policy settings (§7).
- **Server**: services for resources, lists, clients, projects and bookings. Every write is validated,
  permission- and scope-checked, version-checked, transactional and audited. Booking changes are computed with
  the **unchanged** engine and judged by one pure rule function (`booking-plan.ts`). When a change needs a
  decision, the server answers with a plan instead of saving.
- **Web**: Resources (list, profile, add/edit, Skills & levels), Projects (projects, clients, project and client
  pages, forms) and the Allocate drawer with the confirmation/conflict panel, in the prototype's design.
- **Housekeeping**: the admin recovery command is part of the server build and runs with production
  dependencies only (`npm run admin:recover`); verified from an `npm ci --omit=dev` install.

## 2. Resource master
| Feature | Where | Notes |
|---|---|---|
| List with search, role / department / level / today-status / current-left-everyone filters and sort (name, available from, level, newest joiners) | Resources | Prototype columns: name, title, role·skill, level, software, today, available from |
| Profile: today, producer/lead, current booking end, available from; bookings (edit, assign to project, show older); leave (read-only); details; change history | `/resources/:id` | Timeline arrives with the booking grid (Phase 4) |
| Employee ID and alias | Add/edit drawer | Unique when assigned; **temporary `TMP-000001…`** for upcoming staff; replacing it with the official ID keeps all history; IDs are never reused for anyone else (B-24) |
| Designation, department/team, primary and secondary skills, software, proficiency per skill/tool, level | Add/edit drawer | Proficiency levels are a configurable list (P-16) |
| Employment status, joining and exit dates, upcoming employees | Drawer, tags | "New joinee · joins …", "Leaving on …", "Left"; bookings outside joining/exit are refused (X3/X4) |
| Mark as left / Reactivate | Drawer | Asks for the exit date; history and bookings kept; no delete (P-18) |
| Manual edits protected from MIS | Server | Changed fields are marked `edited` (the import in Phase 5 keeps them) |
| Skills & levels administration | `/lists` | Software, levels, departments, skills, proficiency levels: add, rename everywhere, reorder, remove only when unused |
| No contact data | — | Not stored, not returned |

## 3. Client and project management
- **Clients**: list (cards), create/edit with the prototype's colour picker; Idle red and Training orange are
  refused; look-alike colours are warned. Archive/restore (refused while the client has open projects). The client
  page shows projects, people booked today and a note when there are unmapped client-level bookings. History.
- **Projects**: list with search, client and status filters (Active / Closed / Archived / All), people booked
  and headcount. Project form: client, producer, co-producers, leads by discipline, optional links to Pulse
  logins (which put the project in that person's scope), dates, status, priority, headcount, notes.
  Project page: people on the project, people booked on the client without a project (with *Assign to
  project*), earlier people, close → archive → reopen, history. No hard delete (X2).

## 4. Team and permission structure
Every department is a team (`teams`, `team_members`); custom cross-department teams can be added later without a
schema change (P-04/P-17). New permissions: `bookings.edit_past` and `projects.edit_any`.

| Permission | Super Admin | Management | Producer | Lead | MIS | Viewer |
|---|---|---|---|---|---|---|
| View studio (resources, projects, clients) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Idle analysis (`idle.view`, X5) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Edit resources (`resources.edit`) | ✓ | — | — | — | ✓ | — |
| Edit lists (`lists.edit`) | ✓ | — | — | — | — | — |
| Create clients/projects, edit own projects (`clients_projects.edit`) | ✓ | — | ✓ | — | — | — |
| Edit any project (`projects.edit_any`) | ✓ | — | — | — | — | — |
| Book on assigned projects (`bookings.edit`) | ✓ | — | ✓ | ✓ (own teams only) | ✓ | — |
| Edit any booking incl. client-level, training, idle, internal (`bookings.edit_any`) | ✓ | — | — | — | ✓ | — |
| Change past dates (`bookings.edit_past`) | ✓ | — | — | — | ✓ | — |
| Override a conflict (`bookings.override`) | ✓ | — | — | — | — | — |

All of these can be granted or withheld per user by an administrator. Revoking takes effect on the next request.

## 5. Booking and conflict management
- **Create**: project bookings (client work must name an open project, B-01), training and idle; date range,
  allocation %, note; several people at once, with a picker that shows who is free, busy, joining or leaving.
- **Edit / cancel / move**: edit any field; cancel (always confirmed); move all or part of a booking to another
  person (both people locked and checked). **Assign to project** maps a historical client-level booking for
  the chosen dates only; nothing is guessed.
- **Conflicts** use the engine's rules unchanged (`findConflicts`, `applyAllocation`). Partial allocations
  that fit within 100 % are not conflicts. On a conflict the server returns the plan: which bookings clash, what
  would change, and the choices this user may make:
  - *Replace existing booking*: only if the user may edit every clashing booking (X1).
  - *Keep both (override)*: only with `bookings.override` and edit rights; needs explicit confirmation and a
    reason of at least 10 characters. The override is stored on the booking (who, when, why), and a
    `booking.override` audit row records the original conflict and the resulting allocation (X7, B-21).
  - *Book only people without conflicts* when several people are selected.
- **Training over client work** (X1) and **Set day status** (X6, server rules now; grid pop-over in Phase 4) show
  the client work that would be removed and need confirmation; they are permission-checked per affected
  booking, so they cannot bypass project or team limits.
- **Atomicity and concurrency**: person rows are locked in id order; every person's `allocVersion` is checked;
  a failure for one person rolls back all. Stale data → "Someone else changed this" with *Reload latest* (X12).

## 6. Historical editing policy (B-27)
- "Today" is computed in the studio time zone (setting `studioTimeZone`, `Asia/Kolkata`), not the server's.
- Policy setting `bookingHistoryPolicy = {"lockPast": true}`: any change that touches a date before today needs
  `bookings.edit_past` (MIS and Super Administrators by default, grantable per user) **and** a meaningful reason.
  Producers and leads may change today and future dates within their scope.
- The reason is stored in the audit row; the plan shows "changes past dates" before saving.

## 7. Database migration summary
`20261216120000_phase3_master_data` (forward-only, hand-checked SQL):
- `resources.emp_id_temp`; `emp_id` unique (empty strings converted to NULL first; CHECK not empty).
- `clients.archived_by`; `projects.archived_at`, `archived_by`.
- New tables `resource_emp_ids` (every ID ever assigned; existing IDs registered as official), `teams` (one per
  department), `team_members` (every resource in its department team).
- Settings `studioTimeZone`, `bookingHistoryPolicy`, `proficiencyLevels` and `meta.temp_emp_seq`, inserted
  only if absent.
Applied to the local MariaDB 10.11 development and test databases; the CI workflow applies all migrations to
MariaDB 10.6 and 10.11 on every run (runs after the push). Details: `DATABASE.md`.

## 8. API endpoint inventory
25 new endpoints, documented in `API.md` → "Implemented in Phase 3": `GET /api/state`; resources (create, get,
update, mark-left, reactivate, history, day-status); `PUT /api/lists/:key`; clients (create, update, archive,
unarchive, history); projects (create, update, close, archive, reopen, history); bookings (create, update,
cancel, reassign, map). Error codes: `STALE`, `NEEDS_CONFIRMATION`, `DUPLICATE`, `EMP_ID_TAKEN`, `FORBIDDEN`,
`OVERRIDE_FORBIDDEN`, `PAST_LOCKED`, `BAD_MODE`, `INVALID`, `NOT_FOUND`.

## 9. Application screenshots
`docs/phase-3/screenshots/` (synthetic data, working date 10 Mar 2027): `resources.png`, `resources-tablet.png`
(1024 px), `resource-profile.png`, `allocate.png`, `booking-conflict.png`, `projects.png`, `clients.png`,
`project.png`, `client-reserved-colour.png`, `skills-and-levels.png`.

## 10. Test results
| Suite | Result |
|---|---|
| Unit | **95 passed** (incl. 10 booking-rule tests: time zone, joining/exit bounds, per-booking permission, past policy, idle yields, allowed choices, reasons) |
| Database integration (MariaDB 10.11) | **72 passed** — 27 Phase 3, 43 authentication, 2 admin recovery |
| Private reference / equivalence | **25 passed** |
| End-to-end (Playwright, production build) | **22 passed** — 19 earlier + 3 Phase 3 (resources, booking, conflict, cancel, history; clients/projects lifecycle; lists) |
| Lint, format, typecheck, build | clean |

The Phase 3 integration tests cover every item in the authorisation list: resource lifecycle and ID uniqueness,
joining/exit boundaries, upcoming employees, deactivation with history kept, client and project lifecycle,
closed/archived restrictions, role permissions, project and team scope, create/edit/cancel/reassign, partial
allocations, internal-work and training conflicts, authorised replacement, refused and authorised overrides,
historical restrictions with time-zone boundaries, set day status, two simultaneous bookings for one person
(exactly one wins), multi-person bookings in opposite orders (no deadlock), rollback of a failed multi-person
booking, stale versions, and audit rows (including refused attempts). Full list: `TEST_PLAN.md`.

## 11. Calculation regression comparison
The engine (`packages/core`) was not changed in Phase 3. No approved decision required a calculation change,
so there is no "new behaviour" baseline; the original baseline still applies.

| Figure (8 Dec 2026 MIS files) | Expected | TypeScript engine |
|---|---|---|
| Resources / individual failures | 105 / 0 | 105 / 0 |
| Booked / idle / on leave / in training | 92 / 8 / 5 / 0 | 92 / 8 / 5 / 0 |
| Artist / animator average load | 61 % / 74 % | 61 % / 74 % |
| Producer and lead project counts | match | match |
| Legacy engine ≡ TypeScript engine (two real MIS pairs, 600 random allocation proposals each, synthetic pairs) | identical | identical |

X11 (documentation only): `ARCHITECTURE.md` now explains that the status codes (0–7) and the overlap-ranking
weights (leave 6 > client 5 > internal 4 > training 2 > idle 1) are different things.

## 12. Dependency security report
`npm audit --audit-level=high`: **0 high, 0 critical**. 5 moderate advisories, unchanged since Phase 1, all in the
ZIP-writing chain of ExcelJS (`archiver` → `archiver-utils`/`zip-stream` → `glob`/`minimatch`). They are only
reachable when **writing** Excel files, which Pulse does not do yet; no user input reaches them. Phase 3 added
no dependencies. To be reassessed before MIS export (Phase 5) and before production, as you asked.

## 13. Known issues and outstanding decisions
**Please confirm (interpretations, `DECISIONS.md` P-11…P-20)** — the ones that affect daily work most:
- **P-11 / P-12**: assigning a client-level booking to a project, and setting training/idle/internal, need
  "edit any booking" (MIS, Super Admin). Producers and leads therefore **cannot** set someone to training or
  idle, or map client-level bookings, unless granted. Alternative: allow producers to map onto their own projects
  and to set training/idle for people booked on their projects.
- **P-13**: any producer can create a project; only the assigned producer (or `projects.edit_any`) can edit it.
- **P-14 / P-15**: archive only after close; archived clients need no open projects; corrections (shorten,
  cancel) stay possible on closed projects.
- **P-16 … P-20**: proficiency scale; teams table; exit date asked when marking as left; the two new permissions;
  no "client without project" type for new bookings, % field added.

**Still open**: B-02 (is one client a sub-brand of another — kept separate meanwhile), B-15a (Google
Workspace domains), GoDaddy hosting specifications.

**Known limitations (planned)**: no timelines on profile/project pages and no cell pop-over yet (Phase 4 booking
grid); leave is read-only until the Phase 4 leave board; header search disabled until Phase 4; the Projects
"people booked" count is for the working date; on tablets the resources table scrolls sideways (as in the
prototype). The test database is shared by integration and e2e tests; reseed it before taking screenshots.

## 14. Git commit summary (local only, on `claude/kind-darwin-c8121i`)
| Commit | Content |
|---|---|
| `ee6b785` | docs(decisions): Phase 3 approvals and interpretations P-11…P-20 |
| `c03309f` | feat(shared): Phase 3 permissions and planning contracts |
| `0b28446` | db: teams, employee ID register, archive fields, time-zone policy (migration) |
| `52f9078` | feat(server): resource, client, project and booking services and tests |
| `bdf5063` | fix(server): admin recovery in the production build |
| `68fa259` | feat(web): Phase 3 planning screens, e2e tests and screenshots |
| `419b79e` | docs: Phase 3 report and project documentation; resource list sorting |

Every commit's staged diff was scanned for real names from the handoff (none found) and passed the
repository hygiene check.

## 15. Phase 4 proposal — dashboard, bookings, studio load and capacity
Scope (from the plan, prototype parity):
1. **Dashboard**: headline cards (booked, idle, leave, training, not booked), "who is idle / on leave"
   (day / week / 4 weeks), idle chart, warnings (long idle, ending soon, missing producer/lead, double-booked).
2. **Bookings** (all prototype views): week grid with the cell pop-over (*Set this day to* — using the Phase 3
   rules — leave, allocate from this day, assign to project), timeline, six-week table, by-project and by-client
   views, filters and search; profile and project timelines.
3. **Load**: four tabs (by person, by role, by department, by project) with load % rules from doc 04.
4. **Leave**: leave board, list and national holidays; add/edit/delete leave (leave sits on top of bookings),
   holiday management (B-14).
5. **Idle analysis** for every signed-in user, read-only (X5).
6. Working-date preference per user; live refresh using `data_version` (`/api/state?since=`).
7. Global search (people, clients, projects).
8. Tests: manual acceptance checks 1–11, 15, 16 automated in Playwright; figures checked against the
   reference data through the API.

Decisions needed first: B-11 and B-14 (holidays source), confirmation of P-11/P-12 (who may set training/idle
from the grid).

---
Can I push the Phase 3 commits to the `claude/kind-darwin-c8121i` branch of `sales6565/zvky-pulse`? I will not
start Phase 4 until you approve.
