# Phase 2 — Property Timezone and Business-Date Foundation: Architecture

Branch `feature/phase2-p2-02-approval-engine` (worktree `phase2-p202-worktree`). Source decisions: Roadmap Phase 2 scope item (f) "business date per property with day-close service"; DEC-19 ("business date in Phase 2; persistence decided with night audit"); GAP-RP01 ("no business date / night audit; UTC midnight in reports"); AMB-12 (which reports use the business date — **still open**).

## 1. What exists today (inspection)

| Area | Finding |
|---|---|
| Organization / property timezone | **None.** No `timezone` anywhere in the schema (`Tenant`, `Property`). |
| Timestamps | Every record uses UTC instants (`DateTime`, `createdAt`). Correct and left untouched. |
| Reservation dates | `checkIn`/`checkOut` are calendar dates stored at UTC midnight. They are timezone-independent calendar dates and **must not** be timezone-shifted. |
| Payment timestamps | `createdAt` (UTC); cash-basis reports window by it. |
| Cashier sessions (P2-01) | `openedAt`/`closedAt` instants; no date semantics. |
| Reports | `reportingService` windows "today" by the **UTC** calendar day and says so (`timezone: "UTC"`). Several unit services (`barService`, `coffeeShopService`, `restaurantService`, `coffeeShopOrderService`, `aiService`) instead use **server-local** `setHours(0,0,0,0)`. The two are inconsistent with each other and with any hotel's real day. |
| Scheduled jobs | `holdExpirySweeper`, `otaSyncPoller` work on instants; unaffected. |
| Date libraries | None used for zones; Node's built-in `Intl` (ICU tz database) is sufficient and adds no dependency. |

**Decision: existing reports are NOT silently rewired in this package.** Changing what "today" means would change reported revenue for existing customers. The service below is what they will adopt, deliberately, in a later reporting package (listed in §9).

## 2. Vocabulary (kept apart on purpose)

| Concept | Definition | Stored? |
|---|---|---|
| Transaction timestamp | The instant a thing happened (UTC). | Yes, already, everywhere. Never rewritten. |
| Local calendar date | The date on the wall in the property's timezone at an instant. Changes at local midnight. | No — derived (`localDateString(instant, tz)`). |
| **Active business date** | The property's authoritative operating date. Changes **only** when an authorized person advances it. | Yes — `property_business_dates`. |
| Cashier session period | `openedAt`…`closedAt` of a drawer's accountability window (P2-01). May cross midnight and rollovers. | Yes (P2-01), unchanged. |
| Business-day close | An **operational rollover**: business date D → D+1, recorded in an append-only ledger. **Not** an accounting close. | Yes — `business_day_closures`. |
| Reporting period | A range chosen by a report: either instants or business dates. | No. |

The server clock reaching midnight changes the local calendar date and nothing else: the business date stays until a manager advances it, and the gap is visible (`lagDays`).

## 3. Timezone model (`backend/src/shared/time/zonedTime.ts`)

- **IANA identifiers only** (`Africa/Nairobi`, `Europe/London`, `America/New_York`). Fixed offsets, abbreviations (`EAT`, `+03:00`, `GMT+3`) are rejected in the service **and** by a database CHECK, because offsets change with daylight saving.
- **Stored on the property** (`properties.timezone`, nullable). **No default, no Kenya assumption:** existing properties stay `NULL` ("not configured"); the business-date feature refuses to start until an authorized person sets it. There is no organization-level default (none exists to inspect); a tenant default can be added later without changing this contract.
- Conversion is one reusable module: `localDateString`, `startOfLocalDay`, `localDayBounds`, `addDays`, `daysBetween`, `isValidTimeZone`.
- **Daylight saving:** day boundaries are *found from the zone rules*, never computed as date+24 h. Verified: New York spring-forward day = 23 h, autumn = 25 h; London and Auckland likewise; Havana's change skips local midnight (00:00→01:00), so that day starts at 01:00. A date a zone skipped entirely resolves to the first real instant after it.
- Changing a property's timezone later is audited, does **not** change the business date, and does not rewrite history (each ledger row keeps the zone it was closed under).

## 4. Business-date state and ledger

`property_business_dates` — one row per property: `currentBusinessDate` (DATE), `activeSince` (instant), `timezone`, `version`. A database trigger permits **only** "same date" or **exactly +1 day with version+1 and a later `activeSince`** — a skipped or rewound date is impossible whatever the application does.

`business_day_closures` — append-only ledger, one row per closed date: `businessDate`, `nextBusinessDate`, `startedAt`, `closedAt`, `timezone`, `localCalendarDateAtClose`, `closedBeforeCalendarEnd`, `closedByUserId`, `closeKind` (= `OPERATIONAL_ROLLOVER`), `readiness` snapshot, `acknowledged` codes, `note`. Intervals are contiguous (`startedAt` of D+1 = `closedAt` of D). `UPDATE` and direct `DELETE` are refused by trigger and privilege; rows go only with their tenant/property by foreign-key cascade.

**The business date of an instant is derived**, never stamped:

```
instant t  →  the ledger row with startedAt ≤ t < closedAt  →  its businessDate
           →  else, if t ≥ activeSince of the live state    →  currentBusinessDate
           →  else null  (BEFORE_TRACKING / NOT_TRACKED)
```

So **no historical record is ever given or re-given a business date**: anything before tracking began reports `null`, and a record's date can never drift after the fact. (This also means no columns were added to `payments` or `cashier_sessions`.)

All Business Units at a property share this one state. There is no per-unit calendar; an outlet-specific policy would need an approved requirement first.

## 5. The close lifecycle (operational rollover)

`GET /business-date/close-readiness` → `POST /business-date/close`.

