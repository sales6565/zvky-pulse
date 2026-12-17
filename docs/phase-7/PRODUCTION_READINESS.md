# Production readiness register

State at the end of Phase 7 (2026-12-17). **Critical** blocks staging or production · **High** must be resolved
before production · **Medium** needs a mitigation or an approved deferral · **Low** cosmetic or post-launch.
An external item is marked done only with evidence; none is done yet.

## External dependencies and decisions

| ID | Item | Severity | Owner | Required action | Status | Evidence | Target phase |
|---|---|---|---|---|---|---|---|
| R-01 | GoDaddy hosting plan type (shared cPanel "Setup Node.js App" or VPS) | Critical | Owner | Send plan details (`DEPLOYMENT.md` "Hosting questions") | Open | — | Before Phase 8 |
| R-02 | Node.js runtime 22 or 24 LTS available | Critical | Owner / GoDaddy | Confirm version in the control panel | Open | Release package built and verified on Node 22 | Before Phase 8 |
| R-03 | MariaDB version ≥ 10.6 (10.11 recommended) | Critical | Owner / GoDaddy | Confirm version; create staging and production databases and users | Open | CI passes on 10.6 and 10.11 | Before Phase 8 |
| R-04 | Server RAM and storage | High | Owner / GoDaddy | ≥ 1 GB RAM for Node (2 GB recommended), ≥ 2 GB disk (10 GB recommended with backups) | Open | `LOAD_TEST_RESULTS.md` sizing | Phase 8 |
| R-05 | SSH access (GitHub Actions deploy) | High | Owner / GoDaddy | Confirm SSH and whether keys can be added; else manual upload of the release package | Open | — | Phase 8 |
| R-06 | Request timeout at the host/proxy | Medium | GoDaddy | ≥ 60 s (120 s recommended) | Open | Import apply ~2 s at 105 people | Phase 8 |
| R-07 | Upload / request body limit at the host/proxy | Medium | GoDaddy | ≥ 25 MB (40 MB recommended) | Open | P-40 limits | Phase 8 |
| R-08 | SSL certificate (AutoSSL or other) for staging and production | Critical | Owner / GoDaddy | Enable; production requires HTTPS (`APP_BASE_URL` must be https) | Open | Config refuses http in production | Phase 8 |
| R-09 | Staging DNS (e.g. `pulse-staging.zvky.com`) | High | Owner (DNS) | Create record (B-17) | Open | — | Phase 8 |
| R-10 | Production DNS `pulse.zvky.com` | Critical | Owner (DNS) | Confirm and create (B-17) | Open | — | Phase 10 |
| R-11 | Google Workspace domains | Critical | Owner | Provide the list (B-15a) | Open | — | Before Phase 8 |
| R-12 | Google OAuth client (staging + production redirect URIs) | Critical | Owner / Workspace admin | Create in the company's Google Cloud project; give client id/secret to the server config only | Open | Steps in `DEPLOYMENT.md` | Phase 8 |
| R-13 | Primary and backup administrators | High | Owner | Name the two people (B-06); set `BOOTSTRAP_ADMIN_EMAILS` for the first | Open | Bootstrap and recovery tested (mock) | Phase 8 |
| R-14 | Official 2027 holiday calendar (and job titles) | High | Owner / HR | Supply (B-14) | Open | — | Before UAT |
| R-15 | MIS export acceptance | High | MIS team | Sign `docs/uat/MIS_ACCEPTANCE.md` (B-08) | Open | Synthetic samples ready; real-data round trip passes privately | Phase 9 |
| R-16 | Meaning of the second Producers table | Medium | MIS team | Answer B-07 (currently co-producers) | Open | — | Phase 9 |
| R-17 | Final data-retention policy | High | Owner | Approve or change B-19 periods; then set `RETENTION_POLICY_APPROVED=true` | Open (provisional defaults built, deletion blocked) | `BACKUP_AND_RESTORE.md` §7 | Before production |
| R-18 | Backup targets and off-server copy location | High | Owner | Approve RPO 24 h / RTO 4 h and choose the off-server location (B-18) | Open | Local backup/restore test log | Phase 8 |
| R-19 | Cron (scheduled jobs) and `mariadb-dump` on the host | High | GoDaddy | Confirm both; otherwise agree an alternative backup method | Open | — | Phase 8 |
| R-20 | Go-live data (latest MIS pair vs prototype data) and historical leave | Medium | Owner | Decide B-16 and B-10 | Open | Import path reproduces the baseline | Phase 9 |
| R-21 | Client relationship (B-02) | Low | Owner | Decide; until then the two clients stay separate | Open | — | Any time |

