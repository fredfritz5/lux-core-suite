# Accommodation simplification: report

Branch `feature/accommodation-simplification`, cut from production release `90b58e6`. Eight local commits, nothing pushed, merged or deployed. Production and its database were not touched.

## What changed

| Area | Before | After |
|---|---|---|
| Operating models (Hotel, Short Stay, Serviced Apartment, Extended Stay, Residential) | Five models, per-property activation, per-room eligibility | None. Every property sells rooms one way. |
| Model gates | `resolveEffectiveModels` decided what could be booked, quoted or listed | The resolver always answers "Hotel / Lodge". One seam, so every gate collapsed with it. |
| Setup | Guided setup wizard, readiness checks, setup banners, Buildings requirement | Gone. A static *Help & Getting Started* page (eight lessons, no queries, no gating). |
| Navigation | Model-oriented | Today, Front Desk, Bookings, Rooms, Prices, Guests, Housekeeping, Payments, Reports |
| Rooms | Unit form with kind, building, parent, furnishing, bedrooms, eligible models | Rooms page: status tiles, search and filters, one five-field form, bulk add, Excel import |
| Pricing | Nightly, weekly, monthly plans | Same, plus per-quote **flat agreed total** and **negotiated discount** (percent or amount) |
| Rates page | "Operating model" pickers | Removed. Agreed-price controls for rate managers only. |

Retired endpoints (`PUT/DELETE` models, `PUT /rooms/:id/eligibility`) answer **410** with `MODELS_RETIRED`; the old read-only setup endpoints remain but nothing calls them.

## Pricing rules

* Nightly: per night, per date. Weekly: each full seven nights is one price; leftover nights are refused unless a nightly remainder price is approved. Monthly: each calendar-month portion is prorated over that month's real number of days (no 30-day assumption).
* Agreed price and negotiated discount apply to **one quote**, never to the rate plan. They need `accommodation.rates.manage`, require a written reason, and are stored in the quote's immutable snapshot and audited as `accommodation.quote.agreed_price`.
* A negotiated reduction is spread over the existing room lines (last line absorbs rounding), so the folio, accounting and reporting read ordinary room lines that add up.

## Preserved

Occupancy ledger and exclusion constraints (no double-booking), tenant and property isolation, RLS, audit, roles and permissions, Import-II, quick add, immutable price snapshots, and Restaurant/Bar room charges on the folio (new regression test).

## Compatibility and dormant structures (no migration was written)

`git diff 90b58e6 -- backend/prisma` is empty. The following stay in the database, dormant, for a later **rehearsed** cleanup migration: `AccommodationModelActivation`, `UnitModelEligibility`, `Building`, the `operatingModel` columns on plans, quotes and reservations, and the per-model setting columns. A plan or quote still carries its old model tag (a database trigger ties a quote's tag to its plan's), but the tag decides nothing; a regression test quotes and sells a plan tagged with another model. Backend modules `guidedSetup`, `modelReadiness`, `setupStatusService`, `buildingService` and their read-only routes are unused by the UI and are candidates for removal in that cleanup.

## Verification

| Check | Result |
|---|---|
| Frontend tests (`bun test tests`) | 224 pass, 0 fail |
| Frontend typecheck and production build | clean, built |
| Backend typecheck | clean |
| Full backend suite on the disposable test DB | 35 files green on the first full run; `a3bRatePlan` (6 tests, including the new ones) and `importMilestoneA` (known load-sensitive) pass when re-run alone, 25/25. A final full run after the last edit was not repeated. |
| New backend tests | 410 on retired endpoints, unpriced booking, stale activation rows ignored, older-tagged plan quotable and sellable, partial month (28/29/31-day months), weekly remainder, flat total, negotiated percent and amount with cent-exact allocation, reason and permission refusals, quote snapshot and audit, Restaurant/Bar room charges on the folio |
| Browser (Playwright, isolated stack on ports 4003/8084, fictional GM test account) | Sign-in, simplified menu, Rooms page, add a room (4 rooms, 4 ready to sell), Help page, flat agreed price quote (KES 45,000 for 14 nights on an older-tagged plan); 375 px width shows no horizontal scroll on Rooms, Help, Prices and Today |

One real defect was found by the browser pass and fixed (commit `631c429`): quotes still filtered rate plans by their stored model tag, so older plans could not be quoted.

## Not done, and why

* Not every one of the 16 workflows was driven through the browser. Reservation, check-in, check-out, housekeeping, folio and payment flows are covered by the existing and new backend integration tests; the browser pass covered the screens this work changed.
* The new Rates page quote controls were exercised for the flat agreed total only. Negotiated discount is covered by backend tests, not by a browser run.
* No mobile run of the full reservation flow.
* No production-data migration rehearsal was needed (no schema change).

## Cleanup left for you

Merging, pushing and deploying need your explicit go-ahead. The isolated backend (port 4003) and frontend (port 8084) were started for the browser pass and should be stopped.
