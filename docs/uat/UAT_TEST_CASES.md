# User acceptance test cases (Phase 9)

Run on **staging** (Phase 8) by the people who will use Pulse, each signed in with their own Google Workspace
account and role. Committed examples use **synthetic data only**: "Client A/B", "Project A1", "Artist 01" etc.
stand for whatever the staging data holds; testers write the real record they used in the *Actual outcome*
column of their own copy, which is **not** committed.

**Severity** (for a failed step): **S1** blocks go-live (wrong figures, data lost, access wrongly granted) ·
**S2** major, workaround exists · **S3** minor · **S4** cosmetic.
**Approval status:** Not run · Passed · Failed · Retest · Approved (by the reviewer named).

Fill in for each scenario: *Actual outcome*, *Pass/Fail*, *Severity* (if failed), *Reviewer*, *Approval status*.

## Common preconditions

- Staging holds the agreed go-live data (B-16: latest MIS pair imported) or the synthetic seed.
- Users exist for each role: Super Administrator (×2), Management, Producer (×2), Lead, MIS, Viewer.
- The working date is set to the agreed test date (header date box) unless a step says otherwise.
- The tester knows the expected figures for that date from the MIS planner (MIS provides them).

---

## Super Administrator (A)

| ID | Preconditions | Test data | Steps | Expected outcome | Actual outcome | Pass/Fail | Severity | Reviewer | Approval |
|---|---|---|---|---|---|---|---|---|---|
| UAT-A-01 | First deployment, no administrator yet; `BOOTSTRAP_ADMIN_EMAILS` set to the owner | Owner's work account | Open Pulse, sign in with Google | Signed in as Super Administrator; activity log shows `admin.bootstrap`; signing in later with another bootstrap address does **not** create a second admin | | | | | |
| UAT-A-02 | A-01 done | A new colleague's work e-mail | Admin → Users → Invite, role Producer; tell them; they sign in | They get in with the Producer role; before the invite they saw "You don't have access yet" | | | | | |
| UAT-A-03 | A-02 done | — | Give the Producer `bookings.override`; remove it again; while removed, they try an override | Grant and revocation in the activity log; after revocation the override is refused immediately | | | | | |
| UAT-A-04 | — | Synthetic new joiner "Artist 99", joining next Monday | Resources → Add person; then allocate them for next week | Appears in Resources with "New joiner — not allocated" until booked; cannot be booked before the joining date | | | | | |
| UAT-A-05 | Two admins exist | — | Admin 1 tries to deactivate themselves; Admin 2 deactivates Admin 1; Admin 2 tries to deactivate themselves as the last admin | Self-deactivation refused; last-admin removal refused; each attempt audited | | | | | |
| UAT-A-06 | — | Viewer account | Revoke all sessions of the Viewer while they are signed in | Their next click shows "Session ended"; audit row `session.revoked` | | | | | |
| UAT-A-07 | — | A synthetic future holiday | Leave → Holidays → add a holiday next month | That day shows as Off for everyone and is not counted in load % | | | | | |
| UAT-A-08 | Changes made in earlier scenarios | — | Activity log: filter by person, action, date | Who, when, before → after and reasons are shown; no way to edit or delete entries | | | | | |
| UAT-A-09 | — | — | Settings → change studio time zone to an invalid name, then a valid one; second admin edits the same setting with the old page | Invalid value refused; valid one saved and audited; the second admin is told to reload | | | | | |
| UAT-A-10 | — | Owner + another admin | Executive report → Manage access: give Management access; try to give yourself access as a non-owner admin | Management gains access; changing your own access is refused (P-48) | | | | | |

## Management (M)

| ID | Preconditions | Test data | Steps | Expected outcome | Actual outcome | Pass/Fail | Severity | Reviewer | Approval |
|---|---|---|---|---|---|---|---|---|---|
| UAT-M-01 | MIS has supplied the expected counts for the test date | Test date, a Saturday and a holiday | Dashboard on the test date; then the Saturday; then the holiday | Booked / idle / leave / training match MIS; weekend and holiday show "non-working day", nobody idle | | | | | |
| UAT-M-02 | — | — | Dashboard → upcoming availability (next 6 weeks) | The people and dates match the planner | | | | | |
| UAT-M-03 | — | Client A | Open Client A | Its projects and the people booked today; numbers match the planner | | | | | |
| UAT-M-04 | — | Next 30 days | Reports → Idle analysis | Same idle people as the planner; read-only (no edit buttons) | | | | | |
| UAT-M-05 | Management is on the executive access list | — | Reports → Executive; 6-week period; Excel; Export PDF (print) | Figures match the dashboard; Excel and PDF contain the same figures, branding, period and page numbers | | | | | |
| UAT-M-06 | — | — | Load → artists and animators | Average load % matches the MIS calculation for the test date | | | | | |
| UAT-M-07 | — | — | Try to change a booking or a project | Not possible (read-only by default, P-02) | | | | | |

## Producer (P)

