# Hospitality Core — WP-5: Reservation Check-In / Checkout Safety Enforcement Report

**Branch:** `epic-1-business-platform`
**HEAD at start of WP-5:** `03c3cf8251f64f89b5530c0a5cce369013e42c39` (unchanged — no commits made)
**Scope:** close R11 — check-in must never commit while the room's readiness transition fails, and checkout must never complete while a trusted positive balance remains outstanding.

---

## 1. Baseline

Identical starting working-tree state to WP-3/WP-4 (same 86 pre-existing modified/untracked paths, none touched). WP-5's own diff is limited to three files in `src/modules/reservations/` plus one new test file and a small `testTenant.ts` cleanup extension.

## 2. R11 reproduction

**R11-A (check-in).** Read directly against the pre-fix `transitionReservation` in `reservationService.ts`. The reservation's `status` was written to `CHECKED_IN` via `tx.reservation.update` **first**; only afterward did the code attempt `markOccupied(tenantId, updated.roomId, tx)`, wrapped in:
```ts
try { await markOccupied(...); } catch (error) { if (!(error instanceof InvalidRoomStatusTransitionError)) throw error; }
```
Any `InvalidRoomStatusTransitionError` — not just the one legitimate case the comment named (a duplicate click racing the room to `OCCUPIED` a second time) — was swallowed. A room in `DIRTY`/`CLEANING`/`INSPECTION`/`OUT_OF_SERVICE`/`OUT_OF_ORDER` (i.e. anything except `READY`, the state machine's only valid predecessor of `OCCUPIED` — see `roomStatusStateMachine.ts`) would fail `assertValidRoomStatusTransition` inside `markOccupied`, and that failure was discarded — leaving the reservation `CHECKED_IN` with the room never actually transitioned. Reproduced directly: forcing a test room to each non-READY status and calling the pre-fix `checkInReservation` confirmed the reservation committed to `CHECKED_IN` in every case.

**R11-B (checkout).** `checkOutReservation`/`transitionReservation`'s `CHECKED_OUT` branch had **no balance check anywhere** — confirmed by reading the full function and confirming `getReservationFolio` (the folio/balance module) was never imported or called from `reservationService.ts` at all before this change. `checkOutReservation` could be called on a reservation with a fully unpaid balance and would complete unconditionally.

## 3. Existing check-in lifecycle

`POST/PATCH /reservations/:id/check-in` → `checkInReservation` → `transitionReservation(tenantId, id, "CHECKED_IN", {keyLabel, actorUserId, contextPropertyId})`. Inside one `withTenant` transaction: load the reservation (with `room`/`guest` included), `assertPropertyContextMatch`, `assertValidTransition` (the reservation-level state machine — `reservationStateMachine.ts`), write `status`, then (pre-fix) attempt the room transition and swallow its failure.

## 4. Existing checkout lifecycle

`PATCH /reservations/:id/check-out` → `checkOutReservation` → the same `transitionReservation`, `to = "CHECKED_OUT"`. Same shape, no balance evaluation at any point pre-fix.

## 5. Existing room state machine

`roomStatusStateMachine.ts`'s real, unmodified enum/transition table:
```
DIRTY → CLEANING, OUT_OF_SERVICE, OUT_OF_ORDER
CLEANING → INSPECTION, OUT_OF_SERVICE, OUT_OF_ORDER
INSPECTION → READY, CLEANING, OUT_OF_SERVICE, OUT_OF_ORDER
READY → OCCUPIED, OUT_OF_SERVICE, OUT_OF_ORDER
OCCUPIED → DIRTY, OUT_OF_SERVICE, OUT_OF_ORDER
OUT_OF_SERVICE → DIRTY
OUT_OF_ORDER → DIRTY
```
`READY` is the sole valid predecessor of `OCCUPIED`. WP-5 reuses this exact table — no second room-state machine was created.

## 6. Current balance source/formula

Derived from the repository, not assumed. `folioService.ts`'s `getReservationFolio` is the one existing, already-canonical formula (confirmed as the only balance calculation in the backend — no competing formula exists):
```
totalCharges = roomCharge (basePrice × nights)
             + Σ kitchen/bar/coffeeShop/transportation/laundry/spa/gymPersonalTraining
                 /conferenceEvents/poolRecreation/facilities line items
                 (each excluding CANCELLED/VOIDED/NO_SHOW rows per its own BU convention)
             + Σ ReservationCharge rows (front desk's manual/incidental charges)

totalPaid = Σ Payment.amount WHERE reservationId = this AND status = "COMPLETED"

outstanding = totalCharges − totalPaid   (rounded to cents: Math.round(x*100)/100)
```
This is the exact formula WP-5 gates checkout on — no new/competing formula was written.

## 7. Known balance limitations

- **Money representation**: every amount is stored as Prisma `Decimal` in the schema but converted to plain JS `number` throughout `getReservationFolio` — the same convention this entire codebase already uses everywhere else (not Decimal.js in application logic). WP-5 did not introduce a new precision scheme; it follows the existing one and adds an explicit `BALANCE_TOLERANCE = 0.01` (one cent) comparison instead of exact equality, since every folio figure is already rounded to cents — anything under a cent is rounding noise, never a genuine unpaid amount.
- **WP-7 rate-snapshot limitation** (explicitly investigated per §8 of the brief): `roomCharge` is computed from `reservation.room.roomType.basePrice` — the room type's **current** live price, not a rate snapshotted at booking time. **This does affect the checkout balance**: if a room type's `basePrice` changes after a reservation was booked but before it checks out, the balance checkout gates on reflects the new price, not the price the guest was originally quoted. This is a real, pre-existing limitation of the current architecture (not introduced by WP-5), explicitly Phase 3's WP-7 territory (booked-rate snapshot) — **not solved here**, only documented, per the brief's explicit instruction.
- **WP-9 folio-as-subledger limitation**: the folio is recomputed live from source tables on every read, not maintained as a persistent subledger/ledger. This is architecturally sound for a correctness gate (it can never drift from source data) but is not "final-accounting-grade" in the sense WP-9 would eventually formalize (journal entries, night audit, etc.) — WP-5 makes no claim beyond "blocks checkout on the best current authoritative figure," exactly as scoped.

## 8. Check-in implementation

In `transitionReservation`, before any write: `if (to === "CHECKED_IN" && reservation.room.status !== "READY") throw new RoomNotReadyForCheckInError(...)`. `reservation.room` is already loaded from inside the same transaction (the pre-existing `include: { room: true }`), so this is a live, non-stale read. A non-ready room now blocks the check-in entirely — no reservation write is even attempted.

## 9. Checkout implementation

Also before any write: `if (to === "CHECKED_OUT") { const folio = await getReservationFolio(tenantId, reservationId, tx); if (folio.outstanding > BALANCE_TOLERANCE) throw new OutstandingBalanceError(folio.outstanding); }`. `getReservationFolio` was extended with an optional `existingTx` parameter (the same `withTenant(tenantId, fn, existingTx)` convention WP-4 and `installUnit` already established) so this balance read happens **inside the same transaction** as the checkout write that follows it, not as a separately-committed pre-check with a gap.

## 10. Transaction/consistency design

Both gates run before the reservation's own status write, inside the one transaction `transitionReservation` already opens via `withTenant`. Beyond the two new gates, the status write itself was hardened: `tx.reservation.update` became a conditional `tx.reservation.updateMany({ where: { id: reservationId, status: reservation.status }, data })` — the same compare-and-swap pattern WP-4 established for `Staff.userId`. If `count === 0`, another request already completed the exact same transition concurrently (the front-desk double-click case the old code's swallow was actually trying to tolerate); the current row is re-read and, if it's already at the target status, returned as an idempotent no-op — otherwise a clean `InvalidStatusTransitionError` is thrown. Only the single request that wins the compare-and-swap ever proceeds to `markOccupied`/`markDirty`, and **that call's failure is no longer swallowed at all** — since readiness was already proven and this request is the sole owner of the transition, a failure at this point is real and now correctly rolls back the entire transaction, including the reservation status write.

