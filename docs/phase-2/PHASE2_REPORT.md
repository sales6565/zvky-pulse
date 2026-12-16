# ZVKY PULSE — Phase 2 report: authentication, users and permissions

Date: 2026-12-16 · Branch: `claude/kind-darwin-c8121i` · Status: **complete, awaiting owner approval**.
Nothing from Phase 2 has been pushed, merged or deployed. No production database was touched.

## 1. Implementation summary

| Requirement (owner brief) | Delivered |
|---|---|
| Google Workspace OIDC, no public registration, admin-approved users only | Yes. Authorization code + PKCE + state + nonce. Only invited or active accounts can sign in |
| Allowed domains configurable, nothing hard-coded | `GOOGLE_ALLOWED_DOMAINS` (comma-separated). Production refuses to start without it |
| Verify token, issuer, audience, expiry, email verification, Workspace domain | Yes. The signature is checked against Google's keys, and both the `hd` claim and the e-mail domain must be approved |
| Stable identifier, no stored Google tokens, no unrelated scopes | Google `sub` is bound at first sign-in. Access and refresh tokens are discarded. Scopes are `openid email profile` only |
| Clear access-denied screen | Yes. There is one message per refusal reason, and none of them reveals internals |
| Mock IdP for dev/tests, impossible in production | Yes. It runs at `/__mock-idp` on the same origin. Config refuses it in production and the factory also throws |
| First-admin bootstrap (B-22) | Configured by e-mail, verified by Google sign-in and works once. It is transactional, row-locked, audited, and never re-opened. A console recovery command exists |
| Last-admin protection | The last active admin can be neither deactivated nor demoted. Two admins deactivating each other at the same moment is safe. Self-deactivation is refused |
| User management screen | Invite, role, linked resource, resource scope, per-permission grant/withhold, projects, teams, executive access, activate/deactivate, revoke sessions, last sign-in, creation and change history |
| Users separate from resources | Separate `users` table. `users.resource_id` is an optional link |
| Six roles + individual permissions + project/team scopes, backend-enforced | Yes. See §4. The server checks every request; the UI only hides what the server would refuse |
| Conflict override permission (B-21) | `bookings.override` exists, is granted per user and is off for producers and leads by default. It takes effect or is revoked immediately. The override workflow itself is Phase 3 |
| Sessions | MariaDB-backed. HttpOnly cookies, Secure and SameSite=Lax in production. A new id is issued at every sign-in. Idle and absolute timeouts are configurable. Expiry clean-up, logout, "sign out everywhere", admin revocation and instant effect of deactivation or role changes. CSRF token + Origin check. Rate limits |
| Shell integration | Branded login, Google button, permission-aware 8-item nav, profile menu (name, role, executive badge, admin links, sign out, sign out everywhere), access-denied, session-ended, signed-out and 403 screens, loading and error states, theme saved per user |
| Audit | All 12 requested event types are audited. Each row records actor, action, affected user, time, outcome (success/failure/denied) and sanitised before/after values. There is no edit or delete API, and a read-only Audit log page with filters |
| X1–X12 | Nothing new implemented. Matrix in §13 |

## 2. Authentication architecture

```
Browser ──GET /api/auth/login?returnTo=/x──► Pulse
   Pulse: rate-limit (auth:<ip>) → random state, nonce, PKCE verifier
          → auth_flows row (SHA-256(state), nonce, verifier, returnTo, 10 min) + pulse_auth cookie (state)
   ◄── 302 accounts.google.com/o/oauth2/v2/auth (S256 challenge, scope openid email profile, hd hint)
Browser ──(user picks Workspace account)──► Google ──302 /api/auth/callback?code&state──► Pulse
   Pulse: delete the flow row (single use) → state = cookie? → code exchange with PKCE (client secret)
          → ID token: JWKS signature (jose), iss, aud, exp, nonce (openid-client)
          → claims: email_verified, hd ∈ allowed, email domain ∈ allowed
          → users: by sub, else by e-mail (invited → active, bind sub; disabled → refuse;
                   unknown → bootstrap if pending and configured, else refuse)
          → destroy any session presented, create new session, audit auth.login
   ◄── 302 returnTo with __Host-pulse_sid (HttpOnly, Secure, SameSite=Lax), or 302 /access-denied?reason=
Every API request: cookie → HMAC lookup → idle/absolute expiry → user still active? → reload role,
   grants/withholds, project and team scopes, executive access → requirePermission → service checks
Every non-GET: Origin == APP_BASE_URL origin AND X-CSRF-Token == session token
```