| ID | Preconditions | Test data | Steps | Expected outcome | Actual outcome | Pass/Fail | Severity | Reviewer | Approval |
|---|---|---|---|---|---|---|---|---|---|
| UAT-P-01 | — | New synthetic "Client Z" | Projects → New client; try red, then orange, then a blue colour | Red and orange refused (reserved for Idle/Training); blue accepted | | | | | |
| UAT-P-02 | P-01 | "Project Z1" under Client Z | New project, you as producer; allocate two free artists for next week | Both booked in the client colour; audit rows created | | | | | |
| UAT-P-03 | P-02 | An artist already booked next week | Allocate them to Project Z1 for the same days | Conflict panel lists the existing booking; nothing changes until you choose; without override permission "keep both" is not offered | | | | | |
| UAT-P-04 | Another producer's project exists | Their project | Try to edit their project or their bookings | Refused ("not your project"); audit `access.denied` or service refusal | | | | | |
| UAT-P-05 | Two producers signed in | Same artist | Both open the artist's bookings, both change next Tuesday, both save | First save wins; second is told the bookings changed and must reload — nothing silently lost | | | | | |
| UAT-P-06 | Producer has a team assigned (P-21) | Artist in that team | Set the artist to Training for two days | Saved; client work in those days needs confirmation and stays visible as replaced/kept per choice | | | | | |
| UAT-P-07 | Producer is **not** on the executive list | — | Reports → Executive; also open `/api/reports/executive` in the address bar | Locked in the screen; the address returns a refusal; nothing of the report shown | | | | | |
| UAT-P-08 | — | A date last week | Try to change a booking last week | Refused (past dates need `bookings.edit_past` + reason, B-27) | | | | | |

## Lead (L)

| ID | Preconditions | Test data | Steps | Expected outcome | Actual outcome | Pass/Fail | Severity | Reviewer | Approval |
|---|---|---|---|---|---|---|---|---|---|
| UAT-L-01 | Lead assigned to Project A1 and team "3D" | Artist in 3D | Allocate the artist to Project A1 for next week | Saved | | | | | |
| UAT-L-02 | — | Artist with bookings next week | Add leave over two booked days; then cancel the leave | Days show as leave, not idle; bookings still listed; after cancel the bookings show again | | | | | |
| UAT-L-03 | — | Artist in another team | Try to allocate or add leave for them | Refused (outside team scope) | | | | | |
| UAT-L-04 | — | — | Load → leads | Your project count matches the Running Project List | | | | | |

## MIS (MIS)

| ID | Preconditions | Test data | Steps | Expected outcome | Actual outcome | Pass/Fail | Severity | Reviewer | Approval |
|---|---|---|---|---|---|---|---|---|---|
| UAT-MIS-01 | This week's MIS pair | Studio Planner + Running Project List | MIS import → upload both → preview | Counts of new/changed people, bookings, projects; protected manual edits listed; nothing saved yet | | | | | |
| UAT-MIS-02 | MIS-01 | — | Review conflicts and ambiguous holidays; apply | Applied once; history entry with file names, sizes, checksums, counts; planning screens refresh | | | | | |
| UAT-MIS-03 | MIS-01 preview open | — | Another user edits a booking; then apply the old preview | "Preview is out of date" — refresh and apply again | | | | | |
| UAT-MIS-04 | — | A workbook with macros (`.xlsm` renamed) and an oversized file | Upload them | Refused with a clear reason; nothing stored | | | | | |
| UAT-MIS-05 | MIS-02 | — | Load → producers and leads | Project counts match the Running Project List | | | | | |
| UAT-MIS-06 | MIS-02 | Three people chosen by MIS | Compare each profile timeline with their planner row, day by day for 4 weeks | Identical | | | | | |
| UAT-MIS-07 | MIS-02 | — | Bookings → Export for MIS; open both files in Excel | Layout, sheet names, columns, colours and dates as MIS expects — **MIS team sign-off (B-08)** | | | | | |
| UAT-MIS-08 | Two imports done | — | What changed | New people, leavers, changed bookings and capacity changes between the two weeks | | | | | |
| UAT-MIS-09 | — | Old leave tracker (if B-10 = yes) | MIS import → Leave tracker → preview → apply | Matched names, skipped duplicates listed; bookings not removed | | | | | |
| UAT-MIS-10 | — | Client-level booking "Assign to project" | Map it to the confirmed project | Mapping saved and audited; next import keeps it (P-45) | | | | | |

## Viewer (V)

| ID | Preconditions | Test data | Steps | Expected outcome | Actual outcome | Pass/Fail | Severity | Reviewer | Approval |
|---|---|---|---|---|---|---|---|---|---|
| UAT-V-01 | — | — | Open every navigation item | Everything visible is read-only; no edit, import or admin controls | | | | | |
| UAT-V-02 | — | — | Try `/admin/users`, `/import` and the executive report by address | "You don't have access to this page"; API refusals audited | | | | | |
| UAT-V-03 | — | — | Change theme to dark, sign out, sign in on another browser | Dark theme and working date come back (saved on the server) | | | | | |

## Cross-cutting (X)

| ID | Preconditions | Test data | Steps | Expected outcome | Actual outcome | Pass/Fail | Severity | Reviewer | Approval |
|---|---|---|---|---|---|---|---|---|---|
| UAT-X-01 | — | — | Use Pulse in Chrome, Edge, Firefox and (if available) Safari on desktop; Chrome or Safari on a tablet | All screens usable; grids scroll with sticky names and dates (Firefox and Safari were **not** testable in development) | | | | | |
| UAT-X-02 | — | — | Keyboard only: `[` `]` `t` `/`, Tab through the booking grid and the activity log, Enter to open a row | All reachable and usable without a mouse | | | | | |
| UAT-X-03 | — | — | Leave Pulse idle longer than the idle timeout, then click | "Session ended" screen; sign in again returns to the page | | | | | |
| UAT-X-04 | — | — | Print the executive report to PDF in Chrome and Edge | A4 landscape, branding, page numbers | | | | | |
