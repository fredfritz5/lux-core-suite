# Razzo — Role & Workspace Implementation Status

> **Phase 5 update (branch `feature/phase5-bar-workspaces`, 2026-10-30; stacked on Phase 4 tip `46e4cfc`).** Every day-to-day **Bar & Lounge** role now has its own task screen, on the Bar's own order engine, with narrow opt-in keys. Browser-verified (L5) on an isolated stack with fictional organizations — 34/34, in three stages — see `RAZZO_PHASE5_END_TO_END_ACCEPTANCE.md`. The Restaurant (38/38) and Phase 3 (47/48) browser harnesses were re-run on this code. **Nothing is released to production**, and `RAZZO_CORE_MARKET_RELEASE_READINESS.md` lists what stands between this branch and a live customer.
>
> | Role | Phase 5 state |
> |---|---|
> | Bar Waiter | **L4 `/dashboard/bar-pad`** (own tabs only; idempotent send / add-drinks); L5 journeys 1–4, 14, 26–27 |
> | Bartender | **L4 `/dashboard/bar-display`** (no guest/price/room data; compare-and-set moves); L5 journeys 5–6, 15, 18, 28–29 |
> | Bar Cashier | **L4 `/dashboard/bar-bills`** + shared Cashier / Approvals (Phase 3); serialized, idempotent collection; L5 journeys 9–12, 19–21 (card/M-Pesa not provider-verified) |
> | Bar Manager | **L4 `/dashboard/bar-ops`** (real counts, money today, stock at/below par, cashier/approval blocks only with keys); L5 journeys 13, 16 |
> | Multi-role employee | one account, all combined Bar workspaces; L5 journey 23 |
> | Historical `BARTENDER` template | unchanged (view + take + settle); keeps its landing; L5 journey 17 |
> | Coffee Shop, Spa, Gym, Events, Laundry, Pool, Transfers front line | not started (out of scope for the first commercial release) |
>
> New opt-in templates: **Bar Waiter** (`bar.orders.takeOwn` …), **Bartender (preparation only)** (`bar.orders.progress`), **Bar Cashier** (`bar.orders.view` + `bar.orders.settle`). The new keys are implied by the historical `bar.orders.take`, so no existing role gained or lost anything. Production state of every row: **not released**.
>
> Phase 4 and Phase 3 blocks below are unchanged except where this block says otherwise.

> **Phase 4 update (branch `feature/phase4-restaurant-workspaces`, 2026-10-30; stacked on Phase 3 tip `bc3f746`).** Every day-to-day Restaurant role now has its own task screen. Browser-verified (L5) on an isolated stack with fictional organizations — one complete run, 38/38 — see `RAZZO_PHASE4_END_TO_END_ACCEPTANCE.md`. Where older sections below say a Restaurant role has "no interface", this block wins. **Nothing is released to production.**
>
> | Role | Phase 4 state |
> |---|---|
> | Waiter | **L4 `/dashboard/order-pad`** (own orders only; idempotent send); L5 journeys 1–5, 8, 15–16, 29, 32 |
> | Kitchen Staff | **L4 `/dashboard/kds`** (station-scoped, no guest/price data; compare-and-set moves); L5 journeys 6–7, 17, 21, 30, 33 |
> | Kitchen Supervisor | **L4 same screen**, all stations, viewer-set highlight; cancel/void/station set-up stay on the POS page |
> | Host / Captain | **L4 `/dashboard/floor`** (tables, area server, waiter workload; guarded status changes); L5 journey 20 + backend tests; no waitlist, no dedicated `tables.seat` key |
> | Restaurant Cashier | **L4 `/dashboard/bills`** + shared Cashier (Phase 3); serialized, idempotent collection; L5 journeys 9–13, 22–24 |
> | Restaurant Manager | **L4 `/dashboard/restaurant-ops`** (real counts, oldest orders, money today, cashier/approval blocks only with keys); L5 journeys 14, 19 |
> | Multi-role employee | one account, all combined workspaces; L5 journey 27 |
> | Bar & Lounge / Coffee Shop front line | unchanged: **Phase 5** |
>
> Phase 3 rows below this block (Front Desk, Cashier, Approvals, My Rooms, My Jobs, management) are unchanged; their browser harness was re-run on the Phase 4 code: 47/48, same as its baseline. Production state of every row: **not released**.