- **Code:**
  - `apps/server/src/auth/`: `oidc.ts`, `session.ts`, `middleware.ts`, `subject.ts`, `rate-limit.ts`, `crypto.ts`, `mock-idp.ts`
  - `apps/server/src/services/`: `auth-service.ts`, `users.ts`, `audit.ts`
  - `apps/server/src/routes/`: `auth.ts`, `me.ts`, `admin.ts`
  - Permission engine: `packages/shared/src/permissions.ts`, shared by server and UI
- **Libraries (exact versions):**
  - `openid-client` 6.9.1 for OIDC.
  - `jose` 6.3.1 for the JWKS signature check. openid-client does not re-check signatures on tokens it gets directly from the token endpoint, so Pulse adds this check.
  - `cookie` 2.0.2.
- **Decisions:** T-21 … T-30 in `DECISIONS.md`.

## 3. User management functionality

Two screens are reachable from the profile menu, and only for users who have the permission:
- **Users & access** (`users.manage`)
- **Audit log** (`audit.view`)

**Users & access list.** Shows name and e-mail, role, status (Approved — not signed in yet / Active /
Deactivated), executive-report access, last sign-in and date added. It has a filter and an **Invite user**
dialog (work e-mail, name, role). Pulse sends no e-mail (P-10).

**User page tabs:**
- **Role & profile:**
  - Name and role. Making someone a Super Administrator asks for confirmation.
  - Optional linked studio resource.
  - Resource scope: role default, all resources, or only their teams.
- **Permissions:**
  - Executive-report access on/off (B-05; the report owner cannot lose it).
  - Every permission, grouped, showing the role default. Each can be set to *Role default*, *Grant* or *Withhold*. Admin-only permissions are locked.
- **Projects:** authorised projects as chips. Projects the user produces or leads are shown as already included.
- **Teams:** authorised departments.
- **Sessions & history:** last sign-in, active sessions, created and changed dates, and the account's audit history (read-only).
- **Header actions:** Deactivate (with confirmation; signs the user out everywhere), Activate, and Revoke sessions.

Every change is versioned (optimistic locking). A stale edit gets "changed by someone else, reload", and
every change is audited in the same transaction. Screenshots: §7.

## 4. Final role and permission matrix (defaults)

✓ = granted by the role. Any cell can be changed per user (Grant / Withhold), except † (Super
Administrator only) and the Super Administrator row, which always holds everything.

| Permission | Super Administrator | Management | Producer | Lead | MIS | Viewer |
|---|---|---|---|---|---|---|
| View studio data (`studio.view`) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Idle analysis (`idle.view`) — X5 open | ✓ | ✓ | — | — | — | — |
| Management reports (`reports.view`) | ✓ | ✓ | ✓ | ✓ | ✓ | — |
| Edit bookings on assigned projects (`bookings.edit`) | ✓ | — | ✓ | ✓ | ✓ | — |
| Edit any booking (`bookings.edit_any`) | ✓ | — | — | — | ✓ | — |
| Override booking conflicts (`bookings.override`) — B-21 | ✓ | — | — | — | — | — |
| Edit leave (`leave.edit`) | ✓ | — | ✓ | ✓ | ✓ | — |
| Edit clients and projects (`clients_projects.edit`) | ✓ | — | ✓ | — | — | — |
| Edit resource master (`resources.edit`) | ✓ | — | — | — | ✓ | — |
| Edit holidays (`holidays.edit`) | ✓ | — | — | — | — | — |
| Edit skills and level lists (`lists.edit`) | ✓ | — | — | — | — | — |
| MIS import / export / reconciliation | ✓ | — | — | — | ✓ | — |
| Audit log (`audit.view`) | ✓ | — | — | — | — | — |
| Manage users (`users.manage`) | ✓ | — | — | — | — | — |
| Application settings (`settings.manage`) † | ✓ | — | — | — | — | — |
| Default resource scope | all | all | all | **own teams** | all | all |
| Executive report | separate access list (B-05), granted per user by an administrator | | | | | |

