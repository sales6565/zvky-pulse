# MIS acceptance checklist

For the ZVKY MIS team. **MIS export acceptance (B-08) is claimed only when this checklist is signed.** Answer on
staging using this week's real MIS files; keep your filled-in copy and the generated workbooks inside the company
(they contain real names — never commit them). The detailed steps are in `UAT_TEST_CASES.md` (MIS section).

## A. Import

| # | Question | Scenario | Yes / No | Comment |
|---|---|---|---|---|
| A-1 | Does Pulse accept this week's Studio Planner and Running Project List without changes to the files? | UAT-MIS-01 | | |
| A-2 | Does the preview show sensible numbers of new/changed people, bookings and projects before anything is saved? | UAT-MIS-01 | | |
| A-3 | Are holidays detected from the red header columns correctly, and are "everyone idle / unplanned" days only *suggested* as holidays, never added silently? | UAT-MIS-02 (P-44) | | |
| A-4 | Are manual changes made in Pulse protected from being overwritten, with the protected fields listed? | UAT-MIS-01 | | |
| A-5 | Are client-only bookings shown as "Assign to project" unless a person confirmed the project before? | UAT-MIS-10 (P-45) | | |
| A-6 | Are projects missing from the Running Project List only *listed*, and closed only when you tick them? | UAT-MIS-02 (P-35) | | |
| A-7 | After applying, do three sampled people's timelines match their planner rows day by day for 4 weeks? | UAT-MIS-06 | | |
| A-8 | Do producer and lead project counts match the Running Project List? | UAT-MIS-05 | | |
| A-9 | Does "What changed" between two weekly imports show what you expect? | UAT-MIS-08 | | |
| A-10 | Are macro files and oversized files refused with a clear message? | UAT-MIS-04 | | |
| A-11 | Leave tracker (only if historical leave is imported at go-live, B-10): matched, duplicates skipped, bookings kept? | UAT-MIS-09 | | |

## B. Export for MIS

Open both generated files in Excel next to your own files of the same week.

| # | Question | Yes / No | Comment |
|---|---|---|---|
| B-1 | Studio Planner: same sheet names and order, header rows, one row per person, one column per day, same date format? | | |
| B-2 | Same cell texts for client work, Idle, Leave, training and internal labels? | | |
| B-3 | Same colours (client fills, Idle red, Training orange, Leave grey, red holiday headers)? Pulse learns the colour rules from one of your planners (P-31). | | |
| B-4 | Info sheet: designation and the seniority column ("Lead" is written for leads — intentional difference E-1, P-43)? **No contact details are written** (Pulse never stores them, by design). | | |
| B-5 | Days nobody is planned on are exported as "Idle", exactly as your format does (doc 06). When such a file is imported again, those days are only *suggested* as holidays (P-44). Acceptable? | | |
| B-6 | Running Project List: same columns and order; producers, co-producers and leads per project? | | |
| B-7 | **Second table on the Producers sheet (B-07):** Pulse treats it as co-producers. Is that right? If not, what does it mean? | | |
| B-8 | Does re-importing the Pulse export into your own process work (or into Pulse: same day statuses)? | | |
| B-9 | Is there anything in the export that would stop you using it instead of your manual file? | | |

**Decision (B-08):** ☐ Export format accepted ☐ Accepted with the listed changes ☐ Not accepted

MIS reviewer (role): ____________________  Date: __________
