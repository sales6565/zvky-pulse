# API

Status: **Conventions only (Phase 0).** Endpoints are documented here as they are built.

- Base path `/api`, JSON only, same origin as the SPA.
- Auth: session cookie; state-changing requests need header `X-CSRF-Token`.
- Updates send the record's `version`; a stale version returns `409 Conflict` with
  the current record.
- Errors: `{ "error": { "code": "VALIDATION_FAILED", "message": "...", "details": [...] } }`.
- Lists: `?page=&pageSize=&sort=&filter...`; responses `{ data, page, pageSize, total }`.
- Status codes: 200/201/204, 400 validation, 401 not signed in, 403 forbidden,
  404, 409 conflict, 413 upload too large, 429 rate limited, 500.

| Method | Path | Purpose | Phase |
|---|---|---|---|
| GET | /api/health | Liveness | 1 |
| GET | /api/health/ready | DB + migrations check | 1 |
| GET | /api/auth/login | Start Google OIDC | 2 |
| GET | /api/auth/callback | OIDC callback | 2 |
| POST | /api/auth/logout | End session | 2 |
| GET | /api/me | Current user, roles, CSRF token | 2 |

Module endpoints (resources, projects, clients, allocations, bookings, capacity, MIS,
reports, admin, audit) will be specified after the handoff audit.
