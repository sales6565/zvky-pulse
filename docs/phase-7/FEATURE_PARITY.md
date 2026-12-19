# Phase 7 — prototype feature-parity register

Compared in Phase 7 against the handoff specifications (docs 01–10, cited as "doc NN") and the prototype
(`prototype/src/app.js`, cited by its view). The handoff itself stays outside Git; nothing here quotes it.

**Classification:** ✅ Complete · ✅Δ Complete with approved difference · ⚠ Requires correction ·
⏸ Deferred with approval · ⛔ Deferred — needs approval · — Not applicable.
**Tests:** U = unit, DB = database integration, R = private real-data reference, E = browser (Playwright),
A = accessibility sweep, M = manual check in the UAT scripts (`docs/uat/UAT_TEST_CASES.md`).

**Summary (updated Phase 8A, 2026-12-19):** 50 features: 26 ✅, 24 ✅Δ, 0 ⚠, 0 ⛔; plus 3 prototype-only items not
applicable. F-49 was wrongly recorded as a gap in Phase 7 (the fonts have been bundled since Phase 1); F-50 was
corrected under P-54. **Full parity is still not claimed:** MIS export acceptance (B-08) and the meaning of the
second Producers table (B-07) are open.

## Global shell (doc 02 "Global")

| # | Feature | Prototype | Production | Status | Tests | Approved difference / gap |
|---|---|---|---|---|---|---|
| F-01 | Left navigation, 8 items | shell | shell | ✅ | E | X8 |
| F-02 | Working date with ◀ ▶ and Today; drives every page | shell | header | ✅ | E, R | — |
| F-03 | Selected date persists per user | browser storage | server preference | ✅Δ | DB, E | Server-side, never browser storage (P-24, P-30) |
| F-04 | Keyboard `[` `]` `t` `/` | shell | shell | ✅ | E | — |
| F-05 | Global search: people (name, skill, software, title, employee ID), clients, projects | shell | header | ✅Δ | E | Results respect permissions |
| F-06 | Back button | shell | shell | ✅ | E | — |
| F-07 | Sound on/off (off by default), light/dark theme, user name | shell | header + profile menu | ✅Δ | E, A | Saved on the server; Settings and Activity log in the profile menu (P-52) |
| F-08 | Legend (client colour, red idle, orange training, grey leave, hatched off, blank not booked, "!") | shell | shell | ✅ | E | — |
| F-09 | Sign-in | name picker / prototype storage | Google Workspace, invite-only | ✅Δ | DB, E | Phase 2 approval; live Google on staging |

## Dashboard (doc 02, prototype `VIEWS.dashboard`)

| # | Feature | Status | Tests | Approved difference / gap |
|---|---|---|---|---|
| F-10 | Date scrubber / jogger and headline cards (booked, idle, leave, training, …) | ✅ | E, R | Figures = baseline (92 / 8 / 5 / 0) |
| F-11 | Six chart styles | ✅ | E | Style saved per user on the server |
| F-12 | Who is idle, side lists (upcoming availability, new joiners, leaving) | ✅ | E, R | — |
| F-13 | Department filter and drill-downs | ✅Δ | E | Booked drill-down shows client + internal (P-27 corrected) |

## Bookings and allocation (doc 02 "Bookings", "Allocate"; doc 04)

