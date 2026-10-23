# Razzo — Current vs Proposed User Journeys

**How to read the numbers.** *Observed* = counted in the live browser (L) or from source (C), as in the audit. *Target* = an **estimate** from the proposed design — not measured, and unverified until built and usability-tested. A dash means the journey could not be counted from the evidence available. Clicks exclude typing.

| Tag | Meaning |
|---|---|
| **(L)** | Observed live |
| **(C)** | Counted from source, not run in a browser |
| **(E)** | Target estimate |

## 1. Summary

| # | Journey | Observed screens | Observed clicks | Observed required fields | Target screens (E) | Target clicks (E) | Target required fields (E) |
|---|---|---|---|---|---|---|---|
| 1 | Owner registers | 7 (C) | ≈ 9 (C) | 6 (+ plan choice) | 4 | ≈ 6 | 4–5 |
| 2 | Choose accommodation models | 2 (L) | 4–8 (L) | 0 | 1 (Setup card) | 2–5 | 0 |
| 3 | Reach the branch Accommodation overview | 3–4 (L) | 4–5 (L) | 0 | 0 for one branch; 1 for several | 0 / 1–2 | 0 |
| 4 | Create 20 rooms | not certifiable (blocked by C1) | — | ≥ 4 concepts (C) | 1 | ≈ 4 | 3 (kind, count, sleeps) |
| 5 | Set a basic nightly price | 2 (C) | ≈ 8 (C) | 6+ (C) | 1 | ≈ 3 | 1 per type |
| 6 | Staff books a room | — | — | — | 1 flow, 4 steps | ≈ 6 | dates, guest name, contact |
| 7 | Guest books online | 4 (C) | — | name, phone, email (C) | 4 | ≈ 6 | name, contact |
| 8 | Guest pays | 2 (C) | 2–3 (C) | phone | 1 | 2 | 0 extra |
| 9 | Receptionist daily start | — (arrivals/departures read "–") | — | — | 1 (Today) | 0–1 | 0 |
| 10 | Import existing rooms | — (validate only) | — | — | 1 guided flow, 5 steps | ≈ 8 | 0 |

## 2. Journey detail

### 2.1 Owner registers

| | Current (observed) | Proposed (target) |
|---|---|---|
| Entry | Home → *GET STARTED* (L) | Same |
| Steps | 1 Business units → 2 Plan → 3 Branches → 4 Account → 5 Review (C) | 1 What do you run → 2 You and your business → 3 Your first property → Create |
| Account creation | Step 4 of 5 | Step 2 of 3 |
| Plan and price | Step 2, before an account exists | After creation, as "your free trial" |
| Required fields | org name, owner email, password, confirm, branch name, **branch email** (C) | business name, your email, password, property name (+ confirm) |
| Accommodation model question | none (A1 signup block never built) | One plain question moved into Setup (3.3 of the proposal) |
| Draft saving | `sessionStorage` (lost on tab close) (C) | Persisted |
| Landing | Owner Portfolio ("Enter a branch") (L) | Setup guide, step 1 |

### 2.2 Choose accommodation models

| | Current | Proposed |
|---|---|---|
| Where | Accommodation Portfolio page + "Branch model settings" dialog (L) | A Setup card with five described cards |
| Descriptions | Only inside the dialog (L) | On the card, with an example |
| Concepts to understand | Organization default, branch override, reset, offerings (L) | One choice; apply-to only when several branches |
| Can I sell it? | Not stated; the test branch was set to a model that cannot take bookings (L) | Unfinished models show **Coming soon** and cannot be switched on for selling |
| Audit trail | Four identical "model disabled" rows (L) | Rows name the model |

### 2.3 Reach the branch Accommodation overview

| Step | Current (L) | Proposed (E) |
|---|---|---|
| 1 | Owner Portfolio → sidebar *Accommodation Portfolio* | One branch: signed in and already inside it |
| 2 | Click *Enter SERENA HOTEL* → lands on Management Overview, switcher still "Portfolio overview" | — |
| 3 | Choose the branch in the header switcher (2 clicks) | Several branches: choose from a visible chip (1 click) |
| 4 | Open *Accommodation Overview* in the branch menu (1–2 clicks) | Lands on **Today** |
| Result | 4–5 clicks, 3 screens; selection lost if an owner page is visited again | 0–2 clicks |

