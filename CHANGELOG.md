# Changelog

All notable changes are recorded here. Format: Keep a Changelog; versions: SemVer.

## [Unreleased]
### Added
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
  - Branded login, access-denied, session-ended and signed-out screens; profile menu; permission-aware
    navigation; theme saved per user.
  - Development/test mock identity provider (refused in production) and Playwright sign-in tests.
### Security
- npm overrides pin patched `unzipper`, `uuid` and `effect`.
