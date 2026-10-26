# Accommodation UX design (AC-S3)

One Accommodation workspace per property. There is nothing to choose or set up before a hotel can sell a room.

## Principles

1. **One way of selling rooms.** No operating models, no eligibility, no readiness, no buildings requirement. A room is either sellable or it is not.
2. **The menu is the workflow.** Today, Front Desk, Bookings, Rooms, Prices, Guests, Housekeeping, Payments, Reports, in the order a day at a hotel goes. Everything else is under "More".
3. **No wizard.** The old guided setup is replaced by a static *Help & Getting Started* page. Reading it is never required, and nothing is blocked until it has been read.
4. **Plain words.** "Rooms", "Room Types", "ready to sell", "needs cleaning". No enum names, no "override", no "eligibility".
5. **Mobile first.** Checked at 375 px: no horizontal scroll, tap targets in a single column, filters stacked.

## Navigation

| Entry | Page | Notes |
|---|---|---|
| Today | `/dashboard/manage` (management) or the Accommodation overview | Real counts: arrivals, in-house, departures, overdue check-outs, rooms ready to sell |
| Front Desk | `/dashboard/frontdesk` | Unchanged |
| Bookings | `/dashboard/reservations` | Unchanged |
| Rooms | `/dashboard/rooms` (alias of `/dashboard/accommodation/units`) | Status tiles, search, room type and status filters, Add rooms or apartments, Add one room, Import from Excel |
| Room Types | tab beside Rooms | Name, capacity, price per night |
| Prices | `/dashboard/accommodation/rates` | Rate plans, commercial policy, quote preview |
| Housekeeping, Payments, Reports | unchanged | |
| Help & Getting Started | `/dashboard/help` | Eight static lessons |

Owner portfolio (`/dashboard/owner/accommodation`): each branch with its real room counts and an "Open branch" button. No model controls.

## Rooms page

* Status tiles: occupied, ready to sell, need cleaning, out of service. A room that is ready but not for sale is not counted as ready to sell.
* One room form with five fields: room number, room type, name (optional), floor (optional), "can be sold".
* Bulk add ("Add rooms or apartments") and Excel import are one click away from the same page.

## Pricing

Nightly, weekly and monthly rate plans exist already and are unchanged. What a stay is charged:

| Basis | Rule |
|---|---|
| Nightly | Each night is priced on its own date, so a seasonal or weekday rule applies night by night. Check-out day is never charged. |
| Weekly | Each full seven-night block is one weekly price. Leftover nights are refused unless the plan carries an approved nightly remainder price. |
| Monthly | Each calendar-month portion is prorated over **that month's real number of days** (February 28 or 29, never an assumed 30). A stay across two months is two lines. |
| Agreed total | A manager types one amount for exactly the quoted dates. It replaces the rate card for that quote. |
| Negotiated discount | A manager takes a percentage or a fixed amount off the rate-card result. Never below zero. |

Agreed prices are **per quote**, never a change to the rate plan. They need the rate-management permission (the quote form hides the controls for everyone else and the server refuses the request anyway), and a written reason is mandatory. The reason, the rate-card figure and the agreed figure are stored in the quote's immutable snapshot and in the audit log (`accommodation.quote.agreed_price`). The accepted reservation copies the quote's lines, so a later rate change never alters it.

## Help & Getting Started

Eight lessons, in order: room types, rooms, prices, make a reservation, check a guest in, keep rooms clean, check out and settle, reports. Each lesson has two or three short steps and a button that opens the real page. The page has no queries, no saved progress and no gating.

## Out of scope here

Setup of channel managers, taxes and fees, and tenancy (residential rental) workflows are unchanged and are not part of this simplification.