Request: `{ expectedBusinessDate, expectedVersion, acknowledge?: [codes], note? }`. In **one transaction**: lock the state row (`FOR UPDATE`) → verify the expectation (else `BUSINESS_DATE_STALE`, nothing changed) → evaluate readiness → insert the ledger row → compare-and-swap the state (+1 day, version+1) → audit. Any failure rolls the whole thing back — there is no partially-closed state, so an interrupted close simply did not happen (tested with a fault injected after the ledger insert).

| Check | Severity | Meaning |
|---|---|---|
| `OPEN_CASHIER_SESSIONS` | BLOCKER | Open drawers. **Never closed for you.** |
| `PENDING_PAYMENTS` | BLOCKER | Provider has not confirmed. |
| `UNRESOLVED_FINANCIAL_EXECUTIONS` | BLOCKER | An approved financial operation is interrupted / has an unknown provider outcome (P2-02 reconciliation). |
| `UNREVIEWED_CASH_DISCREPANCIES` | WARNING | Closed sessions with variances awaiting review. Never blocks. |
| `OPEN_APPROVAL_REQUESTS` | WARNING | Pending/approved-unexecuted requests. Never blocks. |
| `BEFORE_CALENDAR_DAY_END` / `BUSINESS_DATE_BEHIND_CALENDAR` | INFO | Closing early / overdue by N days. |
| `ACCOUNTING_CLOSE_NOT_AVAILABLE` | INFO | Always present: **no accounting close exists**. |

A BLOCKER is passed only by naming its code in `acknowledge` **with a reason** (≥3 chars); the carried-over items are recorded in the ledger and audit. Otherwise `409 CLOSE_PRECONDITIONS_NOT_MET` (audited as `business_date.close_blocked`). Dates advance strictly one day at a time, so an overdue property closes each missed day in turn. Responses always carry `closeKind: "OPERATIONAL_ROLLOVER"` and `financialClose: { status: "NOT_PERFORMED" }`. **Nothing here posts journals, adjusts balances, recognises revenue or performs night audit**; those need the future accounting capability, and the API says so rather than implying a financial close.

## 6. Cashier sessions across business dates

- A session **may span several business dates** (an overnight front desk); rollover never closes it. Its `openedAt`/`closedAt`, expected cash, counted cash and variance keep their P2-01 semantics unchanged.
- For reporting, `GET /cashier-sessions/:id/business-dates` places each attributed payment on the business date **active at that payment's own timestamp** (and refunds on the date of the refund). It reports `openedOnBusinessDate`, `closedOnBusinessDate`, `spansMultipleBusinessDates`, and an `untracked` bucket for instants before tracking began. Payments are **not** all assigned to the opening date.
- Closing a session grants no day-close power: `operatingDay.close` is a separate permission implied by nothing (tested: a cashier closes their own session and still gets 403 on the day).

## 7. Authorization (same resolver as WP-8C / Phase 1(b))

| Key | Gives | Implied by |
|---|---|---|
| `operatingDay.view` | See status, history, resolve a date | `payments`, the units' settle keys, `cashier.session.view`, `operatingDay.close`, `operatingDay.manage` |
| `operatingDay.manage` | Set the property timezone; start the calendar | nothing |
| `operatingDay.close` | Read readiness; advance the date | nothing (Owner bypass, or explicit grant — e.g. a GM does **not** have it by default) |

Evaluated per property by `hasPermissionInContext`; a branch must be identified (header, or implied for a single-branch organization). Refusals are audited (`business_date.denied`). Other organization/branch → refused.

## 8. API (`/business-date`)

`GET /` status (`TIMEZONE_NOT_CONFIGURED | NOT_STARTED | ACTIVE`, `currentBusinessDate`, `localCalendarDate`, `lagDays`, `version`) · `PUT /timezone` · `POST /initialize` (default = the property's local date; refuses a date >1 day from it) · `GET /close-readiness` · `POST /close` · `GET /history` · `GET /resolve?at=ISO`. Errors `{ error, code, details? }`: `PROPERTY_REQUIRED, NOT_AUTHORIZED, TIMEZONE_INVALID, TIMEZONE_NOT_CONFIGURED, NOT_STARTED, ALREADY_INITIALIZED, BUSINESS_DATE_INVALID, BUSINESS_DATE_OUT_OF_RANGE, BUSINESS_DATE_STALE, CLOSE_PRECONDITIONS_NOT_MET, ACKNOWLEDGEMENT_NOT_APPLICABLE, REASON_REQUIRED, INVALID_REQUEST`. Dates are plain `YYYY-MM-DD` strings, instants ISO-8601 UTC — identical for web and a future Flutter client.

## 9. Interfaces prepared for later packages (not built)

- **Cashier close / day close UI** — readiness list with per-item links; the acknowledge dialog must show the carried-over items and require the reason.
- **Night audit / accounting close** — will consume the ledger (`closeKind` is a CHECK-constrained value precisely so a different kind can be added deliberately) and must append its own, separately-named event; it must not be inferred from the operational rollover.
- **Receipts (P2-03)** — a receipt can record `businessDateForInstant(issuedAt)` at issue time as data, using `makeBusinessDateResolver`.
- **Reporting** — replace the UTC-midnight / server-local `setHours` windows with `localDayBounds` or business-date ranges **report by report**, with the open question AMB-12 answered first (which reports are business-date based).
- **Charge-to-room / restaurant hours** — use `shared/time/zonedTime` for opening-hours maths; no unit should hand-roll offsets.

## 10. Decisions still needed from the business
Which reports use the business date (AMB-12) · whether any outlet genuinely needs its own operating day (none assumed) · whether a property may close its day with open drawers by default (currently: only knowingly, with a reason) · who in each role template should receive `operatingDay.close` / `operatingDay.manage` (nobody does by default).
