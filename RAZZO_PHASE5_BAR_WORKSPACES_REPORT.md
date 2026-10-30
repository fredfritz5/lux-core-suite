# Phase 5 — Bar & Lounge Workspaces

Branch `feature/phase5-bar-workspaces`, started from the actual Phase 4 tip `46e4cfc`. Local only. No separate Bar POS engine was created: every screen reads or writes through the existing Bar order service, payments, cashier sessions, receipts, approvals and charge-to-room.

## What was found in the existing Bar (and what it meant)
- A **Bar tab is a Bar order**: `OPEN → PREPARING → SERVED → PAID` (`VOIDED` / `CANCELLED` aside). Adding drinks to a served tab reopens it to `PREPARING`; payment is accepted only when the order is `SERVED`. There is no separate "ready" state — `SERVED` is the end of preparation, and the screens say so ("Ready - served"). Adding a `READY` status would need an enum change that old code could not read, so it was **not** introduced.
- The authorization was looser than the Restaurant's: `bar.orders.take` allowed any holder to view, change and move **any** Bar order, and there was no separate "prepare" permission.
- Bar totals carry no tax or service-charge line (a documented existing gap).

## Authorization (opt-in; no historical grant changed)
Two new narrow keys, both **implied by the historical `bar.orders.take`** (and `bar.orders.manage`), so every existing role keeps exactly what it had:
- `bar.orders.takeOwn` — take orders and follow/add to/hold/resume/cancel/serve **only orders you took**.
- `bar.orders.progress` — the bartender's preparation queue (start, serve). No guest, room or money data.
Settlement stays `bar.orders.settle`; void/discount/refund stay `bar.pos.*`. Opt-in role templates (nothing applied automatically): **Bar Waiter** (`takeOwn` + drinks/modifiers/seating view), **Bartender (preparation only)** (`progress`), **Bar Cashier** (`orders.view` + `orders.settle`). The existing `BARTENDER` template (view + take + settle) is unchanged and still lands where it did.

A Bartender therefore does **not** gain cashier or refund authority, and a Bar Manager gets no Restaurant, Accommodation or other-branch access (branch scope is enforced by the server). Record-level rules: a login with only `takeOwn` is a 404 on another waiter's order for read, add-items, hold, resume, cancel and serve.

## Screens
| Role | Route | Opens on | Notes |
|---|---|---|---|
| Bar Waiter (P5-02) | `/dashboard/bar-pad` | `bar.orders.takeOwn` | Same Order Pad pattern as the Restaurant: Counter or table, categories, search, modifiers with min/max, quantities, special instructions, "My tabs" with ready badge, add drinks to an open tab, hold/resume. Sending and adding are idempotent (one intention = one key). |
| Bartender (P5-01) | `/dashboard/bar-display` | `bar.orders.progress` | New → Being made → Ready; viewer-set "waiting long" highlight; out-of-date warning; stale-click answers "Someone else already moved this ticket". |
| Bar Cashier (P5-04) | `/dashboard/bar-bills` (+ shared `/dashboard/cashier`) | `bar.orders.settle` | Open tabs with live totals, part payments, "Recently paid" receipt link, pending card/M-Pesa shown as pending, charge-to-room panel, shift banner. Shifts, counting, closing and refund requests are on the shared Cashier / Approvals screens. |
| Bar Manager (P5-05) | `/dashboard/bar-ops` | `bar.dashboard.view` | Open tabs, waiting for the bar, being made, served awaiting payment, oldest tabs, money today, stock at/below par, staff clocked in, cashier and approval blocks only with the keys. |
| Multi-role | all of the above | by keys | One account sees every workspace its keys open. |

Landing is by narrow key only (`NARROW_LANDINGS`); anyone holding `bar.orders.take`, `.manage`, `.view`, `dashboard.view` keeps the landing page they had.

## Backend read models (all behind the Bar installation gate)
`GET /bar/display` (queue, PII-free), `GET /bar/bills` (one transaction, cap 40), `GET /bar/operations` (branch-scoped; blocks only with the keys). Changed: `POST /bar/orders` and `…/items` and `…/pay` accept `clientRequestId`; `GET /bar/orders` is own-orders for `takeOwn`-only logins and supports `?open=1`; transitions are compare-and-set; `PATCH …/preparing` needs `progress`, `…/served` needs `progress` or the waiter's own order.

## Notification (P5, section 6)
`bar_order.served` is published in the same transaction as the status change and handled by the **existing** operational notification service: it notifies **only the waiter who took the order** ("Drinks ready"), is de-duplicated per order, and its inbox link is re-authorised on every read (own order, or `bar.orders.take`). Verified end to end in a real browser with the background workers running (journey 8) and negative-checked (the bartender receives none, journey 8b).

## Financial controls re-verified
Duplicate collection (five simultaneous full payments → one; keyed part payment twice → one); payment attributed to the open cashier session and to the **Bar** as source unit; a part-paid tab stays an open tab (`SERVED`), never `PAID`; a tab that is not served cannot be paid; a room-charged tab is a receivable (`paymentCollected: false`), is not in the collected total and is not listed for cash settlement; card/M-Pesa stay `PENDING` until confirmed; refunds remain approval-gated on the shared screens. No credit limit, deposit or unpaid-tab policy was invented: an unpaid tab simply stays open.

## Limitations
- No per-line preparation state: adding to a served tab sends the **whole** ticket back to the bartender (the queue says so).
- No Bar table status model (Bar tables have no occupied/free state), hence no Bar floor screen.
- Variants and combos are not offered on the Bar Order Pad (modifiers are).
- Card and M-Pesa: see the market-release readiness document — not verified against a live provider.
- Bar totals still have no tax/service-charge lines (existing).