### Scope rules
These are enforced by `canEditBooking`, `canOverrideConflict` and `canEditLeave`, which Phase 3 services will call.

- **Booking edits:**
  - **Producer** (B-04): may book any resource on a project they are assigned to, or produce or lead. They can never edit bookings on another producer's project.
  - **Lead** (B-03): needs both an assigned project *and* a resource in one of their teams.
  - **`bookings.edit_any`** lifts both limits.
  - **Bookings without a project** (historical client-level bookings) need `edit_any` (P-05).
- **Conflict override:** needs `bookings.override` on top of the edit right. The workflow (confirmation, mandatory reason, audit of the original conflict and resulting allocation) is Phase 3.
- **Leave:** follows the resource scope.
- **Navigation:** Reports needs `reports.view`; the other 7 items need `studio.view`.

### Interpretations for confirmation
Each of these was needed to implement the approved rules, is recorded as P-01 … P-10 in `DECISIONS.md`, and is easy to change:
- Management has no edit rights by default.
- A team is a resource department.
- Delegated user managers cannot escalate their own or others' rights.
- An administrator cannot deactivate their own account.

## 5. Database migration summary

There is one new forward-only migration, **`20261216071504_auth_and_permissions`**. It applies cleanly on MariaDB 10.11 locally; CI also applies it to 10.6.

- **`users`:** adds `resource_scope`, `deactivated_at` and `deactivated_by`.
- **`sessions`:**
  - `sid` becomes `CHAR(64)` and holds the HMAC of the cookie value.
  - Adds `csrf_token`, drops `data`, and indexes `last_seen_at`.
  - The table has never held rows anywhere, so this loses nothing.
- **New tables:**
  - `auth_flows`
  - `user_permissions` (grant/deny, CHECK on known permission ids)
  - `user_project_scopes` (FK to projects, RESTRICT)
  - `user_team_scopes`
- **`activity_log`:** adds `outcome` (success/failure/denied) and an index on `action`.
- **Data:** inserts `meta.admin_bootstrap = 'pending'`.

Details are in `DATABASE.md`. The Phase 1 migration is unchanged. The seed is unchanged: it still creates no users.

## 6. API endpoint summary

New endpoints, all documented with bodies and error codes in `API.md` → *Implemented in Phase 2*:

| Area | Endpoints |
|---|---|
| Sign-in | `GET /api/auth/login`, `GET /api/auth/callback`, `POST /api/auth/logout` |
| Current user | `GET /api/me`, `PUT /api/me/preferences`, `POST /api/me/sessions/revoke` |
| User admin (`users.manage`) | `GET/POST /api/admin/users`; `GET/PATCH /api/admin/users/:id`; `POST …/deactivate`, `…/activate`, `…/revoke-sessions`; `PUT …/permissions`, `…/project-scopes`, `…/team-scopes`, `…/executive-access`; `GET …/history`; `GET /api/admin/scope-options`, `/api/admin/permissions-catalog` |
| Audit (`audit.view`) | `GET /api/admin/audit` (filter by action prefix and outcome, cursor paging) |

There is no endpoint to edit or delete audit rows, and no state-changing GET.

## 7. Login and administration screenshots

All screenshots use synthetic data and test identities on `example.test`. They are in `docs/phase-2/`:

| File | Shows |
|---|---|
| `login.png` | Branded sign-in with the Google button |
| `access-denied.png` | Refusal for an approved-domain account that was never invited |
| `profile-menu.png` | Signed-in shell: profile menu with role, executive badge, admin links, sign out |
| `users.png`, `users-dark.png`, `users-tablet.png` | Users & access (light, dark, tablet 820 px) |
| `invite.png` | Invite dialog |
| `user-permissions.png` | A lead with the conflict-override permission granted |
| `user-history.png` | Sessions & history tab |
| `audit.png` | Audit log with sanitised before/after values |

