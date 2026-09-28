# Hospitality Core — WP-7: Reservation Booked-Rate Snapshot Report

**Branch:** `epic-1-business-platform`
**HEAD at start of WP-7:** `3830b89fb08f92e490b4ea92754d301df0df327d` (verified — the WP-6 commit; working tree was clean)
**Scope:** close the Phase 3 P1 rate-drift gap — a reservation's accommodation charge must depend on the rate agreed at booking time, never the room type's later, mutable catalog price.

---

## 1. Baseline

Verified directly: branch `epic-1-business-platform`, HEAD `3830b89...`, `git status --short` empty, `prisma migrate status` reported 115 migrations applied, database up to date. Matched the brief's expected baseline exactly.

## 2. Defect reproduction

Reproduced live against the real local dev database before writing any fix, per the brief's own instruction:

```
RoomType.basePrice = 100 → reservation created → folio roomCharge = 100
RoomType.basePrice changed to 250 (no reservation edit)
→ same reservation's folio roomCharge = 250
DEFECT REPRODUCED: true
```

**Exact defect confirmed:** `folioService.ts`'s `getReservationFolio` computed `roomCharge = Number(reservation.room.roomType.basePrice) * nights` — a **live** read of the catalog price at calculation time, not a value fixed at booking time. Any RoomType price edit after booking silently rewrote every affected reservation's bill, in-flight or already checked out.

## 3. Existing pricing formula

Determined from the repository, not assumed: `roomCharge = basePrice × nights` (`nightsBetween(checkIn, checkOut)`). `basePrice` is a **nightly** rate, tax/service-charge-exclusive at this layer (no tax/service-charge fields exist on `RoomType` or in this calculation), room-count-independent (one room per reservation, no per-guest adjustment applied here), and unaffected by packages. This exact formula was preserved — WP-7 only changes *which* number stands in for `basePrice`, never the formula itself.

## 4. Schema

Added one nullable field to `Reservation`: `bookedRoomRate Decimal? @db.Decimal(10, 2)` — same precision as `RoomType.basePrice` and the existing `ConferenceBooking.quotedPrice` precedent. `RoomType.basePrice` itself was **not modified** — it remains the current catalog price, exactly as before.

## 5. Trace of every `basePrice` read (§4 classification)

| Site | Classification | Action |
|---|---|---|
| `folioService.ts` (`getReservationFolio`) | C — reservation historical pricing | **Fixed** — now uses `getEffectiveRoomRate` |
| `accountingService.ts` (`getRevenueByDepartment`) | C/E — historical accrual revenue reporting | **Fixed** — same reason: a past month's earned revenue must not shift when catalog pricing changes later |
| `reportingService.ts` (sales/earned-revenue report) | C/E — date-ranged sales report | **Fixed** — identical reasoning |
| `accommodationPropertyRoutes.ts` (RoomType create/update schema) | A — current catalog pricing | Untouched (legitimate) |
| `public/publicRoutes.ts` (`GET /public/room-types`, `orderBy: basePrice`) | A/B — pre-booking catalog browse/quote | Untouched (legitimate — no reservation exists yet) |
| `facilities/*`, `shared/billing/charges.ts` | G — unrelated (`Facility.basePrice` is a different model entirely) | Untouched |

No legitimate current-catalog-price read was altered.

## 6. Snapshot lifecycle — freeze point

The snapshot is taken **once**, at the exact moment `createReservation` inserts the new row, from the room's own `roomType.basePrice` loaded server-side in the same query that already validates the room. `CreateReservationInput` has no price/rate field of any kind — confirmed by direct inspection of the interface and every real caller — so there is no `request.body.bookedRate` to trust or distrust; the value is 100% server-derived, every time, for every caller.

## 7. All real booking paths — inventoried and covered

Exactly **one** function creates a `Reservation` row anywhere in this codebase (`grep`-confirmed: a single `tx.reservation.create` call site). Three real paths all funnel through it:

