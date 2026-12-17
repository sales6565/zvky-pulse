# Test Plan

Status: **Strategy v1; Phase 1 and Phase 2 suites implemented.**

## Baseline (Phase 0)
Handoff reference test run 2026-12-16: **105 people, 0 failures** (see
`docs/phase-0/PHASE0_REPORT.md` §5). These figures are the golden baseline.

## Levels
| Level | Tool | Scope | Runs |
|---|---|---|---|
| Unit | Vitest | `packages/core` functions on synthetic inputs; zod schemas; permission map | Every push |
| Legacy oracle | Vitest | Ported engine vs original `app.js` engine on identical inputs (loads from `handoff/`; skipped if absent) | Local, pre-release |
| Reference (golden) | Vitest | Reproduce `expected-2026-12-08.json` incl. the independent raw-planner count, from the real 8 Dec pair (local-only) | Local, pre-release; owner's machine |
| Synthetic (CI) | Vitest | Synthetic MIS pair (generator in `tests/support/synthetic-mis.ts`, B-12) through the full pipeline vs an independent expectation; legacy equivalence on synthetic seeds 1–5 (local) | Every push |
| Integration | Vitest + Supertest + MariaDB 10.6 service | Routes, RBAC matrix, transactions, 409 conflicts, activity log rows, import preview/apply, export | Every push |
| Round-trip | Vitest | Export MIS files → re-import → identical figures (handoff doc 06) | Every push (Phase 5+) |
| End-to-end | Playwright | Manual acceptance checks 1–16 of handoff doc 10, against the built app with synthetic seed; sign-in through the built-in mock identity provider (`AUTH_MOCK_ENABLED`, refused in production) | Push to develop/main |
| Security | gitleaks, `npm audit`, manual review | Secrets, dependencies, OWASP | CI + Phase 7 |
| UAT | Owner + 2 producers on staging, one week in parallel with MIS sheet | Phase 9 |

## Acceptance figures (from handoff doc 10, as of 14 Dec 2026, 8 Dec files)
Resources 105 · active projects 31 · clients 19 · planner window 7 Dec 2026–24 Jan 2027 · holidays
detected 25 Dec, 1 Jan · 18 working days 14 Dec–10 Jan · today booked/idle/leave/training 92/8/5/0 ·
artists 63 people, avg 61%, 29 full, 27 <50%, 7 idle · animators 42, 74%, 27, 14, 1 · projects without
producer 0, without lead 6 · per-producer and per-lead project counts and per-person figures in the
(local-only) JSON.

## Rules
Synthetic or pseudonymised data only in the repository and CI. Any calculation change requires an
owner-approved entry in `DECISIONS.md` and updated golden figures. No deployment unless CI is green.

## Phase 1 results (2026-12-16)
| Suite | Command | Result |
|---|---|---|
| Unit (core rules 28, xlsx reader 4, synthetic pipeline 5, seed guard 2, server 14) | `npm test` (`unit` project) | **53 passed** |
| Reference / legacy equivalence (private) | `npm run test:reference` | **25 passed** (3 files) — baseline reproduced exactly; TS ≡ original engine on the 3 Nov and 8 Dec pairs and synthetic seeds 1–5 |
| End-to-end shell | `npm run build && npm run test:e2e` | **5 passed** |
| Lint / format / typecheck | `npm run lint`, `format:check`, `typecheck` | clean |
| Dependency audit | `npm audit --audit-level=high` | 0 high/critical; 5 moderate (see SECURITY.md) |

Server DB tests need `TEST_DATABASE_URL` (a migrated `_test` database); without it they skip.
Reference tests skip when `handoff/` is absent (CI), so CI never sees real data.

## Phase 2 results (2026-12-16)
| Suite | Result |
|---|---|
| Unit + integration (`unit` project; auth/permission tests need `TEST_DATABASE_URL`) | **123 passed** — app 14, auth integration 43, auth unit 9, permissions 18, core rules 28, xlsx 4, synthetic 5, seed guard 2 |
| Reference / legacy equivalence (private) | **25 passed** — baseline unchanged (105 people, 0 failures) |
| End-to-end (`npm run build && npm run test:e2e`) | **19 passed** — sign-in/refusals 8, administration 6, shell 5 (now signed in); 1 screenshot job skipped unless `SCREENSHOT_DIR` is set |
| Lint / format / typecheck / build | clean |
| `npm audit --audit-level=high` | 0 high/critical; 5 moderate (unchanged, see SECURITY.md) |

