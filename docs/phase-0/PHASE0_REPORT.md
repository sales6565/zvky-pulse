# Phase 0 — Consolidated Completion Report

**Status:** Complete, awaiting owner approval · **Date:** 2026-12-16
**Source audited:** `PULSE-developer-handoff-2026-12-15.zip` (45 files, 2.9 MB), unpacked to the
git-ignored `handoff/` folder.

> **Confidentiality note.** This report is committed to Git, so it contains **no real employee,
> stakeholder or client names**. Stakeholders are referred to by role: **Owner/Admin** (the Project
> Manager who wrote the brief), **Managers**, **CEO**, **VP Ops**, **MIS team**. Client names are
> written as *Client A*, *Client B*… The real values are in `handoff/` only.

---

## 1. Complete feature inventory

The prototype (`prototype/Pulse.html`, built from `src/template.html` + `src/seed.js` +
`src/app.js`) is the functional spec. Every item below works in the prototype unless marked.
**All are in scope for v1** (handoff doc 01) unless marked *drop*.

### 1.1 Global shell
| # | Feature | Notes |
|---|---|---|
| G1 | Left nav: Dashboard, Bookings, Resources, Load, Projects, Leave, Reports, Tutorials | Must stay this short |
| G2 | Working date (prev/next/Today, calendar) drives every page; persists per user | Move persistence from localStorage to user preferences on the server |
| G3 | Keyboard: `[` `]` step day, `t` today, `/` search | |
| G4 | Global search: people (name, skill, software, title, emp ID), clients, projects | |
| G5 | Back button on every page (session history, else Dashboard) | |
| G6 | Sound on/off (default off), light/dark theme, current user name | |
| G7 | Status legend (client colour, idle red, training orange, leave grey, hatched off-day, blank, "!") | |
| G8 | Toasts, subtle animations | |
| G9 | Identity: user **types their own name** ("who are you?") | *Replace* with Google sign-in |
| G10 | Backends: Claude artifact DB, Google Apps Script, Supabase, localStorage; "Reset to starting data" | *Drop* all |

### 1.2 Dashboard (`#/dashboard`)
Time-jogger slider · 5 summary cards (Total, Booked, Idle, Training, Leave; clickable) ·
"Studio over time" chart with **6 styles** (weekly bars, daily bars, area, idle spotlight, lanes,
idle heat-map), 3 ranges, hover/click · "Who is idle and on leave" for day / week / next 4 weeks,
with last/next booking for idle people · side lists: Becoming free (6 wks), Upcoming leave (6 wks),
Needs attention.

### 1.3 Bookings (`#/bookings`)
Views: **Day** table, **Week**, **Month**, **Date range** (≤92 days, presets, shift arrows),
**6 Weeks** (dominant booking per week, "mixed"), **Timeline** Gantt (Days/Weeks/Months zoom) ·
jogger per view · filters: search, client, project (scoped to client), status multi-select
(match if any day in period matches), role, department, sort · bars never drawn on off-days ·
run labels only on first cell · cell click → details, Edit, Delete, "Allocate from this day" ·
**Set a single day's status** (`day-set`, logged as "Set day status") — *exists in code, not in
doc 02* · buttons Export for MIS, Allocate.

### 1.4 Allocate / edit drawer
Pick project / client / Internal / Training → tick people (free/busy shown) → dates, optional % →
**Check & allocate** · conflict dialog (Adjust dates / Replace / Keep both) · edit range (project,
dates) or delete · **Map to project** for client-level MIS bookings.

### 1.5 Resources (`#/resources`, `#/resource/:id`, `#/lists`)
List (Name, Title, Role·skill, Level, Software, Today, Available from) with filters incl.
Active/Inactive/All · Add/edit resource (name, emp ID, joining, dept, primary, secondary, software
multi-select + add new, level, status Active/Upcoming/Inactive, optional first project) · Profile
(details, current booking with producer/lead, personal timeline, capacity figures, availability,
history, edit) · **Skills & levels** page: add/rename/reorder/delete levels, software, departments.

### 1.6 Load (`#/load`)
Tabs **Producers**, **Leads** (project count, client count, static/animation split, "people today"
with "shared with N", project chips, every MIS-listed owner incl. zero, summary cards) and
**Artists**, **Animators** (load % stacked bar over 2/4/6 wks or this month, bands
Full/High/Part/Low/Free, current work, idle/leave days, available from, cards, 4 sorts).

