# Phase 3 — Shared Cashier and Approval Interfaces (P3-01, P3-02)

Branch `feature/phase3-role-workspaces`, starting commit `966c563`. Local only; nothing pushed, merged or deployed.

## 1. Cashier workspace (`/dashboard/cashier`)

One screen for every outlet. It reuses the Phase 2 cashier-session service; it adds no second implementation.

| Capability | How it works | Backend used |
|---|---|---|
| Choose outlet | The picker lists only outlets the signed-in person is authorised for at the selected branch. A Restaurant-only user sees Restaurant only; Accommodation front-desk users see "Front desk". | new `GET /cashier-sessions/outlets` (reads the same permission resolver as session opening) |
| Open a session | Outlet, drawer/till, opening float. Cannot open a second one (server partial unique index). | `POST /cashier-sessions` (P2-01) |
| Live view | Totals by method, pending vs completed shown separately, transaction list. | `GET /cashier-sessions/:id`, `/transactions` |
| Close and count | Counted cash → expected vs counted → difference shown. Closing is blocked while payments are pending, and the screen says why. | `GET …/reconciliation`, `POST …/close` |
| History | Own closed sessions; supervisors with review keys see others in scope. | `GET /cashier-sessions` |
| Supervisor review / supervised close | Gated by `cashier.session.review` / `supervise`; the server re-checks. | P2-01 routes |
| Receipts | View a receipt from a transaction, print, reprint (recorded), linked refund notes. Nothing is issued for pending or failed payments. No tax authority (eTIMS) claim is made anywhere. | P2-04 receipt routes; `?format=json` preview added |

Not built, on purpose: a rule that blocks payments taken without an open session. Existing tenants take payments without sessions today. Enforcement would have to be an explicit, tested, off-by-default policy; no such policy was added.

## 2. Approvals workspace (`/dashboard/approvals`)

Three tabs: **To decide** (requests the viewer may actually decide, per property/unit scope), **My requests**, **History**.

- Detail shows who asked, why, the amount, the subject payment and its current state.
- Approve / Reject (rejection needs a reason). Self-approval and out-of-scope decisions are refused by the server (P2-02).
- **Approval is not execution.** The screen says "Approved — the refund has not been carried out yet" until the execution state is EXECUTED. A failed or uncertain execution reads "outcome is not confirmed — needs investigation" and offers reconcile/execute only to those holding the key.
- Only `PAYMENT_REFUND` is integrated. Other operation types are not offered (the server also refuses them).
- Employee refund request: `RefundRequestDialog` from a completed transaction; a duplicate pending request for the same payment is refused (409).
- Notifications from P2-05 (approval needed / decided) now open the real inbox row; if the viewer's permission has since been revoked the target check refuses it instead of showing the page.

## 3. Evidence

| Check | Result |
|---|---|
| Backend `p3Workspaces.test.ts` (outlets, receipt preview, approval context, scope) | 9/9 |
| Browser journeys 1–14 (desktop) | all pass; see the acceptance document for the caveats (journey 5 closed with no difference and journey 13 hit the server's duplicate-request guard, so over/short closing and the reject button were not driven in the browser) |
| 375 px no-horizontal-scroll sweep on `/dashboard/cashier`, `/dashboard/approvals` | pass |

## 4. Limits
- There is no receipt-printer integration; printing uses the browser print dialog.
- Refund execution against the payment provider remains the Phase 2 path; the provider is disabled in the test stack, so execution outcomes were verified in the backend suites, not in the browser.
