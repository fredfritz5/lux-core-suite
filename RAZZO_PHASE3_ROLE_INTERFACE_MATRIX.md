# Phase 3 — Role Interface Matrix

Levels: **B** backend capability exists · **I** interface exists · **W** wired to real data · **T** workflow tested (browser journey and/or real-DB test) · **P** released to production (none — Phase 3 is local only).
A workspace is derived from the effective access snapshot, never from a job title. The role names below are descriptive labels for permission combinations; the "Keys" column is what actually opens the screen.

| Role (label) | Workspace | Route | Keys that open it | B | I | W | T | P |
|---|---|---|---|---|---|---|---|---|
| Front Office / Receptionist | Front Desk | `/dashboard/frontdesk` | `reservations` (+ `payments` for taking money) | ✅ | ✅ | ✅ | ✅ journeys 15–21 | — |
| Reservations Agent | Reservations | `/dashboard/reservations` | `accommodation.reservations.view`, `reservations`, guests | ✅ | ✅ (existing page) | ✅ | ✅ 21b/21c (no cashier/approvals/housekeeping/management; refund refused) | — |
| Cashier (any outlet) | Cashier | `/dashboard/cashier` | `payments` or `<unit>.orders.settle` (outlet list is what the person is authorised for) | ✅ | ✅ | ✅ | ✅ 1–8, 35–36 | — |
| Cashier supervisor / Accountant | Cashier history, review | same | `cashier.session.view / review / supervise` | ✅ | ✅ | ✅ | ✅ backend (p3Workspaces + P2-01 suites); browser: review UI not driven | — |
| Approver / Manager | Approvals | `/dashboard/approvals` | decision scope from the approval policy + `payments.refund` | ✅ | ✅ | ✅ | ✅ 9–14 | — |
| Any employee asking for a refund | Request refund dialog | in Cashier | `payments` (request only) | ✅ | ✅ | ✅ | ✅ 9 | — |
| Room Attendant | My Rooms | `/dashboard/my-rooms` | `housekeeping.rooms.work` | ✅ | ✅ | ✅ | ✅ 22–26 | — |
| Housekeeping Supervisor | Housekeeping board | `/dashboard/housekeeping` | `housekeeping`, `housekeeping_assign` | ✅ | ✅ (existing) | ✅ | ✅ 27 (pass inspection); assign/fail covered by earlier suites | — |
| Maintenance Technician | My Jobs | `/dashboard/my-jobs` | `maintenance.tasks.work` | ✅ | ✅ | ✅ | ✅ 28–29 | — |
| Maintenance Supervisor | Maintenance board | `/dashboard/maintenance` | `maintenance_manage` | ✅ | ✅ (blocker indicator added) | ✅ | ✅ 30 | — |
| General Manager / Front Office Manager | Management overview + Operations today | `/dashboard/manage` | `reports` + `staff` (blocks inside need their own keys) | ✅ | ✅ | ✅ | ✅ 31–33 | — |
| Night Auditor | Operating day | `/dashboard/operating-day` | `operatingDay.view`, `operatingDay.close` (never `manage`) | ✅ | ✅ (Phase 2 page) | ✅ | ✅ 34 | — |
| Restaurant-only / Bar-only org | Shared Cashier | `/dashboard/cashier` | unit settle key | ✅ | ✅ | ✅ | ✅ 35–36 | — |
| Accommodation-only org | Front Desk | `/dashboard/frontdesk` | as above | ✅ | ✅ | ✅ | ✅ 37 | — |

## Multi-role
A person with several assignments sees the union of workspaces, but each *action* is judged against the assignment that covers that branch/unit (`hasPermissionInContext`); permissions from one assignment are never combined with another's property or unit. The "Dan Dual" seed user (attendant + technician keys in one role) shows both My Rooms and My Jobs.

## What deliberately did not change
- Existing roles' key sets (`HOUSEKEEPING`, `FRONT_DESK`, `GM`, …) — no production grant was widened.
- **Opt-in templates** (custom roles an Owner can create; none applied automatically):
  - Room Attendant (strict): `housekeeping.rooms.work`
  - Technician (strict): `maintenance.tasks.work`
  - Night Auditor: `operatingDay.view`, `operatingDay.close`
  - Reservations Agent: `accommodation.reservations.view`, `reservations`, `guests.view`, `guests.manage`
  These are the exact sets used by the acceptance seed.

## Known gaps
Housekeeping "release" and "escalate" actions (no backend concept); repricing a booking that has an agreed price; browser coverage of cashier supervisor review; Restaurant/Bar front-line workspaces (Phase 4).
