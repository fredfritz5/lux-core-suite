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
