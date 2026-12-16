# Test Plan

Status: **Strategy v1 (Phase 0, from the handoff audit).**

## Baseline (Phase 0)
Handoff reference test run 2026-12-16: **105 people, 0 failures** (see
`docs/phase-0/PHASE0_REPORT.md` §5). These figures are the golden baseline.

## Levels
| Level | Tool | Scope | Runs |
|---|---|---|---|
| Unit | Vitest | `packages/core` functions on synthetic inputs; zod schemas; permission map | Every push |
| Legacy oracle | Vitest | Ported engine vs original `app.js` engine on identical inputs (loads from `handoff/`; skipped if absent) | Local, pre-release |
| Reference (golden) | Vitest | Reproduce `expected-2026-12-08.json` incl. the independent raw-planner count, from the real 8 Dec pair (local-only) | Local, pre-release; owner's machine |
| Reference (CI) | Vitest | Same on a pseudonymised fixture (if B-12 approved) | Every push |
| Integration | Vitest + Supertest + MariaDB 10.6 service | Routes, RBAC matrix, transactions, 409 conflicts, activity log rows, import preview/apply, export | Every push |
| Round-trip | Vitest | Export MIS files → re-import → identical figures (handoff doc 06) | Every push (Phase 5+) |
| End-to-end | Playwright | Manual acceptance checks 1–16 of handoff doc 10, against the built app with synthetic seed; test-only login stub compiled out of production builds | Push to develop/main |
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
