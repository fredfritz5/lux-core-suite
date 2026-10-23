# Hospitality Core — Accommodation Implementation Roadmap (P2-A0)

**Document D of the P2-A0 set.** Packages A0–A8 implement Docs A–C. Each package lists: reuse,
missing, backend, frontend, database, dependencies, acceptance criteria, security/data-integrity risks,
testing. The "Combining packages" section shows where packages combine and how they map onto the existing product roadmap
(`HOSPITALITY_CORE_FULL_PRODUCT_DEVELOPMENT_ROADMAP.md`, Phases 0–3) so nothing is built twice.

**Original mode:** plan only. Subsequent user approvals and implementation status are recorded below.
All migrations go through the safety wrapper (`backend/scripts/db-safety/README.md`:
`db:snapshot`, `db:migrate:status`, `db:migrate:deploy`), dev first; nothing is pushed or deployed by
these packages without a separate instruction.

**A3b status update (2026-10-22):** A local backend/UI vertical slice for property-scoped accommodation rate plans, dated pricing rules, staff quote preview/acceptance, immutable reservation price snapshots, and Hotel compatibility boundaries has passed the full backend regression, focused accommodation/A3b regressions, frontend tests, TypeScript checks, Prisma validation and production builds. It remains partial: public model-aware booking/payment, durable OTA review/mapping, commercial tax/fee/discount/deposit/currency policy and manual browser acceptance are outstanding. The additive migration was applied only to the isolated disposable test database. See `HOSPITALITY_CORE_P2_A3B_PRICING_IMPLEMENTATION_REPORT.md`; do not treat automated verification as browser acceptance or customer-facing readiness.

**UX simplification status update (2026-10-23):** A live browser audit (`RAZZO_END_TO_END_ACCOMMODATION_UX_AUDIT.md`) found that thirteen `/dashboard/accommodation/*` child routes rendered the Overview because the layout route had no `<Outlet />`. UX-0 (routing, commit `3adf4bb`) and UX-1 (branch context, commit `4944cd3`) are implemented and browser-verified; UX-2 onward is not started. **The 4001 backend used for the audit is bound to the development database, not the disposable test database** — write-based acceptance needs a separate stack. See `RAZZO_UX_SIMPLIFICATION_IMPLEMENTATION_REPORT.md` (status, evidence, continuation checkpoint) and `RAZZO_UX_SIMPLIFICATION_IMPLEMENTATION_ROADMAP.md` (package order). This is not production readiness: A3b/A4/A5/A6 remain open.

**Status update (2026-10-21):** UI-1 and UI-2 are integrated in the active branch. UI-3 has now been
implemented locally as a frontend-led extension of the canonical Rooms route, using the existing
Room records and Package 1 APIs. It has passed frontend tests, TypeScript checks, and Vite/Nitro
production packaging. Manual authenticated browser acceptance remains pending. This status supersedes the
older “not started” UI notes below for the UI-3 directory/editor work. The implementation report
`HOSPITALITY_CORE_P2_UI3_UNIFIED_INVENTORY_IMPLEMENTATION_REPORT.md` records actual scope and limits.

| UI package | Status | Notes |
|---|---|---|
| UI-1 | integrated | Setup checklist and branch-level model activation. |
| UI-2 | integrated | Buildings & Locations, assignment and setup link. |
| UI-3 | implemented locally; final package/browser acceptance pending | Unified Rooms/Accommodation Units directory, attributes, model eligibility and supported one-level composite editing; no schema change. Bulk edit is deferred pending safe backend endpoints. |

## Implementation status (updated 2026-10-19, P2 Package 1)

## Workspace architecture direction (2026-10-21 — status updated 2026-10-22)

**Implementation status (2026-10-22):** W1 is locally implemented and previously test-verified; W2 and W3 are implemented locally pending manual browser acceptance; W4 remains a partial workspace foundation. A3b now includes additive rate-plan storage, dated pricing, an authoritative quote service, staff quote acceptance, immutable rate lines, financial read integration, branch-authorized APIs, and a local Pricing & Rate Plans screen. A3b remains partial: public model-aware booking/payment, durable OTA event review, unresolved taxes/fees/discount/deposit/currency policy, and browser acceptance are open. Automated frontend verification, TypeScript checks, Prisma validation and production builds pass. See `HOSPITALITY_CORE_P2_A3B_PRICING_IMPLEMENTATION_REPORT.md` for detailed implementation, verification, commercial decisions, and limits. No pilot data, push, merge, or production deployment has occurred.

