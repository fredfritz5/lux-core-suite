# Phase 3 — Accommodation Role Workspaces (P3-03, P3-04, P3-05)

One Accommodation system. No operating-model switching, no building structures, no readiness dashboards were added.

## 1. Front Desk and Reservations (P3-03)

Existing `/dashboard/frontdesk` already offered arrivals, departures, in-house, room board, guest search, new reservation, check-in and checkout with a live folio. Phase 3 added what was missing:

- **Change dates / extend a stay** — `AmendStayDialog` on every arrival, departure and in-house row, backed by a **new real endpoint** `PATCH /reservations/:id/amend` (not a frontend-only change).
  - Re-checks availability through the same occupancy ledger that guards new bookings; a clash returns 409 `UNIT_NOT_AVAILABLE` with the conflicts named and leaves the booking unchanged.
  - A stay already under way can only change its departure date (`CHECK_IN_LOCKED`).
  - A booking carrying an agreed price (immutable rate lines) is **refused** with `REPRICE_REQUIRED` — silently re-dating it would break what was agreed. A repricing workflow is a recorded gap.
  - Shortening a paid stay reports the resulting overpayment; settling it is a refund decision via approvals.
  - Audited as `reservation.amended` (before/after dates and totals).
  - Room moves are **not** part of this operation.
- **Checkout** shows the computed folio with pending and completed payments separately and the outstanding balance (journey 21).
- **Reservations Agent** (keys: reservations view/manage, guests) lands on the reservations page and sees no cashier, approvals, housekeeping or management navigation; the server refuses refund requests from that role (journey 21b/21c).
- Not added: separate availability-calendar screen (availability is enforced by the ledger on create/amend and visible on the room board); guest merge.

## 2. Housekeeping (P3-04)

- **My Rooms** (`/dashboard/my-rooms`): shows only rooms assigned to the signed-in attendant (identity from the session, not from a client-supplied id), with status, floor, priority; start cleaning, submit for inspection, report a maintenance problem, and a completed list. No guest names, documents, folio or payment data appear.
- Backend: `/rooms/mine` enriched, `/rooms/mine/completed`; another attendant's room returns 404.
- **Supervisor board** (`/dashboard/housekeeping`, existing): assign/reassign (needs `housekeeping_assign`), pass/fail inspection, awaiting-inspection column. Doing ≠ inspecting: an attendant cannot pass inspection (403) and `refuseSelfInspection` applies to non-supervisors.
- **Not built**: explicit "release" and "escalate" actions — no backend concept exists for either. Failing an inspection returns the room to cleaning; escalation today is by maintenance report. Listed as a gap.
- **No silent role changes**: the default `HOUSEKEEPING` grants are unchanged. A strict attendant is a *custom role* (`housekeeping.rooms.work` only); an opt-in template for it is documented in the role matrix, not applied.

## 3. Maintenance and management (P3-05)

- **My Jobs** (`/dashboard/my-jobs`): own assigned jobs, priority and place sorted urgent first; start, finish with note, **report a blocker** (new `blockedReason`/`blockedAt` columns, additive migration `20261101100000_p3_maintenance_blocker`) and clear it. No guest or finance data.
- **Maintenance Supervisor**: the existing board now shows "Blocked: …" on a task; the supervisor sees technician blockers and unassigned jobs (journey 30).
- **Management panels** ("Operations today" on `/dashboard/manage`) from the new `GET /operations/exceptions`: arrivals/departures/overdue/late arrivals, in-house, checkouts with a balance, dirty/unassigned/awaiting inspection/out of service/out of order rooms, open/unassigned/blocked maintenance, approvals waiting for *you*, cashier differences to review and open sessions. Every number is a count of real records; a block is **absent** (not zero) when the viewer lacks the key. "Today" uses the property's time zone when set, otherwise UTC, and says which.
  - Not shown: occupancy percentage, revenue forecasts, "staff workload" scores — nothing was invented. Staff workload remains the existing shift/work-assignment panels on the same page.
- **Night Auditor**: uses the Phase 2 operating-day screen with `operatingDay.view` + `operatingDay.close` only. `operatingDay.manage` is never auto-granted. The screen states that closing the operating day is an operational rollover and not a financial close. A "Night Auditor" role is a custom role/template composed of those keys.

## 4. Role-driven navigation
Navigation entries and landing order come from the effective access snapshot (`route-registry`, `landing`, `role-nav`); no job-title strings. New workspaces appear for any role holding their key, and are last in landing priority so no existing role's landing page changed. Navigation never grants authority; every action is re-checked server-side.