### 2.4 Create 20 rooms

| | Current | Proposed |
|---|---|---|
| Screens | Unit Types, Buildings, Units, Eligibility — separate pages; **none render on their canonical URLs** (C1). Only `/dashboard/rooms` shows a units screen with *Add unit* and *Bulk create* (L) | One Units screen |
| Concepts before the first room | Unit type, building, kind, furnishing, eligibility (C) | "How many of each kind?" |
| Eligibility | Chosen per unit/model | Pre-ticked from the Owner's chosen models |
| Buildings | Presented as a setup item | Only if "I have several buildings" |
| Result | Cannot be certified for an unaided 20-room owner | Target: unaided completion — **to be proven in usability testing** |

### 2.5 Set a basic nightly price

| | Current (C) | Proposed (E) |
|---|---|---|
| Stages | Create plan → save draft → open plan → add date rule → activate | Type a price in a table row → Save |
| Fields | name, code, model, currency, basis, target type, target, validity, min/max nights, weekly remainder; then start, end, amount, weekdays, priority | price per unit type (weekly/monthly optional) |
| Technical words | plan code, basis, priority, remainder | none in Easy mode |
| Currency label | "(KES)" shown even for non-KES plans | Plan's own currency |
| Advanced | Same screen | Behind "Seasons, minimum stay, taxes and fees" |
| Preserved | — | Precedence, Decimal math, snapshots, unset-by-default tax/deposit/penalty |

### 2.6 Booking (staff and guest)

| | Current | Proposed |
|---|---|---|
| Staff | Hotel-gated reservation form; non-hotel models need a separate quote → accept path (C) | One *New booking* flow with live availability, price and a hold |
| When blocked | Silent redirect to the Overview (L) | A message naming the missing model or step |
| Guest | Home → book → checkout (step 3 of 5) → confirmation (C) | Dates → room → details → pay/pay later → confirmation |
| Public non-hotel | Refused with `MODEL_QUOTE_REQUIRED` unless Hotel is the only model (C, per report) | Model-aware public widget |
| Not verified | The public journey was not executed; a quote does not prove booking works | — |

### 2.7 Payment

| | Current (C) | Proposed (E) |
|---|---|---|
| Checkout wording | "You'll pay via M-Pesa on the next screen"; phone required for M-Pesa | Names only the methods actually offered |
| Confirmation page | Pays the **whole** outstanding balance by card or mobile money | Pay all, or a deposit/part where policy and collection allow |
| States | Initiation and webhook handle Pending / Completed / Failed safely | Same, with clear "Pending / Paid / Failed — try again" |
| Receipt | none generated; **no eTIMS** | Receipt per completed payment |
| Partial refund | none | After approval of the policy |
| Reconciliation | none | Settlement record (Phase 2 shared services) |

### 2.8 Roles: first screen after sign-in

| Role | Current | Proposed |
|---|---|---|
| Owner | Organization command centre (L) | Setup guide until done, then business snapshot |
| General Manager | Capability-derived landing (C); **not verified live** | Today + exceptions |
| Front Desk | Hotel front desk, available only when Hotel is enabled (C) | Today: arrivals, departures, in-house |
| Housekeeping | Board with six status columns, empty (L) | To-clean list |
| Leasing | **does not exist** | Rent roll and arrears (after A5) |

### 2.9 Import

| | Current | Proposed |
|---|---|---|
| Templates | Master workbook plus per-domain, downloadable (L) | Same |
| Validation | Row-by-row preview (L) | Same + inline fixes |
| Commit | **Not available for any domain** — "importing is not available yet" (L) | Confirm step with rollback |
| Accommodation scope | Room Types → Rooms only (C) | Add buildings, eligibility, then master data only |
| Transactions / balances | no path | Separate approval-gated migration; client-signed figures only |

## 3. Caveats

- Target counts are design estimates and must be validated with real owners; do not quote them as measured results.
- Several "current" figures are source counts because the screens could not be run safely or were blocked (finding C1; no write pass was authorised; the General Manager sign-in failed).
