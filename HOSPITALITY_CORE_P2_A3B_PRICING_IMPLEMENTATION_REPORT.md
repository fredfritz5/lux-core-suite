# P2-A3b Accommodation Pricing and Reservation Model Attribution

**Status: PARTIAL — backend rate plans, dated pricing, versioned commercial policies, immutable quote snapshots, and persisted public guest quote/confirmation are implemented locally. Automated regression checks pass. Manual browser acceptance and the OTA operator review workflow remain open; deposits and non-KES settlement are safely blocked where the existing payment ledger cannot support them.**

## Baseline and delivery

- Starting branch: `codex/accommodation-completion`
- Starting HEAD: `2084e0b`
- Current branch remains `codex/accommodation-completion`; the working directory is the isolated `accommodation-completion-worktree`.
- Verified implementation HEAD before the documentation commit: `1441fcd`.
- No push, deployment, merge, pilot-data import, or production migration was performed.
- Existing unrelated dirty files and untracked project reports were preserved. No credentials or `.env` files were changed.
- Local commit hashes: pending focused local commits after this report update.

## Data model and migration

Migration `20261022120000_p2_a3b_rate_plans` adds rate plans, dated prices, quotes, and immutable reservation rate lines. Migration `20261023120000_p2_a3b_commercial_policies` adds versioned property commercial policies and durable OTA event-review records, plus currency and tax allocation fields. Both migrations were applied only to the verified disposable test database. `Reservation.operatingModel` and `Reservation.ratePlanId` remain nullable to preserve historical and legacy Hotel/Lodge records; model and rate-plan attribution must either both be present or both absent.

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

Authenticated quote acceptance and the public guest quote/confirmation flow use server-calculated, persisted quotes. Public checkout loads eligible model-aware plans, requests an itemized quote from the server, and confirms using that quote; loading errors fail closed rather than falling back to local prices. Guest confirmation reads server-calculated folio totals and outstanding balance instead of multiplying a room base price locally. Confirmation is idempotent: repeated requests return the existing reservation. Legacy public availability is still not fully model-aware, so the final quote/write remains the authoritative eligibility check. OTA iCal events are mapped to model/rate plan and persisted for review when the feed cannot supply trusted pricing, but an operator review/acceptance interface is not yet available.

## API and authorization

Mounted behind the Accommodation Business Unit router gate:

- `GET/POST /accommodation/rate-plans`
- `PATCH /accommodation/rate-plans/:id`
- `POST /accommodation/rate-plans/:id/prices`
- `PATCH/DELETE /accommodation/rate-plans/:id/prices/:priceId`
- `PATCH /accommodation/rate-plans/:id/status`
- `POST /accommodation/quotes`
- `POST /accommodation/quotes/:id/accept`
- Property commercial policy list/create/status endpoints under `/accommodation/commercial-policies`
- Public model-aware rate-plan listing, quote, and quote-confirmation endpoints
- Durable channel event review status endpoint (operator-facing review UI remains outstanding)

Rate reads require `accommodation.rates.view`; management requires `accommodation.rates.manage`; acceptance additionally requires `reservations`. The selected property is taken from the enforced request property context. Service queries include the tenant/property, while forced RLS and database triggers independently protect tenant and branch boundaries. Changes and quote creation/acceptance are audited. Rate-plan model selection remains operational pricing authority; it does not change Owner-only strategic model activation.

## Frontend

`/dashboard/accommodation/rates` includes the branch-scoped plan editor, dated pricing and persisted quote preview, plus a Commercial Policies panel for unset-by-default currency, tax, fee, discount, cancellation and deposit rules. Public checkout offers model-aware plans and optional fees, then confirms a persisted server quote. The confirmation screen uses the returned folio. The approved palette and typography remain in place. Frontend tests and typecheck pass; the latest production build result is reported below. Manual browser acceptance remains outstanding; no browser acceptance is claimed.

## Financial and commercial limits