> **Phase 3 update (branch `feature/phase3-role-workspaces`, 2026-10-29).** Dedicated interfaces now exist for the Cashier (any outlet), Approvals, Room Attendant (My Rooms), Maintenance Technician (My Jobs), and manager operations panels; the Front Desk gained stay amendment. Browser-verified (L5) on an isolated stack: see `RAZZO_PHASE3_END_TO_END_ACCEPTANCE.md` and `RAZZO_PHASE3_ROLE_INTERFACE_MATRIX.md`. Where the older sections below say "no screen" or "no L4", the table in this block wins. Nothing is released to production.
>
> | Role | Phase 3 state |
> |---|---|
> | Front Office / Receptionist | L4 existing Front Desk + **stay amendment (new backend)**; L5 browser journeys 15–21 |
> | Reservations Agent | L3/L4 focused by keys; L5 negative checks (21b/c); no dedicated page |
> | Cashier (all outlets) | **L4 `/dashboard/cashier`**; L5 journeys 1–8, 35–36 (over/short close and supervisor review not driven in browser) |
> | Approver / Manager | **L4 `/dashboard/approvals`**, PAYMENT_REFUND only; L5 journeys 9–14 (reject button not driven) |
> | Room Attendant | **L4 `/dashboard/my-rooms`**; L5 journeys 22–26 |
> | Housekeeping Supervisor | L3 existing board; L5 journey 27; release/escalate not built |
> | Maintenance Technician | **L4 `/dashboard/my-jobs`** + blocker reporting; L5 journeys 28–29 |
> | Maintenance Supervisor | L3 existing board + blocker indicator; L5 journey 30 |
> | GM / Front Office Manager | L3 existing overview + **Operations today panel (real counts)**; L5 journeys 31–33 |
> | Night Auditor | L3 existing operating-day screen (close key only); L5 journey 34 |
> | Restaurant / Bar front-line (waiter, kitchen, bartender…) | unchanged: **Phase 4** |
>
> Production state of every row: **not released**.

As of WP-8C (branch `feature/wp8c-scoped-roles`, 2026-10-28). Replaces the status columns of `HOSPITALITY_CORE_ROLE_AND_WORKSPACE_MATRIX.md` §3/§6 where they disagree (that document predates P1 and WP-8C).

**Levels** (a role is only as complete as its weakest honest level):

- **L1 Backend capability** — permission keys / authorization rules exist and are enforced server-side.
- **L2 Operational API** — endpoints exist that do the role's actual work.
- **L3 Manager-style frontend** — a general-purpose page that exposes the work (management shape, not task-first).
- **L4 Dedicated role interface** — a purpose-built, task-first surface for that role (own queue, own density, own device).
- **L5 Tested end to end** — a real-database + browser-verified workflow for that role.

No row is marked L4 or L5 unless that surface exists. **No dedicated role interface (L4) was built in WP-8C — by design.**

## A. Cross-cutting foundations

| Foundation | L1 | L2 | L3 | L4 | L5 | Notes |
|---|---|---|---|---|---|---|
| Roles + permission keys (148) | ✅ | ✅ | ✅ role manager (P1) | n/a | backend ✅ | custom roles creatable from the UI |
| Several roles per login, branch-scoped (WP-8C) | ✅ | ✅ assign/revoke/primary/history | ✅ "Roles & access" in the Owner staff sheet and every unit staff table (manager-style, not role-specific) | n/a | ✅ backend + **browser 14/14 (isolated stack)** | 23 + 13 + 10 backend tests; checked at 1280 px and 375 px |
| Refund / import authorization with assignments | ✅ record-branch + record-unit aware | ✅ | n/a | n/a | backend ✅ | org-wide import rules stay primary-only (bypass) by design |
| Own rooms (attendant) — additive | ✅ | ✅ `GET /rooms/mine`, `my/start-cleaning`, `my/submit-for-inspection` | ❌ | ❌ no "My Rooms" screen | backend ✅ | default HOUSEKEEPING grants deliberately unchanged (compat strategy in the report §13.4) |
| Business-unit scope for roles and assignments | ✅ dotted keys + `kitchen_*`; shared keys explicit | ✅ | partial | n/a | backend ✅ | shared keys (payments, staff…) are not unit-narrowed |
| Revocation / role-change freshness | ✅ | ✅ | n/a | n/a | backend ✅ | next request; no cache for assignments |
| Own-work (maintenance task, work assignment) | ✅ | ✅ | ❌ | ❌ | backend ✅ | no "My Jobs" screen |
| Role templates (38 recovered, 36 applicable) | ✅ mechanism | ✅ list/apply (Owner) | ❌ no picker | n/a | backend ✅ | 36 apply; many are PARTIAL (pending keys listed) |
| Effective access for clients (`/my-access`) | ✅ | ✅ | web consumes snapshot | n/a | backend ✅ | mobile contract defined |
| Derived workspace list | n/a | n/a | ✅ hook (`useWorkspaces`) | n/a | frontend unit ✅ | no switcher UI yet |
| Capability landing | ✅ | ✅ | ✅ | n/a | frontend unit ✅ | first permitted workspace in a fixed order |
| Standalone Restaurant (no Accommodation) | ✅ | ✅ | ✅ landing/nav | n/a | backend + frontend unit ✅ | guest portal still needs Accommodation (D-P08) |