The Owner-exclusive Accommodation Setup decision supersedes earlier A0/UI-plan statements that model activation was “Owner/GM by default” or that all setup belonged in the Branch workspace. See the proposed details in:

- `HOSPITALITY_CORE_ACCOMMODATION_WORKSPACE_ARCHITECTURE_RECONCILIATION.md`
- `HOSPITALITY_CORE_ACCOMMODATION_WORKSPACE_UX_BLUEPRINT.md`

The target sequence was W1 Owner setup and authorization correction, W2 shared overview and model-aware navigation, W3 inventory reconciliation, W4 staged model workspaces, then W5 integration and manual acceptance. W1 is implemented locally; W2 and W3 are implemented locally; W4 is partial. Keep `/dashboard/rooms`, Room/RoomType data, existing hotel operations, occupancy constraints, payments, and branch/tenant isolation intact.

W1 now enforces verified business-Owner authority for organization defaults and property overrides, supports audited reset to inheritance, and separates unit eligibility from strategic model activation. Server-derived readiness and transaction-time gates for incomplete models remain outstanding; legacy model configuration must not grant Owner authority.

The detailed W1-W5 package criteria remain below. W1-W4 implementation was authorized by later user instructions. The current delivery status and acceptance gaps are recorded near the top of this document; W5 remains open until automated integration and manual browser acceptance are complete.

| Package | Backend | Frontend | End-to-end acceptance | Reference |
|---|---|---|---|---|
| A0 | done (documents) | n/a | n/a | P2-A0 documents |
| A1 | **backend done**: model activation, `GET/PUT /accommodation/models`, `GET /accommodation/setup-status` (signup accommodation block not built) | not started (contract changes only) | not performed | commits `3408b50`, report `HOSPITALITY_CORE_P2_PACKAGE_1_IMPLEMENTATION_REPORT.md` |
| A2 | **backend done**: buildings, unit attributes, eligibility, composites, INV-01, INV-02 | room editor stops sending status; no new screens | API-level acceptance tests only | `3408b50` |
| A3a | **backend done**: unified ledger, single-segment stays, holds + sweeper, blocks, availability, INV-03, INV-04; `no_overlapping_reservations` kept | not started | API-level acceptance tests only | `93deaf6` |
| A3b | Backend and pricing UI implemented locally; automated verification passed | partial | isolated-test migration, full backend/frontend suites, typecheck and builds; see A3b report | public/channel integration, commercial configuration, browser acceptance |
| A4–A8 | not started or partial as recorded in completion report | not started | — | dependency on A3b and model-specific operational ledgers |

Schema existing is not counted as a feature being complete; see the report §14–16 for limitations and
deferred work.

Global rules for every package:
- Preserve: RLS on every table, `no_overlapping_reservations` until A4's planned replacement, WP-5
  gates, WP-7 snapshot, WP-8A1 authorization and grant ceiling, WP-8A2 capability layer, WP-8B audit
  and receiver trigger, PAY-01/PAY-03 hotfix behaviour, the "(unreconciled)" ADR/RevPAR labels.
- Every new table: RLS + cross-tenant test; every new route: property-scope test (cross-branch → 404);
  every state machine: transition table test; every money path: concurrency test.
- Codex worktree untouched; migration timestamps chosen after any pending Codex migration (BLK-08);
  test database coordinated (ENV-01).

---

## A0 — Architecture and pilot reconciliation  *(this delivery)*