Security cases covered (Vitest against MariaDB with the mock IdP, plus Playwright in a real browser):
approved/unapproved domains and consumer accounts; verified/unverified e-mail; invalid OAuth responses
(audience, issuer, expiry, nonce, signature, missing ID token, wrong state, missing flow cookie, replay,
provider error); uninvited and deactivated accounts; Google `sub` binding; open-redirect attempts;
sign-in rate limit; hashed session storage and cookie flags; idle and absolute expiry; session fixation;
logout and revocation; immediate effect of deactivation and role/permission changes; CSRF token and Origin;
default permissions per role; individual grants/withholds incl. conflict override; admin-only permissions;
cross-project and cross-team rules; direct API access without permission; privilege escalation by self and
by delegated user managers; optimistic locking; one-time and concurrent (6 parallel) bootstrap;
last-administrator and self-deactivation protection incl. two admins deactivating each other at once;
audit rows with sanitised values and no secrets; no audit edit API; theme persistence.

E2E tests share one database and run serially (`workers: 1`); `tests/e2e/global-setup.ts` resets the auth
tables of the `*_test` database first (refuses any other name).

## Phase 3 results (2026-12-16)
| Suite | Result |
|---|---|
| Unit (`unit` project) | **95 passed** — incl. booking-plan rules 10 (studio time zone vs UTC, change detection, joining/exit bounds, split ids, permission per changed booking, past-date policy, idle always yields, allowed conflict choices, meaningful reasons) and shared permissions 23 |
| Database integration (`db` project, needs `TEST_DATABASE_URL`) | **72 passed** — Phase 3 planning 27, auth 43, admin recovery 2 |
| Reference / legacy equivalence (private) | **25 passed** — baseline unchanged (105 people, 0 failures, 92/8/5/0, artists 61 %, animators 74 %) |
| End-to-end | **22 passed** — Phase 2 suites 19 + planning 3 (resources/booking/conflict/cancel/history; clients/projects lifecycle and reserved colours; Skills & levels); screenshot jobs skipped unless their variables are set |
| Lint / format / typecheck / build | clean |
| `npm audit --audit-level=high` | 0 high/critical; 5 moderate (unchanged) |

Phase 3 cases (all against MariaDB): resource lifecycle (create, edit with `edited` marks, mark as left, reactivate,
no delete); employee ID uniqueness, no reuse across people, temporary IDs and their replacement; joining/exit
boundaries (X3/X4); client lifecycle with reserved colours and duplicates, archive only without open projects;
project lifecycle close → archive → reopen, producers edit only their own projects; lists add/rename-everywhere/
remove-in-use; producer and lead scopes (cross-project, cross-team); B-01 refusal of new client-level work;
closed/archived project refusals (X2); conflict detection, unauthorised keep-both, authorised override with
confirmation and ≥ 10-character reason, partial allocations within 100 % not treated as conflicts; replace needs
rights on every clashing booking (X1); training over client work (X1); historical policy for producers and MIS
with reasons (B-27) and studio-time-zone boundaries; cancel, reassign, assign to project, set day status (X6);
stale versions refused (X12); two simultaneous bookings — exactly one wins; opposite-order multi-person bookings
complete without deadlock; a failure for one person rolls back the whole operation; audit rows for every change
and for refused attempts; admin recovery from the production build.

