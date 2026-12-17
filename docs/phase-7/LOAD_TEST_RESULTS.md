# Phase 7 — load and performance test results

**Measured on the development container, not on GoDaddy.** Server and MariaDB 10.11 ran on the same 4-CPU
machine (Intel Xeon 2.3 GHz, 16 GB RAM), Node 22, the built production server (`npm run build`) as its own
process, MariaDB pool of 5 connections (the default; `?connection_limit=` on `DATABASE_URL`). Raw figures: `load-results.json`
(same folder). Script: `scripts/load-test.ts` (synthetic data only, disposable `_test` database).

## Method

For each studio size (105, 150, 250, 500 people) the script empties a disposable database, imports a synthetic
MIS pair covering a year of planner columns through the real **preview → apply** path, then runs 1, 5, 10, 20
and 40 virtual users for 20 seconds each, signed in through the development identity provider over real HTTP.

Each virtual user loops **without pauses** through a weighted mix: the studio data behind the dashboard, booking
grid, studio load and idle analysis (`GET /api/state`), person profile, holidays, `/api/me`, booking create +
cancel, leave create + cancel, executive report, executive Excel, MIS export, activity-log search and (MIS users)
an import preview. Because there is no thinking time, one virtual user produces far more traffic than one person
clicking through Pulse: **40 virtual users is a heavy stress test, not 40 people.**

Recorded: latency (median, p95, max), errors (5xx or network) separately from expected refusals/conflicts (409),
server CPU and peak memory (from `/proc`), peak MariaDB connections (process list), and event-loop responsiveness
(a `/api/health` probe every 100 ms while loaded, "Loop p95").

## Results — all requests

| People | Users | Requests | Req/s | Median ms | p95 ms | Max ms | Errors | CPU % | Peak RSS MB | DB conns | Loop p95 ms |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 105 | 1 | 783 | 39.2 | 10 | 80 | 177 | 0% | 99 | 431 | 5 | 35 |
| 105 | 5 | 1153 | 57.7 | 38 | 284 | 1459 | 0% | 125 | 488 | 5 | 302 |
| 105 | 10 | 1872 | 93.6 | 66 | 291 | 1277 | 0% | 119 | 547 | 5 | 100 |
| 105 | 20 | 2316 | 115.8 | 117 | 434 | 1578 | 0% | 112 | 549 | 5 | 352 |
| 105 | 40 | 3293 | 164.7 | 185 | 642 | 1731 | 0% | 113 | 554 | 5 | 412 |
| 150 | 1 | 655 | 32.8 | 10 | 111 | 202 | 0% | 101 | 444 | 5 | 56 |
| 150 | 5 | 845 | 42.3 | 80 | 351 | 1778 | 0% | 124 | 484 | 5 | 404 |
| 150 | 10 | 1086 | 54.3 | 123 | 579 | 1472 | 0% | 123 | 558 | 5 | 288 |
| 150 | 20 | 1454 | 72.7 | 190 | 862 | 1963 | 0% | 125 | 559 | 5 | 417 |
| 150 | 40 | 3689 | 184.5 | 178 | 429 | 883 | 0% | 110 | 562 | 5 | 48 |
| 250 | 1 | 439 | 22 | 14 | 167 | 259 | 0% | 106 | 484 | 5 | 75 |
| 250 | 5 | 465 | 23.3 | 116 | 709 | 2670 | 0% | 125 | 612 | 5 | 788 |
| 250 | 10 | 402 | 20.1 | 364 | 2030 | 3372 | 0% | 137 | 613 | 5 | 1080 |
| 250 | 20 | 524 | 26.2 | 635 | 1719 | 2974 | 0% | 127 | 678 | 5 | 179 |
| 250 | 40 | 727 | 36.4 | 1136 | 2470 | 4315 | 0% | 131 | 690 | 5 | 178 |
| 500 | 1 | 284 | 14.2 | 16 | 311 | 526 | 0% | 111 | 611 | 5 | 184 |
| 500 | 5 | 172 | 8.6 | 348 | 1468 | 7566 | 0% | 125 | 780 | 5 | 2119 |
| 500 | 10 | 260 | 13 | 664 | 2175 | 3595 | 0% | 131 | 847 | 5 | 315 |
| 500 | 20 | 197 | 9.9 | 2179 | 4142 | 6288 | 0% | 138 | 1031 | 5 | 493 |
| 500 | 40 | 195 | 9.8 | 4597 | 9035 | 11110 | 0% | 160 | 1056 | 5 | 417 |

**No errors at any size or concurrency** (0 server errors, 0 network errors). The CPU column is the server
process (100 % = one core); Node runs the application on one core, so ~100–130 % means it is CPU-bound.

