# Phase 2 — Operational Interface Dependencies (Cashier UI spec and shared-service contracts)

**No Cashier UI is built in P2-01.** Therefore no end-to-end browser Cashier acceptance is claimed. This is the spec the future UI must satisfy against the API in `RAZZO_P2_01_CASHIER_SESSION_ARCHITECTURE.md`.

## Cashier UI (future, mobile-first 375px)

1. **Start of shift:** outlet picker (only units where the user holds open+collect keys; from the access snapshot), drawer name (default MAIN), opening float, "Open session". Errors map to plain language: `SESSION_ALREADY_OPEN_FOR_CASHIER` → "You already have an open session — resume it"; `SESSION_ALREADY_OPEN_AT_POINT` → "This till is open under another cashier".
2. **During shift:** persistent banner with unit, drawer, opened-at, running cash expected. Take-payment screens are the existing POS/front-desk flows; they need no new call — attribution is automatic. If no session is open, show a non-blocking prompt (payments still work, unattributed).
3. **Transactions:** list from `/transactions` (method, amount, status, time, refund flag). Pending items shown with a "waiting for provider" state.
4. **Close:** enter counted cash → live `/reconciliation?countedCash=` shows expected, variance, explanation, blockers. Close disabled while `canClose=false`; send `expectedVersion` from the detail. On `SESSION_VERSION_STALE` reload.
5. **Supervisor view:** history with discrepancy filter, supervisor-close (reason field), discrepancy review (note). Owner/GM see by view key; supervise only if granted.
6. Hide controls using capability keys; the server is the authority.

## Minimal data contract

Session: `{ id, propertyId, businessUnitId, collectionPoint, status, version, openingFloat, openedAt, closedAt?, countedCash?, expectedCash?, cashVariance?, discrepancyStatus, closeMode?, closingSummary? }` (money as 2-decimal strings). Reconciliation: `{ totals{cash{collected,refundedInSession}, nonCash{METHOD{collected}}, counts, pending{count,amount}, postCloseRefunds}, expectedCash, cashVariance?, explanation, blockers[], canClose, unattributedCollections? }`. Transaction item: `{ id, method, amount, status, createdAt, refundedAt? }` — no guest PII.

## Contracts for other shared services

- **Approvals (P2-02):** configurable policies per tenant/BU, no invented thresholds; request ≠ approver; cashier keys never imply refund/void; first consumer: variance review escalation.
- **Receipts:** only for COMPLETED payments; PENDING yields none; receipt may cite the session as collection point.
- **Business date:** to be decided (see shared-services doc); P2-01 does not depend on it.
- **Charge-to-room:** stays Accommodation-only; standalone Restaurant/Bar settle via payments + sessions with no reservation.

---

# P2-02 additions — approval interfaces (specification only; none built)

**No approval UI exists, so no browser acceptance is claimed (browser testing: not applicable to this package).** All four interfaces below use the same API and the same server-side permission rules as the future Flutter app; none re-derives authority on the client (D78). Each is a *task-first* screen for one role, not a slice of a generic dashboard.

## Common contract

Approval: `{ id, operationType, subjectType, subjectId, propertyId, businessUnitId, requestedByUserId, reason, amount, policyId, policyVersion, status, effectiveStatus, version, createdAt, expiresAt, decidedAt, decidedByUserId, decisionNote, execution{status, attempts, executedAt, executedByUserId, error, resultResourceId} }`; detail adds `history[{action, actorUserId, note, createdAt}]`. Always render `effectiveStatus` (a lapsed request reads EXPIRED before the next sweep). Approved ≠ done: show execution state separately ("Approved — not yet refunded", "Refund failed — retry or investigate"). Send `x-property-id` for the branch being worked.

## 1. Manager approval inbox (GM / Restaurant, Bar, Front-office manager)
Source: `GET /approvals/pending`. One row = who asked, what record (amount, method, outlet), why, how long left. Actions: **Approve** (optional note), **Reject** (note required), then **Carry out** (`POST …/execute`) as an explicit second step with a visible result. Hide Approve/Reject on own requests (server returns `SELF_APPROVAL_FORBIDDEN` anyway). On `SUBJECT_CHANGED`/`APPROVAL_EXPIRED` show the reason and offer nothing but dismiss.

## 2. Cashier refund request (inside the cashier workspace)
From a completed payment in the open session: "Request refund" → reason (required) → `POST /approvals`. Then a "My requests" list (`GET /approvals/mine`) with status chips and Cancel while pending. Show `APPROVAL_ALREADY_OPEN` as "already requested — view it" using `details.existingId`. The cashier never sees a refund button that the server would refuse; direct refund stays only for refund-authorized roles, and shows "needs approval" when the API answers `APPROVAL_REQUIRED`.

## 3. Restaurant manager exception queue
Pending approvals filtered to `businessUnitId=restaurant` at the current branch, grouped with the cashier-session discrepancies awaiting review (P2-01 `GET /cashier-sessions?discrepancy=PENDING_REVIEW`). Same actions as the inbox; discrepancy review stays its own endpoint.

## 4. Accommodation supervisor approval queue
Same inbox filtered to `businessUnitId=accommodation`; amount and folio context come from the linked payment/reservation read model (not duplicated in the approval row).

## Policy settings (owner / policy manager)
`GET|POST|PATCH /approval-policies`: per operation, optional branch/unit, optional amount band (blank = unbounded), "require approval before direct refund", validity hours. Shows `version`; send `expectedVersion` on edit (`POLICY_VERSION_STALE` → reload). No default values are pre-filled.

## Awaiting integration (not available from any screen yet)
Void, payment adjustment, discount, complimentary, cash-variance write-off, stock adjustment, wastage, rate override, period reopen.
