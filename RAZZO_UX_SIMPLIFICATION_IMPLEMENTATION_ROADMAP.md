# Razzo — UX Simplification Implementation Roadmap

**Status:** proposal; no package is started. Packages are ordered by dependency. They **simplify and connect existing functionality** — no package rebuilds a working system. Finding IDs refer to `RAZZO_END_TO_END_ACCOMMODATION_UX_AUDIT.md`.

**Global rules for every package** (from the worktree roadmap, retained): RLS on every table; branch-scope test (cross-branch → 404); every money path gets a concurrency test; keep `no_overlapping_reservations`/occupancy constraints, Owner-only model authority, quote snapshots and the payment compare-and-swap logic; migrations only through `db:*` safety scripts on the disposable DB first; no push/deploy without separate instruction; no pilot data in tests.

## Priority groups

| Group | Meaning | Packages |
|---|---|---|
| **1 — Before pilot onboarding** | Without these an Owner cannot finish setup or sell | UX-0, UX-1, UX-2 |
| **2 — Owner understandable** | Setup and vocabulary | UX-3, UX-4, UX-5 |
| **3 — Operations simpler** | Daily work | UX-6, UX-7 |
| **4 — After first production acceptance** | Completeness | UX-8, UX-9, UX-10 |
| **5 — Missing core capabilities** | A3b/A4/A5/A6 | UX-11 … UX-13 |

```
UX-0 ─► UX-1 ─► UX-2 ─┬─► UX-3 ─► UX-4 ─► UX-5
                      ├─► UX-6 ─► UX-7
                      └─► UX-8 (needs Phase-2 receipts) ─► UX-9
UX-10 (import) after UX-4;  UX-11 (A4) ─► UX-12 (A5) ─► UX-13 (A6 + residential)
```

---

## UX-0 — Make shipped screens reachable (CRITICAL C1, H5)

| | |
|---|---|
| **Features** | Add `<Outlet />` to the `dashboard.accommodation` layout (render the Overview only on the index route, e.g. via an index child); every child route shows its own screen; 403/gate redirects show an explaining notice ("Reservations need the Hotel & Lodge model to be active here") |
| **Reuse** | The fix already applied to `dashboard.owner.tsx`; `AccommodationWorkspace`; existing toast/notice components |
| **Backend** | None |
| **Frontend** | `dashboard.accommodation.tsx` (+ new index route); gate-redirect handler |
| **Security/financial** | Route and capability gating unchanged; server gates stay authoritative |
| **Tests** | Route test: each of the 13 child URLs renders its own `h1` (would have caught C1); denied-route test shows message, not blank |
| **Manual acceptance** | Visit all 13 URLs at 1440 and 375 px; Units/Buildings/Unit Types/Eligibility/Rates/five model pages all load |
| **Risks** | Child pages never ran in a browser (the units component is proven via `/rooms`; Buildings/Rates/Eligibility forms are **untested live** and may reveal further defects) — budget a defect pass |

## UX-1 — One branch context (H1, H2, H3)

| | |
|---|---|
| **Features** | A single source of truth for the selected branch; *Enter branch* sets it and routes to Today; visiting owner pages no longer silently clears it (a visible "Business view / Branch view" state); single-branch businesses auto-select and hide switcher + *Enter a branch*; mobile header gets a branch chip |
| **Reuse** | `PropertyProvider`, `use-property-context`, `landingForBranch`, `OpsShell` |
| **Backend** | None |
| **Frontend** | `OpsShell` header, `post-auth-routing`, owner pages, drawer |
| **Security** | Branch is still server-enforced via `x-property-id`; do not let a stale selection widen scope |
| **Tests** | Context tests: enter → switcher + nav in sync; owner page visit preserves/declares state; single-branch auto-select; 375 px switcher visible |
| **Manual** | Owner with 1 and 2 branches; deep link to a branch page; phone |
| **Risks** | Branch-restricted roles must keep fail-closed behaviour on zero/many branches |

## UX-2 — Honest model availability and readiness (H6, H5, M6)

| | |
|---|---|
| **Features** | Models without a working workflow show **Coming soon** and cannot be switched on for selling; contradiction between organization default and branch override removed (single-branch hides the override concept); server-derived **Open for bookings** readiness with named blockers; audit rows name the model |
| **Reuse** | `setup-status`, W1 owner service, `STEP_STATUS` ("Coming in a later update"), Hotel gate |
| **Backend** | Per-model `sellable` flag from a code-level capability table; readiness gate at booking time; audit message enrichment (**no migration expected**) |
| **Frontend** | Model cards, readiness panel |
| **Security** | Owner-only authority and commitment checks unchanged |
| **Tests** | Cannot activate a non-sellable model for selling; readiness blockers; audit text; hotel regression |
| **Manual** | Owner enables/disables each model; verifies the blocker text |
| **Risks** | Existing tenants that already enabled non-Hotel models — migrate their state to "enabled, not sellable" without data loss |