## 8. Security test results

All tests pass. They run against MariaDB 10.11 with the mock identity provider, and in Chromium for the end-to-end tests.

| Suite | Tests | Result |
|---|---|---|
| Server auth integration (`apps/server/test/auth.integration.test.ts`, real HTTP flow through the mock IdP) | 43 | ✅ |
| Server auth unit (mock refused in production, issuer rules, claim rules, return-path and sanitiser) | 9 | ✅ |
| Permission engine (`packages/shared/test/permissions.test.ts`) | 18 | ✅ |
| End-to-end sign-in, refusals, admin, deactivation, theme (Playwright) | 14 | ✅ |
| Existing shell e2e, now signed in | 5 | ✅ |

### Coverage against the brief
| Requirement | Covered by |
|---|---|
| Approved/unapproved domains | Wrong domain and consumer account (no `hd`) refused |
| Verified/unverified identities | `email_verified` false refused |
| Invalid OAuth responses | Wrong audience, wrong issuer, expired, wrong nonce, bad signature, missing ID token, wrong state, missing flow cookie, replayed callback, provider error |
| Unapproved accounts | Never-invited approved-domain account refused; no public registration |
| Inactive accounts | Deactivated account refused at sign-in; open session ended at once |
| Session creation/expiry | Hashed storage, cookie flags, idle and absolute expiry |
| Session fixation | New id at sign-in; the presented session is destroyed |
| Logout/revocation | Logout, sign-out everywhere and admin revocation, all effective immediately |
| CSRF | Missing or wrong token refused; foreign Origin refused |
| RBAC | Defaults per role; viewer, producer, lead, MIS and management refused on admin APIs |
| Individual overrides | Grants and withholds, including `bookings.override`; admin-only permissions cannot be granted |
| Cross-project / cross-team | Producer on another producer's project; lead outside their teams; bookings without a project |
| Direct API access | Every admin endpoint is refused without the permission (403) and without a session (401) |
| Privilege escalation | Self role/permission change; delegated manager creating admins, granting what they lack, delegating, changing executive access |
| Bootstrap | Works once; refused after the admin is deactivated; **6 concurrent attempts create exactly 1 admin** |
| Last admin | Cannot deactivate or demote; two admins deactivating each other at once leaves exactly one; self-deactivation refused |
| Audit | Rows for every event with actor and outcome; secrets, tokens and cookies never stored; no edit API |
| Theme | Saved per user and restored at the next sign-in, in another browser context |
| Other | Open-redirect attempts; sign-in rate limit; optimistic-locking conflicts |

## 9. Existing calculation regression results

The full suite was re-run after all Phase 2 changes. `packages/core` and `packages/xlsx` are unchanged.

| Check | Result |
|---|---|
| Reference baseline, 8 Dec 2026 files (private, `npm run test:reference`) | ✅ Exact match: **105 resources, 0 individual failures, 92 booked / 8 idle / 5 leave / 0 training, artist average 61 %, animator average 74 %**, producer and lead project counts identical |
| Legacy oracle: TypeScript engine ≡ original `app.js` engine on both real MIS pairs and synthetic seeds 1–5 | ✅ 19 + 5 tests, zero differences |
| Synthetic pipeline (CI-safe) | ✅ 5 |
| Core rules | ✅ 28 |
| Totals | **148 Vitest tests** (123 unit/integration + 25 private reference) and **19 Playwright tests**, all passing. Lint, format, typecheck and build are clean |

## 10. Dependency security report

Running `npm audit --audit-level=high` finds **0 critical and 0 high** advisories. 5 **moderate** remain, unchanged from Phase 1, all from a single root cause: `glob` ≤ 14.0.5, used by ExcelJS → archiver → zip-stream, a path used only when *writing* xlsx files. Pulse never passes user input to it.
- I will reassess this before MIS export (Phase 5) and before production, as you instructed.
- A clean audit is not treated as proof of security. Phase 7 adds a manual security review and gitleaks.

New direct dependencies, all with exact pins:

