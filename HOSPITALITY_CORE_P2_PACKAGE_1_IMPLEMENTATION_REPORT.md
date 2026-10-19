# Hospitality Core — P2 Package 1 Implementation Report
## A1 backend foundation + A2 inventory + A3a unified occupancy

**Date:** 2026-10-19 · **Branch:** `epic-1-business-platform` · **Status: COMPLETE (backend); minimal frontend contract changes only; nothing pushed or deployed.**

Specification: the five P2-A0 documents (Docs A–E) and the Operations & Roles audit. Every claim below
was produced by a command actually run in this session; test counts are from real executions against the
disposable test database (`hospitality_core_test`, cluster `7697153251843080231`).

---

## 1. Starting Git branch and HEAD

`epic-1-business-platform` at **`fc22fb5`** ("feat(owner): unified Staff & Permissions workspace…"). Tracked
tree clean; untracked: the `HOSPITALITY_CORE_*` P2-A0/audit documents, `backend/.payment-*-check.ts`,
`backend/src/__tests__/acceptance/` (all pre-existing, left untouched and uncommitted). Security baseline
verified present in history: PAY-01/PAY-03 hotfix (`58161dc`), WP-8A2 (`c5bbdb8`), WP-8B (`850cc07`), P1-A/B/C,
toast fix (`52e50ea`); `propertyContext.ts` branch isolation, `gateRouter` BU gate, capability catalogue and the
append-only audit log all read and in use. Codex worktree (`../codex-hospitality-worktree`,
`codex/owner-branch-permissions-billing` @ `e4847d0`) was only listed read-only (its migration names); not
touched, not merged, not built upon.

## 2. Final Git HEAD

