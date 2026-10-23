# Razzo — Model-Focused Operational UX Blueprint

**Status:** design proposal. "Today" columns are taken from the audit (`RAZZO_END_TO_END_ACCOMMODATION_UX_AUDIT.md`) and the worktree's own reports; "Target" columns are proposals.
**Rule that governs all five:** one shared Room-based inventory, one occupancy ledger, one payment ledger. A model changes **vocabulary, visible sections, defaults and workflows** — never the data store. The Owner selects models once; the product configures the rest.

## 1. What is common to all models

| Shared | Behaviour |
|---|---|
| Inventory | Same Rooms/Units/Buildings; a unit eligible for several models is counted once |
| Availability | One occupancy ledger; overlap rejected by the database |
| Pricing | Rate plan per model; server quote; immutable snapshot (Residential excluded — rent is not a rate plan) |
| Payments | One Payment record type; guest bill (folio) for stays; separate rent ledger for residential |
| Roles | Capability-derived navigation; branch-scoped |
| Honesty | A model without a working workflow shows **Coming soon** and cannot be sold |

## 2. How the experience adapts automatically

| Choice made once by the Owner | Automatically changes |
|---|---|
| Models selected | Nav sections, labels (*Rooms / Apartments / Units*; *Guests / Tenants*), defaults, setup-guide steps, booking-flow variant, report set |
| Only one model | The product feels dedicated to it — no mention of the others |
| Several models | A small **model chip** filters Today, Bookings, Prices and Reports; "All" is the default |

## 3. The five models

### 3.1 Hotel / Lodge

| | |
|---|---|
| **Who** | Staffed front desk; rooms sold nightly; daily housekeeping |
| **Vocabulary** | Rooms, guests, check-in/out, folio → "guest bill" |
| **Setup** | Room types → Rooms (bulk) → nightly price per type → open |
| **Booking** | Dates → available rooms + price → guest → confirm → payment. Public widget, OTA calendar sync, walk-in |
| **Arrival / stay** | Front Desk Today → check in (READY gate) → add charges → check out (zero-balance gate); housekeeping board |
| **Billing** | Per-stay guest bill, per-night snapshot lines |
| **Roles** | Front Desk, Reservations, Housekeeping, Maintenance, Accounting, Manager |
| **Nav** | Today · Bookings · Rooms · Prices · Guests · Housekeeping · Payments · Reports |
| **Today's status** | **Operational** (retained legacy hotel flows). Missing: amend/move/extend, room-readiness alerts, OTA conflict queue (A4) |
| **Biggest UX gap** | Reachability: Rooms/Prices screens blocked by C1; Reservations gated off if Hotel isn't the enabled model (H5) |

### 3.2 Short-Stay / Holiday Rental

| | |
|---|---|
| **Who** | Self-managed furnished apartments/homes, often unattended |
| **Vocabulary** | Properties/Units, bookings, guests, **arrival instructions**, turnover |
| **Setup** | Unit (furnished) → nightly + cleaning-fee price → check-in instructions → access method |
| **Booking** | Public-first: dates → unit → quote (with fee) → pay/deposit → confirmation message with arrival details |
| **Arrival / stay** | **Arrival instructions** (key/lock code released at the right time), guest messaging, **turnover cleaning task** generated at checkout |
| **Billing** | Guest bill with required cleaning fee; deposit if policy configured |
| **Roles** | Reservations, Housekeeping (turnover queue), Maintenance, Manager |
| **Nav** | Today (arrivals, turnovers) · Bookings · Units · Prices · Messages · Cleaning · Payments |
| **Today's status** | **Pending.** Quote and booking back-end exists (A3b) with model attribution; workspace shows eligibility counts only; turnover, access handover and messaging not built (A4); public path blocked unless Hotel is the only model (`MODEL_QUOTE_REQUIRED`) |
| **Biggest UX gap** | The whole stay workflow; and the public booking widget cannot yet sell it |

### 3.3 Serviced Apartment

