# Razzo Phase 1(b) — Implementation Report
## Granular authorization, branch-aware operations, own-work permissions

**Status: PHASE 1(b) COMPLETE (local).** No legacy Kitchen or Housekeeping route remains able to act across properties. Nothing pushed, merged, migrated (no schema change) or deployed.

Companions: `RAZZO_PHASE1B_AUTHORIZATION_RECONCILIATION.md` (what was actually true), `RAZZO_PHASE1B_PERMISSION_MATRIX.md` (keys, implications, route × key, cross-unit policy, template status).

## 1. Starting point
Branch `feature/phase1b-granular-authz`, worktree `phase1b-worktree`, created from the accepted WP-8C commit **`70fc9fa`** (stacked on the Accommodation simplification commits, verified ancestors). Other worktrees and the primary checkout's unrelated edits untouched.

## 2. Gaps found (verified in code, not from the earlier report)
1. **SEC-05 still open:** 5 kitchen READ routes had no permission check (order lists with guest names, rooms, balances readable by any authenticated login with a branch).
2. **Two kitchen write routes with no branch control** (`POST /menu-items/option-groups`, `/options`): options could be attached to *another branch's* menu items.
3. **Housekeeping routes** were branch-safe only through the Accommodation wrapper; the router itself established no branch.
4. **DEC-13:** the kitchen POS was not gated by the Restaurant unit.
5. **Bundled keys:** `kitchen_manage` covered pay/split/status/merge/assign/transfer/promo/void/discount/items/availability; `*.orders.manage` covered take + settle + supervise; `housekeeping` covered cleaning AND inspecting (including your own rooms).
6. **Bar/Coffee hold/resume were gated by the READ key** (a view-only login could change orders).
7. **Ambiguous branch on writes** for multi-branch logins silently defaulted to the primary branch.
8. Under browser load: pool exhaustion (Prisma P2028) from parallel snapshot queries, and a transient database error in async middleware crashed the process (unhandled rejection) — both pre-existing patterns, the first made worse by WP-8C's parallelism. Fixed.

## 3. Files changed (25; no schema, no migration)
Backend — `permissions/permissionCatalog.ts` (10 keys + implications), `permissionService.ts` (kitchen prefix), `permissionMiddleware.ts` (error-safe), `accessSnapshot.ts` (sequential), `kitchen/kitchenRoutes.ts`, `kitchen/kitchenService.ts`, **new** `kitchen/orderAccess.ts`, `bar/barOrderRoutes.ts`, `coffeeShop/coffeeShopOrderRoutes.ts`, `housekeeping/roomStatusRoutes.ts`, `housekeeping/myRoomsRoutes.ts`, `maintenance/maintenanceRoutes.ts`, `roles/roleTemplates.ts`, `shared/http/propertyContext.ts`, `server.ts`. Frontend — `lib/api/permissions.ts` (key mirror), `lib/capabilities/route-registry.ts` (kitchen POS requires Restaurant). Tests — new `phase1bGranularAuthorization.test.ts`; `testTenant.ts` cleanup; three expectation updates (below). E2E — `e2e/wp8c/accept-p1b.mjs`, `seed-p1b.ts`.

## 4. New permission keys and meanings
Ten keys, defined in `RAZZO_PHASE1B_PERMISSION_MATRIX.md` §1: `restaurant.orders.take`, `restaurant.orders.settle`, `kitchen.orders.progress`, `bar.orders.take|settle`, `coffeeShop.orders.take|settle`, `housekeeping.rooms.work|inspect`, `maintenance.tasks.work`. Existing keys reused, none duplicated: `restaurant.pos.void|discount|refund`, `bar.pos.*`, `coffeeShop.pos.*`, `payments.refund`, `housekeeping_assign`, `maintenance_manage`. A narrow key implies nothing (asserted).

