# P2-A3b Accommodation Pricing and Reservation Model Attribution

**Status: PARTIAL — backend rate plans, dated pricing, staff quote acceptance, immutable rate snapshots, branch isolation, and the pricing administration/quote-preview UI are implemented locally and automated checks pass. Manual browser acceptance, commercial configuration, and quote-aware public/channel workflows remain open.**

## Baseline and delivery

- Starting branch: `codex/accommodation-completion`
- Starting HEAD: `2084e0b`
- Current branch remains `codex/accommodation-completion`; the working directory is the isolated `accommodation-completion-worktree`.
- Verified implementation HEAD before the documentation commit: `1441fcd`.
- No push, deployment, merge, pilot-data import, or production migration was performed.
- Existing unrelated dirty files and untracked project reports were preserved. No credentials or `.env` files were changed.
- Local commit hashes: pending focused local commits after this report update.

## Data model and migration

Migration `20261022120000_p2_a3b_rate_plans` adds `AccommodationRatePlan`, `AccommodationRatePrice`, `AccommodationQuote`, and `AccommodationReservationRateLine`, with nightly/weekly/monthly hospitality basis and DRAFT/ACTIVE/ARCHIVED plan status. `Reservation.operatingModel` and `Reservation.ratePlanId` are nullable to preserve historical and legacy Hotel/Lodge records. Model and rate plan attribution must either both be present or both absent.

All new tenant-owned tables have forced row-level security. Constraints and database triggers enforce target selection, valid stay/date ranges, currency and amount shape, same-tenant/property relationships, active model/rate associations, non-overlapping equal-priority day/date rules, one-time quote use, and immutable accepted price snapshots. The migration is additive; it does not rewrite historical reservations, folios, completed payments, or reservation identifiers.

Historical model-null reservations were not backfilled. Existing IDs, stay dates, booked rates, folio entries and payments remain as stored. New quote-confirmed reservations carry model/plan attribution and immutable rate lines; legacy Hotel paths deliberately retain null model/rate-plan attribution because their price basis remains the existing trusted Room Type rate.

Migration testing used only the verified disposable test cluster (`hospitality_core_test`, cluster `7699450660526518312`). The safety wrapper identified development (`hospitality_core_dev`, cluster `7695948394521186341`) and shadow (`hospitality_core_shadow`, cluster `7699450661416058918`) as separate. Test preparation applied the committed migration history and then the uncommitted A3b migration. Development and production were not reset or migrated.

## Pricing behavior

- Rate plans are property-scoped, associated with exactly one room type or one physical unit, one hospitality model, effective dates, currency, basis, stay limits, and cancellation terms.
- Only `HOTEL_LODGE`, `SHORT_STAY_RENTAL`, `SERVICED_APARTMENT`, and `EXTENDED_STAY` are accepted. `RESIDENTIAL_RENTAL` is explicitly rejected; residential rent belongs to A5.
- Date rules use an exclusive end date and Monday-first weekday bit mask. Highest priority wins. Equal-priority overlapping date/day coverage is rejected in both service validation and a database trigger.
- Nightly prices apply to each occupied night; checkout is excluded. Weekly prices apply to complete seven-night periods anchored on check-in. A remainder requires an explicitly configured nightly remainder amount. Monthly hospitality prices are prorated over the actual calendar-month day count; leap-year February uses 29 days. A changing weekly rule inside a seven-night period is refused rather than blended.
- Money uses Prisma/PostgreSQL Decimal and rounds final line amounts to two decimal places using half-up rounding. Client totals are never accepted.
- Quotes are server-calculated, property/unit/model/rate-plan checked, valid for 15 minutes, and invalidated by a rate revision. Acceptance rechecks current model activation, effective unit eligibility, sellability, and shared occupancy under the existing room and unit-family locks. It creates the reservation, marks the quote used, and writes its exact price lines in the same transaction.

## Attribution, compatibility, and booking paths

Quote-created reservations store the selected operating model and rate plan together, plus accepted price lines and the quote policy snapshot. Later rate edits do not change those lines. Folio, accounting revenue, and accommodation sales reporting now use those immutable lines; reservations without lines use the existing `bookedRoomRate`/Room Type compatibility path.

The existing Hotel-gated staff reservation endpoint and legacy Hotel holds continue to use the trusted server-side Room Type base rate when Hotel/Lodge is active and the unit remains Hotel-eligible for the stay, even if another model is also active. Their model/plan attribution stays null to satisfy the database compatibility invariant and avoid inventing rate-plan history. This route contract is enforced by the backend's Hotel router gate and the writer rechecks effective Hotel activation and date eligibility. The public booking writer and OTA iCal import have no operating-model selection, so they continue only when Hotel/Lodge is the sole active model; otherwise they return/defer with `MODEL_QUOTE_REQUIRED`. Non-Hotel holds cannot be converted into unpriced reservations. OTA events are skipped individually and set a channel review error; a bad event does not abort the poll cycle.

The authenticated quote-acceptance API currently supplies the model-aware reservation path for staff. Public guest quote and payment confirmation, OTA model/rate mapping with a durable per-event review record, and model-aware availability search are not yet implemented. Public legacy availability may still show a unit that the final write then refuses; the write remains safe, but the public flow needs a model-aware quote UX before it can serve these models.

## API and authorization

Mounted behind the Accommodation Business Unit router gate:

