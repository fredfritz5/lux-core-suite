# Phase 4 — End-to-End Acceptance (Restaurant)

**Stack:** isolated local backend (port 4018) on the disposable test database, Vite dev frontend (port 8098), headless Chrome via `playwright-core`, fictional organizations: a **Restaurant-only** organization; a **hotel** (Main Hotel: Accommodation + Restaurant + Bar; Beach Annex: a second Restaurant branch, used for cross-branch checks). Provider and e-mail credentials are placeholders pointing at a closed port. No production system or real data was touched.
**Artifacts (in repo):** `e2e/p4/seed-p4.ts`, `accept-p4.mjs`, `revoke-p4.ts`, `accept-p4-results.json`, `shots-p4/` (screenshots), `chk28.mjs`, and the Phase 3 harness re-run on this code (`accept-p3on4.mjs`, `accept-p3on4-results.json`).
**Final result:** one complete, unpatched run on the final code — **38 of 38 recorded checks pass** (the 33 numbered journeys plus 5 phone-width screen checks). The journeys listed for the assignment's "Usability" section are 29–33.

Mode: **UI** = driven through the screens · **API+UI** = state set by an authenticated in-page call, screen then checked · **API** = server behaviour only.

| # | Journey | Mode | Result and evidence |
|---|---|---|---|
| 1 | Waiter signs in and lands on the Order Pad | UI | PASS — lands on `/dashboard/order-pad` (no Accommodation page, no generic screen) |
| 2 | Order Pad shows menu, categories, empty order | UI | PASS |
| 3 | Add an available item; a sold-out item cannot be added | UI | PASS |
| 4 | Quantities and modifier (burger + extra cheese, two pilau) | UI | PASS — cart total 2100 |
| 5 | Special instruction, Send; shows "Sent to kitchen" | UI | PASS — a **double click on Send made exactly one order** |
| 6 | Kitchen staff land on the Kitchen Display; ticket has no guest/price | UI | PASS |
| 7 | Kitchen moves New → Preparing → Ready | UI | PASS |
| 8 | Waiter sees "Ready to serve" (badge) and marks Served | UI | PASS |
| 9 | Cashier lands on Restaurant Bills, is told there is no open shift, opens one | UI | PASS |
| 10 | Cashier finds the served bill with the right total | UI | PASS — KSh 2,100 |
| 11 | Cash payment; a fast double tap collects once | UI | PASS — one payment, bill gone from the list |
| 12 | Receipt | UI | PASS — receipt opens from "Recently paid"; no tax-authority claim |
| 13 | Count and close the session | UI | PASS — expected 2100.00, counted 2100.00 |
| 14 | Manager sees accurate figures | UI | PASS — "Collected KSh 2,100, payments 1" equals the cash taken |
| 15 | Waiter cannot see or change another waiter's order | API+UI | PASS — none visible; add-items 404 |
| 16 | Waiter cannot settle; Bills not available | API+UI | PASS — pay 403; no pay controls |
| 17 | Kitchen worker cannot do cashier actions | API+UI | PASS — pay 403 |
| 18 | Another outlet's cashier cannot open this session | API | PASS — 404 |
| 19 | Manager cannot read another branch | API | PASS — 403 |
| 20 | Revocation removes access | UI | PASS — floor visible before; revoked; 32 s later server 403 and screen blocked. *Grants are cached in-process for 30 s: a revocation through the Owner screen/API clears the cache immediately; an out-of-band database change is effective within 30 s.* |
| 21 | Four simultaneous Start presses | API | PASS — statuses 409, 200, 409, 409 (exactly one wins) |
| 22 | Five simultaneous full payments | API | PASS — 200, 409, 409, 409, 409 (collected once) |
| 23 | Charge a served bill to the checked-in guest's room | UI | PASS — guest name shown before posting; success message after |
| 24 | Folio records the Restaurant as the source, as a receivable | API+UI | PASS — posting POSTED / businessUnit restaurant / `paymentCollected: false`; folio shows the kitchen line; no matching completed payment |
| 25 | Restaurant-only org needs no Accommodation | UI | PASS — journeys 1–14 complete with no Accommodation anywhere in the navigation |
| 26 | Bar unaffected | UI | PASS — bar cashier opens a Bar session |
| 27 | Multi-role employee | UI | PASS — one account reaches Order Pad, Kitchen Display, Tables & Floor, Restaurant Bills |
| 28 | Unauthorized Business Unit navigation | UI | PASS — kitchen worker at `/dashboard/frontdesk` sees "You don't have access to Front Desk … Go to my workspace" and no Front Desk content (verified by reading the page text, `chk28.mjs`) |
| 29 | New order on a 375 px phone | UI | PASS — add, send, My orders, no horizontal scroll |
| 30 | Kitchen preparation on tablet width (820 px) | UI | PASS — tickets started, no horizontal scroll |
| 31 | Restaurant billing on desktop | UI | PASS — journeys 10–13 and 23 |
| 32 | Keyboard and touch | UI | PASS — menu buttons focusable, Enter adds; item buttons 139×96 px, Send 48 px high |
| 33 | Empty, error and out-of-date states | UI | PASS — "No orders waiting" empty state; out-of-date warning appears when the connection drops |
| sweep | 375 px, no horizontal scroll on Order Pad, Kitchen Display, Floor, Bills, Operations | UI | PASS ×5 |

## Defects found by this acceptance (all fixed, then re-run)
1. After a full payment the bill left the list and took its "View receipt" button with it → a persistent "Recently paid" strip.
2. When the browser goes offline, the data library **pauses** polling instead of failing, so screens stayed silent while showing stale data → paused or failed refresh now shows the out-of-date warning on all four polling screens.
3. The bill list opened one database transaction per order per refresh, and the floor query ran in parallel inside one transaction → both could exceed the 5 s transaction limit under load → single transaction / sequential queries, a cap of 40 bills, slower polling.
4. Type errors in two links and one optional field that only surface once the route tree knows the new routes → fixed.

## Phase 3 workflows re-verified on this branch
The unchanged Phase 3 browser harness (shared Cashier, Approvals, My Rooms, My Jobs, Front Desk, management, Night Auditor) was re-run against the Phase 4 stack: **47 of 48**, identical to its Phase 3 baseline (the 48th, journey 38, is the one recorded as not a browser journey in Phase 3). The Restaurant charge-to-room, which Phase 3 could not run in a browser, **is** now browser-verified (journeys 23–24).

## Harness notes (not product behaviour)
The test machine runs low on memory; early attempts failed from slow page loads and from a backend that died when a dozen live sessions exhausted a 12-connection database pool (pre-existing: expired-transaction errors can terminate the Node process under overload). The harness now retries sign-in, closes sessions promptly and uses a 24-connection pool. This is recorded as an operational risk in the final report.
