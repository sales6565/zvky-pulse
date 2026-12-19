# P-54 — colour contrast corrections (WCAG 2.2 AA)

Approved by the owner on 2026-12-19 ("correct insufficient colour contrast while preserving the existing Pulse
visual identity"). Implemented in commit `fix(web): WCAG 2.2 AA colour contrast (P-54) …`.

**Principle:** the fixed status **fills** do not change (booked green `#2E9E5B`, idle red `#CC3B33`, training orange
`#E58A1F`, leave grey, internal slate; CLAUDE.md "colours are fixed"). What changes is only:

1. text **drawn in** a status colour (numbers, labels, pills, warnings) → a darker or brighter *ink* of the same hue;
2. text **drawn on** a status or client fill → the more readable ink;
3. form-control borders, the dark-theme focus ring and a few grey texts.

Targets: 4.5:1 for normal text, 3:1 for large text (≥ 24 px, or ≥ 18.7 px bold), 3:1 for control boundaries and
focus indicators (WCAG 1.4.3, 1.4.11, 2.4.7/2.4.13 where applicable). Ratios below are WCAG relative-luminance
contrast ratios, measured by axe-core in the browser and recomputed from the token values.

## New and changed tokens

| Token (theme) | Before | After | Used for | Contrast before → after |
|---|---|---|---|---|
| `--booked-ink` (light) | text used `--booked` `#2E9E5B` | `#237A48` | booked figures, "Active" pill, load bands | 3.41 → **5.32** on white; 5.00 on `#F7F8FA` |
| `--booked-ink` (dark) | `#2E9E5B` | `#3DB36D` | same | 5.12 → **6.06** on `#1C2129` |
| `--idle-ink` (light) | text used `--idle` `#CC3B33` | `#B8332C` | idle figures, warnings, conflict titles, "Denied" pill | 4.49 → **5.38** on `#F3F4F6`; 5.08 on idle tint |
| `--idle-ink` (dark) | `#E0564D` | `#EC6B62` | same | 4.32 → **5.27** on `#1C2129` |
| `--training-ink` (light) | text used `--training` `#E58A1F` | `#9A5200` | training figures and tags | 2.63 → **5.86** on white |
| `--training-ink` (dark) | `#F09A35` | `#F09A35` (unchanged) | same | 7.22 on `#1C2129` |
| `--on-training` (both) | white on orange | `#1C2230` | text on training cells and bars | 2.63 / 2.24 → **6.05 / 7.10** |
| `--on-internal` (dark) | white on `#8C96A5` | `#1C2230` | text on internal cells (dark theme) | 2.99 → **5.32** (light theme stays white, 6.38) |
| `--on-idle` (dark) | white on `#E0564D` | `#0E1116` | text on idle cells (dark theme) | 3.74 → **5.05** (light theme stays white, 4.95) |
| `--ctl-line` (light) | `--line-2` `#CED3DB` | `#838B9A` | borders of text inputs, selects, text areas | 1.50 → **3.43** on white; 3.23 on `#F7F8FA` |
| `--ctl-line` (dark) | `#363E4A` | `#646D7D` | same | 1.62 → **3.34** on `#161A21` |
| `--focus` (dark) | `#3E5BD8` | `#6F86F0` | focus ring | 3.07 → **5.27** on `#161A21`; 4.88 on `#1C2129` |
| Report grey (`ExecutiveReport`, footer, print footer) | `#7C8596` | `#5F6879` | report notes, sub-labels | 3.71 → **5.61** on white |
| Holiday cells `.w6.off` text | `--ink-3` | `--ink-2` | "Holiday" in six-week views | 4.48 → **8.06** (light); dark report fixed by resetting `--off` inside the printed report |

Unchanged (already pass): primary text and secondary text in both themes (≥ 6:1), accent maroon (9.3:1), dark-theme
accent ink (9.6:1), light focus ring (5.7:1), holiday pink text (4.9:1 / 7.3:1), white on internal (6.4:1), white on
light idle (4.95:1), white on leave bars (4.97:1 / 5.78:1).

## Text on client colours

Client colours are data, chosen by users. The engine's `textOn` (unchanged, `packages/core`) picks dark or white
text by a brightness threshold, which left mid-tones such as the default booked green at 3.41:1. The browser now
uses `readableInk` (`apps/web/src/lib/ink.ts`, display only): the design's dark ink or white, whichever reads
better; if neither reaches 4.5:1, pure black or white — for any colour one of those two reaches at least 4.58:1.
A unit test sweeps every grey and 216 colours and proves ≥ 4.5:1 and never worse than the engine's choice.

## Defects found on the way

- **Selected weekend header invisible:** when the working date was a Saturday or Sunday, the booking grid's
  header for that day was white on light grey (1.11:1) because the weekend rule overrode the "selected" rule.
- **Chart-style select** in Settings had no Pulse styling and showed the browser's dark default (4.46:1).
- **Executive report in dark mode:** holiday cells took the dark theme's grey (2.63:1) inside the white report page.

## Measurements

| Run | Data | Findings (contrast nodes) |
|---|---|---|
| Phase 7 sweep (before) | clean synthetic seed, today's date | 84 nodes on 4 screens (light, dark, tablet) |
| Full browser suite with contrast enforced (before the client-ink fix) | data created by the other tests (imports, client colours) | 125 more nodes on the booking grid and executive report (desktop light) |
| **After** (`docs/phase-8/a11y-results.json`) | full suite, working date with bookings, light + dark + tablet | **0** findings of any rule on 15 screens |

The sweep (`tests/e2e/zzzzz-a11y.spec.ts`) now **fails** on colour contrast (P-62 closed) and scans a working date
with bookings so status and client colours are present.

## Not covered by automated checks

axe-core checks text contrast only. Control borders, focus rings and chart elements were checked by the token
calculations above, not by a tool on every screen. Chart lines and bars are paired with labels or legends; their
fills are the fixed status colours. No screen-reader testing was done. **This is not an accessibility
certification.** Firefox, Safari and real Edge rendering are checked during staging/UAT.
