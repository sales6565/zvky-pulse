# Changelog

All notable changes are recorded here. Format: Keep a Changelog; versions: SemVer.

## [Unreleased]
### Added
- Phase 8A: `EXPECTED_DATABASE_NAME` wrong-database guard (server and CLIs); production-mode checks in the release
  script and a `VERSION.json` in the package; staging deployment plan, hosting requirements, Google OAuth guide,
  staging runbook and acceptance checklist, release manifest, inactive staging deploy-workflow template; font-loading
  browser test.
### Changed
- Phase 8A (P-54): WCAG 2.2 AA colour contrast in light and dark themes — text uses of the status colours use ink
  tokens, status and client cells use a readable text colour, form-control borders and the dark-theme focus ring are
  stronger, executive-report greys darker. Status fills and client colours are unchanged. The accessibility sweep now
  fails on contrast findings.
- `.env.example`: removed `APP_DISPLAY_TIMEZONE`, `OIDC_REDIRECT_PATH` and `LOG_FILE` (never read by the code).
### Added (earlier phases)
- Phase 7: route-level refusal audit (`access.denied`), authorisation-matrix test over every route, database CHECK
  constraints (migration `20261218090000_phase7_integrity_checks`), retention command (`npm run retention`, dry run;
  audit/import/snapshot deletion blocked until B-19), encrypted backup/verify/restore scripts, release package script,
  load-test and migration-upgrade scripts, request timeout, slow-request log and runtime monitor, accessibility sweep,
  calculation edge-case tests, security review, feature-parity register, UAT and acceptance checklists, operations
  runbooks and production readiness register.