| Package | Version | Purpose | Notes |
|---|---|---|---|
| `openid-client` | 6.9.1 | OIDC | Pure JS (uses `jose` and `oauth4webapi`); no native code |
| `jose` | 6.3.1 | JWKS signature verification | Deduplicated with openid-client's copy |
| `cookie` | 2.0.2 | Cookie parsing/serialising | — |
| `mariadb` (dev) | 3.5.4 | E2E database reset | Same version already used through the Prisma adapter |

There are no new overrides, and the lockfile was regenerated with integrity hashes.

## 11. Google Workspace configuration instructions

See `DEPLOYMENT.md` → *Google Workspace sign-in*. In brief:
1. Create an Internal OAuth consent screen in a ZVKY-owned Google Cloud project, with scopes `openid`, `email` and `profile` only.
2. Create a *Web application* client per environment, with redirect URI `https://pulse.zvky.com/api/auth/callback`.
3. Set the following in the host's environment settings, never in Git:
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `GOOGLE_ALLOWED_DOMAINS` (your domain list, B-15a)
   - `APP_BASE_URL`
   - `SESSION_SECRET`

The server will not start in production if any of these is missing or if the mock is enabled. The host
must allow outbound HTTPS to `accounts.google.com`, `oauth2.googleapis.com` and `www.googleapis.com`.

## 12. First-administrator setup instructions

See `DEPLOYMENT.md` → *First administrator*:
1. Set `BOOTSTRAP_ADMIN_EMAILS` to the first administrator's work address.
2. Deploy, then sign in with Google as that person. The account becomes an active Super Administrator and owner of the executive report list; the event is audited and the bootstrap closes for good.
3. Remove the variable.
4. Invite the second administrator (B-06) and the other users from **Users & access**.

If every administrator is locked out, run `npm run admin:recover -- --email … --name … --confirm` from a server shell. It runs as a dry run without `--confirm`, is audited, and has no web route.

## 13. Outstanding X1–X12 decision matrix

None of these were implemented in Phase 2, except the permission part of X7, which you approved as B-21.

| ID | Prototype behaviour | Written spec | Recommended production behaviour | Reason | Phase affected | Approval required? |
|---|---|---|---|---|---|---|
| X1 | Internal bookings go through the conflict dialog; only training always replaces | Training **or internal** always replaces | Keep the prototype behaviour; correct the spec | The validated figures depend on it; principle 4 | 3 | **Yes** |
| X2 | Projects can be hard-deleted | Never hard-delete | "Close" instead of delete; bookings keep the project | Your principle 1; FK RESTRICT already in the DB | 3 | Confirm (follows your principle) |
| X3 | An inactive person with an exit date counts until that date | Inactive ⇒ not active | Keep the prototype (exit date wins) | Matches notice-period planning | 3 | **Yes** |
| X4 | "Upcoming" status has no effect | Status listed, effect unstated | Keep: the joining date decides; "Upcoming" is a label | No behaviour change | 3 | **Yes** |
| X5 | Idle analysis visible to all | Listed as a Manager ability | Visible to all signed-in roles, read-only. Phase 2 ships Admin/Management only, grantable per user (P-08) | Producers need to find idle people to book (B-04) | 4 | **Yes** |
| X6 | "Set day status" quick edit exists | Not described | Keep, with the same permissions and audit as bookings | Approved prototype functionality | 3 | **Yes** |
| X7 | Anyone can "Keep both" | Override only if authorised | Permission done (B-21). Workflow: confirmation + mandatory reason + audit of conflict and result | Your B-21 | 3 | Approved (workflow details as stated) |
| X8 | "Pulse", 8 nav items | Older feedback: other name, shorter nav | Keep "Pulse" and 8 items | Prototype is the approved reference | — | Confirm |
| X9 | Raw MIS files not applicable | Keep every workbook | Metadata only | Your B-09 | 5 | Resolved |
| X10 | Executive report locked to named roles | Report restricted | Lock the report artefact via the separate access list; figures visible per role | Your B-05 | 6 | Confirm |
| X11 | Engine weights shown like status codes in the spec | Ambiguous table | Documentation fix only | No behaviour change | — | No |
| X12 | Single-user browser | Concurrency protection on all edits | `version` on every editable entity; 409 on stale writes (done for users in Phase 2) | Stops silent overwrites | 3 | Confirm |

