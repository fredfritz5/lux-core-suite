# Razzo — Simplified Owner-to-Payment Experience (Proposal)

**Status:** design proposal for review. Nothing here is implemented. Evidence for every "today" statement is in `RAZZO_END_TO_END_ACCOMMODATION_UX_AUDIT.md` (finding IDs in brackets).

## 1. Principles applied

1. **The system may be sophisticated; the person sees one decision at a time.**
2. **Plain business words.** Replace *Business Unit, override, eligibility, offerings, folio, tenancy* with *service, this branch only, can be rented as, price options, guest bill, rental agreement* (final copy needs a content pass).
3. **A single-branch business never sees branch machinery.** If one branch exists it is selected automatically, the switcher and "Enter a branch" are hidden, and the word *portfolio* does not appear.
4. **Never offer what cannot be sold.** Models without a working workflow are shown as "Coming soon" and cannot be switched on for selling.
5. **Keep every server guarantee:** Owner-only model activation, branch scoping, RLS, occupancy exclusion, Decimal quotes, immutable price snapshots, audit.

## 2. The target journey

```
Join → Business created → "How do you rent?" → Property (prefilled) → Rooms/Units
     → Prices → Team → Open for bookings → Booking → Arrival & stay → Payment → Records
```

Seven setup screens, one resumable **Setup guide**; everything afterward lives in a task-first "Today" workspace.

## 3. Screen-by-screen

### 3.1 Join (replaces `/portal` 5 steps)

