# Razzo Phase 2 — Shared Operational Services: Architecture Reconciliation

Baseline: `9014d3c` (Phase 1(b), on WP-8C `70fc9fa`, on the Accommodation simplification line). Only **P2-01 Cashier Sessions** is implemented in this package. Everything else below is reconciliation and contract.

## A–F at a glance

| # | Service | Exists today | Incomplete / missing | Shared by | Scope enforcement | Financial consequence | Needed next |
|---|---|---|---|---|---|---|---|
| A | **Cashier sessions / attribution** | Only `payments.receivedByStaffId` (who took a payment, write-once). No session, drawer, float or reconciliation. | Everything session-shaped. | Accommodation front desk, Restaurant, Bar, Coffee Shop (later Spa/Retail). | Per-assignment resolver: property + Business Unit + key. | Cash accountability; variance. | **P2-01 (done here).** |
| B | **Approvals** | Ad-hoc permission checks (`payments.refund`, `restaurant.pos.void/discount/refund` keys exist as permissions). No request/approve workflow, no policies. | Request → decision workflow, configurable policies, separation of duties. | Refunds, voids, discounts, cash variance review, stock write-offs. | Same resolver; approver ≠ requester. | Money leaves the business. | P2-02 (contract only now). |
| C | **Receipts** | Folio/invoice views; M-Pesa confirmation via payment status. No issued-receipt entity, no KRA eTIMS. | Receipt numbering, issue-on-COMPLETED, reprint audit, eTIMS. | All paying units. | Property + BU. | Tax/legal. | Later package (contract only). |
| D | **Notifications** | `Notification` model + `notificationService` (staff feed filtered by property and type→permission map; no recipient columns, one shared `readAt`). | Per-recipient routing/read state (needs migration). | Everything that raises events. | Property scope + type gating. | None directly. | Later; P2-01 raises no new notifications. |
| E | **Business date / operating day** | **No convention.** No business-date or night-audit entity in the codebase; reports use calendar/UTC ranges (`reportingService` uses `timezone: "UTC"`). | A defined day boundary and close-of-day. | Reporting, cashier sessions, night audit. | Property. | Day-end totals. | Decision needed (see below). P2-01 assumes **no** boundary. |
| F | **Charge-to-room** | Accommodation-only: kitchen/bar orders for an in-house room "ride the room folio, settled at checkout" (`KitchenOrder`/`BarOrder` link to a reservation; folio computes charges from item snapshots). | Not a shared service; coupled to reservations. | Restaurant/Bar *when a hotel is present*. | Property + reservation. | Posts to folio, no cash. | Keep optional; standalone BUs must never need it. |

## Findings that shaped P2-01

1. **No outlet/collection-point structure exists.** Areas/counters are seating/prep concepts, not cash points. We did not invent a table: an *outlet* is `(property, Business Unit)` — both already exist — and a physical drawer is a named `collectionPoint` string on the session.
2. **Outlet ≠ property ≠ employee.** Property = branch. Business Unit = the trading unit at that branch (restaurant, bar…). Employee = staff identity. A session ties all three plus a drawer.
3. **Payments have three attribution styles today.** Reservation cash passes an explicit receiver; non-reservation CASH (`recordGenericPayment`) uses the receiver; gateway payments (M-Pesa/card, `PENDING` first) record no receiver, so the verified request context is the only evidence of who initiated them.
4. **Status transitions are owned by the payment layer** (PENDING→COMPLETED/FAILED; COMPLETED→REFUNDED). Sessions read these, never write them.
5. **Business date.** There is none, so P2-01 does not use midnight or a night-audit: a session is bounded only by its own `openedAt`/`closedAt`. Sessions may span midnight; reports group by the session, not the calendar day.

## Decisions needed from the owner (not invented)

- Day boundary: midnight in property timezone vs night-audit close vs configurable cut-off. (Property timezone is not stored today.)
- Approval thresholds and who approves what (refund/void/discount limits). No amounts are assumed.
- Whether auto-close of abandoned sessions is ever wanted (P2-01 deliberately never auto-closes; a supervisor closes with a recorded reason).

## Contracts for later packages (no implementation here)

- **Approvals:** a request table keyed by (action type, subject id, property, BU), a configurable policy per tenant/BU (`requiresApproval`, `approverKey`, optional limits set by the business), requester ≠ approver, decision audited. Cashier permissions never imply refund/void; a variance review (`cashier.session.review`) is the first consumer.
- **Receipts:** issued only for `COMPLETED` payments; `PENDING` produces none; receipts reference the payment (and may show the session as the collection point) but never the reverse.
- **Business date:** whichever convention is chosen is exposed as a function `businessDateFor(propertyId, instant)`; sessions then *optionally* record the business date at open. Nothing in P2-01 depends on it.
- **Charge-to-room:** remains an Accommodation feature. A standalone Restaurant/Bar settles through payments (and therefore cashier sessions) without any reservation.