## UX-3 — Guided Setup and simplified registration (H8)

| | |
|---|---|
| **Features** | 3-step registration; account first, plan after; no required branch email; Accommodation-first; server/`localStorage` draft; remove developer text; new `/dashboard/setup` guide with 6 cards and a resumable banner |
| **Reuse** | `portal.tsx`, `POST /tenants`, `setup-status`, `SetupPanels`, `BulkCreateRoomsDialog` |
| **Backend** | `POST /tenants` accepts the reduced payload with defaults (branch email = owner email); optional accommodation-model block (A1 deferred item) applied in the same transaction **only if Owner-created at signup**; extend `setup-status` |
| **Frontend** | `/portal`, `/dashboard/setup`, Owner Home banner |
| **Security** | Owner-only activation preserved (signup creates the Owner); password rules unchanged; trial creation unchanged |
| **Tests** | Signup integration with/without model block; defaults; resume after refresh; RLS |
| **Manual** | New business end-to-end at 375 px |
| **Risks** | Plan-limit validation moves after account creation; ensure limits are still enforced server-side |

## UX-4 — Language, naming and navigation (M1–M5, L1–L3)

| | |
|---|---|
| **Features** | One glossary (Business/Property/Branch rules; model names exactly "Hotel / Lodge, Short-Stay Rental, Serviced Apartment, Extended Stay, Residential Rental"); single product name; branch menu ≤ 8 for accommodation-only; model descriptions on the page; consistent page titles |
| **Reuse** | `accommodation-taxonomy.ts` (already central), `role-nav`, capability nav |
| **Backend** | Mirror labels in the server catalogue (`accommodationModels.ts`) and BU nav definitions |
| **Frontend** | Taxonomy, nav, copy |
| **Security** | None (labels only); keep capability filtering |
| **Tests** | Snapshot tests for labels; nav-by-role matrix |
| **Manual** | Copy review with a non-technical owner |
| **Risks** | Label changes must not alter enum values or API contracts |

## UX-5 — Units in one screen (Journey 4)

| | |
|---|---|
| **Features** | Quick add ("12 × Standard room"), inline table, optional advanced drawer (building, furnishing, composite, per-model eligibility), eligibility pre-ticked from chosen models, buildings created on demand |
| **Reuse** | `AccommodationUnitSheet`, `BuildingFormSheet`, `BulkCreateRoomsDialog`, taxonomy inference |
| **Backend** | Safe bulk-create endpoint with type creation in one transaction (the roadmap records bulk-edit as deferred "pending safe backend endpoints") |
| **Frontend** | Units route; Types/Buildings/Eligibility become sections, not separate pages |
| **Security** | INV-01/INV-02 same-property rules, composite/occupancy constraints, `accommodation.inventory.manage` split from Owner model activation |
| **Tests** | Bulk create atomicity; same-property validation; eligibility defaults; existing Rooms/hotel regression |
| **Manual** | Usability test: **20-room hotel and 10-apartment owner each finish unaided** (the audit could not certify this) |
| **Risks** | Duplicate-inventory temptation — keep Room as the single record; `/dashboard/rooms` must keep working |

## UX-6 — Prices: Easy mode (H9)

| | |
|---|---|
| **Features** | Table of unit types → nightly/weekly/monthly price with live guest-price preview; generated plan name/code; advanced panel retains dated rules, restrictions and Commercial Policy; labels use plan currency; hide non-settleable currencies |
| **Reuse** | `accommodationRates.ts` API, `QuotePreview`, rate-plan/quote services |
| **Backend** | A thin "simple price" service that creates plan + default rule atomically (no change to precedence engine) |
| **Frontend** | Rates route Easy/Advanced |
| **Security/financial** | Decimal math, half-up rounding, rule precedence, snapshots untouched; **no amounts or tax rates invented**; deposits/penalties stay unset |
| **Tests** | Simple-price equals advanced equivalent quote; currency labels; precedence regression; historical snapshots unchanged |
| **Manual** | Set a nightly price in ≤ 3 actions; seasonal override via Advanced |
| **Risks** | Hidden defaults must be visible in the preview ("applies every day, from today, no end date") |

## UX-7 — Today workspace and role landings (H7, H12, M9)

| | |
|---|---|
| **Features** | `/dashboard/today` for accommodation-first tenants (arrivals, departures, in-house, to-clean, to-collect, exceptions); Management Overview shows only installed services and stops calling uninstalled-unit endpoints; role templates (Reservations, Front Desk, Maintenance; Leasing deferred) |
| **Reuse** | `reservations/operational-summary`, housekeeping board, capability landing registry, Phase-1 templates plan |
| **Backend** | Verified occupancy/arrival aggregates (the report states they are currently unavailable and must not be fabricated); permission template seeding |
| **Frontend** | Today, role-aware nav |
| **Security** | New keys explicit-only for sensitive actions; legacy implications preserved (no existing role loses access) |
| **Tests** | Role × route matrix; no-fabricated-zero test; 403-free load for single-service tenants |
| **Manual** | Front Desk, Housekeeping, Accounting sessions (needs seeded test staff; GM live check outstanding) |
| **Risks** | Locking out operators by key mis-mapping — feature flag |

