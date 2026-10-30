# Phase 5 — End-to-End Acceptance (Bar & Lounge)

**Stack:** isolated local backend (port 4020, background workers **on**, 24-connection pool) on the disposable test database; Vite dev frontend (port 8100); headless Chrome via `playwright-core`; fictional organizations: a **standalone Bar** organization (no Accommodation, no Restaurant) and a **hotel** (Main Hotel: Accommodation + Restaurant + Bar; Beach Annex: a second Bar branch). Payment-provider and e-mail credentials are placeholders; no test attempts a provider call. No production system or real data was touched.
**Artifacts (in repo):** `e2e/p5/seed-p5.ts`, `accept-p5.mjs`, `revoke-p5.ts`, `accept-p5-results*.json`, `shots-p5/`, `pool-stress.mjs`, `xact-measure.mjs`.
**Final result:** **34 of 34** recorded checks pass, run as three independent stages (A standalone Bar 14, B hotel 12, C usability 8) in separate browser processes — the test machine runs near its memory limit (as low as ~66–140 MB free), and a single long process was repeatedly killed by "Page crashed"/timeouts unrelated to the product. Stage A ran on an earlier seed than B and C; the code under test did not change between them.

Mode: **UI** = driven through screens · **API+UI** = state set with an authenticated in-page call, screen then checked · **API** = server behaviour only.

| # | Journey | Mode | Result and evidence |
|---|---|---|---|
| 1 | Standalone Bar: waiter signs in, lands on Bar Order Pad | UI | PASS |
| 2 | Drinks and categories shown; sold-out drink not addable | UI | PASS |
| 3 | Quantities and a modifier (2 × Tusker + Whisky with Soda) | UI | PASS — total 1150 |
| 4 | Send; a double click makes exactly one order | UI | PASS — one order, "Sent to the bar" |
| 5 | Bartender lands on the queue; no guest/price/room data | UI | PASS |
| 6 | New → Being made → Ready | UI | PASS |
| 7 | Waiter sees "Ready - served" and the ready badge | UI | PASS |
| 8 / 8b | "Drinks ready" notification reaches the waiter through the real event chain; the bartender gets none | UI / API | PASS |
| 9–12 | Cashier lands on Bar Bills, told there is no shift, opens one; finds the 1,150 tab; pays in cash with a double tap (one payment); receipt opens; counts and closes with no difference | UI | PASS — expected 1150.00 / counted 1150.00 |
| 13 | Manager's figures equal the collected cash | UI | PASS — "Collected KSh 1,150, payments 1" |
| 14 | A waiter cannot see or change another waiter's tab | API+UI | PASS — none visible; add-items 404 |
| 15 | Waiter and bartender cannot take payment; bartender has no Bills screen | API+UI | PASS — both 403 |
| 16 | Cross-branch and cross-organization denied | API | PASS — annex manager on main 403; other-organization cashier 404 |
| 17 | The historical Bartender template keeps its abilities and landing | API+UI | PASS — lands on `/dashboard/bar/orders`, can take and prepare |
| 18 | Five simultaneous identical add-drinks → appended once; four simultaneous Start presses → one wins | API | PASS — 3 drinks on the tab; presses 409/200/409/409 |
| 19 | Five simultaneous full payments → collected once | API | PASS — 200/409/409/409/409 |
| 20 | Bar + Accommodation: charge a served tab to the checked-in guest's room (guest name shown first) | UI | PASS |
| 21 | Folio records the Bar as the source, as a receivable | API+UI | PASS — posting POSTED / bar, `paymentCollected: false`, folio bar line present |
| 22 | Bar + Restaurant side by side at one property, no crossing | API | PASS — restaurant order 201; each side gets 403 on the other's endpoints |
| 23 | Multi-role employee reaches all Bar workspaces | UI | PASS |
| 24 | Unauthorized unit navigation denied | UI | PASS — "You don't have access" with no Front Desk content |
| 25 | Revoking the bartender key removes the queue | API | PASS — 200 → 403, 32 s after an out-of-band database change (in-process revocations are immediate; grants are cached 30 s) |
| 26 | New order on a 375 px phone | UI | PASS — no horizontal scroll |
| 27 | Keyboard and touch | UI | PASS — Enter adds; item 166×96 px, Send 48 px |
| 28 | Bartender completes preparation on tablet width (820 px) | UI | PASS |
| 29 | Empty state and out-of-date warning | UI | PASS |
| sweep | 375 px, no horizontal scroll: Order Pad, Queue, Bills, Operations | UI | PASS ×4 |

## Requirement cross-check (Phase 5 assignment §8)
1 standalone Bar ✔ (1–13) · 2 bartender receives and prepares ✔ (5–6) · 3 waiter creates and serves ✔ (3–4, 7) · 4 tab accepts additional items without duplication ✔ (18 + backend) · 5 concurrent submissions ✔ (18) · 6 cashier collects ✔ (9–11) · 7 receipt ✔ (11) · 8 session reconciles ✔ (12) · 9 manager figures ✔ (13) · 10 notifications ✔ (8/8b) · 11 bartender cannot refund/manage cashier ✔ (15 + backend) · 12 cross-property/tenant ✔ (16) · 13 restricted orders ✔ (14) · 14 charge to room ✔ (20–21) · 15 Bar + Restaurant independent ✔ (22) · 16 Restaurant intact — see regression section · 17 Front Desk intact — see regression section · 18 retries cannot duplicate ✔ (4, 11, 18, 19 + backend) · 19 database failure returns controlled errors ✔ (pool-stress below and backend test; not a browser journey) · 20 desktop/tablet/375 px ✔ (desktop throughout, 28 tablet, 26/27/sweep phone).

## Database-failure verification (item 19, disposable environment)
Backend started with a **2-connection pool and 2 s pool timeout**, 150 concurrent authenticated requests (`pool-stress.mjs`): before the fix — 15 succeeded, 31 generic 500s, **process died**; after — 29 / 69 succeeded, the rest controlled `503 DATABASE_BUSY` with `Retry-After`, correct `403`s for a lawfully unauthorised endpoint, **process alive and serving normally afterwards**, `/health` reporting the transient-error counts. Details in the POS reliability report.

## Defects found by this phase's testing (fixed, then re-run)
1. A pool timeout inside an unguarded async middleware terminated the whole API process (see POS reliability report).
2. `/health` itself threw when the database was unreachable.
3. The Phase 1(b) guard test ("narrow keys imply nothing") correctly flagged the new implied sub-keys of `bar.orders.take`; the test now states the intended relationship precisely and adds negative checks.
4. Test-harness faults (not product): a 1.2 s wait for a bill list that refreshes in ~2 s; overlapping runs after session restarts; a single long browser process killed by memory pressure (hence the three stages).
5. Recurring setup-time flakes in the backend suite traced to the tenant-bootstrap transaction hitting the 5 s limit on a starved machine; fixed for the bootstrap seeders only (30 s) — see the POS reliability report.

## Regression on the Phase 5 code
- Restaurant browser harness (Phase 4): **38/38**.
- Phase 3 browser harness (Front Desk, Cashier, Approvals, My Rooms/Jobs, management, Night Auditor): **47/48** — identical to its baseline (the 48th is the journey recorded as not a browser journey).