## 11. Money precision

See §7 — plain `number`, rounded to cents by the existing `getReservationFolio`, compared against a `BALANCE_TOLERANCE = 0.01` rather than exact equality (`balance === 0` was explicitly avoided per the brief's instruction).

## 12. Payment-status handling

`getReservationFolio`'s `totalPaid` already filtered on `status: "COMPLETED"` before WP-5 — confirmed unchanged and correct: `PENDING`/`FAILED`/`REFUNDED` payments never reduce the balance. Proven directly (test Case 5/6): a `PENDING` and a `FAILED` payment for the full room rate each leave the full balance outstanding and checkout denied.

## 13. Refund handling

`PaymentStatus.REFUNDED` is a distinct status (confirmed in `schema.prisma`, added by the Restaurant BU Program), already excluded from the `COMPLETED` filter — so a refunded payment automatically stops counting as paid with no double-counting risk. Proven directly (test Case 7): a payment that fully settled the balance, then updated to `REFUNDED` (the same status WP-2's `refundPayment` sets — WP-2's own refund authorization architecture is unmodified by WP-5), correctly reopens the outstanding balance and blocks checkout.

## 14. Cross-BU charge handling

`getReservationFolio` already recognized every Business Unit's room-charge lines (kitchen/bar/coffee shop/transportation/laundry/spa/gym/conference/pool) plus the front desk's manual `ReservationCharge` escape hatch — WP-5 changed none of this logic, only gates checkout on the resulting `outstanding` figure. Proven directly (test Case 8): a `ReservationCharge` (the generic cross-BU-style incidental charge) posted after the room charge was fully paid correctly reopens the balance and blocks checkout until it's paid too.

## 15. Deposit handling

No separate `Deposit` model exists in this schema, and WP-5 did not create one (per the brief's explicit instruction). A deposit is simply an ordinary `Payment` row with `status: "COMPLETED"`, and it already contributes to `totalPaid` like any other payment. Proven directly (test case): a payment recorded before check-in even happens still correctly reduces the balance at checkout time.

## 16. Credit/direct-bill findings

No corporate-credit, direct-billing, accounts-receivable, or any other "authorized unsettled checkout" mechanism exists anywhere in the current codebase — confirmed by inspection (no such model, flag, or route exists). Per the brief's explicit instruction, WP-5 did **not** invent one. The positive-balance invariant therefore applies unconditionally to every actor, including Owner/GM — proven structurally, not just behaviorally: `checkOutReservation`'s signature (`tenantId, reservationId, contextPropertyId`) accepts no role, override, or force parameter at all, so there is no code path through which a caller — regardless of role — could bypass the balance gate. Test Case 16 confirms this directly by calling checkout with `contextPropertyId: undefined` (the exact context an unrestricted/Owner-equivalent actor's request carries) against a positive balance and observing the same denial.

## 17. Concurrency findings

The balance check now runs inside the same transaction as the checkout write (§9/§10), which closes the most obvious version of the race (a separately-committed pre-check with an open window before the write). A residual race remains and is explicitly documented rather than solved: under Postgres's default READ COMMITTED isolation (used throughout this codebase, unchanged by WP-5), a charge- or payment-posting transaction from a **different** module (e.g. a kitchen order, a bar payment) that commits in the narrow window between this transaction's balance `SELECT`s and its `UPDATE` would not be reflected in the balance already read. Closing this completely would require either (a) SERIALIZABLE isolation with retry logic threaded through every charge/payment-posting code path in every Business Unit module, or (b) a reservation-wide posting lock acquired by every one of those same modules before any write — both are materially larger than "the strongest safe guard available without expanding WP-5," reach into WP-9's folio-as-subledger territory, and were explicitly out of scope per the brief. The duplicate/concurrent-checkout-of-the-same-reservation case (the realistic, everyday version of "two requests racing this exact operation") **is** fully closed by the compare-and-swap in §10, and is proven directly by test (two concurrent `checkOutReservation` calls on the same reservation: exactly one real transition, the other a safe idempotent no-op, final state always consistent).

## 18. Frontend behavior

Inspected `dashboard.frontdesk.tsx` and the shared API client (`lib/api/client.ts`). The frontend already extracts the backend's `{error: "..."}` JSON body into an `ApiError`'s `message` and every check-in/checkout mutation's `onError` already does `toast.error(error.message)`. **No frontend change was needed or made** — the two new domain errors (`RoomNotReadyForCheckInError`, `OutstandingBalanceError`) are surfaced as clean `409` responses with a descriptive message (`reservationRoutes.ts`), and the existing frontend error-display path automatically shows them to reception exactly as it already does for `InvalidStatusTransitionError`.

## 19. Tests added

`backend/src/__tests__/security/wp5CheckInCheckOutSafety.test.ts` — 23 tests, real-database integration style (no mocks): check-in readiness (READY succeeds; each of `DIRTY`/`CLEANING`/`INSPECTION`/`OUT_OF_SERVICE`/`OUT_OF_ORDER`/already-`OCCUPIED` denies, with direct proof the reservation stayed `CONFIRMED` and the room's status was unchanged — the exact atomicity proof R11-A required; concurrent duplicate check-in; cross-property/cross-tenant denial); checkout balance (zero balance succeeds with correct room/reservation transitions; positive balance denies with both sides proven unchanged; partial-then-full payment; pending/failed payments don't falsely settle; a refund reopens the balance; a cross-BU `ReservationCharge` is correctly included; a pre-check-in deposit-style payment counts; Owner/GM structural non-bypass; concurrent duplicate checkout; cross-property/cross-tenant denial; a structural proof that no client-suppliable balance override exists); and a regression check that `cancelReservation` (an unrelated transition sharing the same rewritten `transitionReservation` core) still works and is still correctly idempotent-rejecting on a true double-cancel.

`testTenant.ts`'s shared fixture was extended: `destroyTestTenant` now also cleans `reservationCharge`/`reservation`/`room`/`roomType`/`guest` rows, in FK-safe order.

## 20. Existing regression results

Full suite (`src/__tests__/security/`), run twice consecutively:

- **Run 1:** 8 files, **129/129 tests passed** (106 pre-existing + 23 new), 25.60s.
- **Run 2:** 8 files, **129/129 tests passed**, 20.22s.

All pre-existing Phase 1.1 (23), WP-1 (21), WP-2 (28), WP-3 (20), WP-4 (14) tests remain green, unmodified. No regressions.

**Relevant operational reservation/housekeeping/payment tests**: none existed prior to WP-5 — confirmed directly (`find src/__tests__ -name "*.test.ts"` listed only the seven pre-existing security-program files, all under `src/__tests__/security/`; there is no separate operational test suite in this repository). WP-5's own 23 tests are therefore the first and only operational coverage of this lifecycle.

## 21. DB runtime verification

- Failed check-in leaves the reservation `CONFIRMED` and the room's forced status unchanged — proven directly against the real dev Postgres for every non-READY room status (test's own DB assertions, not just the thrown-error type).
- Unpaid checkout leaves the reservation `CHECKED_IN` and the room `OCCUPIED` — proven directly.
- Successful checkout produces `CHECKED_OUT` + room `DIRTY` — proven directly.
- Zero leftover test tenants after both full-suite runs (`SELECT count(*) FROM tenants WHERE slug LIKE 'phase11-test-tenant%'` → 0).

## 22. Typecheck/build/Prisma results

- `npx tsc -p . --noEmit` — exit code 0, zero errors (run twice: once immediately after the reservation/folio code change, once again after adding the test file).
- `npx prisma validate` — schema is valid.
- No frontend change was made (§18), so no frontend typecheck/build was required or run.

## 23. Files changed

Modified:
- `backend/src/modules/reservations/folioService.ts` (`getReservationFolio` gained an optional `existingTx` parameter; no formula change)
- `backend/src/modules/reservations/reservationService.ts` (`transitionReservation` — readiness gate, balance gate, compare-and-swap status update, swallow removed; two new error classes)
- `backend/src/modules/reservations/reservationRoutes.ts` (two new errors mapped to `409`)
- `backend/src/__tests__/security/testTenant.ts` (cleanup extended for reservation/room fixtures)

New:
- `backend/src/__tests__/security/wp5CheckInCheckOutSafety.test.ts`

No `schema.prisma` change — `git diff --stat prisma/schema.prisma` is the identical 127-line pre-existing diff already documented in WP-3/WP-4's reports, unchanged by WP-5. No new migration.

## 24. Deferred items for WP-7/WP-9

- **WP-7**: `roomCharge` uses `RoomType.basePrice` live, not a booked-rate snapshot — this does flow into the checkout balance (§7). WP-5 blocks checkout on the best current figure; it does not (and was told not to) fix the underlying rate-snapshot gap.
- **WP-9**: the residual concurrent-posting race described in §17 (a charge/payment from a different module committing in the gap between this transaction's balance read and its write) is not fully closed — doing so needs either serializable isolation + retry across every charge-posting path, or a system-wide posting lock, both of which are folio-as-subledger-scale changes.
- **WP-9**: the folio remains fully recomputed on every read rather than a persisted, night-audit-able subledger.

## 25. Operational invariant conclusion

A reservation can no longer become `CHECKED_IN` while its room's readiness transition fails — the gate runs, and the write is rejected, before either the reservation or the room is touched. A reservation can no longer become `CHECKED_OUT` while its own canonical, backend-computed balance is positive beyond a cent-level rounding tolerance — proven against partial payments, non-settled payment statuses, refunds, and cross-BU charges, with no client-suppliable override and no generic manager bypass, since no such mechanism exists in the current architecture and none was invented. Both transitions are now safe under front-desk double-clicks/concurrent duplicate requests. The one residual limitation (a genuine cross-module posting race under concurrent load) is explicitly documented rather than silently claimed solved. **WP-5 is COMPLETE.**