Commercial policy versions persist ISO currency allowlists, per-tax ADDED/INCLUDED treatment, configurable calculation order and rounding, fee rules, discount rules, cancellation terms, and deposit requirements. Quote totals are server-calculated with Decimal arithmetic and snapshot the chosen active policy. Unknown policy values remain unset and do not silently create charges. Pricing currency is separate from settlement support: quote prices can use an explicitly allowed ISO currency, but confirmation blocks if the existing folio/payment ledger cannot settle it. A required deposit also blocks confirmation until a supported collection path exists. Optional fees require explicit guest selection; required fees are included by policy. These gates prevent accepting an amount the payment path cannot collect consistently.

## Verification and acceptance

- Full backend suite on the verified disposable PostgreSQL test cluster: **30 test files passed, 1 skipped; 607 passed, 10 skipped, 0 failed**. The full run included P1-C, A3b integration, commercial policy pricing, Owner portfolio, Package 1 accommodation acceptance, imports, authorization, payments and operational regressions.
- Focused accommodation/A3b/occupancy/historical-rate regression command: **5 files passed, 68 tests passed, 0 failed**.
- `npx prisma validate`: passed. Backend `npm run build`: passed. Frontend TypeScript check: passed. Frontend `bun test tests`: **163 passed, 0 failed, 1,437 assertions across 15 files**. Frontend `bun run build`: passed through client, SSR and Nitro node-server packaging after rerunning with filesystem access for Nitro's user-profile symlink trace. Vite reports an advisory that the shared client chunk exceeds 500 kB.
- The additive A3b migration was applied only to the verified disposable test database during guarded test preparation. Development and production databases were not migrated.

## Local commits

| Commit | Scope |
|---|---|
| `514f105` | Additive rate-plan schema/migration, deterministic Decimal pricing engine, and pricing unit tests. |
| `292f00b` | Quote/rate-plan services and APIs, reservation attribution and snapshots, legacy booking/OTA safety boundaries, permission/audit integration, and backend integration tests. |
| `1441fcd` | Persisted Pricing & Rate Plans frontend, navigation/capability registration, generated route tree, and frontend contract tests. |
| `f050369` | Versioned commercial policies, public quote and confirmation flow, OTA review persistence, and pricing/accounting regression updates. |
| `749ac66` | Updated this implementation report with final verification results and remaining acceptance work. |
- Security acceptance checklist: tenant/property RLS, branch mismatch, non-Hotel legacy-write refusal, quote expiration/revision, one-time acceptance, model eligibility, shared occupancy, and snapshot immutability.
- Manual browser acceptance remains required: create a plan for each of Hotel, Short-Stay, Serviced Apartment, and Extended Stay; set type/unit targets and stay restrictions; add default and seasonal weekday rules; test nightly, weekly with remainder, and monthly across a month boundary/leap February; verify quote itemization, expiry and conflict errors; test phone-width accessibility; confirm old Rooms and Hotel reservations still work and no residential rent controls appear.

## Outstanding work and A4 readiness

A3b remains partial pending manual browser acceptance and an operator-facing OTA review/acceptance workflow. Required deposits and currencies unsupported by settlement intentionally fail closed until collection and accounting support are implemented. A4 reservation amendments, extensions, moves, and auditable repricing remain out of scope. No A4 pricing lifecycle or residential tenancy ledger has been started here.

## Current implementation boundary

Plan, price, policy, quote and confirmation state is persisted through backend APIs. Public guest quote confirmation uses the selected server quote; local browser state holds only in-progress guest selections. Existing staff Hotel/Room Type booking and legacy Hotel holds remain compatible under the server Hotel gate and effective Hotel eligibility check; those records retain null model/rate-plan attribution and the trusted Room Type base rate. OTA events without trusted pricing are durably marked for review, but an operator UI to accept or reconcile them is not available yet.

No manual browser, mobile, screen-reader or authenticated role acceptance has been performed. A3b remains **PARTIAL / NOT READY FOR FULL CUSTOMER-FACING OR CHANNEL SELLING** until browser acceptance and OTA review tooling are completed. Unsupported deposits and settlement currencies are blocked safely.