## 5. Compatibility decisions
- **No default role's key list was edited and no stored grant changed.** Each new key is implied only by the older key whose routes used to gate that power (matrix §2); effective access of every existing role is unchanged *except* the deliberate items below. Default-role gains by implication are asserted exactly (FRONT_DESK, KITCHEN, HOUSEKEEPING, SECURITY, LAUNDRY, ACCOUNTING).
- **Compatibility is not privilege escalation:** order-taking implies no settle, void, discount, refund or payments key (asserted).
- **Deliberate behaviour changes (all tightenings or own-record rules, each tested):**
  1. Kitchen reads need a kitchen/restaurant key (SEC-05).
  2. Kitchen routes need the Restaurant unit installed at the branch (DEC-13 a; **owner to confirm** for any tenant running a kitchen without Restaurant — none known).
  3. Option creation is branch- and record-bound.
  4. A login holding only `restaurant.orders.take` (the new Waiter template) sees and acts on **its own orders only**; `kitchen_orders` holders keep any-order hold/resume, `kitchen_manage` holders keep everything.
  5. Kitchen status transitions are station-limited for workers assigned to stations (a worker assigned to none is unrestricted — compatibility choice).
  6. Bar/Coffee hold/resume need `take`, not the read key.
  7. Pass/fail inspection is refused for a room assigned to the actor unless the actor holds `housekeeping_assign` (supervisor) — the default HOUSEKEEPING role is otherwise unchanged (it can still inspect rooms assigned to others or to nobody).
  8. `kitchen_orders`/`kitchen_manage` holders may now also add items to / cancel **their own** orders (previously `kitchen_manage` only): a small, own-record-only widening for `kitchen_orders`.
  9. Multi-branch logins must name the branch for writes (`400 BRANCH_REQUIRED`); single-branch and legacy/server-generated clients are unaffected.
- **Branch compatibility rules** are listed in the reconciliation document §3 (the header is validated, never trusted).
- **D-P04:** unchanged and honoured — template application is explicit, Owner-only, creates an inert role; the Waiter/Bartender/Barista/Kitchen Supervisor/Maintenance Technician templates now use the narrow keys; PARTIAL templates are labelled (matrix §6).
- **Database migrations:** none.

## 6. Regression tests (real PostgreSQL, real RLS, real middleware chain)
New `phase1bGranularAuthorization.test.ts` — **23 tests (17 operational + 6 standalone-unit)**, covering the required scenarios: primary-role compatibility; additional scoped assignments (multi-branch, revocation mid-session); cross-property denial across **16 kitchen mutation routes × 2 roles** plus option creation; cross-unit denial (restaurant-only key vs Bar); own order vs another's (list, balance, hold, resume, cancel, delivered); own room vs another's (strict attendant, default role, supervisor, bare-mounted router); supervisor vs ordinary staff; kitchen station access; discount, void, settle and refund authorization as separate keys; standalone matrix (accommodation-only, restaurant-only, bar-only, restaurant+bar, all three, multi-property with different units); tenant isolation; `BRANCH_REQUIRED`; exact legacy-implication snapshot per default role; no accidental financial grant through implications.
Existing suites updated for the intended consequences only: `wp8a2PermissionCatalog` (maintenance_report now also yields `maintenance.tasks.work`), `wp8cOwnWorkAndTemplates` (Waiter template is now READY and narrow).

| Gate | Result |
|---|---|
| Backend full suite (single worker, nothing else running) | **41 files passed, 1 skipped; 754 tests passed, 10 skipped (import benchmarks), 0 failed** |
| Frontend tests | **244 pass / 0 fail (27 files)** |
| Typechecks | backend and frontend clean; backend has no lint script; changed frontend files lint-clean (non-formatting rules); `git diff --check` clean |
| Frontend production build | passes (client, SSR, Nitro) |
| Frontend route/navigation compatibility | the capability/route-registry tests pass with the kitchen route now requiring the Restaurant unit and accepting the narrow keys |