## B. Role-by-role (honest levels)

"✅" = exists as stated; "—" = nothing; text = partial.

### Accommodation
| Role | L1 | L2 | L3 | L4 | L5 |
|---|---|---|---|---|---|
| Owner / General Manager | ✅ | ✅ | ✅ P1 workspaces | — (management shape by design) | partly (unit tests; browser not re-run) |
| Front Office / Receptionist | ✅ `FRONT_DESK` | ✅ | ✅ `dashboard.frontdesk` (892 lines, desk-oriented) | — | not verified in a browser this package |
| Reservations Agent | keys partly (`accommodation.reservations.view`, availability); `reservations.create/amend/cancel` pending | create only (no amend) | ✅ reservations page | — | — |
| Cashier (Front Office) | `payments` only; `payments.receive`, `cashier.session.*` pending | payments | — | — | — |
| Night Auditor | pending keys | — | — | — | — |
| Housekeeping Supervisor | ✅ `housekeeping`, `housekeeping_assign` | ✅ | ✅ board | — | — |
| Housekeeper / Room Attendant | ✅ `housekeeping` (any room) | ✅ `/work-assignments/mine` | board only | — (no "My Rooms") | — |
| Maintenance Supervisor | ✅ | ✅ | ✅ | — | — |
| Maintenance Technician | ✅ own-work (WP-8C) | ✅ own start/complete | — (no "My Jobs") | — | backend ✅ |

### Restaurant
| Role | L1 | L2 | L3 | L4 | L5 |
|---|---|---|---|---|---|
| Restaurant Manager | ✅ | ✅ | ✅ `dashboard.restaurant.*` | — | — |
| Waiter | `kitchen_orders` + tables; own-orders key pending | ✅ POS/orders API | the 1,677-line `dashboard.kitchen` (POS+KDS+menu) | **—** | — |
| Kitchen / Chef | ✅ | ✅ station queue API | board + station-display dialog inside the same page | **—** (no dedicated KDS route) | — |
| Cashier | `payments`; `restaurant.pos.*` exist | ✅ | inside POS page | **—** (no cashier session/screen) | — |
| Storekeeper | ✅ | ✅ | ✅ inventory | — | — |

### Bar & Lounge, Coffee Shop
Bar Manager / Bartender / Coffee Supervisor / Barista: L1 ✅ (`bar.*`, `coffeeShop.*`), L2 ✅, L3 ✅ unit pages (`dashboard.bar.orders` 776 lines, `dashboard.coffee-shop.orders`); **L4 —**, L5 —. `*.orders.settle` key pending (split from void/discount). Stock Controller: no approved definition.

### Other units
Spa, Gym, Conference & Events, Pool & Recreation, Laundry, Transport: L1 ✅ unit keys, L2 ✅, L3 ✅ unit page families; **L4 —**, L5 —. Their frontline templates (Therapist, Trainer, Driver, Activity Instructor…) are PARTIAL: the "own-work" keys named in the Matrix do not exist yet. The built-in `LAUNDRY` role's default grants gap (OPS-01) is untouched.

## C. What WP-8C does NOT claim
- No waiter, kitchen, cashier, bartender or room-attendant interface was built.
- No fabricated task data anywhere.
- Own-room *as the default* for housekeepers, waiter own-orders, cashier session limits are **not enabled** (reasons in the architecture document §7 and the report §13.4). The attendant's own-room routes exist beside the unchanged broad ones.
- Browser verification (L5) **was performed for the authorization/assignment workflows only** — 14/14 on an isolated stack with fictional organizations — not for any role-specific operational interface (none exists). No role has reached L5 for its *daily work*.

## D. Next package (per the original roadmap)
**Phase 1(b)** action-level key splits (`kitchen_manage` → progress/settle/adjust; `*.orders.settle`; the own-work key family with legacy implications; branch-aware legacy kitchen/housekeeping routes, DEC-13) and then **Phase 2** shared services (cashier session, approvals, receipts) — then Phase 4 Restaurant task views (waiter order pad, KDS, cashier bill). Decisions needed first: D-P04 (opt-in "apply recommended templates"), DEC-03 (cashier per outlet or shared), D-A05 (approval thresholds), and the own-room default for HOUSEKEEPING (a separate reviewed template/migration, report §13.4).