### 1.7 Projects & clients (`#/projects`, `#/project/:id`, `#/client/:id`)
Projects table + filters · project page (owners, dates, team timeline, "booked on this client but not
this project" + **Assign to this project**, Edit, Assign resources) · project fields (name, client,
producer, co-producers, leads with discipline, start, expected end, 5 statuses, 3 priorities,
headcount, notes, colour shade) · **Delete project** (*hard delete in prototype — see §2.4*) ·
Clients tab (colour cards) · client page (projects, people next 6 weeks, edit colour, rename) ·
new client with palette, in-use colours dimmed, perceptual-distance warning vs other clients and
reserved idle-red / training-orange.

### 1.8 Leave (`#/leave`)
Leave board Gantt (ranges: 10 wks / month / 3 months / custom; zoom; only-with-leave / everyone;
click empty to add, bar to edit/delete; half days lighter; holidays pink) · List tab with filters ·
National holidays tab (add/rename/move/delete per year) · leave types editable ·
**Leave-tracker import** (`parseLeaveTracker` + `importLeaveFile`) — *engine and handler exist,
no button.*

### 1.9 Reports (`#/reports`)
**Executive report** (4/6/8 weeks): 5 pages (status + idle-now + capacity by week; 6-week grid;
upcoming availability; upcoming leave & holidays; needs attention) · Export **PDF** (jsPDF,
ZVKY logo) and **Excel** · **Manage access** (owner only; lock is a name comparison — insecure) ·
**Idle analysis**: period presets, idle now, idle resource-days, most idle, by department, by date
(chart), about to become idle.

### 1.10 MIS import (`#/import`, hidden route)
Upload planner + running list → preview (new / missing / updated resources, new clients, new / closed /
re-opened projects, owner changes, changed allocations, Pulse-vs-MIS conflicts with per-conflict
decision, holidays detected, notes) → Apply → snapshot + log. *Route removed in prototype; restore
for Admin and MIS.*

### 1.11 MIS export
Studio Planner workbook (Summary, Studio Planner, List, Info sheets in MIS layout, formulas, red
holiday headers, conditional formats, data validation, contact columns left empty) and Running
Project List (Producers and Lead sheets, block layout, MIS column order). Start week + 4/6/8 weeks.
*Not yet signed off by MIS; round-trip not automated.*

### 1.12 Other
Activity log (who, when, action, target, old, new — 23 action types found in code) · Snapshots per
import · **"What changed since last import"** — *engine only (`diffGrids`, `diffMasters`), no
screen; must be built* · Tutorials page (reusable text) · Warnings engine (10 warning kinds).

---

## 2. Existing prototype assessment

### 2.1 Structure
| Part | Size | Verdict |
|---|---|---|
| `app.js` lines 1–747: **PulseCore** engine (UMD, pure, no DOM; 50 exports) | ~750 lines | **Reuse.** Port to `packages/core` in TypeScript, behaviour-identical |
| `app.js` 749–1160: state, storage (`Store`), shell, router | ~400 | Reference only; rewrite |
| `app.js` 1164–2458: views and forms as template strings | ~1,300 | Visual/behavioural reference; rebuild as React components |
| `app.js` 2459–2698: MIS export (ExcelJS), executive PDF/Excel | ~240 | **Reuse logic** (move to server) |
| `template.html`: CSS with 35 design tokens, light/dark | 955 lines | **Reuse** CSS tokens and styles |
| `seed.js`: 8 Dec 2026 real data | 118 KB | Migration source only; **confidential** |
| `tools/update-data.js`, `build.py` | | Drop (replaced by upload screen and Vite build) |

### 2.2 Quality
- The engine is compact, deterministic and already runs in Node; validated by the reference test.
- UI code is dense (single file, string templates, global state); not maintainable as-is, as the
  handoff itself says.
- External libraries loaded from jsdelivr at runtime: SheetJS 0.18.5, ExcelJS 4.4.0, jsPDF 2.5.1,
  jspdf-autotable 3.8.2, supabase-js (unused). Fonts from Google Fonts (Chakra Petch, Outfit,
  Schibsted Grotesk). All must be self-hosted.

