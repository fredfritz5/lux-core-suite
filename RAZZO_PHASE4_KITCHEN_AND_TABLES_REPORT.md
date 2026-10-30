# Phase 4 — Kitchen Display and Tables / Service Floor (P4-02, P4-03)

## Kitchen Display — `/dashboard/kds`
Opens on `kitchen.orders.progress` (also `kitchen_orders`, `kitchen_manage`). Feed: new `GET /restaurant/kitchen-display`.

- **Shows:** ticket reference, table or order type, server's name, notes, hold state, minutes waiting, each line with quantity, variant, station and modifiers. Columns **New / Preparing / Ready** map to the real states PENDING / PREPARING / READY. Buttons: *Start cooking* (start-preparing), *Mark ready* (mark-ready), *Handed to server* (mark-delivered, only for holders of the progress key).
- **Never sends:** guest names, phones, room, prices, discounts or totals. A backend test asserts none of those strings appear in the payload, and the browser check confirms the rendered screen has none.
- **Stations:** a worker assigned to stations sees only tickets/lines of those stations; a supervisor (`kitchen_manage`) and a worker with no station assignment see everything — the same rule the transition routes enforce, so the screen never offers a button the server refuses. A station filter exists for everyone.
- **Supervisor view:** all stations, hold reasons, waiting time, and a viewer-chosen "highlight tickets older than N minutes" (default 15, stored in the browser). *No threshold is invented by the system.* Cancel, void and station set-up stay on the existing POS/kitchen pages and their keys.
- **Reliability:** transitions are compare-and-set. Four simultaneous *Start* presses → exactly one 200, three 409 (backend test and browser journey 21). Skipping or reversing a state is refused (409). A 409 on screen reads "Someone else already moved this ticket" and the board refreshes. Cross-branch tickets are not returned.
- **Waiter notification:** the waiter's Order Pad polls every 20 s and shows "Ready to serve" with a badge; the existing `kitchen_order.ready` event is still published on READY. No push channel was added, so there is a delay of up to the polling interval — the screens say "Updated hh:mm" and show an **out-of-date warning** when a refresh fails *or is paused because the browser is offline* (a defect found in acceptance: the data library silently pauses when offline).

## Tables and Floor — `/dashboard/floor`
Opens on `restaurant.tables.view`. Feed: new `GET /restaurant/service-floor`.

- **Host:** every table with status (Free / Seated / Reserved / Being cleaned / Out of service), capacity, area and the area's assigned server, open-order count and age, next confirmed booking. Filters by status. Actions (when the person holds `tables.manage`, `reservations.manage` or `kitchen_manage`): hold for a booking, seat, release, mark free, ready for guests.
- **Captain / supervisor:** open orders per waiter (workload), per-table order ages, orders on hold. All real records; no guest names and no money.
- **Table safety (server rules, tested):**
  - *Compare-and-set* on the status the screen saw — the second of two staff acting on the same snapshot gets 409 "Someone else changed this table".
  - A table with an unsettled order cannot be set Free or Cleaning (409) — "available" never implies the bill was paid. Paying the last balance moves the table to *Cleaning* (existing behaviour), not Free.
  - Out-of-service is never changed here (set-up decision under `tables.manage`).
  - A waiter (order key only) cannot change a table (403).
- **Counter and takeaway restaurants:** orders need no table; with no tables defined the page says so and points to the Order Pad.

## Not built (deliberately)
Waitlist and a new reservation system (table reservations already exist and are shown as "next booking"); the dedicated `restaurant.tables.seat` permission (a Host uses `reservations.manage`; the key stays pending in the role template); drag-and-drop floor plans; push-based realtime.
