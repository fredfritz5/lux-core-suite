# Razzo Phase 1(b) — Permission Matrix

## 1. New keys (all additive; none is granted to anyone by this change except through the legacy implications in §2)

| Key | Meaning | Unit scope |
|---|---|---|
| `restaurant.orders.take` | Create orders; add items to, hold, resume, cancel and mark delivered **the orders the login took**. See only those orders. | restaurant |
| `restaurant.orders.settle` | Record payment on, and split, a restaurant order (cashier action). | restaurant |
| `kitchen.orders.progress` | Move orders through preparation (start preparing, mark ready; mark delivered). Limited to the login's assigned station(s) unless it also holds `kitchen_manage`; a worker assigned to no station is not limited. | restaurant |
| `bar.orders.take` / `coffeeShop.orders.take` | Create, add items to, hold, resume and move orders through service. | bar / coffee_shop |
| `bar.orders.settle` / `coffeeShop.orders.settle` | Record payment on, and split, an order. | bar / coffee_shop |
| `housekeeping.rooms.work` | See and work (start cleaning, submit for inspection) **rooms assigned to the login**. | shared |
| `housekeeping.rooms.inspect` | Pass or fail inspection. A login assigned to a room cannot inspect it unless it also holds `housekeeping_assign` (supervisor). | shared |
| `maintenance.tasks.work` | Start and complete **maintenance tasks assigned to the login** (the WP-8C own-task routes). | shared |

Unchanged and still separate: `restaurant.pos.void|discount|refund`, `bar.pos.*`, `coffeeShop.pos.*`, `payments`, `payments.refund`, `kitchen_manage` (supervision: any order, assign, reassign, transfer, merge; menu availability), `kitchen_menu`, `housekeeping_assign`, `maintenance_manage`.

## 2. Legacy implications (the compatibility contract)
A role holding the older key keeps exactly the power it had; each new key is implied only by the key(s) whose routes used to gate that power.

| New key | Implied by | Why |
|---|---|---|
| `restaurant.orders.take` | `kitchen_orders`, `kitchen_manage` | create/hold/resume (kitchen_orders); items/cancel (kitchen_manage) |
| `restaurant.orders.settle` | `kitchen_manage` | pay and split were `kitchen_manage` |
| `kitchen.orders.progress` | `kitchen_manage` | status transitions were `kitchen_manage` |
| `bar.orders.take` / `.settle`, `coffeeShop.orders.take` / `.settle` | `bar.orders.manage` / `coffeeShop.orders.manage` | manage covered take + settle |
| `housekeeping.rooms.work`, `housekeeping.rooms.inspect` | `housekeeping`; inspect also `housekeeping_assign` | the one key covered cleaning and inspecting any room |
| `maintenance.tasks.work` | `maintenance_report`, `maintenance_manage` | WP-8C gated the own-task routes on `maintenance_report` |

**Never implied (asserted by tests):** no narrow key implies any other key; order-taking implies no `settle`, `void`, `discount`, `refund`, `payments` or `payments.refund`. Default role changes by implication (tested exactly): FRONT_DESK gains `restaurant.orders.take`, `maintenance.tasks.work`; KITCHEN gains take, settle, progress; HOUSEKEEPING gains work, inspect, `maintenance.tasks.work`; SECURITY gains `maintenance.tasks.work`; LAUNDRY and ACCOUNTING gain nothing. **No default role's key list was edited.**

## 3. Route × key matrix (kitchen / restaurant)

| Route | Gate (any-of) | Record rule |
|---|---|---|
| `GET /kitchen-orders` | take, settle, progress, kitchen_orders, kitchen_manage, kitchen_menu, tables.view | login holding none of {kitchen_orders, kitchen_manage, kitchen_menu, progress, settle} sees **only its own orders** |
| `GET /kitchen-orders/:id/balance` | same | own order unless one of those keys |
| `GET /kitchen-stations`, `/:id/queue` | kitchen_orders, kitchen_manage, kitchen_menu, progress | — |
| `GET /menu-items` | same read set as orders | — |
| `POST /kitchen-orders` | take | — |
| `POST /:id/items` | kitchen_manage, take | own order unless `kitchen_manage` |
| `PATCH /:id/hold`, `/resume` | take | own order unless `kitchen_manage` **or `kitchen_orders`** (legacy any-order behaviour kept) |
| `PATCH /:id/start-preparing`, `/mark-ready` | progress | own station unless `kitchen_manage` |
| `PATCH /:id/mark-delivered` | progress, take | station (progress) or own order (take); supervisor any |
| `PATCH /:id/cancel` | kitchen_manage, take | own order unless `kitchen_manage` |
| `PATCH /:id/pay`, `/split` | settle | — |
| `PATCH /:id/discount`, `/apply-promo` | kitchen_manage, `restaurant.pos.discount` | — |
| `PATCH /:id/void`, `/items/:itemId/void` | kitchen_manage, `restaurant.pos.void` | — |
| `PATCH /:id/assign`, `/reassign-server`, `/transfer-table`, `/merge` | kitchen_manage | — |
| `PATCH /menu-items/:id/availability` | kitchen_manage | — |
| `POST /menu-items/option-groups`, `/options` | kitchen_menu | **branch context + the menu item's / group's branch must match** (new) |
| all of the above | — | **Restaurant unit installed + entitled at the request's branch** (DEC-13 a); every mutation also requires the record to belong to the request's branch (services) |