### 2.3 Security assessment of the prototype
No authentication; self-declared identity; executive-report lock compares a typed name; all data
client-side; `innerHTML` rendering throughout (escaped via `esc()` but fragile); Supabase anon key
pattern. None of this carries over — production enforces everything server-side.

### 2.4 Discrepancies (prototype vs specification) — need owner decisions
| # | Discrepancy | Where |
|---|---|---|
| X1 | **Internal bookings:** doc 04 §7 says training *or internal* always replaces existing work. The engine treats internal as *work* (goes through the conflict dialog / double booking); only training always replaces | `applyAllocation`, `findConflicts` |
| X2 | **Project delete:** doc 07 forbids hard deletes of projects; prototype hard-deletes (bookings become client-level) | `pfDelete` |
| X3 | **Inactive with exit date:** doc 04 says Inactive ⇒ Not active; engine keeps an Inactive person active until their exit date if one is set | `buildMatrix` |
| X4 | **"Upcoming" status** has no effect in the engine; only the joining date matters | `buildMatrix` |
| X5 | **Idle analysis access:** doc 07 lists it as a Manager ability, yet Producers/Leads "view everything except the executive report" | doc 07 |
| X6 | **Set day status** feature exists in code but is not specified in doc 02 | `daySet` |
| X7 | **Conflict override:** original brief says "Override if authorised"; prototype lets anyone "Keep both" | brief vs drawer |
| X8 | **Product name / nav:** the "simplify" feedback asked to rename to "ZVKY Forge" and drop Bookings/Load from the nav; the current prototype and handoff use "Pulse" with 8 nav items | feedback vs prototype (assume prototype wins — confirm) |
| X9 | **Raw MIS files as audit trail:** doc 09 says keep every imported workbook; but the Info sheet holds **~400 phone numbers and ~350 e-mail addresses (≈425 people, incl. ex-staff)** and doc 03/05 say contact data must never be stored | doc 09 vs doc 05 |
| X10 | **Executive report lock vs data visibility:** the report is restricted, but every figure in it is derivable from data all roles can view. The lock protects the report artefact, not the underlying data | doc 07 |
| X11 | Doc 04 §1 lists priority "leave (6) > client (5)…" — those are internal weights, not the status codes in the same table (clarity only) | doc 04 |
| X12 | Suggested schema stores a version on resources only; doc 07 asks for concurrency on all edits | schema.sql |

---

## 3. Reusable components

