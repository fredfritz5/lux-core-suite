# P2-01 Cashier Sessions — Final Acceptance

Final P2-01 code: branch `feature/phase2-p2-01-cashier-sessions`, commits `78d75b9` (implementation), `7715651` (docs), `b8fdaec` (test determinism fix). Nothing pushed, merged, deployed or migrated in production.

## A1 — verification of the committed code

| Check | Result |
|---|---|
| Entire backend suite, one run, single worker (`--maxWorkers=1 --minWorkers=1`), at `b8fdaec` | **42 files passed, 1 skipped; 774 tests passed, 10 skipped (benchmarks); 0 failed** |
| Backend `tsc --noEmit` | clean |
| Frontend tests (`bun test tests`) | 244 pass, 0 fail |
| Frontend typecheck | clean |
| Frontend production build | `bun run build` succeeds (run on the P2-02 tree, which contains the P2-01 frontend change: the permission-key mirror). Lint not run. |
| Old application code on the migrated schema | The same full run executed P2-01 code against a database that already had the P2-02 migration applied (additive tables, no altered columns): all green. |

An earlier full run had two failures, both investigated: (1) `runtimeMode.test.ts` — a 5 s timeout on first import, passes in isolation and in the final run: **test-infrastructure flake**; (2) `p201CashierSessions` supervisory test — a **genuine test defect**: the concurrent-open race winner was random, so the cashier reused for the owner-close case could already hold a session. Fixed with a dedicated cashier (`b8fdaec`); the product code was not at fault.

## A2 — payment attribution: the four creation paths

| Site (`paymentService.ts`) | Callers | Class | Attribution |
|---|---|---|---|
| `recordCashPayment` | staff `/reservations/:id/pay/cash` | Cashier-operated | explicit receiver → session if open |
| `recordGenericPayment` | staff POS pay routes (kitchen, bar, coffee shop, spa, gym, pool, laundry, conference, transport) | Cashier-operated | request-context staff → session if open |
| `initiateGatewayPayment` | same staff routes for M-Pesa/card | Cashier-operated (staff-initiated gateway) | request-context staff → session if open; stays PENDING until provider confirms |
| `initiateMpesaPayment` | staff routes **and** guest portal / public booking | Mixed | staff context → session if open; **guest/public calls have no staff context → never attributed** |

Provider callbacks/webhooks only update *status* of existing rows (never create payments), so provider-driven activity cannot be attributed to a person. No import or admin path creates payments, so there is no "historical recording" writer to classify; existing rows are never backfilled (`cashierSessionId` stays NULL).

**Can a cashier bypass reconciliation?** Yes: a staff member with no open session can still record a collection; it is accepted and unattributed (tested). This is deliberate — existing POS and front-desk clients have no session UI, so a hard rule would break them. **Proposed enforcement boundary (not implemented):** a per-outlet opt-in setting "staff-collected cash requires an open session", enabled only after the Cashier UI ships and clients are verified; until then the reconciliation view's `unattributedCollections` hint plus the supervisory history are the control. No breaking restriction was added.

## A3 — permission implications

By construction and by test (`p202ApprovalEngine.test.ts`, "cashier-session implications…"):
- Implications are expanded inside the *role's own* effective set; the resolver still judges every assignment as (role grants key) ∧ (branch) ∧ (unit). Implied keys therefore never cross property or outlet boundaries (a GM of branch B has no `cashier.session.view` at branch A; a settle key does not open a drawer of a unit whose own settle key is missing — the service additionally demands the unit's collection key).
- `payments.refund → view/review` gives the GM the review/oversight pair at their own branch only; **`cashier.session.supervise` is implied by nothing** and absent from every default role (Owner bypass or explicit grant only).
- The grant ceiling reads the same expanded set (`authorityCeiling`), so nobody can hand out a cashier-session key they do not effectively hold at that branch; `supervise` cannot be granted by a non-holder.
- No cashier key implies refund, void or discount authority; reviewers must differ from opener/closer.
- Explicit `cashier.session.*` keys remain the target model; the legacy implications are compatibility only and can be removed once roles are migrated.

## A4 — business-date principles (recorded, not implemented)

1. Business date derives from the **property's authorized local operating calendar**.
2. A cashier session **may cross midnight**; midnight never closes it.
3. **Closing a cashier session is distinct from closing an operating day.**
4. Transaction timestamps and business dates stay separately **auditable** (store the instant; derive the business date).
5. The full business-date engine is a **separate Phase 2 package**. Note: the property timezone is not stored today (reporting uses UTC) — that is a prerequisite for that package.

## Remaining limitations (unchanged)
No Cashier UI (no browser Cashier acceptance claimed); no operating-day boundary; cash taken at an outlet other than the one the cashier opened stays unattributed (hint only); an `EXECUTING`-style crash window does not exist in P2-01.

## Acceptance verdict
Backend P2-01: **accepted** on the evidence above. Operational interface: **not implemented**. Production: **not released**.