## Phase 4 results (2026-12-16)
| Suite | Result |
|---|---|
| Unit (`unit` project) | **107 passed** — Phase 4 adds the synthetic screen-calculation test (7: status counts reconcile with booking filters, holidays never idle, explicit idle, joining/exit bounds, working days and load %, producer/lead counts, joiners/leavers, date helpers) and permission cases for `bookings.edit_team` |
| Database integration (`db` project) | **86 passed** — Phase 4 planning 14 (team-scoped training/internal/idle and day status, other producers' client work protected, leave create/edit/cancel over bookings, permission withdrawn per user, P-11 mapping limited to edit-any, leave permission/team scope/types/employment dates/versions, past leave and holidays with reasons, studio-time-zone date boundary, concurrent leave on one person (one saves, one reloads), holiday create/rename/move/delete with versions, duplicates and audit, preferences, state history window and refusal without studio access) |
| Reference / legacy equivalence (private) | **26 passed** — new: the web calculation module reproduces the baseline (92 booked + internal, 8 idle, 5 leave, 0 training, artists 61 %, animators 74 %, 31 active projects, 19 clients, artist/animator group sizes and bands, producer and lead project counts) |
| End-to-end | **29 passed** — Phase 4 suite 7 (dashboard ↔ bookings reconciliation, every booking view, timeline pop-over, set day status with confirmation, leave add/cancel, holidays add/rename/delete, studio load tabs, idle analysis, global search, back button, viewer read-only + locked executive tab + server refusal, tablet layout with sticky names); screenshot and performance jobs skipped unless their variables are set |
| Lint / format / typecheck / build | clean |
| `npm audit --audit-level=high` | 0 high/critical; 5 moderate (unchanged) |

Performance (`PHASE4_PERF_OUT=… npx playwright test zz-perf`, 140 synthetic people, 746 bookings, local build):
`/api/state` median 36 ms (167 KB); page ready — dashboard 153 ms, bookings day 172 ms, timeline 379 ms,
6 weeks 236 ms, studio load 150 ms, idle analysis 146 ms; date step on the timeline 131 ms (was 393 ms before
the row memoisation and scroll change).

## Phase 5 results (2026-12-17)
| Suite | Result |
|---|---|
| Unit | **116 passed** — adds workbook safety (hand-built hostile zips: oversize, non-zip, damaged, ZIP64, too many entries, encryption, unsafe paths, macros, bombs), cell limit, formula guard, MIS writers and file names |
| Database integration | **100 passed**, 1 skipped (performance, `PHASE5_PERF_OUT`) — MIS 14: preview then apply with snapshot, idempotent re-import, stale preview after a concurrent edit, two parallel applies (one 200, one 409), snapshot already exists, refusals for viewer/producer/manager (audited), past-date reason and lock, malformed workbooks (422), keep-open / no auto-deactivation, forced rollback, export safety, synthetic round trip, learned format, What changed, leave tracker |
| Reference (private) | **30 passed** — adds the 8 Dec baseline through upload → MariaDB → `/api/state` → `calc.ts`, learned format equals the prototype rules, real-data export → re-import, Nov → Dec through MariaDB equals the engine oracle |
| End-to-end | **35 passed** — adds the MIS suite (import centre, What changed, export downloads, leave tracker, viewer refusal) and the P-27 drill-down reconciliation; screenshot/performance jobs skipped unless their variables are set |
| Lint / format / typecheck / build / hygiene | clean |
| `npm audit` | 0 vulnerabilities |

MIS tests back up the planning tables and restore them afterwards, so later suites see the seed unchanged.
Performance: see `docs/phase-5/PHASE5_REPORT.md` §19 and `docs/phase-5/perf-results.json`.

## Phase 6 results (2026-12-17)
| Suite | Result |
|---|---|
| Unit | **118 passed** — adds the executive-access self-change rule and the table-workbook writer (Unicode, no formulas, sheet names) |
| Database integration | **118 passed**, 2 skipped (performance runs, `PHASE5_PERF_OUT` / `PHASE6_PERF_OUT`) — adds mapping provenance and P-44/P-35 (7 + 2), executive report (reconciliation with `/api/state`, refusals incl. a Super Administrator, self-grant refused, immediate grant/revoke, Excel without formulas, audit of exports, bad parameters), settings (validation, version conflict, refusals audited, fixed keys), activity-log filters and paging, import detail access |
| Reference (private) | **30 passed** — executive report on the 8 Dec baseline (92/8/5/0 etc.), real-data round trip with no false holidays |
| End-to-end | **42 passed**, 5 skipped (screenshot/performance jobs) — adds the Phase 6 suite: executive report (periods, Excel, print-to-PDF, access list), viewer lock and API refusal, activity log, import detail, settings, tutorials, tablet and dark mode |
| Lint / format / typecheck / build / hygiene / `npm audit` | clean |

Performance: `docs/phase-6/PHASE6_REPORT.md` §24 and `docs/phase-6/perf-results.json`.

## Phase 7 results (2026-12-17)
| Suite | Result |
|---|---|
| Unit | **134 passed** — adds 16 calculation edge cases (joining/exit dates, leap day, month/year boundaries, weekends, holidays, partial allocations, training, internal, overlapping leave, closed projects, archived clients, upcoming people) |
| Database integration | **153 passed**, 2 skipped (performance runs) — adds the authorisation matrix (every route × 6 roles + signed out, route coverage, own-session sign-out per role, refusal audit), database integrity (CHECK constraints, unique IDs, restricted deletes), retention, and Phase 7 concurrency (bookings, replacements, reassignments, projects, leave, holidays, imports vs edits, admin operations, executive access, settings and lists) |
| Reference (private) | **30 passed** — baseline 105 / 0 failures / 92·8·5·0 / 61% / 74% / 31 projects / 19 clients unchanged; real-data round trip: 5 unplanned/idle weekdays flagged, no holiday added |
| End-to-end | **45 passed**, 5 skipped (screenshot/performance jobs) — adds the accessibility sweep (15 screens × desktop light, desktop dark, tablet) |
| Migration upgrade | populated databases from the Phase 3, 4 and 5 commits upgraded with `migrate deploy`; rows and checksums preserved, no drift |
| Load | 105–500 people × 1–40 users, 0 errors — `docs/phase-7/LOAD_TEST_RESULTS.md` |
| Backup / restore | backup, verify, restore, failed-deployment recovery and refusal cases — `docs/operations/BACKUP_AND_RESTORE.md` |
| Lint / format / typecheck / build / hygiene / `npm audit` | clean (0 vulnerabilities) |

Browsers: automated on Chromium (Chrome; Edge is Chromium-based). Firefox and Safari could not be installed in the
development environment and are checked manually in UAT.