| Asset | Reuse plan |
|---|---|
| **PulseCore engine** (dates, `classify`, `parsePlanner`, `parseRunning`, `splitProject`, `ckey`, `normLevel`, `incomingFrom`, `mergeImport`, `normalizeRanges`, `buildMatrix`, `metrics`, `statusAt`, `availability`, `segments`, `weekGrid`, `findConflicts`, `applyAllocation`, `warnings`, `projectStaff`, `makeSnapshot`, `diffGrids`, `diffMasters`, colour functions, `parseLeaveTracker`) | Port verbatim to `packages/core/src/*.ts` (split by area, add types, no logic changes). Keep a "legacy oracle" test that loads the original `app.js` engine from `handoff/` and compares outputs function-by-function on the same inputs |
| Executive-report aggregation, "needs attention", idle analysis | Extract from UI code into `packages/core/reports.ts` (currently mixed into views) |
| MIS export builders (`buildMisPlanner`, `buildMisRunning`, `MIS_FMT`) | Move to `apps/server/src/exports/` running ExcelJS in Node |
| Executive PDF (`exportPdf`) and Excel (`exportXlsx`) | Port to server (jsPDF works in Node) with an embedded Unicode font (fixes doc 08 #13) |
| CSS design tokens + component styles (`template.html`) | Import as global CSS in `apps/web`; React components use the same class names |
| Logo, Pulse icons | Company-owned; may be committed (owner to confirm) |
| Tutorials text | Copy into a React page (review it for real names first) |
| `reference/run-reference.js` + `expected-2026-12-08.json` | Becomes the core acceptance test (see §5, §10 for confidentiality handling) |
| `reference/schema.sql` | Basis for the MariaDB design (§7) |

---

## 4. Technical gaps

| Gap | Resolution |
|---|---|
| No backend, auth, roles, DB, hosting, backups | Express + MariaDB + Google OIDC + RBAC (this plan) |
| Concurrency | Per-resource allocation `version` + row versions on clients/projects/settings; 409 + "changed by X, reload" |
| Live refresh between users | Poll `GET /api/state?since=<dataVersion>` every 30–60 s (global change counter) |
| Import screen hidden, "What changed" screen missing | Build in Phase 5 |
| MIS export unverified; round-trip untested | Automated round-trip test (Phase 5) + MIS sign-off |
| Leave tracker import has no UI; leave not migrated | Decision B-10 |
| PDF Latin-1 only | Embed Unicode font server-side |
| CDN libraries and fonts | Self-host via npm packages (`@fontsource/*`) |
| **SheetJS 0.18.5 on npm has 2 high-severity advisories** (prototype pollution GHSA-4r6h-8v6p-xvw6, ReDoS GHSA-5pgg-2g8v-p4x9); fixed releases are published only on `cdn.sheetjs.com` | Use SheetJS ≥ 0.20.3 from the vendor tarball, committed to `vendor/` with its checksum; re-run the reference test on it. The session network currently blocks `cdn.sheetjs.com` — will need it allowed, or you supply the tarball |
| Booking at client level only | Make project required for new allocations in Pulse (decision B-01) |
| 2027 national holidays missing | HR to supply before go-live |
| Engine uses `Math.random` ids and `Date.now()` | Inject id/clock in the port for testability; ids still generated server-side |

---

## 5. Reference test results

Run on 2026-12-16 in this session, Node 22.23, SheetJS 0.18.5 (as shipped):

```
cd handoff/PULSE-developer-handoff/reference && npm install && node run-reference.js
105 people checked against the raw planner, 0 failure(s).
Today 2026-12-14 {"total":105,"booked":92,"internal":0,"idle":8,"leave":5,"training":0,"notBooked":0,...}
Load {"artists":{"people":63,"averageLoadPct":61,"fullyBooked":29,"under50pct":27,"idleToday":7},
      "animators":{"people":42,"averageLoadPct":74,"fullyBooked":27,"under50pct":14,"idleToday":1}}
exit 0     peak memory 169 MB     run time 0.6 s
```

**Result: PASS.** All figures in `expected-2026-12-08.json` reproduced, including 18 working days in
14 Dec–10 Jan, holidays detected (25 Dec 2026, 1 Jan 2027), 31 active projects, 19 clients, 0 projects
without producer, 6 without lead, and all producer/lead project counts. The independent raw-planner
count agrees for all 105 people on booked, idle, leave and training days.

Not run (no runnable test exists yet): MIS export round-trip, manual acceptance checks 1–16 (doc 10).
These become automated Playwright/Vitest tests in Phases 3–6.

Memory/time figures matter for shared hosting: a full import parse peaks around 170 MB.

---

## 6. Final proposed architecture

Modular monolith, one Node.js process, details in `ARCHITECTURE.md`:

```
React SPA (Vite, TS) ── same-origin HTTPS ──► Express (TS)
  uses @pulse/core for instant views            ├─ /api/* JSON (session, CSRF, RBAC, zod)
  polls /api/state?since=                       ├─ services: transaction + version check + activity log
                                                ├─ @pulse/core (authoritative calculations)
                                                ├─ SheetJS ≥0.20.3 (import), ExcelJS (MIS export, Excel report)
                                                ├─ jsPDF + Unicode font (executive PDF, server-side)
                                                └─ Prisma 7 + @prisma/adapter-mariadb ──► MariaDB
                                                   (repository layer isolates Prisma so it can be swapped
                                                    for Prisma 6 / mysql2 if hosting forces it)
Google Workspace OIDC ◄── /api/auth/*
```

Key properties: whole dataset (~110 people, a few thousand ranges) loaded in memory per request
or cached with the data version, and the day matrix computed by the engine — no per-day rows in the
DB (as the handoff recommends). No Redis, Docker or microservices. The server is the source of
truth; MariaDB is the system of record (phase 3 of the business plan: Pulse owns bookings, MIS
import remains as migration/fallback).

---

## 7. MariaDB database design

Full table definitions in `DATABASE.md`. Summary of the conversion from `reference/schema.sql`:

| PostgreSQL (reference) | MariaDB / Prisma decision |
|---|---|
| `text` slug IDs (`r-…`, `c-…`, `p-…`, `a-…`) | **Keep** as `VARCHAR(96)` — the engine, seed and snapshots reference them; no UUID re-keying |
| `serial` / `bigserial` | `INT`/`BIGINT AUTO_INCREMENT` (users, imports, activity_log) |
| `timestamptz` | `DATETIME(3)` in UTC; display in Asia/Kolkata |
| `date` | `DATE` (`@db.Date`), mapped to ISO `YYYY-MM-DD` strings at the repository boundary |
| `text[]` (aliases, secondary, software, co_producers) | `JSON` arrays for attribute lists never queried in SQL (aliases, secondary, software); **co-producers and leads move to a `project_owners` table** |
| `jsonb` (settings values, edited, proficiency, preview, decisions, snapshot data) | `JSON` (MariaDB: LONGTEXT + `json_valid` check). No JSON indexes needed |
| Partial unique index `resources_active_name` (`lower(name) where status <> 'Inactive'`) | Generated column `active_name_key = IF(status<>'Inactive', LOWER(name), NULL)` PERSISTENT + unique index (multiple NULLs allowed). Created in raw migration SQL; Prisma ignores the column |
| `check (...)` constraints | Added by hand in migration SQL (Prisma does not emit them); also enforced by zod |
| Text-with-check enums (role, status, t, discipline) | Prisma enums → MySQL `ENUM` for fixed sets; editable lists (statuses shown to users, leave types, levels) stay in `settings` |
| `users.role` single role | Kept (one role per user) + `report_access` list by user id |
| `report_access` keyed by email | Keyed by `user_id` |
| `imports.planner_file` path to stored workbook | **Pending decision B-09** (do not keep raw files with contact data) |
| Version on resources only | `alloc_version` on resources (guards the person's booking list) **plus** `version` on clients, projects, settings, holidays, users |
| — | New: `sessions`, `rate_limits`, `user_preferences` (working date, theme, sound, chart style), `meta` (global `data_version` for live refresh) |
| `ILIKE`/case | `utf8mb4_unicode_ci` (case-insensitive) — matches the engine's case-insensitive matching |

Minimum versions: **MariaDB 10.6** (JSON, CHECK, generated columns, window functions — all ≥10.2;
10.6 for LTS support). Charset `utf8mb4` is required (client names include characters such as "è").

---

## 8. API endpoint inventory

Full list with roles in `API.md`. Groups:

| Group | Endpoints |
|---|---|
| Health | `GET /api/health`, `GET /api/health/ready` |
| Auth | `GET /api/auth/login`, `GET /api/auth/callback`, `POST /api/auth/logout`, `GET /api/me`, `PUT /api/me/preferences` |
| Users (Admin) | `GET/POST /api/users`, `PATCH /api/users/:id`, `POST /api/users/:id/disable` |
| State | `GET /api/state`, `GET /api/state?since=<v>` |
| Resources | `POST /api/resources`, `PATCH /api/resources/:id` (no delete; deactivate) |
| Clients | `POST /api/clients`, `PATCH /api/clients/:id` |
| Projects | `POST /api/projects`, `PATCH /api/projects/:id`, `POST /api/projects/:id/close` (delete per X2) |
| Allocations | `POST /api/allocations/check`, `POST /api/allocations`, `PATCH /api/allocations/:id`, `DELETE /api/allocations/:id`, `POST /api/allocations/:id/map-project`, `POST /api/projects/:id/assign-client-bookings`, `PUT /api/resources/:id/days/:date` (set day status, X6) |
| Leave | `POST /api/leave`, `PATCH /api/leave/:id`, `DELETE /api/leave/:id`, `POST /api/leave/import-tracker` (pending B-10) |
| Holidays | `POST /api/holidays`, `PATCH /api/holidays/:date`, `DELETE /api/holidays/:date` |
| Settings / lists | `GET /api/settings`, `PUT /api/settings/:key` |
| Import | `POST /api/imports/preview`, `GET /api/imports/:id`, `POST /api/imports/:id/apply`, `GET /api/imports` |
| Snapshots | `GET /api/snapshots`, `GET /api/snapshots/:id/diff?against=<id>&from=<date>` |
| Exports | `GET /api/exports/mis/planner?start=&weeks=`, `GET /api/exports/mis/running` |
| Reports | `GET /api/reports/executive?weeks=&format=json\|pdf\|xlsx`, `GET/PUT /api/reports/executive/access`, `GET /api/reports/idle?from=&to=` |
| Activity log | `GET /api/log?from=&to=&actor=&action=` |

All writes: CSRF token, zod validation, role check, transaction, version check (409), activity log
row in the same transaction, response carries new versions and the new `dataVersion`.

---

## 9. Role and permission matrix

Proposed from handoff doc 07; **confirm the items marked ?** (decisions B-03…B-06).

| Capability | Admin | Manager | Producer | Lead | MIS | Viewer |
|---|---|---|---|---|---|---|
| View dashboard, bookings, resources, load, projects, leave, tutorials | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| Idle analysis | ✔ | ✔ | ? (X5) | ? | ✔ | ? |
| Executive report view/export | if on list | if on list | if on list | if on list | if on list | if on list |
| Manage executive report access | owner only | — | — | — | — | — |
| Create/edit clients and projects | ✔ | ✔ | ✔ | — | — | — |
| Close project (no hard delete) | ✔ | ✔ | ✔ ? | — | — | — |
| Allocate / edit / delete bookings, map to project | ✔ | ✔ | ✔ (anyone, or own projects ? B-04) | own projects ? (B-03) | ✔ | — |
| Override a conflict ("Keep both") | ✔ | ✔ | ? (X7) | ? | ✔ | — |
| Add/edit leave | ✔ | ✔ | ✔ | ✔ | ✔ | — |
| National holidays | ✔ | ✔ | — | — | — | — |
| Resource master (add/edit/deactivate) | ✔ | ✔ | — | — | ✔ | — |
| Settings lists (levels, software, departments, leave types) | ✔ | ✔ | — | — | — | — |
| MIS import (preview/apply) | ✔ | — | — | — | ✔ | — |
| Export for MIS | ✔ | ✔ | ? | — | ✔ | — |
| Activity log view | ✔ | ✔ | ? | ? | ✔ | — |
| Users and roles | ✔ | — | — | — | — | — |

Enforced on the server (route middleware + service checks). The UI hides what the role cannot do,
but that is cosmetic.

---

## 10. Confidential file inventory

| Path in package | Contains | Git |
|---|---|---|
| `sample-data/2026-11-03/*.xlsx`, `sample-data/2026-12-08/*.xlsx` (4 files) | Real staff names, emp IDs, titles, skills, leave, bookings, client names; **Info sheet: ≈425 people with phone numbers, personal/official e-mails, Skype IDs, desk numbers** | **Never** |
| `prototype/src/seed.js` (and therefore `prototype/Pulse.html`, which embeds it) | 105 real staff with IDs, titles, skills, bookings, leave; client names | **Never** |
| `reference/expected-2026-12-08.json` | Per-person figures keyed by real name | **Never** (synthetic equivalent instead) |
| `docs/*.md`, `docs/original/*.txt`, `README.md` | Real stakeholder, producer, lead and client names; workflow detail | **Never verbatim**; distilled, anonymised content lives in our own docs |
| `prototype/src/app.js` | Engine + UI. Engine defaults include real manager names (`defaultSettings().managers`); the export section's `MIS_FMT` holds the MIS client master list with real client names | Not committed as-is; the ported engine strips names (moved to settings/seed) |
| `prototype/src/template.html` | CSS, markup; no data | Allowed after review (CSS extracted) |
| `prototype/src/assets/*.png`, `docs/original/pulse-logo-source.png` | ZVKY logo and Pulse icons | Allowed — company branding (confirm) |
| `reference/run-reference.js`, `reference/holidays.json` | Test harness; generic public holidays | Logic re-implemented in our test suite; holidays allowed |
| `reference/schema.sql` | Suggested schema, no data | Allowed (superseded by Prisma schema) |
| `prototype/tools/*`, `build.py`, `package.json`s | Scripts | Not needed |

**How the acceptance tests run without committing real data:**
1. **Local/owner-run "golden" test** reads `handoff/` when present (skipped otherwise) and must pass
   before each release.
2. **CI test** uses a pseudonymised copy of the 8 Dec pair: a script maps every person and client to
   stable fake names, deletes the Info sheet's contact columns, and preserves every cell value
   category, date and red header style. Same figures, no real identities. *Needs your approval
   (B-12); until then CI runs synthetic-only tests.*

---

## 11. Outstanding business decisions

Full register in `DECISIONS.md`. Most important, in build order:

| ID | Decision | Owner | Blocks |
|---|---|---|---|
| B-01 | Bookings project-level going forward (project required for new Pulse allocations)? | Owner + MIS | Phase 3 |
| B-02 | Is "Client B" (booked in the planner) its own client or a sub-brand of "Client A" (filed under Client A on the running list)? Model via `parent_client_id` | Owner | Phase 3 |
| B-03 | Can Leads edit bookings, or only view? | Owner | Phase 2 |
| B-04 | Producers book anyone, or only on their own projects/clients? | Owner | Phase 2 |
| B-05 | Do CEO and VP Ops get logins (Viewer + report access)? | Owner | Phase 2 |
| B-06 | Backup Admin besides the owner? | Owner | Phase 2 |
| B-07 | Meaning of the **second table** on the MIS Producers sheet (counted as co-producers today) | MIS | Phase 5 |
| B-08 | Sign-off of the MIS export format | MIS | Phase 5 |
| B-09 | Keep uploaded MIS workbooks? Recommendation: **do not store raw files**; store file name, size, SHA-256, parsed preview and decisions only (X9) | Owner | Phase 5 |
| B-10 | Import historical leave from the old Google Sheets leave tracker at go-live? | Owner | Phase 5 |
| B-11 | Half-day leave: keep "counts as working" or count 0.5? | Owner | — (keep as-is until decided) |
| B-12 | Approve pseudonymised MIS fixture for CI (§10) | Owner | Phase 1 |
| B-13 | Discrepancies X1–X8, X10 resolved one by one | Owner | Phase 3–6 |
| B-14 | 2027 national holiday list from HR; official job titles from HR | Owner/HR | Go-live |
| B-15 | Sign-in domain(s): which Google Workspace domain(s)? | Owner | Phase 2 |
| B-16 | Go-live data: import latest MIS pair at go-live (recommended by handoff) vs migrate seed | Owner | Phase 10 |

---

## 12. Hosting compatibility requirements

| Requirement | Why |
|---|---|
| **Node.js ^20.19, ^22.12 or ≥24** | Prisma 7 engine requirement. If GoDaddy only offers Node 18, fall back to Prisma 6 (repository layer makes this a contained change) |
| **MariaDB ≥ 10.6**, `utf8mb4`, InnoDB; ability to create a DB user with DDL rights (for migrations) | JSON/CHECK/generated columns; migrations |
| ~512 MB RAM available to the Node process (peak import ≈170 MB + app) | MIS parsing with cell styles |
| Long-running Node process (Passenger "Setup Node.js App" is fine) | Express app |
| Outbound HTTPS to `accounts.google.com`, `oauth2.googleapis.com`, `www.googleapis.com` | OIDC |
| Environment variables settable in the panel (or a protected file outside web root) | Secrets |
| SSH (key-based) reachable from GitHub Actions, or an alternative upload path | Automated deploy |
| Cron + `mysqldump` | Nightly backups |
| AutoSSL / Let's Encrypt for `pulse.zvky.com`; DNS control | HTTPS |
| Writable folder outside web root for logs (and temporary upload parsing) | Logging |
| No headless Chromium needed (PDF generated with jsPDF) | Shared hosting usually can't run Chromium |

The 11 hosting questions are in `DEPLOYMENT.md`.

---

## 13. Updated development roadmap

See `DEVELOPMENT_PLAN.md`. The phase order follows your brief, with the handoff's recommended build
order folded in (engine first; read-only screens before editing; first milestone = the owner can run
the Wednesday review from Pulse).

## 14. Phase 1 implementation plan

See `DEVELOPMENT_PLAN.md` → *Phase 1 detail*. In short: monorepo scaffold and CI; Express + Vite shell
with the prototype's CSS tokens; Prisma schema v1 and first MariaDB migration; **PulseCore port to
TypeScript with the reference test and a legacy-oracle comparison**; synthetic seed; health
endpoints. No auth, no screens beyond the shell.