## Per operation, 10 virtual users (median / p95 ms)

| Operation | 105 people | 150 | 250 | 500 |
|---|---|---|---|---|
| Studio data (dashboard, grid, load, idle) | 50 / 237 | 112 / 486 | 355 / 2030 | 826 / 1791 |
| Person profile | 54 / 215 | 103 / 315 | 259 / 777 | 299 / 1362 |
| Booking create + cancel | 154 / 393 | 276 / 753 | 734 / 2629 | 1449 / 2803 |
| Leave create + cancel | 150 / 385 | 191 / 354 | 694 / 2798 | 919 / 2706 |
| Executive report | 122 / 502 | 189 / 336 | 347 / 1161 | 1011 / 1606 |
| Executive Excel | 239 / 381 | 285 / 410 | 691 / 816 | 2175 / 3399 |
| MIS export | 414 / 641 | 709 / 1447 | 1548 / 1920 | 2464 / 2464 |
| MIS import preview | 1277 | 1472 | 3266 / 3372 | — |
| Activity-log search | 43 / 223 | 91 / 303 | 222 | 47 / 769 |

## MIS workbook processing (single user, before the concurrency runs)

| People | Workbooks (both files) | Preview | Apply (one transaction) |
|---:|---:|---:|---:|
| 105 | 121 KB | 401 ms | 1 939 ms |
| 150 | 170 KB | 484 ms | 2 629 ms |
| 250 | 280 KB | 678 ms | 4 326 ms |
| 500 | 552 KB | 1 206 ms | 7 867 ms |

The apply transaction holds row locks on every person for its duration; other edits wait (they are not lost) and
continue afterwards.

## What changed in Phase 7

Before the fix, `GET /api/state` (the studio data every planning screen loads) used about 120 ms of CPU per
request and blocked the server: at 105 people and only 5 users the health probe p95 was 244–569 ms and request p95
1.4–2 s. Two changes (no new infrastructure): the bookings query now selects only the columns the screens use
(95 → 43 ms), and the serialised answer is cached per **data fingerprint** (one SQL statement over the data
version and the row counts and last-change times of every table the answer depends on). Any change to those
tables produces a new fingerprint, so a cached answer is never stale; a test proves freshness after bookings,
holidays, settings, resources and user changes.

## Reading the results

- **At the studio's size (105 people)** the server stays responsive far beyond the expected load (fewer than
  40 users, about 10 at once): 10 continuously clicking virtual users → median 66 ms, p95 0.3 s; 40 → p95 0.64 s.
- **150 people** (growth): p95 under 0.9 s at every level.
- **250 people**: p95 1.7–2.5 s from 10 virtual users; usable but noticeably slower on writes and exports.
- **500 people** (stress): p95 2–9 s at 10–40 virtual users and the process reaches about 1 GB of memory. Not
  acceptable without work. The cost is in recomputing the studio data after every change (each write gives a new
  fingerprint) and in Excel generation, both CPU-bound in one Node process.
- Event-loop p95 above 300 ms appears when an import preview or Excel export runs at the same time as other
  requests; it is transient (the probe max stays below the request maxima above).

## Hosting sizing (estimate, to be confirmed on the actual GoDaddy plan)

| | Minimum | Recommended |
|---|---|---|
| Node application | 1 vCPU, 1 GB RAM for the Node process (peak 0.43–0.56 GB measured at 105 people) | 2 vCPU, 2 GB RAM for Node (headroom to 250 people and imports during the day) |
| MariaDB | 10.6+, 1 GB RAM, 5 connections for Pulse | 10.11, 2 GB RAM, `max_connections` ≥ 20 |
| Disk | 2 GB for the app, `node_modules` and logs | 10 GB including 54 rotated encrypted backups and logs |
| Request timeout at the host / proxy | ≥ 60 s (import apply at 250 people takes ~4 s; MIS upload 15 MB) | 120 s (matches `REQUEST_TIMEOUT_SECONDS`) |
| Upload size at the host / proxy | ≥ 25 MB request body (two 15 MB workbooks are sent base64 in one JSON request per file) | 40 MB |

Shared-hosting limits on CPU seconds, entry processes or memory (for example cPanel "LVE" limits) can be lower
than these figures; Phase 8 measures the real staging host with the same script against a staging copy.

## Not measured here

- GoDaddy hardware, network latency, TLS, and any proxy in front of Node (Phase 8 staging).
- Real browsers rendering the screens under load (browser-side rendering times were measured in Phases 4–6).
- More than 20 seconds per level; no soak test (memory over days). The runtime monitor logs memory and event-loop
  delay every 15 minutes in production for this purpose.