Bar and Coffee Shop orders: create/items/hold/resume/status → `*.orders.take`; pay/split → `*.orders.settle`; discount/void → `*.pos.*` or `*.orders.manage` (unchanged); merge/transfer → `*.orders.manage` (unchanged). **Hardening:** hold/resume were gated by the read key (`*.orders.view`), so a view-only login could change orders; they now need `take`.

## 4. Housekeeping and maintenance

| Route | Gate | Record rule |
|---|---|---|
| `GET /rooms/mine`, `PATCH /rooms/:id/my/start-cleaning`, `/my/submit-for-inspection` | `housekeeping.rooms.work` | assigned to the login; room facts only (no guest/folio fields) |
| `PATCH /rooms/:id/start-cleaning`, `/submit-for-inspection`, `/flag-out-of-service`, `/mark-back-in-service`, `/flag-out-of-order` | `housekeeping` (unchanged) | branch context in-file; branch of the room |
| `PATCH /rooms/:id/pass-inspection`, `/fail-inspection` | `housekeeping.rooms.inspect` | refused when the room is assigned to the actor, unless `housekeeping_assign` |
| `PATCH /rooms/:id/assign` | `housekeeping_assign` | branch context in-file |
| `PATCH /maintenance-tasks/:id/my/start`, `/my/complete` | `maintenance.tasks.work` | assigned to the login |
| `PATCH /maintenance-tasks/:id/start|complete|cancel|assign` | `maintenance_manage` (unchanged) | supervisor |
| `GET/PATCH /work-assignments/…/my-status` | authenticated + ownership (WP-8C) | assignee is the login |

## 5. Cross-business-unit policy (shared keys)

| Shared key | Acts on | Authority boundary (decided) |
|---|---|---|
| `payments` | the **Payment** (carries `propertyId`, `businessUnitId`) | receiving payments is evaluated at the request's branch; refunds are evaluated at the **payment's** branch and **payment's** unit (WP-8C integration) |
| `payments.refund` | a Payment | unit-limited roles/assignments refund only their unit's payments; unlimited roles refund any unit at their branch |
| `inventory_report` / `inventory_manage` | branch stock | **organization-shared service at the branch**, deliberately not unit-owned (stock is physically shared); explicit grant |
| `staff` | Staff / Users | **organization-wide resource** with a branch boundary (the person's branch); no artificial unit owner |
| `reports` | reports | branch-bounded; per-unit report keys exist (`*.dashboard.view`) |
| `reservations` | Accommodation | gated by the Accommodation unit |
| **Unresolved (documented, not silently widened):** `reports`, `inventory_*`, `suppliers`, `finance`, `accounting` are not narrowed by a unit-limited assignment on routes that name no unit-owned record. A unit-limited role holding them reaches every unit at its branch. They remain explicit, audited grants. |

## 6. Template status after Phase 1(b) (38 recovered definitions preserved; D-P04: opt-in)

The lists below are the output of the code (`ROLE_TEMPLATES`, `readiness`), not hand-written.

**Fully supported — READY (21):** AREA_MANAGER, STOREKEEPER, MAINTENANCE_TECHNICIAN, RESTAURANT_MANAGER, RESTAURANT_SUPERVISOR, WAITER, KITCHEN_SUPERVISOR, BAR_MANAGER, BARTENDER, COFFEE_SHOP_SUPERVISOR, BARISTA, SPA_MANAGER, SPA_RECEPTIONIST, GYM_MANAGER, GYM_RECEPTION, EVENTS_MANAGER, EVENTS_COORDINATOR, LAUNDRY_SUPERVISOR, POOL_SUPERVISOR, POOL_ATTENDANT, TRANSPORT_DISPATCHER.
**Changed by this phase and now READY:** WAITER (only `restaurant.orders.take` + `restaurant.tables.view`), BARTENDER and BARISTA (`take` + `settle` + view), KITCHEN_SUPERVISOR (adds `kitchen.orders.progress`), MAINTENANCE_TECHNICIAN (`maintenance.tasks.work`).

**Still PARTIAL — depend on later features (15), with the missing keys:**
| Template | Pending |
|---|---|
| TENANT_ADMINISTRATOR | `staff.access.manage`, `role.manage` |
| FINANCE_MANAGER | `approval.decide` (Phase 2 approvals) |
| OUTLET_CASHIER | `payments.receive`, `cashier.session.open/close` (Phase 2 cashier sessions) |
| HR_ADMINISTRATOR | `staff.schedule` |
| FRONT_OFFICE_MANAGER | `accommodation.folio.adjust.approve`, `checkout.override`, `stay.roomMove` |
| RESERVATIONS_AGENT | `reservations.create/amend/cancel` |
| FRONT_OFFICE_CASHIER | `payments.receive`, `accommodation.folio.view` |
| NIGHT_AUDITOR | `nightAudit.run` |
| HOUSEKEEPING_SUPERVISOR, MAINTENANCE_SUPERVISOR | `rooms.returnToService` |
| HOST | `restaurant.tables.seat` |
| THERAPIST, TRAINER, ACTIVITY_INSTRUCTOR, DRIVER | `spa.appointments.work`, `gym.sessions.work`, `poolRecreation.activities.work`, `transportation.trips.work` |
Applying any template creates an inert role and grants nobody anything; PARTIAL templates list their `pendingKeys` and are never presented as fully operational. Two further platform-tier templates are listed but not tenant-applicable.