The Commit 3 hash (this report's own commit) is given in the delivery message, since a commit cannot contain
its own hash. Commits 1 and 2 are below.

## 3. Local commits created (none pushed)

| # | Hash | Scope |
|---|---|---|
| 1 | `3408b50` | Model activation, buildings, unit attributes, eligibility, composite units, INV-01, INV-02, migration `20261019100000` |
| 2 | `93deaf6` | Unified occupancy ledger, stay segments, holds, blocks, sweeper, availability, INV-03, INV-04, migration `20261019110000` |
| 3 | (see message) | Acceptance suite for scenarios 1–16 and this report |

## 4. Files changed

`git diff --stat fc22fb5..93deaf6`: 39 files, +5 407 / −150 (Commit 3 adds 2 more files).

- **Migrations (new):** `backend/prisma/migrations/20261019100000_p2_accommodation_models_inventory/migration.sql`,
  `backend/prisma/migrations/20261019110000_p2_unified_occupancy_ledger/migration.sql`
- **Schema:** `backend/prisma/schema.prisma`
- **New module `backend/src/modules/accommodation/`:** `accommodationModels.ts`, `accommodationModelService.ts`,
  `accommodationSetupRoutes.ts`, `setupStatusService.ts`, `buildingService.ts`, `unitService.ts`,
  `inventoryErrors.ts`, `stayDates.ts`, `commitments.ts`, `occupancy.ts`, `availabilityService.ts`,
  `holdService.ts`, `blockService.ts`, `holdExpirySweeper.ts`, `occupancyRoutes.ts`
- **Changed backend:** `businessUnits/definitions/accommodation.ts` (mounts 2 new routers),
  `businessUnits/definitions/accommodationPropertyRoutes.ts` (room writers via unitService),
  `reservations/reservationService.ts`, `reservations/reservationRoutes.ts`, `public/publicRoutes.ts`,
  `channels/otaSyncPoller.ts`, `permissions/permissionCatalog.ts`, `tenants/propertyService.ts`,
  `shared/audit/auditLog.ts`, `server.ts`
- **Tests:** new `src/__tests__/accommodation/p2Harness.ts`, `p2ModelsAndInventory.test.ts` (23),
  `p2UnifiedOccupancy.test.ts` (29), `p2Package1Acceptance.test.ts` (16); changed `security/testTenant.ts`
  (cleanup of new tables)
- **Frontend (`web/web`):** `components/rooms/RoomFormDialog.tsx`, `lib/api/tenants.ts`, `lib/api/types.ts`,
  `lib/api/permissions.ts`, `lib/business-unit-resources.ts`, `routes/dashboard.audit.tsx`,
  `tests/capabilities/grid.test.ts`

## 5. Database migrations added and applied

| Migration | Test DB | Dev DB |
|---|---|---|
| `20261019100000_p2_accommodation_models_inventory` | applied (`--include-uncommitted`, after `db:test:prepare`) | applied after Commit 1 via `db:migrate:deploy -- --target dev`; wrapper pre-deploy snapshot `2026-10-19T07-27-38-052Z_pre-deploy` |
| `20261019110000_p2_unified_occupancy_ledger` | applied (`--include-uncommitted`) | applied after Commit 2; pre-deploy snapshot `2026-10-19T13-10-55-501Z_pre-deploy.dump` (sha256 `bdd2b4d819b0f3d2…`) |

**§6.4 checklist, followed in order for each migration:**
1. Target identified by `npm run db:identify`: dev `hospitality_core_dev` :5437 cluster `7695948394521186341`
   (`development`); shadow `hospitality_core_shadow` :5438 (`disposable-shadow`); test `hospitality_core_test`
   :5439 (`disposable-test`); all pairwise independent.
2. Pending migrations inspected (`db:migrate:status -- --target dev`): exactly one pending each time, 0 applied-
   but-uncommitted. No name conflict with the Codex branch (its latest is `20261016120000_*`; mine are
   `20261019…`).
3. SQL generated with `npm run db:migrate:diff` (verified shadow only) and hand-trimmed; after writing each
   migration the working-tree diff was re-run and was **byte-identical** (`cmp`) to the committed-baseline drift,
   proving the migration replays on the shadow and accounts for exactly the schema change.
4. Snapshots: a pre-flight `p2pkg1-preflight` snapshot, the wrapper's automatic pre-deploy snapshots, and
   labelled post snapshots `p2pkg1-post-commit1` (sha256 `a4cbe9d9…`) and `p2pkg1-post-commit2` (sha256
   `322d8527…`). `db:restore:verify` of the post-commit-2 snapshot: `ok: true`, scratch DB dropped.
5. Data pre-checks (exact row counts from snapshot metadata, taken immediately before each deploy): dev holds
   **0 reservations, 0 rooms, 0 room types, 0 payments, 0 reservation charges** (4 tenants, 4 properties, 40 BU
   installations). Therefore no invalid reservation dates and no possible occupancy conflict existed. Each
   migration additionally verifies its own backfill and aborts (nothing applied) on any mismatch.
6. After each deploy: `db:migrate:status` 120/120 then 121/121, 0 pending, 0 applied-but-uncommitted.

No raw `prisma migrate|db push|db execute`, no `--shadow-database-url`, no psql, DROP or TRUNCATE was run
against any database. The disposable test DB was reset once with `db:test:prepare` because it carried the Codex
branch's applied-but-uncommitted migration (known ENV-01 sharing).

## 6. New models and relationships

- `AccommodationModelActivation` (tenant default when `propertyId` null; property override otherwise; partial
  unique index for one tenant-wide row per model; settings JSON validated per model by Zod).
- `Building` → Property (optional parent of rooms; code unique per property; address, city/region/ISO country,
  coordinates, restricted access instructions, ACTIVE/INACTIVE).
- `Room` extended: `buildingId`, `unitKind` (ROOM…BED), `furnishing`, `bedrooms`, `bathrooms`, `sizeSqm`,
  `parentUnitId` (self relation, NO ACTION), `isSellable`, `accessInstructions`.
- `UnitModelEligibility` → Room (cascade; effective-dated; history kept).
- `ReservationStaySegment` → Reservation (cascade), Room; one per reservation (sequence 1) in this package.
- `InventoryHold` (ACTIVE→CONVERTED/RELEASED/EXPIRED; TTL), `InventoryBlock` (ACTIVE→COMPLETED/CANCELLED;
  open-ended allowed; optional MaintenanceTask).
- `UnitOccupancy` — the unified ledger; kinds RESERVATION_STAY, HOLD, MAINTENANCE_BLOCK, OWNER_BLOCK, TENANCY;
  `unit_occupancy_no_overlap EXCLUDE USING gist (roomId =, daterange(startDate,endDate,'[)') &&) WHERE blocking`.
- Database functions/triggers: `rooms_inventory_guard`, `property_owned_row_immutable_owner`,
  `property_tenant_guard`, `unit_scope_guard`, `reservation_stay_segments_reservation_guard`,
  `inventory_blocks_task_guard`, `hc_occupancy_apply`, `hc_occupancy_sync_segment|hold|block`,
  `hc_occupancy_reapply`, `reservations_sync_stay_segment`, `rooms_composite_occupancy`,
  `hc_occupancy_consistency_report()`.
- `reservations_stay_dates_valid CHECK ("checkOut" > "checkIn")` (validated; dev had no violating rows).

## 7. New or changed APIs

All new routes are mounted through `gateRouter("accommodation", …)` (requireAuth → attachPropertyContext →
requireBusinessUnit) and take tenant/property only from the session/enforced context.

| Route | Permission | Notes |
|---|---|---|
| `GET /accommodation/models` | authenticated | effective set + source (PROPERTY / TENANT_DEFAULT / LEGACY_DEFAULT), defaults, overrides, catalogue |
| `PUT /accommodation/models` | `accommodation.models.configure` | `scope` PROPERTY or TENANT_DEFAULT (latter only for UNRESTRICTED branch scope → else 403); 409 with commitments when deactivation would strand a commitment |
| `GET /accommodation/setup-status` | `properties` | computed per property: models, buildings, units by kind, eligibility gaps, staff, step status, warnings |
| `GET/POST /buildings`, `PATCH /buildings/:id`, `PATCH /buildings/:id/deactivate|reactivate` | read: authenticated (access instructions masked); write: `accommodation.inventory.manage` | deactivation 409 while units have future commitments |
| `PUT /rooms/:id/eligibility` | `accommodation.models.configure` | models must be active; never touches commitments |
| `POST /rooms`, `POST /rooms/bulk`, `PATCH /rooms/:id`, `DELETE /rooms/:id` (changed) | `accommodation.inventory.manage` (implied by `properties`) | unit attributes, optional `eligibleModels`; INV-01 400; INV-02 409; composite parent delete 409 |
| `GET /rooms` (changed, additive) | as before | adds building, unit attributes, `eligibleModels`, `hasAccessInstructions`; access text masked without `inventory.manage` |
| `GET /accommodation/availability?from&to&roomTypeId&buildingId&model&sellableOnly` | `accommodation.availability.view` | ledger-based; kinds/dates only (guest-free) |
| `GET/POST /holds`, `DELETE /holds/:id`, `POST /holds/:id/convert` | `accommodation.holds.manage` (+ `reservations` for convert) | convert is atomic |
| `GET/POST /inventory-blocks`, `POST /inventory-blocks/:id/release|cancel` | list: `availability.view`; write: `accommodation.blocks.manage` | 409 with conflicts if it would displace a commitment |
| `POST /reservations`, `POST /public/reservations`, `GET /public/availability` (changed) | unchanged | invalid ranges → 400 `INVALID_DATE_RANGE`; staff 409 now carries `conflicts` |

New capability keys (each implied by the legacy key that already gated the same power, so no role gains or
loses access): `accommodation.models.configure` ⇐ `properties`; `accommodation.inventory.manage` ⇐
`properties`; `accommodation.availability.view` ⇐ `reservations` | `housekeeping`;
`accommodation.holds.manage` ⇐ `reservations`; `accommodation.blocks.manage` ⇐ `maintenance_manage` |
`properties`. Explicit in GM defaults for new tenants. Mirrored in the frontend catalogue.

Audit events added (category `accommodation`): `accommodation.model.activated|disabled|settings_changed`,
`building.created|updated|deactivated|reactivated`, `unit.created|updated|eligibility_changed`,
`inventory_hold.created|released|converted`, `inventory_block.created|released|cancelled`. Access instructions
are recorded as `redacted`.

## 8. Existing functionality reused

`Property` as authorization and subscription boundary (no change to `maxProperties` or plan counting);
`Room`/`RoomType` as the physical unit (no second inventory table); `createReservation` as the single writer;
Redis `withRoomLock`; `no_overlapping_reservations` (kept); `[)` turnover semantics; WP-5 compare-and-swap
transitions; `roomStatusStateMachine` and housekeeping/maintenance endpoints; `withTenant`/RLS;
`attachPropertyContext`/`assertPropertyContextMatch`/`getUserBranchScope`; `gateRouter`/`requireBusinessUnit`;
`requirePermission` + `LEGACY_IMPLIED_RESOURCES`; `recordAuditEvent`/`summarizeChanges`; the
`payments_receiver_guard` trigger precedent; `pg_advisory_xact_lock` pattern; OTA-poller tenant iteration
pattern for the sweeper; the db-safety wrapper throughout.

## 9. How each bug was fixed

- **INV-01 (room type of another property).** `unitService.assertRoomTypeInProperty` runs on single create,
  bulk create and update (the only room writers) → 400 `ROOM_TYPE_PROPERTY_MISMATCH`, nothing written. In the
  database, `rooms_inventory_guard` (BEFORE INSERT/UPDATE OF roomTypeId, buildingId, parentUnitId, propertyId,
  tenantId) rejects a room type, building or parent of another property/tenant, and rooms, room types and
  buildings can no longer change property (`HC_INV_*_IMMUTABLE_OWNER`), so the rule cannot be bypassed by moving
  the referenced row. Proven with the service, with direct app_user writes and with the BYPASSRLS owner role.
- **INV-02 (status via generic PATCH).** Callers enumerated first: the only frontend caller was
  `RoomFormDialog.tsx`, which always resubmitted `status`. `updateUnit` now refuses any status that differs
  from the current one (409 `ROOM_STATUS_USE_STATE_MACHINE`); an unchanged status is accepted as a no-op so older
  clients keep working. The dialog no longer sends status and shows it read-only with a pointer to
  Housekeeping/Maintenance. Housekeeping/maintenance transitions (state machine) proven still working, and
  invalid state-machine transitions still refused.
- **INV-03 (invalid/zero-night ranges).** `stayDates.assertValidStayDates` (UTC calendar dates, matching the
  `DATE` columns) in `createReservation`/`createReservationInTx` covers staff, public and OTA writers; routes
  answer 400 `INVALID_DATE_RANGE` (staff, public booking, public availability); the OTA poller logs and skips the
  event instead of aborting the channel. Database: `reservations_stay_dates_valid CHECK ("checkOut" > "checkIn")`,
  added validated after an in-migration violation count (0 on dev). Ledger, segment, hold and block tables carry
  their own range CHECKs.
- **INV-04 (availability vs constraint).** `availabilityService.getUnitAvailability` reads the unified ledger,
  i.e. exactly what the exclusion constraint enforces: CONFIRMED / CHECKING_IN / CHECKED_IN stays, active
  unexpired holds, blocks, tenancy rows, future commitments, composite expansion (parent unavailable if any
  component is committed; component unavailable when the whole is). It also excludes units currently
  OUT_OF_SERVICE or OUT_OF_ORDER (DEF-10), non-sellable parents, and (public path) units not eligible for an
  active hospitality model. `findAvailableRoomIds` (public widget) uses it. Lost races return 409 (`RoomLockError`
  or `UnitNotAvailableError` with conflict kinds), never 500.

## 10. Tests executed and actual results

| Command | Result |
|---|---|
| `npx vitest run src/__tests__/accommodation/p2ModelsAndInventory.test.ts` | 23 passed |
| `npx vitest run src/__tests__/accommodation/p2UnifiedOccupancy.test.ts` | 29 passed |
| `npx vitest run src/__tests__/accommodation/p2Package1Acceptance.test.ts` | 16 passed (scenarios 1–16) |
| `npx vitest run` (full backend, parallel files) | **24 files passed, 2 skipped; 581 tests passed, 21 skipped, 0 failed** |
| `npx vitest run --no-file-parallelism` (serial) | **24 files passed, 2 skipped; 581 passed, 21 skipped, 0 failed** |
| `bun test tests` (frontend capability/nav/session/management) | 111 passed, 0 failed |
| `npx tsc --noEmit` backend and frontend | clean |
| `npx vite build` (frontend) | built successfully |

The 2 skipped files / 21 skipped tests are pre-existing opt-in suites (the untracked
`acceptance/wp8a1OperationalAcceptance.test.ts`, gated by environment, and `importMilestoneA.bench.test.ts`).
Regressions found and handled during the work: (a) the WP-8A2 frontend grid test enumerates what unticking
`reservations` also revokes — it now (correctly) includes the two new implied keys; expectation updated.
(b) Two of my own test expectations were wrong (owner calls without a property context hit the existing BU
gate's 403/400; same-unit parallel calls hit the pre-existing Redis mutex) — tests corrected, production code
unchanged. No existing suite failed at any point.

Concurrency covered with real parallel transactions: two simultaneous service bookings (1 wins, 1 gets a
409-class error); ten parallel holds without any Redis mutex (exactly 1 succeeds, 9 refused by the database);
raw reservation vs raw block transactions that bypass every application lock (the later one waits on the
uncommitted row, then fails 23P01); raw parent-whole vs component (exactly one commits). Kind pairs:
reservation/hold, hold/reservation, reservation/block, block/reservation, hold/block, hold/hold, block/block,
owner block, open-ended block, tenancy fixture vs stay/hold/tenancy. Same-day turnover across all kinds;
cancellation release and restore re-check; expired-hold release without the sweeper; composite rules.

## 11. Data migration / backfill verification

- Commit 1: HOTEL_LODGE activation row per Accommodation installation scope and HOTEL_LODGE eligibility per
  existing room; the migration aborts unless counts match. Dev result: **4 activation rows** (one per
  installation scope), 0 eligibility rows (0 rooms).
- Commit 2: one stay segment per reservation with a valid range (ledger rows via trigger: blocking for
  CONFIRMED/CHECKING_IN/CHECKED_IN, history otherwise); the migration checks segments = valid reservations,
  ledger rows = valid reservations, blocking ledger rows = blocking reservations, and
  `hc_occupancy_consistency_report()` empty, aborting otherwise. Dev result: 0 reservations → 0 segments, 0
  ledger rows.
- Snapshot comparison pre→post (exact per-table counts): only `_prisma_migrations` and the new tables changed;
  **reservations, rooms, room_types, payments, reservation_charges, guests, properties and
  business_unit_installations unchanged**. Tables 150→153→157; RLS enabled/forced 143→146→150; policies
  144→147→151.
- The backfill logic with data is exercised in tests: every reservation in every suite gets its segment and
  ledger row through the same trigger, and the consistency report is asserted empty.

## 12. Security and tenant-isolation verification

- All 7 new tables: `ENABLE` + `FORCE ROW LEVEL SECURITY`, `tenant_isolation` policy, grants to `app_user`
  (verified by snapshot RLS counts on dev and by tests).
- Cross-row guards in the database for tenant and property consistency on every new unit-scoped table, rooms,
  buildings and activations (tested with app_user and with the BYPASSRLS owner role).
- Cross-tenant: tenant B sees none of A's activations, buildings, ledger rows; cannot write a row naming A;
  hold on A's unit from B → 404.
- Cross-branch: a branch-restricted GM gets 404 for another branch's building/unit and 403 when choosing
  another branch; organization-default model changes require UNRESTRICTED scope.
- Capability gates enforced server-side (front desk/housekeeping 403 on configuration, blocks, models).
- Grant ceiling, audit logging, payment receiver attribution and webhook protections untouched; their suites
  (WP-8A1, WP-8A2, WP-8B, PAY hotfix) pass. Access instructions never leave the server for roles without
  `inventory.manage` and never enter audit payloads.

## 13. Deviations from the approved architecture (all documented in code)

1. **Ledger period columns:** `startDate`/`endDate` (`DATE`, end nullable) with the exclusion constraint on the
   expression `daterange(startDate, endDate, '[)')`, instead of a stored `daterange` column — identical
   semantics, readable through Prisma without `Unsupported`.
2. **Composite expansion refined (as the brief anticipated):** Doc B §3.4 had a child commitment also write a
   "partial" row on the parent; two independently booked children would then conflict through that shared parent
   row. Implemented instead: a parent commitment expands onto the parent and every component; a component
   commitment writes only its own row. Whole-vs-part conflicts become ordinary component overlaps; parts never
   conflict with each other; availability treats a parent as unavailable if any component is committed.
   Composite depth is one level.
3. **Segments maintained from the reservation by trigger** (A3a single segment), so every reservation writer
   is covered; A4 inverts this to segment-first.
4. **Reservation stays carry no operating model yet** (`operatingModel` null in the ledger) because
   `Reservation.operatingModel` belongs with rate plans (A3b/A4). Consequence for deactivation: a stay blocks
   disabling the *last* active hospitality model at its property; holds and tenancies block their own model.
5. **Eligibility is not enforced on staff booking** (only configuration, availability filter and the public
   path); booking-time eligibility enforcement belongs with model-aware reservations (A3b/A4).
6. Hold release is `DELETE /holds/:id` (status change, not row deletion), as in Doc B §7.2.

## 14. Known limitations

| Severity | Item |
|---|---|
| Medium | Two guards run in parallel until A4; the nightly consistency check is a SQL function (`hc_occupancy_consistency_report`), not yet scheduled. |
| Medium | Room.status OUT_OF_SERVICE/OUT_OF_ORDER excludes a unit from availability for every range (it is a "now" state); planned future unavailability should use blocks. `flagOutOfOrder` does not create a block automatically (optional per Doc B). |
| Low | Public hold→confirm flow, OTA conflict queue and cancellation sync are A3b scope; OTA overlaps are still skipped (now also logged for invalid ranges). |
| Low | A child room with historical expansion rows cannot be hard-deleted (consistent with "rooms with history cannot be deleted"). |
| Low | The test DB is still shared with the Codex worktree (ENV-01); it was reset once by this work. |
| Info | Running backend dev servers loaded the new Prisma client before the dev migrations were applied; between generation and deploy their room queries could fail. Resolved once both migrations were applied. |
| Info | `HOSPITALITY_CORE_ACCOMMODATION_IMPLEMENTATION_ROADMAP.md` (and its P2-A0 siblings) remain untracked, as before; its status section was updated in place. |

## 15. Deferred A1 frontend functionality

Not built (a design plan must be approved first per CLAUDE.md): the signup accommodation sub-step, the
Accommodation Setup checklist UI, Buildings management, Units page with unit attributes, eligibility matrix,
composite-letting action, availability grid, holds and blocks UI, model-gated navigation. Frontend changes in
this package are limited to request contracts: the room editor no longer sends status (INV-02), types for the
new room fields, the five new capability keys and labels, and the audit category label.

## 16. Readiness for the next package

Status by layer: **backend complete** for A1 (models, setup status), A2 (buildings, units, eligibility,
composites, INV-01/02) and A3a (ledger, segments, holds, blocks, availability, INV-03/04); **frontend not
started** beyond contract changes; **end-to-end (browser) acceptance not performed**. Ready for: A1-UI (all APIs
exist), A3b (rate plans; add `Reservation.operatingModel` and booking-time eligibility), and A5 (tenancies
write `RESIDENTIAL_TENANCY` ledger rows — already accepted and enforced, including open-ended ranges). A4 must
replace `no_overlapping_reservations` in the same migration that enables multi-segment stays, after the
consistency report proves coverage. Pilot configuration still waits on PQ-01–06 and PQ-19/20; units 25/26 are
not configured as combined (capability only).

**P2 PACKAGE 1 — IMPLEMENTATION COMPLETE — READY FOR REVIEW.**
