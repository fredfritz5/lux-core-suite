# Phase 4 — Final Implementation Report (Restaurant Operational Workspaces)

**Scope:** purpose-built Restaurant interfaces for the Waiter, Kitchen, Host/Captain, Cashier and Restaurant Manager. Local development only.
**Branch / worktree:** `feature/phase4-restaurant-workspaces` in `phase4-worktree`.
**Starting commit:** `bc3f746` — the actual final Phase 3 commit (the earlier reported `4fec4b0` was not the tip; a later Phase 3 commit followed it). The complete stacked history from `966c563` is intact.
**Safety:** nothing was pushed, merged, deployed or applied to production; no real data, payment provider or e-mail was touched.

## 1. Verdict
**Locally accepted.** The independently operated Restaurant runs its daily workflow through role-specific screens: Waiter takes order → Kitchen prepares → Waiter serves → Cashier settles → receipt issued → cashier session reconciled → Manager sees the figures. Proven in one unpatched browser run (38/38) and a clean full backend suite (889 passed). Not released to production.

## 2. Checkpoint commits (new, on top of `bc3f746`)
| Commit | Content |
|---|---|
| `e170a60` | Backend: idempotent order taking and collection, compare-and-set kitchen transitions, kitchen-display / service-floor / bills / operations read models, guarded table status; 2 additive migrations; `p4Restaurant` tests |
| `ce4a948` | The five Restaurant screens, narrow-key landing, navigation, API client, frontend tests |
| `7636119` | Acceptance-driven fixes (receipt link, offline warning, single-transaction bills, sequential floor queries, slower polling) + harness |
| final commit | Reports, status update, final acceptance artifacts |

## 3. Backend gaps found and implemented
| Gap | Change |
|---|---|
| Order creation not idempotent | optional `clientRequestId`; unique per organization; same key → same order, even under a race |
| Kitchen transitions not safe for two workers | compare-and-set status update; loser gets the existing 409 |
| Cash collection could double-collect | one transaction under a row lock, balance re-read after the lock; optional `clientRequestId` on payments; gateway initiation honours the key; `paymentId` returned for receipts |
| Kitchen data carried guest/room/price | `GET /restaurant/kitchen-display` — ticket fields only, station-scoped |
| No table safety | `GET /restaurant/service-floor`; `PATCH /restaurant/tables/:id/service-status` (compare-and-set; never frees a table with an unsettled order; never touches out-of-service) |
| No cashier bill list | `GET /restaurant/bills` (same balance function as `pay`, one transaction, cap 40) |
| No manager view | `GET /restaurant/operations` (branch-scoped; blocks only with the keys) |

## 4. New / changed routes
Backend (all behind the Restaurant installation gate): `GET /restaurant/kitchen-display`, `GET /restaurant/service-floor`, `PATCH /restaurant/tables/:id/service-status`, `GET /restaurant/bills`, `GET /restaurant/operations`; changed: `POST /kitchen-orders` (+`clientRequestId`), `PATCH /kitchen-orders/:id/pay` (+`clientRequestId`, `paymentId`, serialized), the kitchen transition routes (compare-and-set).
Frontend: `/dashboard/order-pad`, `/dashboard/kds`, `/dashboard/floor`, `/dashboard/bills`, `/dashboard/restaurant-ops`.

## 5. Role interfaces and permission boundaries
| Role | Screen | Opens on | Cannot |
|---|---|---|---|
| Waiter | Order Pad | `restaurant.orders.take` | see others' orders; settle, discount, void, run the kitchen; other branch |
| Kitchen staff / supervisor | Kitchen Display | `kitchen.orders.progress` (or kitchen_orders / manage) | see guest, room or price; cashier actions; other stations (if assigned) |
| Host / captain | Tables & Floor | `restaurant.tables.view` (+ `reservations.manage` to change status) | see guests or money; free a table with an unsettled bill |
| Cashier | Restaurant Bills + shared Cashier | `restaurant.orders.settle` | collect twice; open another outlet's session |
| Restaurant Manager | Restaurant Operations | `restaurant.dashboard.view` | see Bar, Accommodation or organization accounting; another branch |
Landing is by narrow key (never role name); anyone with a broader key keeps their existing landing page; multi-role staff see every combined workspace. No existing role's grants were widened.

