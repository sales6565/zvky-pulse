# Test Plan

Status: **Strategy (Phase 0).** Acceptance cases will be mapped from the handoff
package once received.

| Level | Tool | What | When |
|---|---|---|---|
| Unit | Vitest | `packages/core` calculations — golden tests from handoff reference data | Every push |
| Integration | Vitest + Supertest + MariaDB container | API routes, RBAC matrix, transactions, 409 conflicts, audit rows, MIS import | Every push |
| End-to-end | Playwright | Handoff acceptance tests against the built app with synthetic seed; auth via test-only login stub (disabled in production builds) | Every push to develop/main |
| Security | gitleaks, npm audit, manual review | Secrets, dependencies, OWASP checks | CI + Phase 7 |
| Performance | Scripted load on staging | Dashboard/capacity endpoints with realistic synthetic volume | Phase 7 |
| UAT | ZVKY users on staging | Sign-off checklist | Phase 9 |

Rules: synthetic data only in CI; calculation changes require updated golden tests and
an entry in `DECISIONS.md`; no deploy unless CI is green.
