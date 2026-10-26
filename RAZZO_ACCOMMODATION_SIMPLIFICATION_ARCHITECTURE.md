# Razzo Accommodation Simplification: Architecture

Decision (product owner, 2026-10-26): remove the five-model Accommodation concept. One Accommodation workspace per property: rooms, bookings, stays, flexible pricing, housekeeping, billing, reports.
Base: deployed release `90b58e6`. Branch: `feature/accommodation-simplification`. No production change, no database migration in this package.

## 1. Before, current, proposed

| | Before the model architecture (last commit `fc22fb5`, 2026-10-19) | Current (deployed `90b58e6`) | Proposed |
|---|---|---|---|
| Accommodation routes | 11: rooms, reservations, front desk, housekeeping, guests, payments, invoices, inventory, finance, reports, staff | 25: adds 5 model pages, eligibility, buildings, rates, unit-types, units, two setup wizards, index | rooms, room types, prices, reservations, front desk, housekeeping, bills and payments, reports, help |
| Concepts a new user meets | rooms, rates, reservations | five models, activation, eligibility, readiness, buildings, composite units, 6-step guided setup | rooms, room types, prices, reservations |
| Setup | none required | wizard whose "Open for bookings" step depends on model readiness | optional **Help & Getting Started** lessons; no gating |
| Booking gate | none | reservation creation fails closed if any model other than Hotel/Lodge is active, or if Hotel/Lodge is off | none: every room is sellable |
| Pricing | nightly rate on the room type | nightly, weekly, monthly plans (A3b) per model | same A3b plans without a model choice, **plus** flat agreed total and audited negotiated rate |
| UI code added after | | ~1,800 lines in 8 model/building/setup files | removed or replaced |

## 2. Classification of every component

A remove from the user experience · B replace with simpler shared functionality · C retain unchanged · D deprecate internally (data kept, no new writes) · E remove from code after verification.

| Component | Class | Treatment |
|---|---|---|
| `AccommodationOperatingModel` enum, `accommodation_model_activations`, `unit_model_eligibility` tables and the `operatingModel` columns on reservations, segments, rate plans, quotes, channel events | **D** | stay in the database and in historical rows; nothing new is written from the UI; a later, rehearsed cleanup migration may drop them |
| `resolveEffectiveModels`, `getActiveModels`, `requireAccommodationModel`, `eligibleModelsOn` | **B** | collapse to one implicit stay type (Hotel/Lodge semantics): always active, every room eligible. All gates built on them pass, and stale activation rows cannot block anything |
| Reservation strict-quote gate (`assertLegacyBookingSupportsHotel`) | **B/E** | removed: direct booking always allowed, priced by the booking's price selection |
| Model management API (set models, clear override, readiness, owner portfolio model views) | **A/D** | UI removed; write endpoints refuse with a clear "no longer configurable" answer; reads return the single implicit model for old clients |
| Guided setup, setup status, `modelReadiness.ts` | **A/B** | replaced by static Help & Getting Started (no API, no completion states) |
| Buildings (`buildings` table, `buildingId` on rooms, building service, Buildings page, form sheet) | **A/D** | not required anywhere; Buildings UI removed; existing rows kept; room "floor/notes" text stays |
| Composite units | **D** | dormant, not exposed |
| Occupancy ledger, exclusion constraints, holds, blocks, availability search | **C** | unchanged: overlap protection must not depend on the model concept |
| Rooms, room types, quick add, Excel Import-II (room types and rooms) | **C** | kept; eligibility/building columns are not part of the template |
| A3b rate plans, prices, commercial policies, quotes, immutable snapshots | **C** | kept; plans are created for the single stay type; new: flat agreed total and negotiated rate lines |
| Front desk, check-in/out, housekeeping, maintenance, folios, payments | **C** | unchanged |
| Restaurant and Bar room charges | **C** | unchanged; they look up the guest's current room through `Reservation.roomId`, not through models; regression-tested |
| Channels (OTA) | **C** | the `HOTEL_LODGE` gate on their routes becomes a pass-through |
| Permissions | **D/C** | existing permission codes stay (no role migration); only their UI entries disappear |

## 3. Data safety and the later cleanup

Nothing is dropped, renamed or rewritten here. Row-level security, exclusion constraints, audit log, migration history and all existing reservations are untouched. Dormant structures (the two config tables, the enum, the `operatingModel` columns, buildings, composite links) are listed in the compatibility report for a **separate, rehearsed** cleanup migration after at least one production cycle, using the procedure learned in the 90b58e6 cutover (run as `postgres`, rehearse on a restored backup).

## 4. Roles

Owner/General Manager see Overview, Rooms, Room Types, Prices, Reservations, Front Desk, Housekeeping, Bills & Payments, Reports, Help. Other roles see only the entries their existing capabilities allow (route registry unchanged in semantics; entries removed, none added). No new permission codes.