## UX-8 — Receipts and payment clarity (H4, H11)

| | |
|---|---|
| **Features** | Checkout wording matches the real rail; receipt on every completed payment; clear Pending / Paid / Failed states; duplicate-attempt guard; Payments list with status filters; eTIMS-compliant receipt |
| **Reuse** | `paymentService` (CAS writes, advisory locks), `razzoPayClient`, Master POS |
| **Backend** | Receipt numbering and eTIMS integration (depends on Phase-2 shared services; **no Accommodation-only copy**) — confirm credentials/approach before building; **do not invent keys** |
| **Frontend** | Guest checkout/confirmation, Payments page |
| **Security/financial** | Webhook idempotency, no overwriting COMPLETED, refund authority, audit; collections kept apart from revenue |
| **Tests** | Money-path concurrency, webhook replay, receipt uniqueness |
| **Manual** | Sandbox payments only (never live prompts) |
| **Risks** | Compliance specifics (eTIMS) need confirmation; gateway rails change |

## UX-9 — Reservations simplification (Journey 6)

| | |
|---|---|
| **Features** | Single *New booking* flow with live availability + quote + hold; explained unavailability; model-aware public widget (lifts `MODEL_QUOTE_REQUIRED` for quoted models); walk-in without email |
| **Reuse** | Holds + sweeper, `/accommodation/quotes`, `createPublicReservation`, public rate-plan/quote/confirm endpoints |
| **Backend** | Availability that reports reasons; model-aware public availability (the report notes it is not fully model-aware) |
| **Security** | Occupancy constraint, booking-time eligibility, attribution, idempotent confirm |
| **Tests** | Concurrency (parallel bookings of one unit-night), hold expiry, eligibility at booking |
| **Risks** | Highest-risk area; keep the legacy constraint in parallel per A3 notes |

## UX-10 — Guided import with commit (H10)

| | |
|---|---|
| **Features** | Guided flow (choose → template → upload → map → review → fix → confirm → verify); **commit** for Room Types/Rooms first, then buildings, eligibility, staff; duplicate detection; verification counts |
| **Reuse** | Import-I validation/preview engine, `importJobService` |
| **Backend** | Commit step with approval gate and rollback by import job; separate approval workflow for **opening balances/transactions** |
| **Security** | Admin-only, tenant/branch scoped, audit; opening balances only from client-signed figures; **no pilot data in the repo** |
| **Tests** | Validation parity; idempotent re-run; rollback; RLS |
| **Risks** | Importing unverified arrears creates false debts — out of scope until A5/A6 |

## UX-11 — A3b completion + A4 stay operations (missing)

A3b: operator OTA review UI, deposit collection and non-KES settlement, browser acceptance. A4: amend/move/extend/early departure, short-stay arrivals and turnover, scheduled cleans, interim billing, cancellation policy evaluation; replace the legacy reservation constraint only in the guarded migration after the verification query. **Highest regression risk; rehearse on a snapshot.**

## UX-12 — A5 Residential tenancy (missing; not started)

Agreements, rent schedule/invoices (idempotent), allocations, deposits as liabilities, arrears, notices/renewals, inspections, resident portal, Leasing role. **Blocked on legal/jurisdiction decisions and client answers.**

## UX-13 — A6 finance separation (missing)

Revenue vs receivables vs rent receipts vs deposits with reconciliation; partial refunds; expense attribution to building/unit. Must consume Phase-2 shared services rather than duplicate them.

---

## Suggested sequencing

| Order | Packages | Why |
|---|---|---|
| 1 | UX-0, UX-1, UX-2 | Make what exists reachable, coherent and honest — mostly front-end, little risk |
| 2 | UX-3, UX-4 | The Owner can register, understand and finish setup |
| 3 | UX-5, UX-6 | Units and prices in minutes |
| 4 | UX-7 | Daily work by role |
| 5 | UX-8, UX-9, UX-10 | Collect money properly, book simply, migrate clients |
| 6 | UX-11 … UX-13 | Missing models and finance |

## Items to approve before UX-0

1. Confirm that fixing the missing `<Outlet />` is wanted as the first change.
2. Authorise a live write pass on the disposable test DB (Hotel model, units, a rate plan, a test booking, a sandbox payment) to certify UX-5/6/9 findings, since Buildings, Unit Types and Rates have never been exercised in a browser.
3. Provide a working General Manager login (or reset) for the role pass.
4. Decide eTIMS approach and credentials ownership before UX-8.