- `GET/POST /accommodation/rate-plans`
- `PATCH /accommodation/rate-plans/:id`
- `POST /accommodation/rate-plans/:id/prices`
- `PATCH/DELETE /accommodation/rate-plans/:id/prices/:priceId`
- `PATCH /accommodation/rate-plans/:id/status`
- `POST /accommodation/quotes`
- `POST /accommodation/quotes/:id/accept`

Rate reads require `accommodation.rates.view`; management requires `accommodation.rates.manage`; acceptance additionally requires `reservations`. The selected property is taken from the enforced request property context. Service queries include the tenant/property, while forced RLS and database triggers independently protect tenant and branch boundaries. Changes and quote creation/acceptance are audited. Rate-plan model selection remains operational pricing authority; it does not change Owner-only strategic model activation.

## Frontend

`/dashboard/accommodation/rates` adds a branch-scoped Pricing & Rate Plans screen with search, plan creation and edits, model and target selection, status actions, dated price rules, and persisted quote preview. It uses the previously approved Deep Emerald/Emerald/Ivory/White/Brass/Harbor palette, Bebas Neue and Barlow, a brass effective-price marker, mobile-first layout, keyboard focus, and reduced-motion-aware transitions. Frontend contract tests, typecheck and production build pass. Manual browser acceptance remains outstanding; no browser acceptance is claimed.

## Financial and commercial limits

KES is currently the only supported currency because the existing folio/payment settlement ledger does not support multi-currency amounts. Quotes report zero tax, fee, and discount and expose that tax/fee policy is unconfigured. No tax, discount, additional-guest fee, deposit, service package, or cancellation-penalty calculation has been activated. The exact commercial decisions still needed are: accommodation tax inclusion/rounding and jurisdiction, fee catalog and application rules, permitted discount rules/authority, deposit collection/refund treatment, weekly remainder policy, monthly partial-month convention approval, supported settlement currencies, and machine-readable cancellation terms. The implemented monthly proration rule and weekly remainder treatment must be approved before customer-facing use.

## Verification and acceptance

- Full backend suite on the verified disposable PostgreSQL test cluster: **29 test files passed, 1 benchmark file skipped; 601 passed, 10 skipped, 0 failed**. The full run included P1-C (5 tests), A3b integration (3), A3b pricing unit tests (6), Owner portfolio (4), Package 1 accommodation acceptance (16), imports, authorization, payments and existing operational regressions.
- Focused accommodation/A3b/occupancy/historical-rate regression command: **5 files passed, 68 tests passed, 0 failed**.
- `npx prisma validate`: passed. Backend `npm run build`: passed. Frontend `node node_modules/typescript/bin/tsc --noEmit`: passed. Frontend `bun test tests`: **163 passed, 0 failed, 1,437 assertions across 15 files**. Frontend `bun run build`: passed through client, SSR and Nitro node-server packaging. Vite retains an existing advisory that the shared client chunk exceeds 500 kB.
- The additive A3b migration was applied only to the verified disposable test database during guarded test preparation. Development and production databases were not migrated.

## Local commits

| Commit | Scope |
|---|---|
| `514f105` | Additive rate-plan schema/migration, deterministic Decimal pricing engine, and pricing unit tests. |
| `292f00b` | Quote/rate-plan services and APIs, reservation attribution and snapshots, legacy booking/OTA safety boundaries, permission/audit integration, and backend integration tests. |
| `1441fcd` | Persisted Pricing & Rate Plans frontend, navigation/capability registration, generated route tree, and frontend contract tests. |
| Documentation commit | This report plus Accommodation completion/roadmap updates; this is the local documentation commit described in the delivery message. |
- Security acceptance checklist: tenant/property RLS, branch mismatch, non-Hotel legacy-write refusal, quote expiration/revision, one-time acceptance, model eligibility, shared occupancy, and snapshot immutability.
- Manual browser acceptance remains required: create a plan for each of Hotel, Short-Stay, Serviced Apartment, and Extended Stay; set type/unit targets and stay restrictions; add default and seasonal weekday rules; test nightly, weekly with remainder, and monthly across a month boundary/leap February; verify quote itemization, expiry and conflict errors; test phone-width accessibility; confirm old Rooms and Hotel reservations still work and no residential rent controls appear.

## Outstanding work and A4 readiness

A3b is not fully accepted until taxes/fees/discount/deposit/currency policy is resolved, the booking flows consume quotes (including public guests and the channel review workflow), and browser acceptance passes. A4 reservation amendments, extensions, moves, and auditable repricing remain out of scope. No A4 pricing lifecycle or residential tenancy ledger has been started here.

## Current implementation boundary

The UI persists plan/rule changes and obtains quote previews from backend endpoints; pricing values are not maintained as local-only state. The authenticated backend quote-acceptance endpoint exists, but the current pricing UI does not provide an acceptance action and the public guest flow cannot select/confirm model-aware quotes. Existing staff Hotel/Room Type booking and legacy Hotel holds remain compatible under the server Hotel gate and effective Hotel eligibility check; these legacy records deliberately retain null model/rate-plan attribution and use the trusted Room Type base rate. Public legacy booking and OTA iCal import have no model selector and therefore remain permitted only for Hotel/Lodge-only configuration; ambiguous model configurations fail closed or defer the OTA event with a channel review error. Non-Hotel holds cannot be converted into unpriced legacy reservations. This is a compatibility boundary, not complete end-to-end A3b booking support.

No manual browser, mobile, screen-reader or authenticated role acceptance has been performed. A3b remains **PARTIAL / NOT READY FOR CUSTOMER-FACING MODEL-AWARE SELLING** until the commercial decisions and missing public/channel workflows are addressed and browser acceptance is recorded.
