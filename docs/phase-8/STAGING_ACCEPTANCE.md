# Staging acceptance — `pulse-staging.zvky.com`

Filled in during Phase 8B. A line is "Pass" only with evidence (screenshot, log excerpt or command output) recorded
in the deployment log. Synthetic data only. Browsers are listed as **not tested** until someone actually tests them.

Release under test: `zvky-pulse-<ver>` · sha256 `<…>` · tester(s): `<role>` · dates: `<…>`

## A. Mandatory live checks

| # | Criterion | How | Result | Evidence |
|---|---|---|---|---|
| A-01 | Valid HTTPS | certificate valid, HTTP→HTTPS redirect, HSTS header | | |
| A-02 | Live Google Workspace sign-in | `GOOGLE_OAUTH_SETUP.md` G-1 | | |
| A-03 | Unapproved accounts rejected | G-2, G-3, G-4 | | |
| A-04 | Secure sessions | G-5, G-6, idle timeout observed or shortened temporarily | | |
| A-05 | First administrator provisioned once | runbook step 15; second bootstrap refused | | |
| A-06 | Mock sign-in impossible | runbook step 14, G-8 | | |
| A-07 | Role and permission enforcement | S-05…S-08 | | |
| A-08 | Backup and restoration | runbook step 19, timed | | |
| A-09 | Application restart | restart; sessions persist (MariaDB store); readiness returns | | |
| A-10 | No confidential data exposure | no real names/MIS data on staging; error pages show no stack traces; `/api/state` refused when signed out | | |
| A-11 | No unexpected server errors | logs over the test period: 0 unexplained 5xx / `uncaught` | | |

## B. Smoke tests (functional, synthetic data)

| # | Area | Steps | Expected | Result |
|---|---|---|---|---|
| S-01 | Health | `/api/health`, `/api/health/ready` | 200, `ready` | |
| S-02 | Sign-in / out | sign in, sign out, back button | dashboard; then login screen | |
| S-03 | Theme preference | switch to dark, sign out, sign in on another browser | dark kept (server-side) | |
| S-04 | Navigation | all 8 nav items as admin | each screen loads, no console errors | |
| S-05 | Viewer | sign in as Viewer; try an edit through the UI | read-only; no edit controls | |
| S-06 | Producer scope | Producer edits a booking on another producer's project | refused (403), audited `access.denied`/denied outcome | |
| S-07 | Lead scope | Lead sets training for someone outside their team | refused | |
| S-08 | Admin | invite, change role, revoke sessions | applied on the next request; audited | |
| S-09 | Resources | add a synthetic joiner; edit; mark as left with exit date | listed with "Leaving on"; no bookings after exit | |
| S-10 | Clients / projects | create client and project; close; archive; reopen | closed project not offered for new work | |
| S-11 | Booking | allocate a person for next week | grid, profile and dashboard agree | |
| S-12 | Conflict | book the same person over client work | `NEEDS_CONFIRMATION` dialog; override needs permission + reason | |
| S-13 | Past change | change a booking last week as Producer, then as MIS with a reason | Producer refused; MIS saved with reason in log | |
| S-14 | Leave | add leave over a booking | leave shows on top; booking kept; capacity reduced | |
| S-15 | Holiday | add a synthetic holiday | Off for everyone, not idle | |
| S-16 | Dashboard | cards vs drill-downs (Booked card = client + internal) | counts reconcile | |
| S-17 | Studio load / idle | open both | figures consistent with the grid | |
| S-18 | MIS import | synthetic planner + running list: preview, apply | preview counts; apply once; second apply of same preview refused | |
| S-19 | MIS import safety | upload a renamed text file and an oversized file | rejected with clear messages; nothing saved | |
| S-20 | Leave import | synthetic leave tracker | preview and apply | |
| S-21 | MIS export | export planner and running list | workbooks open in Excel; layout as doc 06 (not MIS acceptance — B-08) | |
| S-22 | Executive report | as user on the access list; then as admin not on it | shown / refused, also via direct URL and Excel export | |
| S-23 | Print / PDF | executive report → browser print | readable A4 pages | |
| S-24 | Activity log | filter by user and action | entries shown; no edit/delete possible | |
| S-25 | Concurrency | two browsers edit the same project | second save told to reload | |

## C. Operations

| # | Item | Result |
|---|---|---|
| C-01 | Daily backup cron runs and verifies (2 consecutive days) | |
| C-02 | Off-server copy present and checksum verified (B-18) | |
| C-03 | Restore time measured: ___ min (target RTO 4 h) | |
| C-04 | Memory after a day: ___ MB; p95 dashboard/grid ___ ms | |
| C-05 | Log location and rotation known (H-20) | |
| C-06 | Uptime check on `/api/health/ready` (R-42) | |
| C-07 | Retention dry run (`npm run retention`) prints counts; nothing deleted | |
| C-08 | `npm run admin:recover -- --email … --name …` dry run works on the host | |

## D. Browsers (record only what was actually tested)

| Browser | Version | Desktop | Tablet | Tester | Result |
|---|---|---|---|---|---|
| Google Chrome | | | | | not tested on staging yet |
| Microsoft Edge (real) | | | | | not tested |
| Firefox | | | | | not tested |
| Safari (macOS / iPadOS) | | | | | not tested |

Automated Playwright runs in development use Chromium only; that is not acceptance for Edge, Firefox or Safari.

## Sign-off

| Role | Name | Decision | Date |
|---|---|---|---|
| Owner | | staging accepted / not accepted | |
| Approval to import real MIS data into staging (runbook step 21) | | yes / no | |