| Field | Content |
|---|---|
| Existing to reuse | Five blueprint documents, P1 report, workbook evidence |
| Missing | Client answers PQ-01 … PQ-28 (Doc E §9); product decisions PD-A01 … PD-A18 (Doc A §13) |
| Backend / Frontend / DB | none |
| Dependencies | none |
| Acceptance | Five documents reviewed; PD-A01/02/03/04/09/12 decided; PQ-01–06 and PQ-19/20 answered before A2 starts; PQ-12–17, PQ-26 before A5 |
| Risks | Building on inferences instead of confirmed pilot facts (mitigated by Doc E's three-category separation) |
| Testing | n/a |

---

## A1 — Multi-model onboarding (original package scope; requires W1 reconciliation first)

| Field | Content |
|---|---|
| Existing to reuse | `POST /tenants` single-transaction signup (`tenantRoutes.ts`); `portal.tsx` wizard and draft persistence; `installUnit`; P1 Staff & Permissions workspace (step 8); `BulkCreateRoomsDialog`; capability-gated nav (WP-8A2) |
| Missing | Model choice, location-structure choice, resumable Setup checklist, model activation records, setup status, "enable later" path |
| Backend | `AccommodationModelActivation` service + `GET/PUT /accommodation/models`; per-model settings Zod schemas; `GET /accommodation/setup-status`; optional `accommodation` block in `POST /tenants` (validated, same transaction); fallback "no rows ⇒ HOTEL_LODGE"; disable refused while future commitments exist (after A3 ledger) |
| Frontend | Existing UI-1 checklist is branch-context today and requires Owner relocation/split under W1 before further extension. Strategic model choice belongs in Owner Portfolio; branch staff use shared inventory and operational readiness. Any signup model sub-step remains a separate product decision and must not bypass Owner-only model changes after account creation. |
| Database | `accommodation_model_activations` (+RLS, partial unique for tenant-wide); data step inserting HOTEL_LODGE for every existing Accommodation installation |
| Dependencies | A0 decisions PD-A01, PD-A02, PD-A09; A2 for steps 3–5 (buildings/units/eligibility); A3 for step 6 (rates) |
| Acceptance | W1 authority and readiness gates take precedence: (1) only the authenticated Owner can change the organization model portfolio or a property override; (2) a GM retains scoped daily operations and does not lose inventory/reservation rights; (3) an existing tenant keeps Hotel/Lodge fallback and existing reservations unchanged; (4) a model with blocking commitments cannot be disabled; (5) an enabled-but-incomplete model cannot accept unsupported transactions; (6) every activation/configuration change is audited. |
| Risks | Signup model choice can conflict with Owner-exclusive authority if it creates/activates models after account creation; “active” can be mistaken for “ready”; branch override semantics are not reversible through today's API. |
| Testing | Signup integration test (with/without block), backward-compat test on an existing-tenant fixture, RLS test, audit assertion, frontend capability tests for new nav, 375 px browser checklist |

---

## A2 — Location and inventory architecture

| Field | Content |
|---|---|
| Existing to reuse | `Property` (branch, authorization, subscription count); `Room` / `RoomType`; room routes in `accommodationPropertyRoutes.ts`; `assertBranchLimit`; Import-I `ROOMS` sheet for preview |
| Missing | Buildings with addresses; unit kind, furnishing, bedrooms/bathrooms; composite/parent units; eligibility per model; same-property validation of room type (INV-01); safe room status writes (INV-02) |
| Backend | Building service/routes; room create/update extended; INV-01 and INV-02 fixes; eligibility routes; composite creation; inventory read APIs include building/eligibility |
| Frontend | Buildings management; Units page (label switches Rooms/Units per UX-02); bulk create with building/floor/kind/furnishing; eligibility matrix; composite letting action |
| Database | `buildings`; `rooms` + `buildingId`, `unitKind`, `furnishing`, `bedrooms`, `bathrooms`, `parentUnitId`, `isSellable`, `accessInstructions`; `unit_model_eligibility`; composite FKs/guard triggers for same-property consistency; data step: HOTEL_LODGE eligibility for every existing room |
| Dependencies | A0 (PQ-01–06), PD-A03 (counting unchanged) |
| Acceptance | All six scenarios in Doc A §5.1 representable; ten scattered apartments = 1 property + N buildings, consuming one plan slot; a room cannot reference another property's room type or building (DB-enforced); room status cannot be PATCHed outside the state machine; existing rooms unchanged in every existing screen |
| Risks | INV-02 removal may break a UI path that relied on direct status PATCH (enumerate callers first: `dashboard.rooms.tsx`); access instructions are sensitive (restricted read) |
| Testing | RLS + cross-branch tests for buildings/units; constraint tests (cross-property building/room type rejected at DB level); migration backfill counts; existing room/reservation suites green |

---

## A3 — Pricing and unified availability

Split into **A3a (occupancy core)** and **A3b (pricing)**; A3a is recommended to ship with A2.

| Field | Content |
|---|---|
| Existing to reuse | Exclusion-constraint approach (`no_overlapping_reservations`), 23P01 translation, `withRoomLock`, `pg_advisory_xact_lock` pattern (`paymentService.assertReservationPayable`), WP-7 snapshot and `getEffectiveRoomRate`, `findAvailableRoomIds` / `createPublicReservation`, OTA poller, `flagOutOfOrder` + `MaintenanceTask` |
| Missing | Unified ledger across commitment kinds; holds; date-ranged blocks; date validation (INV-03); availability consistent with constraint (INV-04, DEF-10); rate plans, seasonal/DOW/occupancy prices, fees, deposit policy, cancellation policy; per-night snapshot; OTA conflict queue and cancellation detection (DEF-09, GAP) |
| Backend | **A3a:** `unit_occupancy` + triggers, segments (single segment per reservation), holds (+ sweeper), blocks, `UnitNotAvailableError`, advisory per-unit lock, availability service reading the ledger, date validation in every booking path. **A3b:** rate plan/price/fee/policy services, quote service, rate lines written at booking, folio reads lines (fallback unchanged), public hold→confirm when guarantee required, OTA conflict records |
| Frontend | Availability grid/list; holds and blocks UI; Rates pages (simple + advanced); quote panel in reservation creation; OTA conflicts list |
| Database | `unit_occupancy` (daterange, EXCLUDE, CHECK non-empty), `reservation_stay_segments`, `inventory_holds`, `inventory_blocks`, `reservations` CHECK `checkOut > checkIn` (after a violation scan) and new columns (`operatingModel`, `ratePlanId`, `adults`, `children`, `notes`, guarantee, cancellation fields); `rate_plans`, `rate_plan_room_types`, `rate_plan_prices`, `fee_definitions`, `cancellation_policies`, `reservation_rate_lines`, `ota_conflicts`; backfill segments + ledger rows for active reservations |
| Dependencies | A2; PD-A04, PD-A06, PD-A07, PD-A08; D-A11 (resolved by blocks), D-A13 (fees), D-A14 (OTA scope) |
| Acceptance | (1) Concurrent attempts on one unit-night: exactly one succeeds, at DB level, for every combination of reservation/hold/block/tenancy row (tenancy rows exercised via fixture until A5); (2) zero-night and inverted ranges rejected with 400 and by DB CHECK; (3) availability, public booking and constraint agree on CHECKING_IN and OOO; (4) expired hold never blocks a booking; (5) legacy reservations' folios unchanged to the cent; (6) new bookings snapshot per-night lines and later price edits never change them; (7) OTA overlaps appear in a queue, never silently dropped |
| Risks | **Highest-risk package with A4**: trigger bugs could block valid bookings or (worse) miss a row — mitigated by keeping the old constraint in parallel and a nightly consistency query (every blocking reservation night has a ledger row); Prisma lacks range types (use `Unsupported` + raw SQL behind one repository module); hold sweeper failure (writer-path expiry covers it) |
| Testing | Real-DB concurrency tests (parallel transactions, not mocks) for every kind pair; property-based tests for date arithmetic and proration; backfill dry-run on dev with counts; folio regression snapshot for existing reservations; RLS tests for every table; public flow tests including hold expiry |

---

## A4 — Short-stay and extended-stay operations

| Field | Content |
|---|---|
| Existing to reuse | `transitionReservation` compare-and-swap, READY gate, zero-balance gate, `markOccupied`/`markDirty`, front desk page, housekeeping board, `WorkAssignment`, `GuestServiceRequest`, guest portal |
| Missing | Amend, extend, early departure, pre-arrival room assignment, room move (multi-segment), self check-in arrivals, turnover queue, scheduled cleans for serviced/extended stays, interim billing for long stays, cancellation reasons/fees, no-show charges, walk-in without email (D-A10) |
| Backend | Amend/extend/shorten/move services over segments (ordered unit locks), rate override with reason, turnover/scheduled-clean task generation from the ledger, interim folio statements for extended stays, cancellation policy evaluation; **replace `no_overlapping_reservations` with the ledger constraint in the same migration that enables multi-segment stays** (after the verification query) |
| Frontend | Front desk: amend/extend/move/early departure; self check-in arrivals list; housekeeping turnover queue grouped by building; extended-stay statement view |
| Database | segments multi-row; reservation `actualCheckOutDate`; drop of the reservation-table constraint (guarded migration) |
| Dependencies | A3; PD-A05 (supersedes D-A08); D-A06, D-A10, D-A13; overlaps Product Roadmap **Phase 3** — implement as one programme (§11) |
| Acceptance | Doc 3 §1.I criteria 1, 2, 5 and 9 plus: an in-house move from an OOO room to a free unit in another building succeeds atomically; a move to an occupied unit fails with no partial change; extension into a tenancy-committed date fails naming the conflict; outlet room charges follow the guest's current room after a move |
| Risks | Dropping the reservation constraint is irreversible without a migration — rehearse on a dev snapshot; nine BU room-charge lookups depend on `Reservation.roomId` being the current room (keep it in sync, test each unit) |
| Testing | Move/amend concurrency suite (heaviest coverage in the programme); per-BU room-charge regression after a move; migration rehearsal with `db:snapshot` + `db:restore:verify` |

---

## A5 — Residential tenancy operations

| Field | Content |
|---|---|
| Existing to reuse | `Guest` (person record), `IdType`, `MediaAsset` (documents, photos), `Payment` + Razzo Pay + receiver attribution, `orderSettlementRegistry` (settlement handler), refund authority pattern, audit log, outbox notifications, `MaintenanceTask`, guest portal shell, ledger (A3) for occupancy |
| Missing | Tenancy agreement, parties/KYC, rent terms and increases with basis, recurring charges, invoices, allocations, arrears aging, deposits, notices, renewals, inspections, deposit reconciliation, final balance, jurisdiction profile, resident portal |
| Backend | Tenancy state machine + services; invoice run job (idempotent, per property business date — interim: property-local midnight until Phase 2 business date); allocation service under per-tenancy advisory lock; settlement handler for `referenceType = tenancy`; notice/renewal/termination; inspections; reconciliation proposal (approval via Phase 2 engine — interim: two-person rule with `deposits.release`); portal access by active tenancy |
| Frontend | Leasing workspace (tenancies, rent roll, arrears, notices, inspections, deposits); new-tenancy wizard; collection desk; resident portal pages |
| Database | `residential_tenancies`, `tenancy_parties`, `tenancy_rent_terms` (EXCLUDE on effective ranges), `tenancy_recurring_charges`, `tenancy_notices`, `tenancy_invoices` + lines, `payment_allocations`, `tenancy_ledger_entries` (append-only grants), `unit_inspections` + items, `jurisdiction_profiles`; ledger trigger for tenancies |
| Dependencies | A3a (ledger), PD-A09, PD-A10, PD-A11, PD-A13, PD-A14, PD-A15, PD-A18; PQ-12–17, PQ-26; **Phase 0 PAY-02 fix before gateway rent collection** (cash-only collection can precede it); legal review of jurisdiction defaults |
| Acceptance | (1) A tenancy cannot start on dates with any reservation/hold/block; (2) monthly invoices generated exactly once per period even if the job runs twice; (3) a partial payment allocates oldest-first and leaves a correct balance; an overpayment becomes credit; (4) a rent increase requires a basis and is audited; no automatic escalation; (5) notice shortens the ledger and frees the unit after the end date; (6) deposit deductions require a second authorised person; deposit never appears as revenue; (7) final statement balances to zero or a recorded write-off; (8) a resident sees only their own tenancy in the portal |
| Risks | PII (ID numbers, employers) — restricted reads and masking (D-A03); legal mis-statement — no statutory defaults shipped; double allocation under concurrency — advisory lock + DB sum trigger; naming collision with `Tenant` (organization) — never use "Tenant" for residents in code |
| Testing | Ledger property tests (sum of entries = statement), idempotency tests for invoice run, allocation concurrency tests, settlement-handler tests reusing the PAY-03 fixtures, RLS/cross-branch tests, portal isolation tests |

---

## A6 — Payments, cross-unit integration and accounting

| Field | Content |
|---|---|
| Existing to reuse | `Payment`, `refundPayment` CAS and BU refund map, `assertRefundAuthorized`, WP-8B audit, `getManagementSummary` "Collected" basis, `Expense`, Phase 2 plans (approval engine, cashier session, receipts, business date, charge-to-room contract) |
| Missing | Deposits for hospitality guarantees, partial refunds (GAP-F04), refunds/reversals of allocations, receipts for rent, charge-to-tenancy-account (PD-A17), expense attribution to building/unit, accounting export of rent/deposit/long-stay lines |
| Backend | Deposit payments + liability ledger for reservations; refund of deposits and credits through existing refund authority; allocation reversal on refund; receipt numbering (DEC-07); charge-to-account target extension (after Phase 2 charge-to-room service); `Expense.buildingId/roomId` |
| Frontend | Deposit panels on folio and tenancy; refund request (Phase 2 UI); receipts; Accountant views |
| Database | `expenses` + `buildingId`, `roomId`; deposit ledger accounts for reservations (reuse tenancy ledger pattern or a small `reservation_deposit_entries`) |
| Dependencies | **Phase 0** (PAY-02), **Phase 2** shared services; A3b (deposit policy), A5 |
| Acceptance | Deposits counted in cash collected and in deposits held, never in revenue; a refunded rent payment reverses its allocations and reopens the invoice; partial refund (if approved) reflected in all revenue queries (WF-09 risk); expenses reportable per building |
| Risks | Partial refunds change every query filtering `status = "COMPLETED"` (Phase 2 risk); duplicating Phase 2 services inside Accommodation — **forbidden**, consume them |
| Testing | Money-path concurrency tests; revenue-query regression suite across all units; audit assertions |

---

## A7 — Role-specific operational workspaces

| Field | Content |
|---|---|
| Existing to reuse | WP-8A2 capability layer (route registry, landing, nav, `ACTIONS`), P1 workspaces (Owner portfolio, `/dashboard/manage`, Branch Manager), custom roles UI, grant ceiling, `LEGACY_IMPLIED_RESOURCES` |
| Missing | New `accommodation.*` keys (Doc A §10.2), templates (Reservations Agent, Front Office Cashier, Leasing/Tenancy Manager, Maintenance Technician), task-first workspaces per Doc C §6 |
| Backend | Catalog additions with legacy implications (inventory/rates/stays keys) and explicit-only tenancy/deposit keys; route gates switched to the new keys package by package; templates seeded for new tenants and offered to existing ones (D-P04/REC-04) |
| Frontend | Workspaces in Doc C §6; capability tests per workspace |
| Database | none (keys are text; RolePermission rows) |
| Dependencies | Product Roadmap **Phase 1** (templates, key splits, multi-role WP-8C) for the full version; **does not assume** Codex BU role-scope enforcement; GAP-P1-04 Branch Manager template (D-A01/D-P02) |
| Acceptance | No existing role loses access (legacy implication tests); Housekeeping sees availability without guest data; a Leasing manager cannot take hotel payments unless granted; every workspace verified at 375 px and desktop |
| Risks | Key mis-mapping locks users out — per-role smoke tests, feature flag; implied keys cannot be unticked (DEF-16/OPS-04) — avoid implications for sensitive tenancy keys |
| Testing | Permission matrix tests (role × route), frontend capability tests, browser checklist per workspace |

Delivery note: A7 is **not** a separate big-bang release — each of A1–A6 ships its own workspace slice
with its keys; A7 consolidates templates and the cross-model overview.

---

## A8 — Reporting, migration and acceptance

| Field | Content |
|---|---|
| Existing to reuse | `reportingService` (dashboard, accommodation sales, management summary), `CollectedBasisNote`, export service, Import-I validation/preview engine (`imports/*`), safety wrapper |
| Missing | Separated metrics (Doc A §11.1), approved definitions (PD-A16) closing DEF-04/GAP-F10, rent roll/arrears/deposits/long-stay reports, collected-vs-recognised, import with **commit** for units, tenancies and opening balances, pilot acceptance |
| Backend | New report endpoints (Doc B §7.2); only after PD-A16 approval, replace the unreconciled ADR/RevPAR computation and remove the label in the same change; import domains for units/eligibility, tenancies, rent terms, opening balances (approval-gated, `OPENING_BALANCE` entries with source note) |
| Frontend | Accommodation reports by model; Accountant views; import wizard extensions |
| Database | none or small (report materialisation only if performance requires) |
| Dependencies | A3–A6; PD-A16; Phase 2 business date (DEC-19) for daily figures; pilot answers PQ-14, PQ-23, PQ-26 |
| Acceptance | ADR/RevPAR use nightly room revenue only; monthly rent never appears in room-night metrics; rent billed − collected = arrears change reconciles to the ledger; deposits held equals deposit ledger balance; pilot opening balances imported only from client-signed figures; end-to-end pilot scenarios (Doc E §8) pass in a browser |
| Risks | Changing KPI definitions alters numbers Owners already see — release notes and side-by-side period; importing unverified arrears creates false debts (Doc E I-RENT-5) |
| Testing | Report reconciliation tests against ledger fixtures; import validation tests with the pilot's real layouts (anonymised fixtures only — no real PII in the repo); acceptance script |

---

## Combining packages and aligning with the product roadmap

| Combination | Why | Result |
|---|---|---|
| **A2 + A3a (+ A1 backend)** | Every model depends on the unit hierarchy and the occupancy ledger; both are pure data-integrity work with no money flows | **First package** (see "Recommended first implementation package") |
| A1 UI after A2 | Onboarding steps 3–5 write A2 data | Ship as soon as A2 APIs exist |
| A3b + early A4 | Rate lines are needed by amend/extend | One "pricing + amend" release |
| **A4 ≡ Product Roadmap Phase 3 (hospitality items)** | Phase 3 already lists amend, move, extension, deposits, rate plans, OOO availability, OTA conflicts | Run as one programme; do not plan Phase 3 separately |
| **A6 ⊂ Product Roadmap Phase 2** | Approval engine, cashier, receipts, business date, charge-to-room, partial refunds are shared services | Accommodation consumes them; no Accommodation-only copies |
| A7 distributed | Each package ships its workspace and keys | Final consolidation only |
| A5 can start in parallel with A4 | Different tables; both depend only on A3a | Two streams after A3a, if staffed |

Sequencing:

```
A0 ─► [A2 + A3a + A1-backend] ─► A1-UI ─┬─► A3b ─► A4 (= Phase 3 hospitality)
                                        └─► A5 (cash collection) ──► A5 gateway collection
Phase 0 (PAY-02) ───────────────────────────────────────────────────┘
Phase 2 shared services ─► A6 ─► A8 ◄─ PD-A16
Phase 1 templates/multi-role ─► A7 consolidation
```

---

## Historical first-package recommendation (completed; not the next package)

The original recommendation was **"A2 + A3a": Location & inventory architecture with the unified occupancy ledger core** (plus the A1 model-activation table and API, backend only). Package 1 is now reported as implemented; UI-1/UI-2 are integrated and UI-3 is locally implemented with manual browser acceptance pending. This section is retained as historical rationale, not as an instruction to restart A2/A3a.

Scope: Buildings; unit attributes, composite units and eligibility; INV-01/INV-02 fixes; model
activation records with HOTEL_LODGE backfill; `unit_occupancy` with its exclusion constraint and
triggers; single-segment stays with backfill; holds and maintenance blocks; INV-03 date validation and
CHECK constraint; availability service reading the ledger (INV-04/DEF-10); the existing reservation
constraint kept in parallel. No pricing, no tenancy, no money-path change.

Why first: it is the foundation every model needs; it closes real integrity gaps found in this audit
(INV-01, INV-03 in particular); it does not depend on PAY-02 or Phase 2; and it is where regression risk
is highest, so it should be built and tested while the change surface is smallest.

The current next decision is approval of W1–W5 below, followed by a separate implementation instruction. No package is marked complete by this design update.

---

## W1-W5 Workspace reconciliation packages (acceptance criteria and sequencing)

These packages reorganize access to the existing Accommodation core; they do not replace A3b–A8 dependencies or mark unfinished model workflows complete. The design assignment itself was planning only; subsequent user instructions authorized W1-W4 implementation. Use the current status update near the top of this document for delivered work and pending acceptance. Do not treat the W4 workspace foundation as completion of its dependent model workflows.

### W1 — Owner setup and authorization correction

| Field | Plan |
|---|---|
| Dependencies | Approval of both reconciliation documents; agreement on model readiness and property override reset semantics. |
| Likely files | Frontend `capabilities/route-registry.ts`, `actions.ts`, `role-nav.tsx`, Owner portfolio routes, new Owner Accommodation setup route, existing UI-1 route/components/tests. Backend accommodation setup routes/service, permission catalog/middleware and focused tests. |
| Backend | Explicit Owner-only check for organization defaults and property overrides; tenant identity from verified session; property resolution through existing property-context chain; clear-override/inherit operation with commitment checks/audit; split delegated unit eligibility from strategic activation; return per-model readiness blockers from server. |
| Database | No migration expected for Owner guard/capability split. Persisted readiness/sign-off is excluded unless separately designed and approved. |
| Authorization | Legacy `properties` implication must never grant activation. Preserve legitimate GM/Branch Manager inventory, reservation and task rights. Owner-only power is not grantable in custom role configuration. |
| Tests | OWNER/GM/branch-scoped/custom direct API matrix; tenant/property spoof rejection; default/override/reset semantics; 403 for delegated activation; future-commitment 409; audit; hotel fallback and GM operational regression. |
| Acceptance | Setup is discoverable only in Owner Portfolio; Owner can configure default and branch overrides; branch staff retain scoped daily operations; incomplete model cannot accept unsupported transactions. |
| Risks / stop | Permission refactor locking out operators; override cannot safely reset; `ACTIVE` still mislabeled ready. Stop on any non-Owner mutation or legacy hotel regression. |

### W2 — Shared overview and model-aware navigation

| Field | Plan |
|---|---|
| Dependencies | W1 route authority, effective-model/readiness API and existing property context. |
| Likely files | `OpsShell` or focused selector, `role-nav.tsx`, capability nav/route registry, new `/dashboard/accommodation` overview, Owner portfolio links and tests. |
| Backend | Provide property-scoped summary with authoritative source, date and permission semantics; reuse existing report/task data only where verified; do not synthesize missing model data client-side. |
| Database | None expected. A summary cache/materialization would need consistency and RLS design. |
| Tests | Active-model filtering, property-switch behavior, route denial on stale/inactive model, Owner-vs-GM portfolio scope, distinct physical-unit counts and tenant/property isolation. |
| Acceptance | Overview is the branch Accommodation entry; model selector shows only active, supported and authorized models; Overview remains one click away and the mobile selector fits 375px. Unsupported metrics are labeled unavailable, not zero. |
| Risks / stop | Existing Owner occupancy status is not cross-model occupancy; incomplete arrival/tenancy aggregates. Stop on fabricated zeros or branch data leakage. |

### W3 — Inventory interface reconciliation

| Field | Plan |
|---|---|
| Dependencies | UI-3 manual acceptance, UI-2 building contracts, W1 eligibility authorization and W2 navigation. |
| Likely files | `dashboard.rooms.tsx`, Accommodation Unit Sheet, Room Type form, Buildings route/form, API types, route aliases and UI tests. |
| Backend | Only additive history/effective-date or commitment-summary APIs where required. No client-side availability inference. Preserve existing Room endpoints and DB constraints. |
| Database | None for presentation-only changes; separately design any new persistence. |
| Tests | Room Type CRUD, legacy bulk creation, eligibility, composite occupancy, building/property validation, room status transitions, hotel reservations/Housekeeping/maintenance, permissions, 375px and keyboard checks. |
| Acceptance | Shared Units, Unit Types and Buildings are discoverable; `/dashboard/rooms` remains valid; one physical record serves all model views; model eligibility is not claimed as availability. |
| Risks / stop | Breaking legacy route/data, duplicate inventory, composite count/availability errors. Stop on any lost hotel workflow or property mismatch. |

### W4 — Model-focused operational surfaces

| Field | Plan |
|---|---|
| Dependencies | W1–W3 plus backend feature packages: A3b/A4 for Short-Stay, Serviced Apartment and Extended Stay; A5/A6 for Residential Rental. |
| Likely files | New model-focused routes/components and incremental updates to current Front Desk, Reservations, Housekeeping and Maintenance pages. Implement one backend-ready model slice at a time. |
| Backend | Hotel: model-attributed reservations and A3b/A4 lifecycle. Short-Stay: pricing/hold/confirmation/turnover/channel boundary. Serviced Apartment: service package and scheduled services. Extended Stay: terms, extensions and interim billing. Residential: tenancy, rent ledger, deposits, notices and resident access. |
| Authorization | Explicit per-operation keys, property context, PII rules and audit. Residential tenancy/rent/deposit keys are new and explicit-only. |
| Database | Follow the reviewed A3b/A4/A5/A6 migration plans; keep legacy no-overlap constraint until A4 verification and preserve occupancy exclusion/RLS. |
| Tests | Concurrency, eligibility-at-booking, model attribution, date boundaries, transaction/payment integrity, RLS, role and full existing-hotel regression. |
| Acceptance | Show operational controls only where backend transaction/readiness gates exist. Residential remains visibly unavailable until A5/A6 acceptance. |
| Risks / stop | False readiness, duplicate occupancy, financial blending, legal/privacy gaps. Stop if a model bypasses ledger, readiness or payment safeguards. |

### W5 — Integration and manual acceptance

| Field | Plan |
|---|---|
| Dependencies | Delivered W1–W4 slices, underlying A3b/A4/A5/A6 contracts, and a safe synthetic test tenant with representative roles. |
| Likely files | Focused regressions, accessibility/responsive fixes, implementation and acceptance reports, this roadmap. |
| Backend | Fix verified integration defects; confirm audit, property scoping and readiness. No production configuration changes. |
| Database | No migration by default; any required change receives its own safety review, snapshot and explicit authorization. |
| Tests | Relevant frontend/backend suites, typecheck/build, direct API role matrix, tenant/property isolation, occupancy concurrency, payment regression, keyboard/screen-reader/reduced-motion, desktop/tablet/375px and manual browser flows. |
| Acceptance | User manual browser test is recorded separately. Automated checks or a screenshot do not count as browser acceptance. |
| Risks / stop | Incomplete role fixtures or unsafe real data. Do not use pilot/client data or production for acceptance. |

### Cross-package release gates

1. Do not begin W1 until both reconciliation documents are approved.
2. UI-3 build/test success is not manual acceptance and does not alone authorize A3b; follow UI-3 report preconditions.
3. Do not import pilot data or use production data for model/setup/role/booking acceptance.
4. Push and deployment are outside W1–W5 and require separate instruction.
5. Preserve existing Rooms, hotel reservation/availability, Housekeeping, Front Desk, building, composite, Business Unit, subscription, payment, tenant and property-isolation behavior at every stage.
