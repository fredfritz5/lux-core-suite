# P2-01 — Cashier Session Architecture

A cashier session is an **accountability and reconciliation layer** over existing payments. It is not a second ledger: it never creates, edits or re-reports payments. `payments` stays the single source of money truth; a session is the window during which one cashier was responsible for one drawer at one outlet.

## Model

`cashier_sessions` (tenant-scoped, RLS forced): `propertyId` + `businessUnitId` (the **outlet**), `collectionPoint` (the **drawer**, default `MAIN`), `openedByStaffId/UserId` (the **cashier**), `openingFloat`, `openedAt`, close data (`closedAt`, `closedByUserId`, `closeMode` SELF|SUPERVISOR, `countedCash`, `expectedCash`, `cashVariance`, `closingSummary` JSON snapshot, `closingNote`), `discrepancyStatus` (NONE | PENDING_REVIEW | REVIEWED) with reviewer fields, optimistic `version`.

`payments.cashierSessionId` — nullable, write-once pointer. `NULL` = no evidence of a session, and stays NULL. **Historical payments are never backfilled.**

## Lifecycle and rules

| Concern | Rule | Enforced by |
|---|---|---|
| One drawer, one cashier | At most one OPEN session per drawer (case-insensitive name) and per cashier | Partial unique indexes |
| Hand-over / employee switching | Close, then open. No implicit takeover | Above + service |
| Abandonment | Never auto-closed. A supervisor closes it (`supervisor-close`, reason required, cannot be own session) | Service |
| Float | `openingFloat ≥ 0`, recorded at open | CHECK |
| Expected cash | `openingFloat + cash collected (COMPLETED and later-REFUNDED CASH) − cash refunded while the session was open` | Service (`computeTotals`) |
| Counted cash | Entered at close, `≥ 0`; `cashVariance = counted − expected` | CHECK + service |
| Non-cash | Reported per method (M-Pesa, card); never part of expected cash | Service |
| Pending payments | Not counted; **block close** (`SESSION_HAS_PENDING_PAYMENTS`) until resolved by the provider flow | Service |
| Refunds/voids | Refunds are payment-layer events. In-session cash refunds reduce expected cash; refunds **after close** are reported as `postCloseRefunds` and never alter the closed snapshot | Service |
| Closed immutability | After CLOSED only the discrepancy-review fields (and version) may change; no reopen | DB trigger |
| Corrections | Not edits: a variance is reviewed (note, reviewer ≠ opener/closer), the figures stay | Service + trigger |
| Concurrency | Close takes `SELECT … FOR UPDATE`; attribution takes `FOR SHARE`; stale `expectedVersion` → `SESSION_VERSION_STALE`; the payment guard trigger re-checks that the session is OPEN and matches tenant/property/BU | Locks + trigger |
| Operating day | No assumed boundary; a session spans whatever it spans | — |

## Attribution — the evidence rule

A payment gets `cashierSessionId` only if, at row creation and inside the same transaction: an authenticated staff member (verified request context or explicit receiver) is collecting it, **that** staff member has an OPEN session, and the session is at the **same property and Business Unit**. Otherwise `NULL`. Wired at all four creation sites in `paymentService.ts` (reservation M-Pesa/card, reservation cash, generic cash, gateway). Status updates (callbacks, retries) never touch the pointer, so attribution is idempotent and cannot double-post. The reconciliation view surfaces `unattributedCollections` as a hint only — it never auto-attributes.

## Authorization

New keys: `cashier.session.open`, `.close` (implied by `payments`, `restaurant.orders.settle`, `bar.orders.settle`, `coffeeShop.orders.settle`), `.view`, `.review` (implied by `payments.refund`), `.supervise` (implied by nothing — Owner bypass or explicit grant only).

- Opening/closing own session needs the key **and** the unit's own collection key, evaluated by the existing per-assignment resolver for (property, BU) — so a bar cashier cannot open a restaurant drawer and a P1 cashier cannot name P2.
- Supported units: accommodation→`payments`, restaurant→`restaurant.orders.settle`, bar→`bar.orders.settle`, coffee_shop→`coffeeShop.orders.settle`; others → `UNIT_NOT_SUPPORTED`.
- No refund/void/discount authority is implied by any cashier key. Reviewers cannot be the opener or closer. A supervisor cannot supervise-close their own session.
- Grant ceilings are untouched: the new keys flow through the existing catalog/implication machinery.
- A session the caller may not see is `404 SESSION_NOT_FOUND` (existence not disclosed). A cashier whose role is revoked mid-session loses own-close; a supervisor can close it.

## API (`/cashier-sessions`, all `requireAuth + attachPropertyContext`)

`POST /` open · `GET /mine` · `GET /` history (filters: unit, status, discrepancy, from/to, cursor/limit) · `GET /:id` · `GET /:id/transactions` (no guest PII) · `GET /:id/reconciliation?countedCash=` (preview, blockers, `canClose`) · `POST /:id/close` · `POST /:id/supervisor-close` · `POST /:id/review`.

Errors: `{ error, code, details? }` with stable codes: `UNIT_NOT_SUPPORTED, UNIT_NOT_ACTIVE, NOT_AUTHORIZED_FOR_OUTLET, PROPERTY_REQUIRED, SESSION_ALREADY_OPEN_FOR_CASHIER, SESSION_ALREADY_OPEN_AT_POINT, SESSION_NOT_FOUND, SESSION_CLOSED, SESSION_VERSION_STALE, SESSION_HAS_PENDING_PAYMENTS, INVALID_AMOUNT, REASON_REQUIRED, REVIEW_NOT_REQUIRED, REVIEW_ALREADY_DONE, SESSION_NOT_CLOSED, REVIEWER_IS_CLOSER, INVALID_REQUEST`.

## Audit

`cashier_session.opened`, `.open_denied`, `.closed`, `.supervisor_closed`, `.discrepancy_reviewed` (resource `cashier_session`, category payments).
