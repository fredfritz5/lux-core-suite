# Phase 4 — Waiter Order Pad (P4-01)

Route `/dashboard/order-pad`. Opens on `restaurant.orders.take`. A waiter whose Restaurant access is exactly that key (plus table view) lands here; broader roles keep their existing landing.

## What the waiter can do
| Task | How | Backend used |
|---|---|---|
| See their orders | "My orders" tab, refreshed every 20 s; READY orders get a green badge ("N ready") | `GET /kitchen-orders` — the server returns only orders this login took |
| Start an order | choose Counter, Takeaway or a table (tables from the floor read model, busy ones marked) | `GET /restaurant/service-floor` |
| Find items | category tabs, search box, large item buttons; sold-out items are disabled | `GET /menu-items` (already includes categories and option groups) |
| Quantities | tap again / − / + on the cart line | — |
| Modifiers | an item with option groups opens a sheet with required/optional counts enforced before "Add" | option groups from the menu; the server re-validates min/max |
| Special instructions | one note for the whole order | `notes` on the order (the backend has no per-line note) |
| Send to the kitchen | "Send to kitchen" — **unsent vs sent is explicit** ("Not sent yet…"); on failure the cart stays and the message says "Not sent… you can try again" | `POST /kitchen-orders` with `clientRequestId` |
| Add to an open order | "Add items" on an order → banner "Adding to order…" | `POST /kitchen-orders/:id/items` |
| Hold / resume own order | buttons on PENDING orders | existing `hold` / `resume` |
| Mark served | "Served" on READY orders | existing `mark-delivered` (waiter's own order only) |

## Safety
- **Duplicate submit:** one send intention = one key. The key is derived from the cart contents, so editing the cart creates a new intention, while a double tap or a retry after a lost response re-sends the *same* key and the server returns the *same* order (unique index). Proven by a backend test with five racing requests and by the browser (double-click on Send created one order).
- **Ownership** is decided by the server from the session (`takenByStaffId`); a submitted waiter id is never trusted. Another waiter's order is a 404 on read and on add-items.
- **No money authority:** pay, discount, void and kitchen progress are refused (403) — tested.
- **No fake success:** the success toast and the switch to "My orders" happen only after a 2xx.

## Table vs order ownership
No assigned-table model exists, and none was added. Order ownership is `takenByStaffId`; the floor shows the existing dining-area server. Existing customers are not restricted.

## UX evidence
Browser journeys 1–5, 8, 29, 32: lands on the pad after sign-in; add/modify/send; 375 px phone flow with no horizontal scroll; keyboard (Tab/Enter) works; touch targets ≥ 44 px (item and Send buttons measured).

## Known limits
- Add-items to an open order has **no server-side idempotency key** (only the in-flight button lock); a lost response followed by a retry could add the lines twice. Recorded as a gap.
- Item variants and combos are not offered on the pad (use the full POS page); modifiers are.
- The cart is in memory: a page reload before sending loses it (by design — nothing is sent until the waiter sends it).