| # | Feature | Status | Tests | Approved difference / gap |
|---|---|---|---|---|
| F-14 | Day, week, month, range, 6-week and timeline views; filters; chips | ✅ | E | — |
| F-15 | Day pop-over: edit, map to project, set day status, allocate | ✅Δ | DB, E | Permission-aware (X6, P-11, P-12, P-21) |
| F-16 | Allocate drawer: pick people, free people, conflicts, save, delete | ✅Δ | DB, E | Conflicts need a confirmed plan; overrides need permission + reason (X1, X7) |
| F-17 | Double-booking "!" and conflict dialog; nothing changes until a choice | ✅ | DB, E | — |
| F-18 | Partial allocation `pct` used for conflicts, counted as full days in load | ✅ | U, DB | As the engine (doc 08 #12) |
| F-19 | Two users editing the same person: second is told, nothing lost | ✅ | DB, E | X12; Phase 7 adds first-save setting/list races |
| F-20 | Past-date protection (not in the prototype) | ✅Δ | DB, E | B-27: past changes need permission + reason |

## Resources (doc 02 "Resources"; doc 03)

| # | Feature | Status | Tests | Approved difference / gap |
|---|---|---|---|---|
| F-21 | Resource list, filters, sorting, status today | ✅ | E | — |
| F-22 | Profile with timeline, history, edit | ✅ | DB, E | — |
| F-23 | Add person, new joiner flag "not allocated", joining/exit bounds | ✅Δ | DB, U | X3/X4; temporary IDs (B-24) |
| F-24 | Mark as left / reactivate | ✅Δ | DB, E | No hard delete; exit date required (P-18) |
| F-25 | Skills & levels lists (add, rename, move, remove when unused) | ✅Δ | DB, E | Renames show the current name on past dates (P-53); first change keeps defaults (Phase 7 fix) |

## Load (doc 02 "Load")

| # | Feature | Status | Tests | Approved difference / gap |
|---|---|---|---|---|
| F-26 | Producers and leads project counts | ✅ | R, E | Match the Running Project List (baseline) |
| F-27 | Artists and animators load % (mean of per-person %) | ✅ | R, U | 61 % / 74 % on the baseline |

## Projects and clients (doc 02 "Projects and clients")

| # | Feature | Status | Tests | Approved difference / gap |
|---|---|---|---|---|
| F-28 | Project and client lists, pages, timelines | ✅ | DB, E | — |
| F-29 | New client with colour; red/orange refused; projects inherit colour | ✅ | DB, E | — |
| F-30 | New project; producers, co-producers, leads | ✅Δ | DB, E | Producers edit their own projects (P-13) |
| F-31 | Close / archive / reopen instead of delete | ✅Δ | DB, E | X2, P-14, P-15 |
| F-32 | Client-level historical bookings shown as "Assign to project"; mapping | ✅Δ | DB, R, E | Only confirmed mappings reused (P-45); mapping needs `bookings.edit_any` (P-11) |

## Leave (doc 02 "Leave"; doc 04)

| # | Feature | Status | Tests | Approved difference / gap |
|---|---|---|---|---|
| F-33 | Leave board and list; add, edit, cancel | ✅ | DB, E | — |
| F-34 | Leave sits on top of bookings; cancelling restores them | ✅ | U, DB, E | — |
| F-35 | Half-day leave | ✅Δ | U | Counts as a working day (B-11, v1) |
| F-36 | National holidays: add, move, remove | ✅Δ | DB, E | Past dates need permission + reason; removed dates remembered (P-22) |

## Reports (doc 02 "Reports"; doc 07)

| # | Feature | Status | Tests | Approved difference / gap |
|---|---|---|---|---|
| F-37 | Idle analysis | ✅Δ | E | Visible to every signed-in user (X5) |
| F-38 | Executive report pages, periods, Excel | ✅ | DB, R, E | Same figures as the dashboard |
| F-39 | Executive report PDF | ✅Δ | E | Browser print, full Unicode (P-46; fixes doc 08 #13); page numbers browser-dependent |
| F-40 | Executive access separate from roles; manage access; API refuses others | ✅Δ | DB, E | Nobody changes their own access (P-48) |

## MIS import, export and history (docs 05, 06, 08)

| # | Feature | Status | Tests | Approved difference / gap |
|---|---|---|---|---|
| F-41 | Import screen (hidden in prototype) restored for MIS/Admin | ✅Δ | DB, R, E | Preview → apply once (P-34); missing projects not closed by default (P-35) |
| F-42 | Merge rules: manual edits protected, manual ranges kept | ✅ | U, R | Engine unchanged |
| F-43 | Holidays detected from red headers; ambiguous days need confirmation | ✅Δ | DB, R | P-44 |
| F-44 | What changed since last import | ✅ | DB, E | Doc 08 #9 built |
| F-45 | Leave-tracker import | ✅Δ | DB, E | Button added (doc 08 #10); go-live use is B-10 |
| F-46 | Export for MIS (planner + running list, MIS layout and colours) | ✅Δ | DB, R, E | **Acceptance pending MIS review (B-08)**; Lead level written (P-43); colour rules learned (P-31) |
| F-47 | Import history and detail; activity log | ✅ | DB, E | Read-only |

## Tutorials, settings

| # | Feature | Status | Tests | Approved difference / gap |
|---|---|---|---|---|
| F-48 | Tutorials and shortcuts | ✅Δ | E | Rewritten by role without names (P-51) |
| F-49 | Brand fonts self-hosted (doc 08 #14) | ✅ | A | **Corrected in Phase 8A.** Schibsted Grotesk, Chakra Petch and Outfit have been self-hosted since Phase 1 (`@fontsource/*` 5.3.1, SIL OFL 1.1, imported in `apps/web/src/main.tsx`; CSP `font-src 'self'`). The Phase 7 entry "not bundled" was an audit error. Browser test `zzzzz-a11y.spec.ts` proves the families load from Pulse (P-55). |
| F-50 | Readable colour contrast | ✅ | A | **Fixed in Phase 8A (P-54):** ink tokens for text, readable ink on status and client colours; axe sweep enforces contrast with 0 findings (desktop light/dark, tablet). `docs/phase-8/CONTRAST.md`. Not a certification. |

## Not applicable

| # | Prototype feature | Why |
|---|---|---|
| F-51 | Browser storage, local reset, review-copy note, prototype storage back-ends | Forbidden in production; server is the source of truth (doc 08 "Prototype-only code") |
| F-52 | Built-in seed data | Real names; production uses MIS import or the synthetic seed for development |
| F-53 | Update-data tool and old Apps Script experiment | Prototype tooling only |

(F-51–F-53 are listed for completeness and are not counted in the summary as features.)

## Manual acceptance checks from doc 10

Each manual check of doc 10 is mapped to an automated test and a UAT scenario: date selection and holidays
(R, E; UAT-M-01), profile timeline vs planner (R; UAT-MIS-06), client view (E; UAT-M-03), upcoming availability (R,
E; UAT-M-02), idle analysis (E; UAT-M-04), producer/lead mappings (R; UAT-MIS-05), new joiner (DB, E; UAT-A-04),
new client colour (DB, E; UAT-P-01), new project and conflict dialog (DB, E; UAT-P-02/03), leave over bookings
(DB, E; UAT-L-02), national holiday (DB, E; UAT-A-07), import (DB, R, E; UAT-MIS-01..04), executive report access
(DB, E; UAT-M-05, UAT-P-07), export for MIS (DB, R, E; UAT-MIS-07 — needs MIS), two users at once (DB, E;
UAT-P-05), activity log (DB, E; UAT-A-08).