## Application items

| ID | Item | Severity | Owner | Required action | Status | Evidence | Target phase |
|---|---|---|---|---|---|---|---|
| R-30 | Security review: no Critical/High open | — | Dev | — | Done | `SECURITY_REVIEW.md` (S7-01, S7-03 fixed) | Phase 7 |
| R-31 | Calculation baseline unchanged | — | Dev | — | Done | Reference suite 30/30; 105 / 0 failures / 92 / 8 / 5 / 0 / 61 % / 74 % / 31 / 19 | Phase 7 |
| R-32 | Production build with production dependencies only | — | Dev | — | Done | `scripts/build-release.sh` self-check | Phase 7 |
| R-33 | Backup and restore demonstrated | — | Dev | — | Done (locally) | `BACKUP_AND_RESTORE.md` §6 | Phase 7; repeat on staging |
| R-34 | Live Google sign-in test | Critical | Dev + Owner | Run the staging sign-in checklist with real accounts (S7-13) | Open | Mock tests pass | Phase 8 |
| R-35 | Firefox and Safari checks | Medium | UAT testers | UAT-X-01 (not available in the development environment) | Open | Chromium (Chrome/Edge engine) automated | Phase 9 |
| R-36 | Colour contrast of fixed design colours | Low | Owner | Decide P-54 | Open — decision | `a11y-results.json` | Phase 8 or post-launch |
| R-37 | Brand fonts not bundled | Low | Owner | Decide P-55 | Open — decision | `FEATURE_PARITY.md` F-49 | Phase 8 or post-launch |
| R-38 | Report/export endpoints validate before the access check (422 vs 403) | Low | Dev | Reorder when next changed | Accepted (no data exposed) | S7-11 | Post-launch |
| R-39 | Performance beyond ~200 people | Low | Dev | Re-measure on staging; optimise recomputation if the studio grows | Accepted for v1 | `LOAD_TEST_RESULTS.md` | Post-launch |
| R-40 | Release package for staging | High | Dev | Rebuild from the approved commit after push approval | Built locally (not deployed) | `release/*.tar.gz` + `.sha256` (git-ignored) | Phase 8 |
| R-41 | Deployment workflow (GitHub Actions) | High | Dev | Write once R-01/R-05 are known; keep production disabled until approval | Not started (by instruction) | — | Phase 8 |
| R-42 | Uptime alert on `/api/health/ready` | Medium | Owner / Dev | Use the host's monitor if available | Open | `TROUBLESHOOTING.md` §1 | Phase 8 |
| R-43 | PDF page numbers in Firefox/Safari | Low | — | Known browser limitation (P-46) | Accepted | — | — |
| R-44 | Half-day leave counted as 0.5 | Low | Owner | Post-UAT enhancement if wanted (B-11) | Deferred with approval | — | Post-launch |

## Summary

- **Critical open:** R-01, R-02, R-03, R-08, R-10, R-11, R-12, R-34 — all external or require staging.
- **High open:** R-04, R-05, R-09, R-13, R-14, R-15, R-17, R-18, R-19, R-40, R-41.
- No Critical or High **application** defect is open.
