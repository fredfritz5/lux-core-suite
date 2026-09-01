# User Guide

A practical, task-oriented guide to using the platform — for guests booking and enjoying a stay, for front desk and housekeeping staff running day-to-day operations, for Business Unit staff (restaurant, bar, spa, gym, and more), and for Owners and General Managers running the whole property or portfolio.

Screens, menu names, and buttons described here are the real ones in the product today. Where a feature is genuinely still a placeholder (e.g. Forecasting), that's called out explicitly rather than glossed over.

> Throughout this guide, "the dashboard" means the staff/management side of the platform (reached at `/dashboard-login`, then `/dashboard/...`), and "the guest portal" means the guest-facing self-service side (reached at `/account/login`, then `/account/...`). "The guest site" means the public marketing/booking pages at `/<your-property-slug>/guest/...`, which anyone can browse without an account.

## Table of Contents

- [1. Guests](#1-guests)
  - [1.1 Discovering a property](#11-discovering-a-property)
  - [1.2 Booking a stay](#12-booking-a-stay)
  - [1.3 Account basics](#13-account-basics)
  - [1.4 The guest portal home](#14-the-guest-portal-home)
  - [1.5 Your Room](#15-your-room)
  - [1.6 Profile and password](#16-profile-and-password)
  - [1.7 Support](#17-support)
  - [1.8 Ordering and booking from your room](#18-ordering-and-booking-from-your-room-business-unit-guest-pages)
- [2. Front Desk & Housekeeping Staff](#2-front-desk--housekeeping-staff)
  - [2.1 Front Desk](#21-front-desk)
  - [2.2 Reservations](#22-reservations)
  - [2.3 Guests directory](#23-guests-directory)
  - [2.4 Rooms](#24-rooms)
  - [2.5 Housekeeping](#25-housekeeping)
  - [2.6 Maintenance](#26-maintenance)
  - [2.7 Lost & Found](#27-lost--found)
  - [2.8 Security](#28-security)
  - [2.9 Guest Requests](#29-guest-requests)
  - [2.10 Concierge](#210-concierge)
- [3. Owners and General Managers](#3-owners-and-general-managers)
  - [3.1 Portfolio overview (Owner)](#31-portfolio-overview-owner)
  - [3.2 Branches](#32-branches)
  - [3.3 Rooms (catalog)](#33-rooms-catalog)
  - [3.4 Subscription & Business Units](#34-subscription--business-units)
  - [3.5 Settings](#35-settings)
  - [3.6 Staff Permissions](#36-staff-permissions)
  - [3.7 Staff and Staff Leave](#37-staff-and-staff-leave)
  - [3.8 Finance, Accounting, Master POS, Invoices](#38-finance-accounting-master-pos-invoices)
  - [3.9 Suppliers and Inventory](#39-suppliers-and-inventory)
  - [3.10 Reports and Analytics](#310-reports-and-analytics)
  - [3.11 OTA Channels](#311-ota-channels)
  - [3.12 Automation](#312-automation)
- [4. Business Units](#4-business-units)
  - [4.1 The shared pattern](#41-the-shared-pattern)
  - [4.2 Accommodation](#42-accommodation)
  - [4.3 Restaurant](#43-restaurant--kitchen)
  - [4.4 Bar & Lounge](#44-bar--lounge)
  - [4.5 Coffee Shop](#45-coffee-shop)
  - [4.6 Spa & Wellness](#46-spa--wellness)
  - [4.7 Gym & Fitness](#47-gym--fitness)
  - [4.8 Conference & Events](#48-conference--events)
  - [4.9 Laundry Services](#49-laundry-services)
  - [4.10 Pool & Recreation](#410-pool--recreation)
  - [4.11 Transportation](#411-transportation)

---

## 1. Guests

### 1.1 Discovering a property

Every property has its own public website at `https://<your-domain>` or `https://<platform-domain>/<property-slug>/guest`. No login is required to browse it.

**Home page** — a full-screen hero (photo or video, if the property has uploaded one) with a headline and subheading the property can customize, a floating booking-date search bar, an introduction, a preview of a few room types, and a preview of the property's facilities.

**Rooms & Suites** (`/guest/rooms`) — every published room type, each with its base nightly price, description, and a "Select" link that carries your chosen dates into the booking flow. If the property has more than one branch, buttons let you filter to just one branch's rooms.

**Dining** (`/guest/dining`) and **The Spa** (`/guest/spa`) — dedicated pages built from the property's Facilities catalog (see below), each themed to that experience with its own hero image and description.

**Experiences** (`/guest/experiences`) and **Facilities** (`/guest/facilities`) — broader listings of everything the property has published as a bookable "Facility": event spaces, conference rooms, pools, gyms, spa space, restaurant tables, or anything else the property has categorized as "Other." Facilities with a dedicated page (currently Spa and Dining) link there; everything else links to the Contact page so you can ask directly, rather than pretending a page exists that doesn't.

**Gallery** (`/guest/gallery`) — a photo grid of everything the property has uploaded to its public gallery. If nothing has been uploaded yet, the page says so honestly instead of showing stock photography.

**FAQ** (`/guest/faq`) and **Policies** (`/guest/policies`) — whatever question-and-answer entries and policy documents (check-in times, cancellation terms, house rules, etc.) the property has published. If nothing is published yet, the page tells you to reach out directly.

**Contact** (`/guest/contact`) — a form (name, email, phone, message) that sends straight to the property's own staff notification feed — a real message to a real person at the property, not a black hole. No fabricated phone number or address is shown unless the property has actually provided one.

### 1.2 Booking a stay

To reserve a room, either use the booking bar on the home page or go to **Reserve** (`/guest/book`):

1. **Pick your dates.** Enter check-in and check-out on the booking widget.
2. **Choose a room.** Available room types for those dates are listed with their price per night. Click **Select** on the one you want.
3. **Enter your details.** On the checkout page you'll see a summary of your stay (property, room, dates, nights, total) alongside a form for your full name, phone number (used for M-Pesa payment), and email address. Email is required — it's how the platform later identifies you for guest portal access, so there's no way to book without one.
4. **Confirm.** Submitting creates your reservation and takes you to a confirmation page.

**On the confirmation page** you can:
- **Pay via M-Pesa now** by entering your phone number and tapping Pay — this sends a real STK push to your phone; enter your M-Pesa PIN there to complete payment. (You can also choose to pay at check-in instead — nothing forces payment upfront.)
- **Complete your registration** — optionally provide an ID type and number now so check-in at the property is faster later. This step is entirely optional; a blank ID number is accepted.
- **Create your guest portal account** — a shortcut into account registration (see below), pre-filled with the phone and email you just booked with.

### 1.3 Account basics

The guest portal is a separate, permanent account for managing every stay you make at a property (not just the one you just booked), reached at `/account/login`.

- **Register / Activate** (`/account/register`) — if you've booked before under a phone number the property has on file, enter that phone number plus an email and a password (minimum 8 characters) to activate self-service access. There's no path to creating an account without a prior real booking — accounts are issued against an existing guest record, not created from scratch, which also means there's no way to end up with duplicate guest records for the same person.
- **Sign in** (`/account/login`) — email and password. If the property you're trying to reach doesn't have a guest portal available at all (Accommodation isn't active there), you'll see a plain explanation instead of a broken login form.
- **Forgot password** (`/account/forgot-password`) — enter your email; if an account exists, a reset link is emailed (valid 24 hours). The confirmation message is intentionally the same either way, so the page never reveals whether a given email has an account.
- **Activate via link** (`/account/activate?token=...`) — the link front desk can send you (or that a password-reset email sends) to set your password directly and sign you in immediately after.

Your access to portal features depends on where you are in your stay:
- **Read-only** — no active stay (e.g. after checkout, or before any reservation exists).
- **Limited access** — your reservation is confirmed or you're mid-check-in, but not yet checked in.
- **Full access** — you're currently checked in. Full access unlocks the Business-Unit ordering/booking pages described below.

### 1.4 The guest portal home

Signing in takes you to `/account`, which shows:
- Your **next upcoming stay** (property, room, dates) with quick actions to **check yourself out early** or **cancel** (while the reservation is still cancellable).
- Notifications sent to you (e.g. from front desk), with a way to mark them read.
- A tally of **past stays**.
- A **navigation menu** (via the account dropdown) listing every guest-facing page this property has actually enabled — Housekeeping, Room, Dining, Bar, Coffee Shop, Spa, Gym, Pool, Conference & Events, Laundry, Transportation, Concierge, Room Service, Support, Profile — each Business Unit only appears if that unit is genuinely active at the property, and pages requiring a checked-in stay are hidden or disabled until you're actually checked in.
- A shortcut to **book another stay**, which sends you back to that property's public booking flow.

### 1.5 Your Room

Once you're checked in, **Your Room** (`/account/room`) shows the specifics of the actual room you're staying in: room type name and description, your checkout date/time, key/card label if one was issued, number and configuration of beds, maximum occupancy, room size, the full list of in-room amenities (grouped by category — e.g. bathroom, connectivity, comfort), and house-rule facts like whether smoking, pets, or parties are permitted, plus the room type's cancellation policy if one is on file. Before check-in, this page tells you plainly that the information becomes available once you're checked in.

### 1.6 Profile and password

**Profile** (`/account/profile`) lets you update your name, email, and phone number, and change your password (current password required). If you're still using a temporary password the property emailed you, the page tells you so and nudges you to set your own.

### 1.7 Support

**Support** (`/account/support`) is a simple directory of ways to reach the property directly: a Reception line, an Emergency line (if the property has a phone number on file), WhatsApp (opens a chat to the property's number), and email — all sourced from the property's own published contact details, never invented.

### 1.8 Ordering and booking from your room (Business Unit guest pages)

Each of these pages exists only if the property has that Business Unit active, and most require you to be checked in:

| Page | What you can do |
|---|---|
| **Housekeeping** (`/account/housekeeping`) | Request extra towels, extra pillows, bottled water, room cleaning, Do Not Disturb, "make up my room," a baby cot, or report a maintenance issue — submitted straight into the front desk/housekeeping request queue. |
| **Concierge** (`/account/concierge`) | Request a taxi, an airport transfer, tours & excursions, a wake-up call, or a restaurant recommendation. |
| **Room Service** (`/account/room-service`) | Browse the property's real hotel menu by category, add items to a cart (with any option groups the item has — e.g. size or spice level — via a customization step), add notes, and place the order. Track each order's status live: Received → Being prepared → Ready → Delivered. Charges go to your room automatically. |
| **Dining** (`/account/dining`) | Browse the restaurant's menu (name, description, price, photo) by category. This page is browsing-only — you're told to order through your server or call the front desk rather than being shown an order button that doesn't exist yet. |
| **Bar & Lounge** (`/account/bar`) | Browse drinks by category, add quantities, add notes, and place an order — charged to your room. Track status the same way as Room Service. |
| **Coffee Shop** (`/account/coffee-shop`) | Same ordering pattern as Bar, for the coffee shop's own menu. |
| **Spa & Wellness** (`/account/spa`) | Pick a treatment, choose your preferred date and time (at least an hour ahead), add any special requests, and submit — the spa confirms and assigns a therapist on their side. Your appointment history and statuses (Booked, In progress, Completed, etc.) are listed alongside. |
| **Gym & Fitness** (`/account/gym`) | If you don't already have an active membership, request one from the available plans — front desk activates it and takes payment when you arrive. Browse trainer profiles. See and book into upcoming fitness classes (booking is blocked once a class is full or you're already booked into it). |
| **Pool & Recreation** (`/account/pool`) | Add pool activities/day passes (optionally with a session time), cabanas, and rental equipment to a selection, then submit as one booking request. |
| **Conference & Events** (`/account/conference`) | Send an enquiry: pick a venue (and seating configuration, if the venue has more than one), start/end time, and notes on what you're planning. The events team follows up with a quote — no charge or commitment at enquiry stage. |
| **Transportation** (`/account/transportation`) | Request a transfer: pick a service, a scheduled time, and any notes (flight number, luggage, etc.). Billed to your room. |
| **Laundry Services** (`/account/laundry-services`) | Add services (e.g. "Shirt — wash & press") to a cart with quantities, add notes, and request a pickup. Track the order through the property's real production pipeline (Requested → Collected by staff → In progress → Ready → Collected/Delivered). |

Any order or booking placed from these pages that's billed to your room shows up automatically on your final bill at checkout — you never have to separately track it down.

---

## 2. Front Desk & Housekeeping Staff

Staff sign in at `/dashboard-login` with an email and password issued by an Owner or GM (see [3.7](#37-staff-and-staff-leave)), and land on the dashboard appropriate to their role.

### 2.1 Front Desk

**Front Desk** (`/dashboard/frontdesk`) is the day's working screen for arrivals, departures, and walk-ins:

- **Search** any reservation by guest name, phone, reservation ID, or ID/passport number.
- **Arrivals** — everyone confirmed or mid-check-in whose check-in date is today, each showing whether they've completed online registration and whether their room is actually ready. For a not-yet-registered guest, **Check in** opens a dialog to take a quick ID type/number (optional — check-in is never blocked on it) and an optional key/card label, then confirms check-in. Already-registered guests skip straight to confirming. You can also **Start check-in** first (moves the reservation to "Checking in…") if you want to begin the process before finishing it.
- **Departures** — everyone checked in whose check-out date is today. **Check out** opens the full bill (folio): every charge itemized by department, total charges, total paid, and the outstanding balance, plus a note if any laundry charges haven't been priced yet and so aren't reflected. Confirming closes out the stay.
- **In-house** — everyone currently checked in, with an "Overdue" flag if their checkout time has passed. From here you can **activate** (or **deactivate**) that guest's self-service portal access — this emails them a temporary password and never creates a duplicate account for a returning guest.
- **Room board** — every room at the property as a colored tile (occupied, ready, dirty/cleaning, inspection, out of service/order), so you can see room status at a glance without leaving the page.
- **New reservation** — create a walk-in booking directly: pick a branch (if more than one), a room, dates, and guest details. As you type a guest's name, matching existing guest records are suggested so you're not creating a near-duplicate profile for someone who's stayed before.

### 2.2 Reservations

**Reservations** (`/dashboard/reservations`) is the full table view of every reservation, filterable by tab (All / Arrivals / In-house / Departures / Cancelled), showing guest, room, check-in/out dates, nights, booking source, status, and estimated total. A per-row menu offers the status-appropriate next actions (start/complete check-in, mark no-show, cancel, activate/deactivate guest portal, check out) without needing to open the Front Desk board. The same **New reservation** dialog as Front Desk is available here too.

### 2.3 Guests directory

**Guests** (`/dashboard/guests`) is a searchable directory of every guest profile on file (name, phone, email, guest-since date, reservation count), with a form to add a guest profile manually.

### 2.4 Rooms

**Rooms** (`/dashboard/rooms`) has two parts:
- **All rooms** — a status board (occupied, ready, needs cleaning, out of service) for the currently selected branch.
- **Room types & rooms** — the catalog: create and edit room types (name, category, base nightly price, max occupancy, amenities, photos) and the individual rooms that belong to each type, including a **bulk create** option for adding several rooms of the same type at once. This section only appears once a specific branch is selected (not "All properties") and once Accommodation is active for that branch — both prerequisites are stated plainly if unmet, with a link to fix them.

### 2.5 Housekeeping

**Housekeeping** (`/dashboard/housekeeping`) is a Kanban board of every room's real servicing status: **To clean → Cleaning → Inspection → Ready**, plus **Out of order** and **Out of service** columns. Rooms with an arrival scheduled today are flagged and sorted to the top of the pipeline columns automatically.

- Move a room forward with **Start cleaning**, **Submit for inspection**, then **Pass** or **Fail** inspection (failing sends it back to cleaning).
- **Flag OOS** / **Flag OOO** takes a room out of the pipeline entirely (e.g. for a broken fixture); **Back in service** returns it.
- A GM or Owner can **assign** a specific housekeeper (from the property's staff list) to any room in the pipeline; other roles just see who it's assigned to.
- **Suggest priority order** asks the AI Operations assistant to look at today's rooms and arrivals and suggest a cleaning order in plain English — advisory only, it never reassigns or reorders anything itself.
- Any guest-submitted housekeeping request (from the guest portal) shows in a **Guest Service Requests** panel on this same page.
- GMs and Owners also see a **Recent activity** log of real completed work — who cleaned which room, who checked in which guest, and when.

### 2.6 Maintenance

**Maintenance** (`/dashboard/maintenance`) is a Kanban board (Reported → Assigned → In progress → Completed, plus Cancelled) for every reported issue, whether tied to a specific room or branch-wide. **Report issue** captures branch, room (optional), category (electrical, plumbing, HVAC, appliance, furniture, structural, pest control, other), priority, a description, and optionally marks it as a recurring preventive task with a repeat interval in days. Staff with permission can assign a task to someone, start it, and mark it complete (with resolution notes and an optional cost).

### 2.7 Lost & Found

**Lost & Found** (`/dashboard/lost-found`) is a three-column board (Found → Claimed → Disposed). **Log item** records branch, room (or public-area location text), category (electronics, clothing, jewelry, documents, bags, toys, other), and a description. From "Found," staff with permission can **mark claimed** (capturing who claimed it and their contact) or **dispose** it (with notes on how — donated, discarded, etc.).

### 2.8 Security

**Security** (`/dashboard/security`) is a running log of visitor entries, incidents, and patrol notes per branch, with stats for total entries, open incidents, and visitors logged. **New entry** captures branch, type (Visitor / Incident / Patrol), and a description. Open incidents can be marked **Resolve**d.

### 2.9 Guest Requests

**Guest Requests** (`/dashboard/guest-requests`) aggregates every guest-initiated ask across departments — Housekeeping, Concierge, Room Service (labeled "Kitchen" internally), and Laundry — into one read-only queue, filterable by department and by open-only. It exists so Front Desk and the GM can see the whole picture in one place; actually working an item still happens on that department's own page (Housekeeping, Concierge, Kitchen, or Laundry Services).

### 2.10 Concierge

**Concierge** (`/dashboard/concierge`) is where concierge-category guest requests (taxi, airport transfer, tours & excursions, wake-up call, restaurant recommendation) are actually worked, using the same request-panel component Housekeeping uses for its own category.

---

## 3. Owners and General Managers

Everything in Section 2 is also available to Owners and GMs (subject to role permissions — see [3.6](#36-staff-permissions)). This section covers the additional portfolio- and business-management surfaces.

### 3.1 Portfolio overview (Owner)

The **Portfolio** section (Owner role only) gives a cross-branch view of the whole business:

- **Overview** (`/dashboard/owner`) — branch count, total rooms, blended occupancy, and portfolio revenue, plus a per-branch performance table (rooms, occupancy bar, revenue collected).
- **Branches** (`/dashboard/owner/properties`) — every branch's room types and current room inventory, in one read-only reference view (management happens on the main Branches/Rooms pages — see below).
- **Analytics** (`/dashboard/owner/analytics`) — booking-source mix (direct / walk-in / external channel) as a pie chart, cancellation and no-show rates over the last 30 days, and a staff-productivity leaderboard (rooms cleaned, check-ins handled) across the whole portfolio.
- **Revenue** (`/dashboard/owner/revenue`) — total collected, completed transactions, and pending payments portfolio-wide, a 7-day revenue trend chart, and a per-branch revenue breakdown table.
- **Forecast** (`/dashboard/owner/forecast`) — **not built yet.** The page says so directly: it needs more historical data than most properties have yet, and will arrive alongside the planned AI Operations Intelligence agent. Analytics and Revenue already show everything real that exists today.
- **Inventory** (`/dashboard/owner/inventory`) — stock levels rolled up across every branch and every Business Unit, with a "needs reordering" list of the 20 lowest-stocked items portfolio-wide.
- **Staff** (`/dashboard/owner/staff`) — the full workforce roster across every branch (most staff have no login at all — see [3.7](#37-staff-and-staff-leave)), plus an open-work-assignments summary by branch (how many tasks are open, how many are overdue).

### 3.2 Branches

**Branches** (`/dashboard/properties`) is where you manage the actual physical properties in your business:

- **Add a branch** — name, address, phone, email.
- Toggle a branch **Active/Inactive**.
- **Delete** a branch — only succeeds if it's never had a real reservation, order, or other activity; otherwise deletion is blocked rather than destroying history.
- **Turn Business Units on or off per branch.** Each branch card lists that branch's Business Units in three states: **Active** (already running there), **Available** (your subscription plan includes it — click to activate instantly), and **Locked** (your current plan doesn't include it — shown with a note to upgrade). This is the one place Business Units are activated per branch; see [3.4](#34-subscription--business-units) for the plan-level picture.
- A link from each branch card jumps straight to **Rooms** (see below) for that branch's own room type/room catalog, once Accommodation is active there.

Room type and room catalog management itself now lives on the dedicated **Rooms** page, not here — this was a deliberate move (2026-09-01) for consistency with how every other Business Unit manages its own catalog on its own page.

### 3.3 Rooms (catalog)

Covered in [2.4](#24-rooms) — the same page serves front desk staff (day-to-day room status) and Owners/GMs (room type and room catalog management) alike, gated by role.

### 3.4 Subscription & Business Units

**Subscription & Business Units** (`/dashboard/subscription`, Owner only) shows your current plan, how many Business Units it includes, and — for whichever branch you have selected in the sidebar (or "All properties") — three lists: **Active here**, **Available to activate** (in-plan, one click to turn on), and **Locked** (needs a plan upgrade). This is the plan-level view; day-to-day per-branch activation happens on the Branches page above. If your tenant has no subscription record at all (a "grandfathered" account), nothing is restricted and everything shows as available.

Facilities (pools, conference rooms, event spaces, etc. as physical, guest-bookable assets) are a separate concept from Business Units and are managed on the **Facilities** page, unaffected by this one.

### 3.5 Settings

**Settings** (`/dashboard/settings`) covers:
- **Guest site** — your public-facing domain configuration.
- **Facilities you offer** — which facility *types* (event space, conference room, pool, gym, spa, restaurant table, other) are even available to choose from when creating a Facility on the Facilities page. Turning a type on here doesn't create anything by itself.
- **Staff** — a quick reference list of staff accounts and their access level, with a fast "add staff member" shortcut (full profile editing and granting login access live on the Owner Staff page — [3.7](#37-staff-and-staff-leave)).
- **Photo gallery** — upload photos for your public site's Gallery page (room and facility photos are managed on their own respective pages instead).

### 3.6 Staff Permissions

**Staff Permissions** (`/dashboard/permissions`, Owner only) is a per-role grid controlling exactly what each staff role (GM, Front Desk, Housekeeping, Kitchen, Laundry, Security, Accounting) can see and do — expand a role to reveal its full list of toggleable resources/permissions. The Owner role always has full access and can never be locked out via this screen.

### 3.7 Staff and Staff Leave

**Staff** (`/dashboard/staff`) is daily shift scheduling and attendance: browse by date (Morning/Afternoon/Night columns), **Add shift** (branch, staff member, period, optional scheduled start/end times, a note), then track real **Clock in**/**Clock out** and mark attendance (Present/Late/Absent) per shift — lateness and overtime are calculated automatically once scheduled times are set.

The **Owner Staff** page (`/dashboard/owner/staff`, Owner only) is the fuller workforce management screen: **Add staff member** creates a complete profile (name, job title, employee number, phone) — deliberately with no login by default, since most staff never need one. **Grant system access** is a separate, explicit step per person who does need to sign in (email, temporary password, role). Existing staff can be edited or their employment status changed (Active / On leave / Terminated).

**Leave** (`/dashboard/staff-leave`) tracks time-off requests: **Request leave** (staff member, type — Annual/Sick/Unpaid/Other, date range, optional reason), then a manager **Approve**s or **Reject**s pending requests, with a history of past decisions.

### 3.8 Finance, Accounting, Master POS, Invoices

- **Finance** (`/dashboard/finance`) — a front-door summary built from the other finance pages: revenue collected, expenses, net income, and what's owed to suppliers, plus recent payments and purchase orders awaiting payment, each linking to its own full page.
- **Accounting** (`/dashboard/accounting`) — total revenue, expenses, and net income; a **revenue billed by department** breakdown (Room, Kitchen, Laundry, Facilities, Bar, Coffee Shop, Spa, Conference & Events, Pool & Recreation, Transportation, Gym, plus a combined Food & Beverage figure) — note this is what's been *billed*, which can differ from what's been *collected* since a guest can be charged before paying; and an **expenses** ledger with **New expense** (category — supplies/utilities/payroll/maintenance/other, description, amount).
- **Master POS** (`/dashboard/payments`) — every Business Unit's sales in one filterable place: today's collected total broken out by unit (click a unit to filter the transaction list to just it), overall collected/pending/failed stats, and the full transaction table (unit, description, method, M-Pesa receipt number, date, status, amount). **Record payment** lets staff record a cash payment immediately or send a real M-Pesa STK push to a guest's phone against an active reservation.
- **Invoices** (`/dashboard/invoices`) — every active or past stay's folio in one table: estimated total (from the room rate), amount paid, outstanding balance, and a Settled/Balance due status.

### 3.9 Suppliers and Inventory

**Suppliers** (`/dashboard/suppliers`) manages vendors (name, phone, email, category — food/linen/maintenance/other) and **purchase orders** against them, tracked from **Requested → Ordered → Received → Paid**.

**Inventory** (`/dashboard/inventory`) is the operational stock screen: filterable by Business Unit, it shows every stocked item with current quantity vs. par level, and lets staff **receive stock**, **record consumption** (optionally tagging a department), **record wastage**, or **make a manual adjustment** — every action is logged as a movement (Received/Consumed/Adjusted/Wastage) you can review per Business Unit.

### 3.10 Reports and Analytics

**Reports** (`/dashboard/reports`) exports live data for accounting, audits, or further analysis: Reservations, Payments, and Guests as CSV, and a full **Revenue by Department** workbook as XLSX covering every Business Unit's billed revenue in one file.

**Analytics** (`/dashboard/analytics`) is the branch-level equivalent of the Owner's portfolio Analytics page: occupancy, average daily rate, RevPAR, today's revenue, a 7-day revenue chart, booking-source mix, cancellation/no-show analysis, and staff productivity — all computed live from real reservations and payments, scoped to whichever branch is currently selected.

### 3.11 OTA Channels

**OTA Channels** (`/dashboard/channels`) manages two-way iCal calendar sync with Booking.com, Airbnb, or any other iCal-based channel, so a booking made on one channel automatically blocks that room elsewhere — no manual double-booking risk:
- **Importing from** — channels you've connected (per room), each showing last-sync time and any sync error.
- **Give OTAs your availability** — a unique calendar-export link per room to paste into the OTA's "import calendar" field, so it learns about your direct bookings too.
- **Connect a channel** to link a room to a platform (Booking.com / Airbnb / Other).

### 3.12 Automation

**Automation** (`/dashboard/automation`) lets you create no-code notification rules: **New rule** picks a trigger event (from the platform's registry of real events — e.g. low stock), a notification title, and a message body (which can reference the event's own fields, like `{itemName}` or `{currentQuantity}`). Rules can be toggled on/off or deleted at any time.

---

## 4. Business Units

The platform is organized around ten **Business Units** — the operational services a property can run. Each is switched on per branch from the Branches page ([3.2](#32-branches)) and, once active, gets its own set of dashboard pages plus (for most units) a guest-facing ordering/booking page in the guest portal ([1.8](#18-ordering-and-booking-from-your-room-business-unit-guest-pages)).

| Business Unit | Core loop | What's genuinely unique to it |
|---|---|---|
| **Accommodation** | Reservation → check-in → stay → check-out | Room board, housekeeping pipeline, folio/billing hub for every other unit |
| **Restaurant** | Table → Kitchen order board → payment | Kitchen Kanban (shared with Room Service), tables with live floor status, table reservations, promo codes, kitchen stations |
| **Bar & Lounge** | Tab → prepare → serve → pay | Areas/tables/bar seats, drink alcoholic flag, pour recipes |
| **Coffee Shop** | Order → prepare → serve → pay | Counters + seating areas, queue numbers |
| **Spa & Wellness** | Book → check in → treat → pay | Therapists with weekly schedules, treatment rooms with amenities, packages (bundled treatments), retail sales |
| **Gym & Fitness** | Membership / class / PT session | Membership plans & status lifecycle, classes with capacity, personal training, plain gym-floor attendance, retail sales |
| **Conference & Events** | Inquiry → quote → hold → confirm → event → pay | Venues with multiple seating configurations, quote-with-expiry workflow |
| **Laundry Services** | Drop-off → production pipeline → ready → collected | A real multi-stage pipeline (Inspection → Sorting → Washing → Drying → Ironing → Folding → Quality Check) |
| **Pool & Recreation** | Book activity/rental → pay | Activities (sessions/day passes/lessons), cabanas & loungers per pool, equipment rental |
| **Transportation** | Book trip → dispatch → drive → pay | Vehicles with a status lifecycle, drivers, pickup/dropoff locations, live trip-progress states |

### 4.1 The shared pattern

Once you understand one Business Unit's staff dashboard, you understand almost all of them — every unit (except Accommodation, which is structurally different) follows the same page shape:

- **Dashboard** (unit's index page) — today's key stats and a "Get set up" checklist linking to the unit's own setup pages.
- **Catalog pages** (drinks/menu items/treatments/activities/services/plans, and their categories) — create, edit, deactivate ("Unavailable" hides an item from ordering without deleting it or its history), and delete.
- **Physical-space pages** (areas, tables, seats, counters, treatment rooms, venues, pools, fitness areas) — the layout the unit actually operates in.
- **People pages** (staff, therapists, trainers, instructors, drivers) — profiles, specialties, and (where relevant) a weekly availability schedule, each optionally linked to a real Staff record for workforce tracking.
- **Orders/Bookings page** — the actual transaction screen (see below).
- **Finance** — revenue, expenses, and supplier payments scoped to that unit alone.
- **Inventory** — stock on hand, usage, and reorder needs scoped to that unit.
- **Staff** (as a nav item) — that unit's staff roster, leave, and (for Owners) permissions.
- **Reports** — a date-ranged sales report: total sales, orders, average value, discounts, refunds, voids, top items, sales by category/table/method.
- **Settings** — operating hours, currency, tax rate, service charge, and a house-policy text field, all stored per-unit.

**The order/booking lifecycle** is nearly identical across Restaurant (Kitchen board), Bar, and Coffee Shop, and a simplified version of it appears in every other unit's own booking flow:

1. **Create** — add items/services to a cart (with variants like size, and modifiers/options where the item has them), attach a guest name/phone or a known guest, optionally **bill it to a room** (settles automatically at that guest's checkout instead of being paid on the spot).
2. **Advance status** — Open/Pending → Preparing → Ready/Served → (Paid). Kitchen and Bar/Coffee Shop orders can also be **held** and **resumed**, **split** into two checks, or **merged** into another open tab, have items **added** mid-order, or have an individual line **voided**.
3. **Discount** — a manager can apply a one-off discount with a reason; Restaurant orders can also redeem a **promo code** created on the Promotions page.
4. **Pay** — cash, card, or M-Pesa (a real STK push to the guest's phone). A **Void & refund** option exists even after payment, for correcting a mistake.

### 4.2 Accommodation

Accommodation isn't a separate dashboard section — it *is* the core reservation/room/folio system described throughout Sections 2 and 3 (Front Desk, Reservations, Rooms, Housekeeping, Invoices). Its own Finance, Inventory, Staff, and Reports pages exist under `/dashboard/accommodation/*` following the same shared shape as every other unit, scoped specifically to Accommodation's own revenue and stock (housekeeping/laundry supplies, mainly), separate from the portfolio-wide equivalents in Section 3.

### 4.3 Restaurant & Kitchen

Restaurant staff work from a few connected pages:

- **Dining Areas** and **Tables** — create dining areas, then tables within them (name, capacity). Each table's **live floor status** (Available/Occupied/Reserved/Cleaning/Out of service) is separate from any reservation — a table can be "Available" right now even if it has a booking later today. A table card shows its current order and assigned waiter at a glance, if one is open against it, and a **Take order** link jumps straight into the Kitchen board pre-filled for that table.
- **Reservations** — real, future-dated table bookings (party size, date/time, phone, notes), tracked Confirmed → Seated → Completed (or Cancelled/No-show). "Seat" on a confirmed reservation opens the Kitchen board pre-filled with that party's details.
- **Menu** and **Menu Categories** — the food & drink catalog: categories, then items within them (name, price, photo, size/portion variants, a linked recipe of inventory ingredients that auto-deducts stock per order, and reusable modifier/option groups).
- **Promotions** — promo codes (percentage or fixed-amount off, scoped to the whole order, one category, or one item), with optional minimum order amount, usage limit, and expiry — redeemed by staff at the register, distinct from a manager's one-off discount.
- **Recipes** — the one screen for linking any Restaurant, Bar, or Coffee Shop item to the Inventory items (and quantities) one serving actually consumes; an item left unlinked here just doesn't touch inventory when ordered.
- **Kitchen** (`/dashboard/kitchen`) — the actual order board, shared by both restaurant table service *and* Room Service orders from the guest portal. A Kanban of New → Preparing → Ready → Delivered → Paid (Paid capped to the most recent 15, since there's no separate archive view yet). Cards support the full lifecycle described in [4.1](#41-the-shared-pattern) — hold/resume, split, merge, add items, transfer to a different table, reassign the server, apply a discount or promo code, and pay by cash, card, or M-Pesa. If the property has set up **kitchen stations** (e.g. Grill, Salad), orders can be filtered to one station, and a dedicated **station display** mode shows a large, auto-refreshing flat queue suitable for a wall-mounted screen in that section of the kitchen. A **Menu items** panel on the same page lets staff toggle item availability and manage per-item option groups without leaving the board.

### 4.4 Bar & Lounge

- **Areas** and **Seating** — Main Bar/Lounge/Terrace-style areas, each with its own tables (regular seating) and bar seats (counter stools) — genuinely different guest experiences, tracked separately.
- **Drink Categories** and **Drinks** — the drinks menu, each drink flagged alcoholic or not, with optional bottle/glass/shot pricing variants and a pour recipe linking it to inventory.
- **Modifiers** — reusable option groups (e.g. "Strength," "Garnish") attached to drinks from the Drinks page.
- **Orders** (`/dashboard/bar/orders`) — open a tab against a table, bar seat, or room-billed guest; the same full order lifecycle as described in [4.1](#41-the-shared-pattern).

### 4.5 Coffee Shop

- **Counters** and **Seating Areas** — the coffee shop's own service points (Main Counter, Drive-Through, Mobile Pickup) and where guests sit.
- **Menu Categories** and **Menu** — items with size/portion variants and recipe links, same pattern as Restaurant/Bar.
- **Modifiers** — reusable option groups attached to menu items.
- **Orders** (`/dashboard/coffee-shop/orders`) — the same cart-and-lifecycle pattern as Bar, plus a visible **queue number** per order for counter-service pickup.

### 4.6 Spa & Wellness

- **Treatment Categories** and **Treatments** — the treatment menu (name, price, duration).
- **Therapists** — profiles, specialties, and each therapist's real **weekly working-hours schedule** (a 7-day grid, saved as a whole), optionally linked to a Staff record.
- **Treatment Rooms** — Room 1/Couples Suite/Wet Room-style spaces, each with a capacity and an amenity checklist (sauna, steam room, jacuzzi, private shower, lockers, relaxation area, towels/robes provided, aromatherapy, wheelchair accessible, couples room).
- **Appointments** (`/dashboard/spa/appointments`) — book a treatment against a therapist and room (both optional), a guest, and a start time; optionally bill to an accommodation room. Lifecycle: Booked → Confirmed → Checked in → In progress → Completed → Paid, with No-show as an alternative outcome and **Void & refund** available even on a paid appointment.
- **Packages** — bundle several treatments at a package price (e.g. "Couples Retreat"), which can then be **sold** directly (recording a purchase with a redemption count) from the same page.
- **Retail Sales** — sell physical products (oils, creams, gift sets) tagged to Spa in Inventory, decrementing the same stock ledger every other sale uses.

### 4.7 Gym & Fitness

- **Membership Plans** — your own plan types (Monthly, Quarterly, Annual, etc.) with price and duration in days.
- **Members** — **sell a membership** (plan, guest details, start/end dates, payment method) — this single action both creates the membership and records the payment. Status moves through a guarded set of transitions (e.g. Pending → Active via **Activate**, which requires a payment method; Active → Frozen/Cancelled/Expired) so an invalid jump (like reactivating a cancelled membership directly) is never offered as an option.
- **Trainers** — profiles, specialties, optional Staff link and photo.
- **Fitness Areas** and **Equipment** — named areas (e.g. weights room, cardio zone) and equipment items (with quantity), equipment optionally assigned to an area.
- **Classes** — scheduled sessions with a trainer, capacity, and start/end time; guests (or staff on their behalf) **book** in, and staff mark each booking **attended**, **no-show**, or **cancel** it. Booking stops automatically once a class is full.
- **Personal Training** — one-on-one sessions booked against a trainer, with duration, price, and notes; a trainer can't be double-booked for an overlapping slot.
- **Attendance** — plain gym-floor check-in/check-out for active members, independent of any class or PT session.
- **Retail Sales** — same pattern as Spa's retail sales, for gym-tagged inventory (supplements, apparel, etc.).

### 4.8 Conference & Events

- **Venues** — name, description, nominal capacity, and an amenity checklist (projector, LED screen, PA system, microphones, stage, sound mixer, lighting, WiFi, air conditioning, power backup, wheelchair accessible, recording available, catering available/allowed). Each venue can have several **seating configurations** (e.g. the same ballroom seats 200 theatre-style, 100 classroom-style, or 30 boardroom-style) — capacity is set per configuration, not just per venue.
- **Bookings** (`/dashboard/conference-events/bookings`) — track an event through its real sales cycle: Inquiry → **Send quote** (with an optional expiry date) → **Mark tentative hold** → **Confirm** → **Start event** → **Mark completed** → pay (cash or card), with Cancel available at any stage before completion.

### 4.9 Laundry Services

- **Categories** and **Services** — the service catalog (e.g. "Shirt," "Suit — dry clean"), each with a price and turnaround time in hours.
- **Orders** (`/dashboard/laundry-services/orders`) — this is the one unit with a genuine multi-stage production pipeline rather than a simple prepare/serve loop: **Received → Inspection → Sorting → Washing → Drying → Ironing → Folding → Quality Check → Ready**, advanced one stage at a time via **Advance to next stage**, then **Collected** or **Delivered**. Orders can be billed to a room, and paid by cash, card, or M-Pesa.

### 4.10 Pool & Recreation

- **Areas** (pools) — the physical pools at the property.
- **Activity Categories** and **Activities** — sessions, day passes, and lessons, each with a price and optional duration/capacity; an activity is optionally tied to a specific pool (a day pass usually isn't; a lesson often is).
- **Instructors** — swim instructor/lifeguard profiles with specialties, optional Staff link.
- **Rentals** — cabanas and loungers (each sited at a specific pool, with capacity and price for cabanas) and equipment (loanable gear, often shared across pools so tying it to one is optional).
- **Bookings** (`/dashboard/pool-recreation/bookings`) — a single booking can mix activity access, cabana rental, and equipment rental in one cart; activities can carry an optional scheduled session time. Lifecycle: Open → Completed → Paid (cash, card, or M-Pesa), with Cancel available.

### 4.11 Transportation

- **Vehicles** — plate number, make, model, capacity, with a guarded status lifecycle (Available → Assigned → In Trip → Maintenance/Out of Service, with only valid next steps ever offered — a vehicle in maintenance can't jump straight to "In Trip").
- **Drivers** — name, phone, license number, optional Staff link and photo.
- **Locations** — pickup/dropoff/airport/other points (e.g. "JKIA Airport"); the type is just a label for filtering, not a restriction — the same location can serve as a pickup on one service and a dropoff on another.
- **Service Categories** and **Services** — transfer offerings (e.g. "JKIA to CBD") with a price, optional pickup/dropoff locations, estimated duration, and capacity; both pickup and dropoff are optional since a fixed airport route usually has both but an hourly charter often has neither.
- **Bookings** (`/dashboard/transportation/bookings`) — book a trip (service, optional vehicle/driver, optional pickup/dropoff, scheduled time, optional room billing), then dispatch and track it through a real progression: Requested → Confirmed → **Assign & dispatch** (pick an available vehicle) → Assigned → En route → Arrived → **Guest aboard** (In progress) → Mark completed → pay (cash or card).

---

*This guide reflects the platform as implemented today. Features described as "not built yet" (such as Forecast) are called out as such rather than described as if they existed.*