- Phase 6: executive report (access list separate from roles, 4/6/8 weeks, five report pages plus utilisation and
  workload, Excel export, PDF through the browser's print dialog, Manage access), activity-log viewer with filters
  and detail, MIS import history detail panel, Settings page (personal preferences; audited organisation settings),
  role-based Tutorials, project-mapping provenance (migration `20261217120000_phase6_mapping_provenance`), ambiguous
  holiday confirmation and missing-project closure confirmation on import, `@pulse/calc` package, Phase 6
  performance measurement, screenshots and a synthetic executive report workbook.
- Phase 5: MIS import centre (upload both MIS workbooks, preview, conflict decisions, apply once in one
  transaction, stale-preview refresh, history), leave-tracker import, snapshots and What changed, Export for MIS
  (Studio Planner and Running Project List in the MIS layout, learned MIS colour rules), workbook upload safety
  (size, zip-bomb, macro, entry and cell limits), migration `20261217090000_phase5_mis_import`, synthetic sample
  export workbooks, Phase 5 performance measurement and report.
- Phase 0 planning documents, `CLAUDE.md`, `.gitignore`, `.env.example`.
- Consolidated Phase 0 completion report based on the handoff audit; database design, API inventory,
  role matrix, roadmap and Phase 1 plan.
- Phase 1 foundation:
  - npm workspaces monorepo with TypeScript, ESLint, Prettier, Vitest and Playwright.
  - `@pulse/core`: TypeScript port of the PulseCore engine, proven identical to the original engine and
    reproducing the 2026-12-08 reference baseline (105 people, 0 failures).
  - `@pulse/xlsx`: ExcelJS-backed MIS workbook reader (replaces vulnerable SheetJS 0.18.5).
  - `@pulse/shared`: API types, roles and zod input schemas.
  - MariaDB schema and initial migration (Prisma 7 + MariaDB adapter) with CHECK constraints;
    synthetic, guarded development seed.
  - Express server: validated config, security headers/CSP, structured logging with redaction,
    error envelope, `/api/health` and `/api/health/ready`, SPA serving.
  - React application shell with the Pulse design system, self-hosted fonts and branding.
  - CI workflow (build and test only) and repository hygiene check.
- Phase 2 authentication, users and permissions:
  - Google Workspace sign-in (OIDC with PKCE, state, nonce, signature and claim checks); invite-only.
  - MariaDB-backed sessions with rotation, idle and absolute expiry, sign-out, sign-out everywhere and
    administrator revocation; CSRF and Origin protection; rate limits.
  - Six roles (Super Administrator, Management, Producer, Lead, MIS, Viewer) with per-user permission grants
    and withholds, project and team scopes, separate executive-report access, conflict-override permission.
  - Users & access screens (invite, role, linked resource, permissions, projects, teams, activate/deactivate,
    sessions, history) and a read-only audit log page.
  - One-time first-administrator bootstrap, last-administrator protection and a console recovery command.
- Phase 3 resource master, clients, projects and allocations:
  - Resources list (search, role/department/level/status filters, sort), profile with bookings, leave, details,
    teams, proficiency and change history; add/edit with temporary employee IDs, Mark as left and Reactivate.
  - Skills & levels lists (software, levels, departments, skills, proficiency levels) with rename-everywhere.
  - Clients (colours with reserved Idle/Training guard, archive/restore) and projects (producer, co-producers,
    leads by discipline, links to Pulse users, priority, headcount, close/archive/reopen), with history.
  - Allocation: project, training and idle bookings with %, notes, edit, cancel, move to another person and
    assign historical client-level bookings to projects; server-side conflict detection with confirmation,
    authorised override with reason, historical-editing policy in the studio time zone, set day status.
  - Teams (every department is a team), employee ID register, forward-only migration.
- Phase 4 planning screens:
  - Dashboard: date scrubber, status cards, artist/animator load, capacity in working days, six studio-graph
    styles, who is idle / on leave, becoming free, upcoming leave, needs attention, joining soon, serving notice,
    department filter.
  - Bookings: day, week, month, date range, 6 weeks and timeline views with filters, status chips, legend, sticky
    names and dates, and a day pop-over (edit, assign to project, set day status, leave, allocate).
  - Timelines on resource and project pages, six-week table on client pages; leave editing on the profile.
  - Studio load (producers, leads, artists, animators), idle analysis (all roles, read-only), leave board and
    list, national holidays with year navigation; global search; Back button; sound toggle.
  - Server: team-scoped training/internal/idle (`bookings.edit_team`), leave create/edit/cancel, national
    holidays, per-user working date / chart style / sound, bounded `/api/state` history.
### Changed
- Phase 6: closing projects missing from the Running Project List is off by default (P-35); imported client
  bookings reuse only person-confirmed project mappings (P-45); planning calculations moved to `@pulse/calc`.
- Phase 5: MIS import inserts booking ranges in one statement per person (apply about 45% faster); `db:seed --reset` also clears imports and snapshots; the Booked card drill-down includes internal work (P-27).
- Admin recovery command is compiled into the server build and runs with production dependencies only
  (`npm run admin:recover`).
- Viewer and every other role can view idle analysis (X5); MIS can change past bookings with a reason (B-27).
  - Branded login, access-denied, session-ended and signed-out screens; profile menu; permission-aware
    navigation; theme saved per user.
  - Development/test mock identity provider (refused in production) and Playwright sign-in tests.
### Fixed
- Phase 7: two simultaneous first changes of an organisation setting or a master-data list could both succeed (lost
  update); the first change of a master-data list dropped the engine's default entries; duplicate unique values
  returned 500 instead of 409; admin/settings routes validated input before checking permission; accessibility
  issues (scrollable regions not focusable, missing labels, report contrast in dark mode).
- Seeding a freshly migrated database (settings upsert).
### Security
- Phase 7: refusals at the route level are audited (no bodies, cookies or tokens recorded); `prisma` is a runtime
  dependency and `prisma.config.ts` no longer loads a dev-only package.
- Phase 6: nobody, a Super Administrator included, can change their own executive report access (P-48).
- Phase 5: `glob` pinned to 15.0.5 via overrides (`npm audit`: 0 vulnerabilities); spreadsheet formula-injection guard on export; MIS endpoints audit refusals.
- npm overrides pin patched `unzipper`, `uuid` and `effect`.