| Step | Screen | Fields | Change from today |
|---|---|---|---|
| 1 | **What do you run?** — Accommodation first, other services as "add later" | pick 1+ | Lead with Accommodation; other services collapsed |
| 2 | **Your business & you** | business name, your name, email, password | Account is created here, before anything about plans |
| 3 | **Your first property** | property name (default = business name), town | Branch email and phone **not required** (default to owner's); address optional |
| — | **Create** → straight into the Setup guide | | Plan/trial is shown *after* creation as "Your free trial" (no pricing wall) |

Fields: **4–5 required** (today 6 + plan). Draft persisted server-side or `localStorage` so closing the tab loses nothing. Remove the developer sentence about payment providers. *Route:* `/portal` (unchanged URL); landing → `/dashboard/setup` (new) instead of `/dashboard/owner`.

### 3.2 Setup guide (new, resumable; replaces the 8-item checklist and "Setup notes")

A single page, `/dashboard/setup`, one card per step with **Done / Next / Later** and a progress bar. Computed by the server (extends `setup-status`); the "Not certified" honesty is kept and phrased as *"3 of 6 steps done — not yet taking bookings"*.

| # | Card | What it does |
|---|---|---|
| 1 | **How do you rent out your places?** | Plain choice (see 3.3) |
| 2 | **Your property** | Name, address, check-in/out times |
| 3 | **Your rooms or apartments** | Spreadsheet-style table (3.4) |
| 4 | **Your prices** | One price per type (3.5) |
| 5 | **Your team** | Invite by email with a role template |
| 6 | **Open for bookings** | Server-derived readiness check, then a single *Open* button |

Returning later: the Owner Home shows a banner *"Finish setting up — step 3 of 6"*.

### 3.3 "How do you rent out your places?" (replaces Accommodation Portfolio model panel)

A card per model with the existing one-line description **and a concrete example**, shown on the page (not in a dialog):

| Card | Example line |
|---|---|
| Hotel / Lodge | "Guests book rooms by the night; you have a front desk." |
| Short-stay rental | "Holiday homes and apartments, often self check-in." |
| Serviced apartment | "Furnished apartments with cleaning, booked nightly to monthly." |
| Extended stay | "Guests staying weeks or months, billed weekly or monthly." |
| Residential rental | "Tenants with an agreement and monthly rent." |

- Multi-select; unimplemented models carry a **Coming soon** tag and are not selectable for selling (server gate retained).
- **Organization default vs branch override is hidden for single-branch businesses.** Multi-branch operators see *"Apply to: all branches / this branch only"* as one radio.
- Selecting models drives everything downstream automatically (3.8) — no five separate workspaces to configure.
- Keep: Owner-only authority, commitment check before turning a model off, audit (record the **model name** in each entry).

### 3.4 Rooms and units (replaces Units + Unit Types + Buildings + Eligibility as four screens)

One screen, `/dashboard/accommodation/units`, with progressive disclosure:

1. **Quick add:** "How many rooms of each kind?" → *Standard room × 12, Suite × 8* → generates units with sequential names (reuses `BulkCreateRoomsDialog`). Fields: kind name, count, sleeps, (price comes in step 4).
2. **Table view:** edit name, type, sleeps, status inline; add rows by paste.
3. **Advanced (collapsed):** building/location, furnishing, bedrooms/bathrooms, composite units, per-model "can be rented as".
- **Safe defaults** (from `accommodation-taxonomy.ts`): hotel kinds → Hotel & Lodge; unfurnished → Residential; furnished → Short-Stay/Serviced/Extended, preselected from the models the Owner chose, so eligibility is *pre-ticked, not asked*.
- **Buildings are optional**, created only if the Owner says "I have several buildings".
- Preserve: one Room-based inventory, building rules, composite constraints, occupancy limits, `/dashboard/rooms` compatibility URL.
- *Prerequisite:* fix C1 so `/units`, `/buildings`, `/unit-types` actually render.

### 3.5 Prices (replaces the 3-stage Rate Plans form as the first experience)

**Easy mode (default):** a table, one row per unit type — *Type · Nightly price (KES) · [Weekly] · [Monthly]* with the guest-price preview beside it. Saving creates the underlying rate plan + a single open-ended rule at default priority (hidden). Plan name/code are generated.
**Advanced (button: "Seasons, minimum stay, taxes and fees"):** the existing dated rules, priorities, restrictions and Commercial Policy panel — unchanged behind the toggle.
- Show **"What will the guest pay?"** (existing quote preview) as a live panel in easy mode.
- Currency defaults to KES; non-settleable currencies are hidden until settlement exists. Rule labels use the **plan's** currency (fixes the "(KES)" mislabel).
- Preserve: deterministic precedence, Decimal rounding, historical prices, unset-by-default taxes/deposits/penalties. **No amounts are invented.**

### 3.6 Team

Invite → choose a **role template** (Front Desk, Reservations, Housekeeping, Maintenance, Accounting, Manager; **Leasing** once A5 exists). Shows in plain words what the role can and cannot do. Reuses Staff & Permissions and grant ceilings.

### 3.7 Open for bookings

Server returns a checklist of *blockers* (at least one sellable unit with a price; one model that has a working workflow; payment method chosen). *Open* is disabled until clear. This is the transaction-time gate the roadmap already calls for (W1/W2) surfaced as one button.

### 3.8 Navigation — two clear contexts

```
 [ Business ▾ ]  Serena Hotel  ▸  Main property        (hidden if only one)
```

**Owner (business level)** — *Home · Setup · Money · Team · Settings* (+ *Properties* only if >1).
**Property level, driven by chosen models:**

| Nav | Shown when |
|---|---|
| **Today** (arrivals, departures, in-house, to-clean, to-collect) | always |
| **Bookings** (calendar + list, *New booking*) | Hotel/Short-Stay/Serviced/Extended |
| **Rooms/Apartments/Units** | always (label follows models) |
| **Prices** | any hospitality model |
| **Guests** / **Tenants** | label follows models |
| **Housekeeping** | Hotel/Serviced/Short-Stay |
| **Payments** | always |
| **Reports** | Owner/Manager/Accounting |
| **More ▾** — other services, only the ones installed | — |

Collapses today's ~35-link menu to ≤ 8 for an accommodation-only business and ends the duplication of *Branch / Accommodation / Inventory / Units*. Capability gating stays server-derived.

### 3.9 Booking (staff)

One **New booking** flow: **Dates & guests → Available units with price → Guest details → Review → Take payment (optional) → Confirmation**. Availability and price come from the server in the same step; a hold is created while the staff completes the form; unavailable results explain *why* (booked, blocked, not eligible for that stay type). Errors say what to do next. Walk-in: email optional.

### 3.10 Guest self-service (public)

`/$tenantSlug/guest/…`: **Choose dates → Choose a room (price shown) → Your details → Pay or pay later → Confirmation with receipt.** Fix the rail wording (H4): the button and helper text name exactly the payment methods the page offers. Allow a **partial/deposit amount** only when a deposit policy is configured *and* collection is supported (today confirmation stays blocked).

### 3.11 Arrival, stay and services

Front Desk **Today** list → one-tap *Check in* (existing READY and zero-balance gates) → room/unit shown, folio visible, add charge, request service → *Check out*. Short-stay: arrival instructions + access handover card sent by message. Serviced/Extended: scheduled-clean and extension actions (A4). Housekeeping sees a simple **To clean** list with no guest data. Per-model detail is in `RAZZO_MODEL_FOCUSED_OPERATIONAL_UX_BLUEPRINT.md`.

### 3.12 Payment and records

- Guest bill shows **Total · Paid · Balance** and itemised lines (already in the folio).
- Methods: cash, M-Pesa, card, listed exactly as supported; each attempt shows *Pending → Paid / Failed — try again*; duplicate attempts are blocked while one is pending.
- **Receipt** generated on every completed payment (new; eTIMS-compliant receipt per project stack decision — needs Phase 2 shared services).
- Cashier/Manager see a **Payments** list filtered by status with failed and pending highlighted; refunds go through the existing authority model (partial refund once approved).
- **Records:** every payment updates the folio, Master POS and Accommodation Finance; reports keep **Collected** (cash basis) separate from **Revenue**; residential uses its own **Rent due / Paid / Arrears / Deposits held** ledger (A5/A6) and never shares the guest folio.

### 3.13 Import (guided)

*Choose what you're bringing → Download template → Upload → Map columns → Review (new / duplicate / needs fixing) → Fix inline → Confirm → Verify counts.* Master data (rooms, types, buildings, staff) is separate from transactions and opening balances (needs approval workflow and client-signed figures). Today only validation exists; **Confirm** needs the commit step.

## 4. Role-aware landing

| Role | Lands on | Never sees |
|---|---|---|
| Owner | Home (setup banner or business snapshot) | — |
| General Manager | **Today** + exceptions (to approve, unpaid, issues) | Model activation, subscription |
| Front Desk | **Today** (arrivals/departures) + *New booking* | Prices, models, setup |
| Reservations | Bookings calendar | Cash handling unless granted |
| Housekeeping | **To clean** | Guest data, payments |
| Maintenance | Open issues | Bookings, payments |
| Accounting | **Payments** + reports | Setup, bookings edit |
| Leasing (future) | Rent roll & arrears | Hotel front desk |

## 5. Route mapping

| Today | Proposed | Note |
|---|---|---|
| `/portal` (5 steps) | `/portal` (3 steps) | same URL |
| `/dashboard/owner` | `/dashboard/owner` (Home) + `/dashboard/setup` | landing for new owner → Setup |
| `/dashboard/owner/accommodation` | folded into Setup card 1 and *Settings → Rental types* | keep old URL redirecting |
| `/dashboard/owner/properties` ("Enter a Branch") | `/dashboard/owner/properties` ("Properties"), multi-branch only | |
| `/dashboard/manage` | `/dashboard/today` for accommodation-first; `/dashboard/manage` kept for multi-service | stop calling uninstalled-unit endpoints |
| `/dashboard/accommodation` (Overview) | `/dashboard/today` | |
| `/dashboard/accommodation/{units,unit-types,buildings,eligibility}` | `/dashboard/accommodation/units` (one screen, tabs/sections) | fix Outlet first (C1) |
| `/dashboard/accommodation/rates` | `/dashboard/accommodation/prices` (Easy/Advanced) | keep old URL redirecting |
| `/dashboard/reservations`, `/frontdesk` | `/dashboard/bookings`, `/dashboard/front-desk` | gate by *models with a working workflow*, with an explaining message instead of a silent redirect |
| `/dashboard/payments` (Master POS) | `/dashboard/payments` | add receipts, status filters |
| `/dashboard/data-import` | `/dashboard/data-import` (guided) | |

## 6. Mobile layout (375 px first)

- Header: menu, **branch chip** (visible switcher or read-only name), search, bell — fixes H3.
- Today is a vertical list of tappable cards with **one primary action each**; stat tiles collapse into a single horizontal summary row (fixes M8).
- Tables become cards; filters in a bottom sheet; minimum 44 px targets.
- Setup guide steps are full-screen, one task each; units entry on phones uses *Quick add* only.

## 7. Visual design

Keep the existing Razzo identity (deep green, warm cream, gold accent; condensed display type). Changes: one primary button per screen; fewer cards (use sections and rules); a single product name in the header; skip-to-content link; thicker, branded focus ring; motion limited to transform/opacity with the existing reduced-motion handling.

## 8. What stays untouched

Server-side Owner-only activation and commitment checks · Room/RoomType inventory and building/composite rules · unified occupancy ledger and exclusion constraints · quote engine, snapshots and Decimal money · payment compare-and-swap, advisory locks and refund authority · RLS and audit · capability-derived navigation.
