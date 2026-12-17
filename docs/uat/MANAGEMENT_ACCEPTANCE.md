# Management acceptance checklist

For the studio's management (owner, CEO, VP Operations) at the end of UAT (Phase 9). Each line is a yes/no
question answered on staging with the agreed go-live data. The detailed steps are in `UAT_TEST_CASES.md`.
Record answers in your own copy (not committed); this file holds no real names or figures.

| # | Question | Evidence (scenario) | Yes / No | Comment |
|---|---|---|---|---|
| M-1 | On the agreed test date, do the dashboard's booked, idle, on-leave and training counts match what MIS reports? | UAT-M-01 | | |
| M-2 | Are weekends and national holidays shown as non-working days with nobody idle? | UAT-M-01, UAT-A-07 | | |
| M-3 | Does the artist and animator average load % match the MIS calculation? | UAT-M-06 | | |
| M-4 | Do the producer and lead project counts match the Running Project List? | UAT-MIS-05, UAT-L-04 | | |
| M-5 | Does upcoming availability (next 6 weeks) list the right people and dates? | UAT-M-02 | | |
| M-6 | Does idle analysis show the same idle people as the planner, and is it read-only? | UAT-M-04 | | |
| M-7 | Does the executive report show the same figures as the dashboard, for 4, 6 and 8 weeks? | UAT-M-05 | | |
| M-8 | Do the Excel and PDF (print) versions of the executive report look right (branding, period, page numbers)? | UAT-M-05, UAT-X-04 | | |
| M-9 | Can only the people on the executive access list open the report — and nobody else, even by typing the address? | UAT-P-07, UAT-A-10 | | |
| M-10 | Is the list of who can do what (roles and extra permissions) the one you want for go-live? | Admin → Users; `docs/phase-7/AUTHZ_MATRIX.md` | | |
| M-11 | When two people change the same booking, is the second told and nothing lost? | UAT-P-05 | | |
| M-12 | Can you see who changed what, when, and why, in the activity log? | UAT-A-08 | | |
| M-13 | Are the screens usable on the browsers and tablets the studio uses? | UAT-X-01 | | |
| M-14 | Is the retention policy (how long logs and import records are kept) approved? | B-19; `docs/operations/BACKUP_AND_RESTORE.md` §7 | | |
| M-15 | Are the backup targets (lose at most 24 hours; back within 4 hours) and the off-server copy location approved? | B-18; `BACKUP_AND_RESTORE.md` §2–3 | | |
| M-16 | Is the official holiday calendar for 2027 loaded? | B-14 | | |
| M-17 | Has the MIS team signed off the export (see `MIS_ACCEPTANCE.md`)? | B-08 | | |
| M-18 | Are all S1 and S2 issues from UAT fixed or explicitly accepted? | UAT issue list | | |

**Decision:** ☐ Accept for production ☐ Accept with listed conditions ☐ Not accepted

Accepted by (role): ____________________  Date: __________

Second approver (role): ____________________  Date: __________