1. **Admin/front-desk** (`reservationRoutes.ts` → `createReservation`)
2. **Guest/public** (`publicRoutes.ts`'s booking flow → `createPublicReservation` → `createReservation`)
3. **OTA import** (`otaSyncPoller.ts` → `createReservation`)

Fixing the one shared function closes the gap for all three simultaneously — not just one route.

## 8. Reservation edit semantics

Investigated directly: **no room-change, room-type-change, date-change, or guest-count-change endpoint exists anywhere in `reservationRoutes.ts` today** (confirmed by listing every `PATCH`/`PUT` route: `registration`, `begin-check-in`, `check-in`, `check-out`, `cancel`, `restore`, `no-show` — nothing else). This matches Phase 2's own audit finding that "room move as a controlled workflow does not exist today." There is therefore nothing to define edit semantics *for* — fabricating a room-change test for a feature the product doesn't have would have violated the brief's own pilot-safety instruction not to introduce new capability. The one real, existing transition that touches a booked reservation without recreating it — **cancel → restore** — was verified directly to preserve `bookedRoomRate` unchanged (it only ever writes `status`/`keyIssuedAt`/`keyReturnedAt`, confirmed by reading `transitionReservation`). A future package that adds room/date-change capability must explicitly decide its own re-snapshot-or-preserve semantics; that decision is out of WP-7's scope.

## 9. Legacy-data analysis and fallback

Classified per the brief's own A–E scheme: every pre-WP-7 reservation is **Category C — only current `RoomType.basePrice` available**. No immutable historical evidence exists anywhere in this schema to reconstruct an old reservation's exact agreed rate (`Payment.amount` reflects total paid, which can include add-ons, partial payments, or deposits — not an isolated room-rate figure; no historical price-log table exists). Fabricating certainty here was explicitly rejected per the brief's own instruction. **No backfill was performed.**

The fallback is centralized in exactly one place — `roomRate.ts`'s `getEffectiveRoomRate(reservation, roomType)` — returning `reservation.bookedRoomRate ?? roomType.basePrice`. Every one of the three fixed call sites (`folioService.ts`, `accountingService.ts`, `reportingService.ts`) calls this one function; the fallback expression itself appears nowhere else in the codebase (confirmed by a final `grep` sweep for `roomType.basePrice` across `src/`, showing only the snapshot-capture site in `createReservation` and the one centralized helper). A legacy reservation's accuracy is not made worse by this change — it gets exactly the same live-catalog-price behavior every calculation already gave it before WP-7.

## 10. Migration

`20260928180544_wp7_reservation_rate_snapshot` — one line: `ALTER TABLE "reservations" ADD COLUMN "bookedRoomRate" DECIMAL(10,2);`. Hand-trimmed from `prisma migrate dev`'s raw output, which also contained ~50 lines of unrelated, pre-existing constraint/index-name drift across ~20 other tables — the same discipline every migration in this program has followed since Phase 1.1. No `DROP`, no destructive statement, no backfill UPDATE. Applied via `prisma migrate deploy` (never `migrate reset`), confirmed clean against local dev Postgres only.

## 11. Backend APIs

No new routes were added. `sanitizeReservation` (the existing guest-PII-stripping function in `reservationRoutes.ts`) only filters the `guest` sub-object, so `bookedRoomRate` passes through unchanged in every existing reservation API response — confirmed by direct inspection, no route change needed.

## 12. Permissions

Unchanged. No new permission keys, no RBAC change — this package touches only pricing calculation, not access control.

## 13. Folio integration

`folioService.ts`'s `getReservationFolio` now computes `roomCharge = getEffectiveRoomRate(reservation, reservation.room.roomType) * nights` — the one canonical balance formula, unchanged in every other respect. `ReservationCharge` (the front desk's incidental-charge escape hatch, from `ReservationCharge`) remains fully additive on top, unaffected — verified directly (test Case 11).

## 14. WP-5 integration — explicitly proven

Booked a reservation at X=100, checked it in, changed the room type's catalog price to Y=250, then paid exactly X=100. The folio's `outstanding` correctly reached exactly 0 (not 150, which it would have been had checkout still read live `basePrice`), and `checkOutReservation` succeeded — the guest never owed the new catalog price. Directly exercises WP-5's own balance gate (`OutstandingBalanceError`) against a real catalog-price drift, proving the two packages compose correctly.

## 15. Security

- **Client cannot spoof the rate**: structural proof — `CreateReservationInput` has no price field for any of the three real booking paths; the snapshot is always the room's own current catalog price, read server-side.
- **Cross-tenant**: re-verified — a reservation (and its `bookedRoomRate`) created under one tenant returns `null` when queried under a different tenant's RLS context (real cross-session Postgres proof, same methodology as every prior WP).
- **Cross-property**: re-verified — checkout/property-context enforcement (`assertPropertyContextMatch` in `transitionReservation`) was not touched by this package and remains fully intact with a booked-rate reservation.
- **Catalog price changes cannot mutate a reservation's snapshot**: proven directly (Case 2/3/4) — a `RoomType.basePrice` update never touches any existing `Reservation.bookedRoomRate` row (no code path writes it after creation).

## 16. Decimal precision

Tested with a genuinely non-integer rate: `basePrice = 5432.75` → `reservation.bookedRoomRate` reads back as exactly `5432.75`, and the folio's `roomCharge`/`totalCharges` are exactly `5432.75` — no floating-point corruption, `Decimal(10,2)` precision preserved end-to-end.

## 17. Tests