## 7. Browser verification (isolated stack, fictional organizations, Chrome via `playwright-core`)
`e2e/wp8c/accept-p1b.mjs` — **19 of 19 checks passed**: the 14 WP-8C checks (owner, manager assigns/revokes, effective workspace updates without re-login, restaurant-only user, two-role user, cross-branch and cross-unit refusals, refused assignment requests, 375 px navigation) **plus 5 Phase 1(b) operational journeys**: a narrow waiter signs in and lands in `/dashboard/kitchen`; sees only their own order; holds their own order (200) but not another waiter's (404); is refused pay, void and kitchen stations (403); is refused the Payments workspace in the UI; a manager naming the other branch cannot reach a Main-Hotel order through it.
Runs also found two real defects that the backend suite could not: pool exhaustion under browser concurrency and process crashes on transient database errors in async middleware — fixed (commit `64e391a`) and re-verified. Two script races (UI text read before load) were fixed in the script, not in the product.

## 8. Standalone Business Unit behaviour (confirmed)
Tested and passing: Accommodation-only, Restaurant-only, Bar-only, Restaurant+Bar, Accommodation+Restaurant+Bar, and a two-property tenant (restaurant branch has no hotel operations, hotel branch has no kitchen). A Restaurant-only employee needs no Accommodation (landing `/dashboard/restaurant` or `/dashboard/kitchen`; no Accommodation navigation in the browser). A hotel receptionist is not forced into Restaurant (the kitchen gate is per branch). Multi-assignment staff reach every authorized workflow in one session.

## 9. Remaining limitations
1. **Bar/Coffee own-order rules** are not applied (only the take/settle split and the hold/resume fix): bar/coffee orders carry `staffId` but their waiter interfaces are Phase 5. Documented, not enabled.
2. **Assigned tables** ("view my tables") are not modelled; the waiter sees "orders I took". Needed by the Waiter interface (Phase 4).
3. Station limiting is by `KitchenStation.assignedStaffId` (single assignee per station); multi-person stations need a join model later.
4. Shared keys `reports`, `inventory_*`, `suppliers`, `finance`, `accounting` are **not unit-narrowed** on routes naming no unit-owned record (matrix §5) — unresolved cross-unit policy, documented rather than widened or forced onto a false owner.
5. `restaurant.tables.seat`, cashier sessions, approvals, `payments.receive`, own-work keys for spa/gym/pool/transport are pending (templates PARTIAL).
6. Self-inspection exemption for supervisors is a *policy waiver without an audit event* (the approval engine, Phase 2, is the place for an audited waiver).
7. The housekeeping default role's any-room cleaning remains (separate reviewed change, WP-8C §13.4).
8. Playwright remains a scratch install outside the repo.

## 10. Local commits (on `feature/phase1b-granular-authz`)
`4f1b85f` keys, implications, branch-aware kitchen/housekeeping, own-order/room/station rules, kitchen gate · `73eeb01` reconciliation + matrix · `64e391a` pool/error hardening, browser scripts · (final report commit follows).

## 11. Release compatibility
No migration; deploy order is free relative to the database. **Depends on the WP-8C migration** (`20261027120000_wp8c_user_role_assignments`, which must precede the code) and on the simplification branch it is stacked on — release the three together or rebase. Rollback: code-only (previous build), no schema action. Existing customers: no grant changes; the only access that can narrow is listed in §5 (items 1, 2, 6). Frontend and backend must ship together (the registry/key mirror and the kitchen gate agree).

## 12. Readiness for Phase 2
Ready. The permission boundaries Phase 2 needs now exist as separate keys (`restaurant.orders.settle`, `*.orders.settle`, `*.pos.void|discount|refund`, `housekeeping.rooms.inspect`) for the approval engine to gate; branch/unit/record scoping is enforced server-side on every kitchen, bar, coffee and housekeeping mutation. Recorded defaults (not implemented): **DEC-03** one shared cashier-session service attributable to employee + property + specific outlet/collection point, Restaurant and Bar distinguishable; **D-A05** configurable approval policies, no invented limits, no policy ≠ bypass. No conflict with approved documents was found beyond the wording noted in the reconciliation §5. **Phase 2 and the Restaurant interfaces were not started.**