| | |
|---|---|
| **Who** | Furnished apartments, light reception, scheduled housekeeping, nightly to monthly |
| **Vocabulary** | Apartments, residents/guests, **housekeeping schedule**, extra services |
| **Setup** | Apartment types → price (nightly/weekly/monthly) → service package (e.g. cleaning twice a week) |
| **Booking** | Dates → apartment → quote → guest → confirm |
| **Arrival / stay** | Apartment-ready check → arrival → **recurring cleaning schedule** → additional services (laundry, transport) charged to the guest bill → **extend stay** |
| **Billing** | Guest bill with weekly/monthly proration; extension reprices (A4) |
| **Roles** | Front Desk (light), Housekeeping (schedule), Manager, Accounting |
| **Nav** | Today · Bookings · Apartments · Prices · Services · Housekeeping · Payments |
| **Today's status** | **Pending.** Pricing exists; scheduling, extension, additional-service posting missing (A4/A7) |
| **Biggest UX gap** | Service scheduling and extensions |

### 3.4 Extended Stay (long hospitality stay, *not* a tenancy)

| | |
|---|---|
| **Who** | Guests staying weeks or months; hospitality terms, guest bill |
| **Vocabulary** | Stays, guests, **length of stay**, extension, **interim bill** |
| **Setup** | Units → weekly/monthly price → minimum stay → included services |
| **Booking** | Dates (long range) → unit → quote showing the weekly/monthly breakdown → guest → deposit if configured |
| **Arrival / stay** | Start-of-stay → scheduled services → **extension request** → **interim bills** (weekly/monthly) → departure |
| **Billing** | Interim statements; the guest bill remains a hospitality folio |
| **Roles** | Reservations, Front Desk, Housekeeping, Accounting, Manager |
| **Nav** | Today · Stays · Units · Prices · Interim bills · Payments |
| **Today's status** | **Pending.** Weekly/monthly pricing and quote exist; interim billing, extension, schedules not built (A4). Observed: this was the *only* model enabled on the test branch, leaving it unable to take any booking (H5/H6) |
| **Biggest UX gap** | Interim billing and extension; clear "cannot be sold yet" message |

### 3.5 Residential Rental

| | |
|---|---|
| **Who** | Landlord/leasing: tenants under an agreement, recurring rent |
| **Vocabulary** | **Tenants, units, agreement, rent due, arrears, deposit**, move-in/out. Never "guest", "folio", "check-in" |
| **Setup** | Unit → monthly rent and deposit (business-entered) → agreement terms |
| **Flow** | Applicant → agreement → deposit → move-in inspection → monthly rent invoices → payments → arrears follow-up → renewal/notice → move-out inspection → deposit reconciliation |
| **Billing** | **Rent receivable → paid → arrears** ledger; **deposit is a liability**, never revenue; collections kept apart from recognised income; payments allocated oldest-first |
| **Roles** | **Leasing/Tenancy Manager** (new), Accounting, Maintenance, Owner; PII-restricted |
| **Nav** | Today (rent due, arrears, notices) · Tenants · Units · Rent roll · Payments · Maintenance · Documents |
| **Today's status** | **Not started** (A5/A6). Setup labels it "Tenancy workflows arrive in a later package"; rate plans correctly reject it; no leasing role |
| **Dependencies** | Unresolved legal/jurisdiction decisions and client facts (per roadmap PQ/PD list) — **do not ship statutory defaults** |
| **Biggest UX gap** | Everything; and it must not be forced through the hotel front desk |

## 4. Comparison

| | Hotel | Short-stay | Serviced | Extended | Residential |
|---|---|---|---|---|---|
| Typical stay | nights | nights | nights–months | weeks–months | agreement |
| Counterparty word | guest | guest | guest/resident | guest | **tenant** |
| Price shape | nightly | nightly + fees | nightly/weekly/monthly | weekly/monthly | **monthly rent** |
| Billing record | guest bill | guest bill | guest bill | interim guest bills | **rent ledger** |
| Check-in | front desk | self/instructions | light reception | start of stay | **move-in** |
| Housekeeping | daily | turnover | scheduled | scheduled | **inspections** |
| Public self-booking | yes | **core** | yes | enquiry-led | **no** (applications) |
| Front desk needed | yes | no | light | light | **no** |
| Backend today | **operational** | quote only | quote only | quote only | **none** |

## 5. Delivery order

1. Fix reachability (C1) and honest gating so no one can enable a model that cannot trade.
2. Hotel/Lodge to full **Today / Bookings / Rooms / Prices / Payments** simplicity (it is the only working model).
3. Short-Stay (public-first), then Serviced and Extended together (shared scheduling and interim billing).
4. Residential last, after the finance/ledger design (A5/A6) and client/legal inputs.