`backend/src/__tests__/security/wp7ReservationRateSnapshot.test.ts` — 14 tests, real-database integration style (no mocks): snapshot-on-create, catalog-drift-immunity (old reservation unaffected, new reservation gets the new price, using a second room of the same type to avoid a legitimate date-overlap collision with the still-open first reservation), folio using the frozen rate, client-spoof-proof (structural), cancel/restore preservation (the one real edit-adjacent path that exists), `ReservationCharge` additivity, the full WP-5 checkout-integration proof, refund-on-top-of-booked-rate-balance, legacy-row fallback behavior, Decimal precision, accounting-report historical-accuracy (run against a dedicated isolated tenant to avoid cross-test revenue-sum contamination from other tests in the same file), and cross-tenant/cross-property isolation.

`testTenant.ts` required one fix during verification (§18) but no new per-table cleanup — WP-7 added no new tables.

## 18. Test-infrastructure fix found during verification

While running the full suite under real system load, `destroyTestTenant`'s own cleanup transaction (now ~20 sequential `deleteMany` calls, one per WP's cumulative addition since Phase 1.1) occasionally exceeded **Prisma's own default 5-second interactive-transaction timeout** (distinct from vitest's test timeout) — observed directly: "5359 ms passed" against the 5000ms default. This is pre-existing load-dependent fragility in the shared test fixture, not a WP-7 defect (the fixture's growing size is a natural consequence of every prior WP's own, individually-justified addition). Fixed narrowly: `destroyTestTenant` now calls `prisma.$transaction` directly with an explicit `{ timeout: 15_000 }`, rather than going through the shared `withTenant` utility's default — scoped to this test-only function so no production code path's timeout behavior changed. Two further failures during verification (one `beforeAll` hook timeout in WP-1's test file, one generic 5s test timeout in WP-5's) were confirmed transient — both are pre-existing tests untouched by WP-7, and both passed cleanly on retry once this machine's concurrent background load eased (12 concurrent Node processes, multiple VS Code windows/Chrome/Docker observed at the time — the same class of environmental flakiness this program has documented and worked around since WP-3).

## 19. Existing regression results

Full suite (`src/__tests__/security/`), 169 tests (155 pre-existing + 14 new):
- **Run 1:** 10 files, **169/169 passed**, ~30s.
- **Run 2:** 10 files, **169/169 passed**, ~30s.

Both runs performed with the local backend dev server stopped (same environmental-isolation step that resolved WP-6's own notification-consumer race), then restarted afterward.

## 20. DB runtime verification

Migration applied cleanly (`prisma migrate deploy`); the fix was verified directly against real data (§2/§14) showing the exact before/after values, not just asserted via tests. Zero leftover test data confirmed after both final runs (`SELECT count(*) FROM tenants WHERE slug LIKE 'phase11-test-tenant%'` → 0).

## 21. Typecheck/build/Prisma results

- **Backend:** `npx tsc -p . --noEmit` — exit 0. `npx tsc -p .` (full build) — exit 0. `npx prisma validate` — schema valid.
- **Frontend:** `npx tsc --noEmit` — exit 0 (no frontend files were changed; this confirms no accidental breakage).
- **Migration status:** 116 migrations, all applied, database schema up to date.

## 22. Files changed

New:
- `backend/prisma/migrations/20260928180544_wp7_reservation_rate_snapshot/migration.sql`
- `backend/src/modules/reservations/roomRate.ts`
- `backend/src/__tests__/security/wp7ReservationRateSnapshot.test.ts`

Modified:
- `backend/prisma/schema.prisma` (`Reservation.bookedRoomRate`)
- `backend/src/modules/reservations/reservationService.ts` (`createReservation` snapshots the rate)
- `backend/src/modules/reservations/folioService.ts` (uses `getEffectiveRoomRate`)
- `backend/src/modules/accounting/accountingService.ts` (uses `getEffectiveRoomRate`)
- `backend/src/modules/reporting/reportingService.ts` (uses `getEffectiveRoomRate`)
- `backend/src/__tests__/security/testTenant.ts` (`destroyTestTenant` timeout fix, §18)

## 23. Deferred WP-9 work

Nothing from WP-9's scope was built: no folio-as-subledger, no persisted ledger, no journal entries. The folio remains fully recomputed on every read, now from the correct historical price — WP-7 makes the recomputation *accurate*, it does not change *that* it's a recomputation. This is exactly the boundary Phase 3 itself draws between WP-7 (rate integrity) and WP-9 (subledger architecture).

## 24. Final invariant assessment

Current catalog price (`RoomType.basePrice`) and historical booked price (`Reservation.bookedRoomRate`) are now genuinely separate concepts. Every financial calculation over an *existing* reservation — folio, checkout balance gate, accrual accounting revenue, sales reporting — reads the frozen booked rate through one centralized helper, never the live catalog price directly. A `RoomType.basePrice` edit after booking can no longer alter any existing reservation's financial obligation, proven directly against real data before and after the fix, and proven composing correctly with WP-5's own checkout balance gate. Legacy reservations are not made less accurate; new reservations gain the real, drift-proof guarantee. **WP-7 is COMPLETE.**
