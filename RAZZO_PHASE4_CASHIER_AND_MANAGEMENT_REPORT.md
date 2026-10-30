# Phase 4 — Restaurant Cashier and Manager (P4-04, P4-05)

## Cashier — `/dashboard/bills` (+ the shared `/dashboard/cashier`)
No second cashier engine. Shifts (open, count, close, history, supervisor review) stay on the Phase 3 shared Cashier screen; the Bills page links to it and tells the cashier whether a shift is open ("Payments you take are recorded against it" / "no open shift … they will not belong to a cashier session").

| Need | Behaviour | Backend |
|---|---|---|
| See open bills | "Ready to pay" (served, balance > 0) and "Not served yet" (listed, cannot be paid until served) with bill total, already paid, to pay | new `GET /restaurant/bills`, computed in **one** transaction by the same function `pay` uses (cap 40 bills per refresh) |
| Collect | Cash / M-Pesa / Card, optional part amount | existing `PATCH /kitchen-orders/:id/pay` |
| Part payments | amount field; button reads "Take X (part payment)"; amount > balance is blocked | existing partial-payment support |
| Pending is not paid | card/M-Pesa shows "Waiting for confirmation … This bill is still unpaid" and the amber "pending payment" note on the bill | existing PENDING state |
| Receipt | "Recently paid" strip with *View receipt* (stays after the bill leaves the list) → shared receipt dialog; no tax-authority claim | P2-04 receipts; `paymentId` now returned by the cash path |
| Reconcile and close | on the shared Cashier screen | P2-01 |
| Charge to room | shared panel; shows the guest's name before posting; hidden when the branch has no rooms | P2-06 `/room-charges` |

### Money safety fixed in this phase
- **Serialized cash collection.** Previously the balance was read in one transaction and the payment recorded in another; two simultaneous submits could both take the whole balance. Now one transaction under a row lock re-reads the balance after the lock. Tested: five simultaneous full-payment requests → exactly one 200 and one payment row; total collected equals the bill.
- **Optional `clientRequestId` on collection** (cash and gateway initiation): a repeat of the same key returns the original outcome (`idempotentReplay`) and creates nothing. Tested with a keyed part payment sent twice → one payment.
- Session attribution preserved (payment row carries the cashier session), settlement moves the order to PAID and the table to Cleaning, a room-charged order is a receivable (`paymentCollected: false`) and is not in the bill list or the collected total.
- Not changed: discount, void and refund permissions and the approval flow. Refund requests are made from the shared Cashier transaction screen and decided in Approvals as in Phase 3.
- **Split bills:** part payments are supported; splitting a bill by item (backend `split` exists) has **no UI** in this phase.

## Restaurant Manager — `/dashboard/restaurant-ops`
Opens on `restaurant.dashboard.view`. Feed: new `GET /restaurant/operations`, branch-scoped.

- Orders right now (open, waiting for kitchen, preparing, ready-not-served, served-awaiting-payment, on hold) and the **8 oldest open orders with their age** — the manager judges what is too long; the system invents no threshold.
- Tables by status; link to the floor.
- Money today: completed payments recorded today for this branch's Restaurant, count, and pending payments. States plainly that room charges are receivables and not counted.
- Cashiers and approvals: open sessions, differences to review, requests waiting for *you* — only if the viewer holds the cashier/approval keys; otherwise the block is absent, not zero.
- Shortcuts (each shown only if the viewer may open it): menu, table set-up, reservations, stock, cashier sessions, staff and shifts.
- A Restaurant Manager receives no Bar, Accommodation or organization-wide accounting access from this page.

## Evidence
Backend `p4Restaurant.test.ts`; browser journeys 9–14 (open shift, find bill, pay with a double tap, receipt, close, manager figures equal the collected cash), 22 (burst), 23–24 (charge to room → folio shows the order from the Restaurant as a receivable), 26 (Bar unaffected).

## Known limits
Card/M-Pesa could not be completed in the browser (gateway disabled in the test stack); their pending presentation is covered by the screen logic, not by a live gateway round trip. Stock shortcuts open the existing inventory page; no parallel stock ledger was created.