## 6. Verified results
| Gate | Result |
|---|---|
| Backend full suite, single worker, nothing else running | **52 files passed, 1 skipped; 889 tests passed, 10 skipped, 0 failed** (934 s). Two earlier full runs each had 1–2 *setup-time* failures from Prisma's 5 s transaction limit on this memory-starved machine (free RAM fell to ~66 MB) — a different pair each time (`wp8cIntegration` + `wp3MediaBranchScope`; then `importAccommodation` + `p206RoomCharges`); every one passed when run alone, none was an assertion failure, and the third run was clean. |
| New backend tests (`p4Restaurant`) | 9/9 — races (5 simultaneous order sends, 4 simultaneous status presses, 5 simultaneous payments, keyed part payment twice), ownership, station scoping, no-PII payloads, table guards, revocation, Restaurant-only organization |
| Frontend tests (`bun test`) | 255 pass, 0 fail (11 new for narrow-key landing and access) |
| Backend / frontend typecheck | clean / clean |
| Frontend production build | succeeds; regenerated route tree committed |
| Browser (one complete run, final code) | **38/38** — see `RAZZO_PHASE4_END_TO_END_ACCEPTANCE.md` |
| Phase 3 browser harness re-run on this branch | 47/48, identical to its Phase 3 baseline |
| Restaurant charge-to-room in a browser | **done** (journeys 23–24), closing the Phase 3 gap |
| Old code on the new schema | Phase 3 branch suites (`p3Workspaces` 9, `p206RoomCharges` 11, `p201CashierSessions` 20, `wp8bAuditLogAndPaymentAttribution` 43, `payHotfixLegacyCallbackAndStatusRace` 23) all pass against the migrated database |
| `git diff --check` | clean |

## 7. Database / migration implications
Two additive migrations, in order after the Phase 3 `20261101100000_p3_maintenance_blocker`: `20261102100000_p4_order_idempotency` (`kitchen_orders.clientRequestId` + unique index) and `20261102110000_p4_payment_idempotency` (`payments.clientRequestId` + unique index). Both columns are nullable; NULL keys never collide, so existing rows and any caller that sends no key are unaffected. Applied only to the disposable test database. Applying them to a very large `payments` table builds an index (a short lock on large tables — schedule off-peak).

## 8. Remaining limitations (explicit)
- Adding items to an **open** order has no server idempotency key (UI in-flight lock only).
- No by-item **split-bill UI** (backend split exists); part payments are supported.
- No kitchen "86 board" or per-line cancellation from the kitchen screen; discount/void/refund stay on the existing POS page and approvals.
- No **waitlist**; no dedicated `restaurant.tables.seat` key (Host uses `reservations.manage`).
- Order Pad omits variants/combos (modifiers are supported).
- Card/M-Pesa could not complete in the browser (gateway disabled in the test stack); their pending presentation follows the shared payment states.
- Screens **poll** (10–45 s) and warn when data is out of date; there is no push channel, so a ready dish can reach the waiter up to ~20 s late.
- Role grants are cached in-process for 30 s; revocations through the Owner screen/API are immediate, an out-of-band database change takes up to 30 s.
- **Operational risk found, pre-existing:** under database-pool exhaustion, expired-transaction errors can terminate the Node process (it happened twice in the test stack). Run the API under a process supervisor and size the pool for the number of polling screens.
- Dev-server (Vite) browser run, not the production bundle.

## 9. What exists, by layer
| Capability | Backend exists | Interface implemented | End-to-end tested | Locally accepted | Production released |
|---|---|---|---|---|---|
| Waiter Order Pad | ✅ | ✅ | ✅ | ✅ | no |
| Kitchen Display | ✅ | ✅ | ✅ | ✅ | no |
| Tables & floor | ✅ | ✅ | ✅ | ✅ | no |
| Restaurant cashier (cash, part pay, receipt, close) | ✅ | ✅ | ✅ | ✅ | no |
| Card / M-Pesa at the till | ✅ | ✅ | ❌ (gateway off) | partial | no |
| Charge to room | ✅ | ✅ | ✅ | ✅ | no |
| Manager operations | ✅ | ✅ | ✅ | ✅ | no |
| Split-by-item bills | ✅ | ❌ | ❌ | ❌ | no |
| Waitlist | ❌ | ❌ | ❌ | ❌ | no |

## 10. Integrated release note (prepared, not executed)
1. Apply the two Phase 4 migrations (after the Phase 3 one) as the migration owner role, off-peak.
2. Deploy the backend first (new columns are optional; old web keeps working), then the frontend.
3. Do not change existing role grants. Narrow Restaurant roles (Waiter, Kitchen staff, Host, Cashier) are custom roles an Owner chooses to create; the key sets are in the role matrix and the acceptance seed.
4. Put the API under a supervisor and confirm the database connection-pool size before enabling many polling screens.

## 11. Readiness for Phase 5 (Bar and Coffee Shop)
Ready. The pieces to reuse are in place: shared Cashier and receipts, approvals, charge-to-room (Bar and Coffee Shop sources already registered), the idempotency-key pattern and compare-and-set transitions, the PII-free production-display pattern, narrow-key landing and capability-driven navigation. Suggested order: Bartender order pad + bar display (reusing the Order Pad and Kitchen Display components and read-model pattern), then Barista counter flow, then their cashier/bills views. Fix the add-items idempotency gap first so Bar tabs do not inherit it.

**Stopped after Phase 4 as instructed. Phase 5 and Flutter were not started.**
