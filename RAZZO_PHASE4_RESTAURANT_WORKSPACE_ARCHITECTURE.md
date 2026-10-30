# Phase 4 — Restaurant Workspace Architecture

Branch `feature/phase4-restaurant-workspaces`, started from the actual Phase 3 tip `bc3f746` (not the earlier reported `4fec4b0`; the full stacked history from `966c563` is intact). Local only.

## 1. Principle
A role is a bundle of keys; an **interface** is a task. Phase 4 adds one screen per Restaurant task and opens each on the *narrow key* that task needs. Nothing here is a second order engine: every screen reads or writes through the existing `kitchen_orders` / `payments` / `restaurant_tables` / cashier-session / receipt / approval / charge-to-room services. Restaurant stays an independent Business Unit — every route is gated by the Restaurant installation (`gateRouter("restaurant", …)`), nothing requires Accommodation.

## 2. Workspace map
| Task | Screen | Opens on | Server read/write used |
|---|---|---|---|
| Waiter | `/dashboard/order-pad` | `restaurant.orders.take` | `GET /menu-items`, `GET /restaurant/service-floor` (tables), `POST /kitchen-orders` (idempotent), `POST …/items`, `PATCH …/hold|resume|mark-delivered` |
| Kitchen staff / supervisor | `/dashboard/kds` | `kitchen.orders.progress` (or `kitchen_orders`/`kitchen_manage`) | `GET /restaurant/kitchen-display` (new, PII-free), `PATCH …/start-preparing|mark-ready|mark-delivered` |
| Host / captain | `/dashboard/floor` | `restaurant.tables.view` | `GET /restaurant/service-floor` (new), `PATCH /restaurant/tables/:id/service-status` (new, guarded) |
| Cashier | `/dashboard/bills` (+ shared `/dashboard/cashier`) | `restaurant.orders.settle` | `GET /restaurant/bills` (new), `PATCH …/pay` (now idempotent + serialized), receipts, charge-to-room |
| Restaurant Manager | `/dashboard/restaurant-ops` | `restaurant.dashboard.view` | `GET /restaurant/operations` (new) |

**Landing** (`NARROW_LANDINGS` in `landing.ts`): a person whose Restaurant access is exactly one narrow task lands on that task's screen; anyone holding a broader key (kitchen_orders/kitchen_manage/dashboard.view/…) keeps the landing page they already had. Decided purely by keys; no role names. All five screens also appear in the workspace list/navigation for anyone whose keys open them, so a multi-role employee reaches every combined workspace from one account.

## 3. Backend gaps found and closed (and why)
| Gap found in source | Risk | Fix |
|---|---|---|
| Order creation had no idempotency | double tap / lost-response retry → two orders | `clientRequestId` (unique per tenant); same key → same order; races resolved by the unique index |
| Kitchen transitions read-then-wrote | two workers could both "win" | compare-and-set `updateMany where status = seen` |
| Cash collection computed the balance in one transaction and recorded in another | simultaneous submits both saw the open balance → over-collection | one transaction under a row lock; balance re-read after the lock; plus optional `clientRequestId` on the payment |
| Gateway (card/M-Pesa) initiation had no key | duplicate pending pushes | same key honoured; a repeat returns the existing pending payment |
| Kitchen list returned guest phone, room, totals | PII on the kitchen screen | dedicated read model with ticket fields only |
| No table-status guard against stale views or unsettled bills | "available" could imply a paid bill | compare-and-set on the status the screen saw; AVAILABLE/CLEANING refused while an order is unsettled; OUT_OF_SERVICE untouched |
| No cashier bill list | cashier had to dig through the POS page | `GET /restaurant/bills` using the same balance function as `pay` |

Two additive migrations: `20261102100000_p4_order_idempotency`, `20261102110000_p4_payment_idempotency` (nullable column + unique index each; NULL keys never collide; old code ignores them).

## 4. Authorization boundaries
- Waiter: own orders only (server resolves staff from the session; "not yours" = 404). No settle/discount/void/kitchen/stock/other branch.
- Kitchen worker: assigned stations only (a worker with no station assigned is not limited — documented compatibility choice); supervisors (`kitchen_manage`) see all. Display carries no guest, room or price.
- Floor: needs `restaurant.tables.view`; status changes need `tables.manage` **or** `reservations.manage` **or** `kitchen_manage` (a Host holds reservations.manage; no new permission key was invented — the template's pending `restaurant.tables.seat` stays pending).
- Cashier: `restaurant.orders.settle`; the shared session service attributes every payment; card/M-Pesa stay PENDING until confirmed; room charges are receivables.
- Manager: figures are scoped to the selected branch; cashier/approval blocks appear only with the matching keys.
- Every operation is verified server-side against organization, branch, Restaurant entitlement and the caller's effective keys in that branch.

## 5. Table ownership vs order ownership
Order ownership = `takenByStaffId` (existing). Table/section ownership = the existing `RestaurantDiningArea.assignedStaffId`, shown on the floor as "area server". No new assignment model was added and nothing restricts existing customers.

## 6. Deliberately not built
Kitchen "86" board and per-line cancellation from the KDS; split-by-item bill splitting UI (backend `split` exists, the Bills page supports part payments only); waitlist; Order Pad variants/combos (the full POS page still handles them); idempotency key for *adding items to an open order* (UI in-flight lock only); push-based realtime (screens poll every 8–20 s with a visible "out of date" warning).
