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
### Security
- npm overrides pin patched `unzipper`, `uuid` and `effect`.