## 14. Known issues and blockers

| # | Item | Impact | Plan |
|---|---|---|---|
| 1 | **B-15a:** Google Workspace domain list not yet supplied | Production/staging sign-in cannot be configured | You supply it before Phase 8 |
| 2 | **Hosting specs** not yet received | Deployment configuration not final; `admin:recover` currently runs with `tsx` (a dev tool) | Phase 8: compile the recovery script into the build artefact, or document the host's run-script path |
| 3 | Audit rows are append-only by application design; DB-level immutability needs per-table grants | An operator with SQL access could still alter rows | Phase 8: app DB user without UPDATE/DELETE on `activity_log` if GoDaddy allows |
| 4 | Pulse sends no invitation e-mails | Admins tell invitees themselves | Confirm P-10, or approve a mail service later |
| 5 | Domain/role changes take effect on the next request; an open page keeps showing old menus until it makes a request (any click or the next poll) | Cosmetic only; the server refuses anything not allowed | Phase 4 live refresh will also refresh `/api/me` |
| 6 | 5 moderate npm advisories (glob via ExcelJS writer path) | Low; no user input reaches it | Reassess in Phase 5 and before production |
| 7 | Working-date preference not saved yet (theme is) | None | Phase 4, with the date-driven screens |
| 8 | E2E tests reset the auth tables of the configured `*_test` database | Running them alongside the integration tests on the same DB would interfere | Both run sequentially in CI; the setup refuses non-`_test` databases |

Nothing blocks Phase 3.

## 15. Git commit summary (local, not pushed)

Six local commits on `claude/kind-darwin-c8121i`, on top of the pushed Phase 1 head `eeef816`:

| Commit | Message |
|---|---|
| `dff2302` | feat(shared): roles, permission engine and auth API contracts |
| `ef9baa2` | db: auth and permissions migration |
| `ae4caed` | feat(server): Google OIDC sign-in, sessions, CSRF and user administration |
| `6f5171a` | feat(web): sign-in screens, profile menu and user administration |
| `41b6466` | test(e2e): sign-in, refusal and administration suites via the mock IdP |
| this commit | docs: Phase 2 report, screenshots and updated project documentation |

Before each commit, I scanned the staged diff for real names from the handoff and found none. The hygiene check passes,
and no `.env`, spreadsheet, dump or handoff file is tracked.

## 16. Phase 3 proposal — resource master, clients, projects and allocations

Following your phase list, and only after approval:
1. **State API:**
   - `GET /api/state` (resources, clients, projects, owners, allocations, holidays, settings, `dataVersion`) via a repository layer.
   - The client runs `@pulse/core` for instant figures; the server stays authoritative.
2. **Resource master:**
   - Resources list and profile; add a resource / new joinee; edit with the `edited`-field map (imports never overwrite edits).
   - Deactivate only, never delete.
   - Skills & levels lists. Contact fields are never stored.
3. **Clients and projects:**
   - Client and project pages, with client colour rules (no red/orange).
   - New/edit project with producer and leads; close/reopen instead of delete (X2); search.
4. **Allocations:**
   - Allocate drawer with server-side conflict check (`POST /api/allocations/check`); modes plain / replace / keep-both.
   - **Keep-both only with `bookings.override`:** explicit confirmation, mandatory reason, and an audit row holding the original conflict and resulting allocation (B-21/X7).
   - Edit and delete bookings.
   - Map client-level bookings to a project (no invented mappings, principle 5).
   - Set day status (X6, if approved).
5. **Every write** goes through a service: zod validation → permission and scope check (`canEditBooking` etc.) → transaction → `version`/`alloc_version` check (409 with who changed it) → audit row → `data_version` bump.
6. **Tests:**
   - Permission matrix per endpoint.
   - Producer and lead scope cases.
   - Override workflow.
   - Optimistic-locking conflicts.
   - Engine equivalence of server-computed figures against the reference.
   - Playwright acceptance checks for these screens.

Decisions needed before or early in Phase 3: **B-01** (project required for new bookings?), **B-02**, **X1–X4, X6**, and confirmation of **P-01 … P-10**.
