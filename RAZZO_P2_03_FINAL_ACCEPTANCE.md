# P2-03 Business Dates and Property Timezones — Final Acceptance

Branch `feature/phase2-p203-p206-shared-services` (worktree `phase2-p203-worktree`), stacked on `9444daa`. Nothing pushed, merged, deployed or migrated in production.

## 1. What was verified (not rebuilt)

| Requirement | Evidence |
|---|---|
| IANA timezone stored per property, validated | `properties.timezone` (nullable, CHECK-constrained); `zonedTime.test.ts` (9, no DB) and `p203BusinessDate` reject `+03:00`, `EAT`, `GMT+3`, junk; DB CHECK rejects a direct bad value |
| Daylight saving and unusual transitions | New York 23 h / 25 h days, London, Auckland, **Havana (midnight skipped, day starts 01:00)**, Kiritimati (UTC+14), Pago Pago (UTC−11); day start round-trips |
| Authoritative current business date | `property_business_dates`; trigger permits only "+1 day with version+1" |
| Controlled advancement + ledger | `POST /business-date/close`; append-only `business_day_closures` (no UPDATE, no direct DELETE, contiguous intervals); concurrent closers → exactly one rollover; stale/duplicate → `BUSINESS_DATE_STALE`; fault injected after the ledger insert → nothing changes |
| No automatic midnight rollover | Test: calendar moved 3 days on, business date unchanged, `lagDays = 3` shown |
| Overnight operation / cashier sessions spanning dates | `GET /cashier-sessions/:id/business-dates` attributes each payment to the business date active at its own timestamp; expected cash unchanged |
| Date of an instant derived, history not reinterpreted | `null` / `BEFORE_TRACKING` before tracking began |
| Operational vs financial close | Every response carries `financialClose: NOT_PERFORMED`; the UI states it |
| Permission and property scope | `operatingDay.view/manage/close`; cashier closing own session ≠ day close; branch manager scoped to branch |

## 2. Safety coverage finished in this package (`p203aRefundTruthfulness.test.ts`, 7 tests)

* **Spa void** now has a direct regression test (it only had a code-identical gate before): policy `REQUIRE_APPROVAL` blocks the void; the approval path then lets it proceed.
* **Kitchen/Restaurant, Bar, Coffee Shop, Spa** are all exercised the same way.
* **A provider-paid sale is never marked refunded because its order was voided.** The void is refused *before* any change with `409 PROVIDER_REFUND_REQUIRED`; the payment must be refunded through the shared refund service first (policy gate, provider reversal, uncertain-outcome handling), after which the void proceeds. Cash/non-provider reversals keep their existing truthful local behaviour (and add a linked refund note if a receipt exists).
* **A refund the provider has only accepted (PENDING/PROCESSING) is not reported as money returned.** The payment stays `COMPLETED`, `payment.refund_pending` is audited, the API answers `202 REFUND_PENDING`; through approvals it becomes an unresolved ("uncertain") execution that only reconciliation can close (provider reports `REFUNDED`). A provider `FAILED` is a certain, retryable failure. No second provider call is ever made while unresolved.
* **Defaults:** 24 h approval validity (per-policy override; `APPROVAL_DEFAULT_VALIDITY_HOURS`) and the 15-minute interrupted-execution threshold (`APPROVAL_EXECUTION_STALE_MINUTES`) are configurable, bounded and tested (`p202bApprovalSafetyClosure`). The threshold marks an execution as *needing reconciliation*; it never retries and never proves failure.

## 3. Permissions

`operatingDay.close` and `operatingDay.manage` are implied by nothing and added to **no** default or existing role. Assignment path: the Owner (bypass) or any holder able to grant within their ceiling, via the role editor or an opt-in template.
* `operatingDay.close` is in the opt-in templates **Night Auditor** (delegated night auditor) and **Area Manager** (assign per branch). A General Manager or a custom "Property/Branch Manager" role receives it only if an authorized person adds the key to that role.
* `operatingDay.manage` (timezone, starting the calendar) is in no template: reserved for the Owner or a senior administrator the Owner designates.
* Applying a template creates an inert role; it grants nobody anything until assigned, subject to the grant ceiling and property scope.

## 4. Timezone configuration is usable

New page `/dashboard/operating-day` (registered route, mobile-friendly): shows the branch's time zone and business date; people with `operatingDay.manage` can set the IANA zone and start the calendar; people with `operatingDay.close` see readiness (blockers must be individually acknowledged with a reason) and close the day. Browser-verified (see the final report): the Owner set `Africa/Nairobi`, started the date, closed the day (+1 exactly); a cashier saw the date but no controls and got 403 from the API; a cleaner was denied. **Therefore no release blocker remains for setting the timezone.**

## 5. Reporting compatibility (nothing changed; Finance phase to convert)

| Report family | Today | Eventual basis |
|---|---|---|
| Cash-basis payments by day (`reportingService`) | UTC calendar day | Transaction timestamp, shown by **local calendar date** (property zone) |
| Daily flash / management KPIs | UTC or server-local `setHours(0)` | **Business date** |
| Cashier / variance reports | session period | **Cashier session period** (+ per-business-date breakdown, already available) |
| Occupancy / arrivals | calendar dates (stored at UTC midnight, zone-independent) | **Stay calendar dates** — never shifted by a zone |
| Revenue by unit, accrual views | mixed | **Business date**, decided with the night-audit/finance design (AMB-12) |
| Bar/Coffee/Restaurant "today" helpers using server-local midnight | server clock | local calendar date via `shared/time/zonedTime` |

## 6. Acceptance verdict

Accepted: the verified lifecycle works; timezone setup is achievable by an authorized operator; security and concurrency tests pass; the void/refund misrepresentation is corrected (voids blocked, pending refunds not shown as returned); no historical transaction is reclassified; financial-close claims remain accurate.
