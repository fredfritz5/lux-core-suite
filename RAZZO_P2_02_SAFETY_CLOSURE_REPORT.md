# P2-02 Safety Closure — Report

Branch `feature/phase2-p2-02-approval-engine`. Builds on `8e83a55` / `3610bb8`. Nothing pushed, merged or deployed.

## 1. Refund pathways inspected

| # | Pathway | Before | Now |
|---|---|---|---|
| 1 | `PATCH /payments/:id/refund` → `refundPayment` | Gate lived only in the **route** | Gate lives in **`refundPayment` itself**, after authorization and before any external effect, so any future caller gets it too |
| 2 | Approval execution → `refundPayment` | n/a | Passes `approvalId`; the gate is skipped **only** if that approval row exists, is `APPROVED`, targets *this* payment and is currently `EXECUTING` (a forged id does not skip it — tested) |
| 3 | `voidKitchenOrder` | Flips each completed payment to `REFUNDED` **directly**, bypassing `refundPayment` | Same transaction first calls `assertVoidRefundsNotGated`; a covering `REQUIRE_APPROVAL` policy refuses the **whole void** before anything changes |
| 4 | `voidBarOrder` | as 3 | as 3 |
| 5 | `voidCoffeeShopOrder` | as 3 | as 3 |
| 6 | `voidAppointment` (Spa) | as 3 | gated identically (same code pattern; **not** exercised by a dedicated test) |
| 7 | Provider webhooks / status sync (`REFUNDED` transition) | provider-driven status mirroring, not a staff action | unchanged; they record what the provider already did |

With no matching policy (the default) nothing is required and every pathway behaves exactly as before. The approval path and a void compose: request → approve → execute the refund, then void the order (its payments are already `REFUNDED`).

### Open finding (needs a decision, NOT changed here)
The four void flows mark a payment `REFUNDED` **locally only**. For a gateway-backed payment (M-Pesa/card) this never calls the provider, so the customer's money is not returned while the books say it was. This predates this work and is outside "approval policy" scope; silently changing it would change void behaviour for every restaurant/bar/coffee/spa customer. **Recommendation:** route void-driven refunds through the same refund service (provider reversal + uncertainty handling + audit), or block voiding gateway-paid orders until they are refunded through it. Also note voids authorise by void permission, not refund authority.

## 2. The crash window

Original problem: an approved refund could be claimed (`EXECUTING`), the provider could act, and the process could die before the outcome was stored — leaving the request stuck, or (worse) letting a person retry and refund twice.

| Situation | Handling |
|---|---|
| Provider call fails **before** anything was sent (integration disabled, token unavailable) or with an explicit **4xx** rejection | `EXECUTION_FAILED`, **certain**: plain retry allowed |
| Timeout, dropped connection, 5xx, unparsable reply | **UNCERTAIN.** Recorded (`executionUncertain`, audit `payment.refund_outcome_uncertain`); payment untouched; **plain retry refused** (`RECONCILIATION_REQUIRED`); the request **does not expire** (service, and a database trigger) |
| Process died mid-attempt | Request stays `EXECUTING` with `executionStartedAt`. Within the stale window (default 15 min, configurable) → `EXECUTION_IN_PROGRESS`; after it → `RECONCILIATION_REQUIRED`. Never retried automatically |

The provider's refund endpoint takes no idempotency key (only payment *creation* does), so a repeated refund call cannot be made safe by a key — hence the rule "never repeat until proven it did not happen".

### Reconciliation (manual recovery) — `POST /approvals/:id/reconcile`
Needs decision authority for the payment's own property and unit. It **reads** the record of truth and never repeats the refund:

| Finding | Result |
|---|---|
| Payment already `REFUNDED` locally | Request closed as `EXECUTED` |
| `COMPLETED` locally, no provider involved (cash) | Certainly not executed → plain failure, retry now safe |
| `COMPLETED` locally, provider says `REFUNDED` | Provider already acted: only the local record catches up (`payment.refunded`, `source: reconciled`) and the request closes as `EXECUTED` — **no second provider call** |
| `COMPLETED` locally, provider says `SUCCESS` (not refunded) | Certainly not executed → plain failure, retry safe |
| Provider unreachable / `PARTIALLY_REFUNDED` / other | **`409 OUTCOME_UNKNOWN`** — nothing changes; stays blocked for a person to check the provider's dashboard |

Every step is in the request history (`RECONCILIATION_STARTED`, `RECONCILED_EXECUTED|NOT_EXECUTED`, `RECONCILIATION_INCONCLUSIVE`) and audit (`approval.reconciled`). A business day cannot be closed while such a request is unresolved (`UNRESOLVED_FINANCIAL_EXECUTIONS`).

### Operator runbook
1. Open the request; `execution.needsReconciliation = true`.
2. Press **Reconcile**. Outcome `EXECUTED` or `NOT_EXECUTED` → done / safe to retry.
3. `OUTCOME_UNKNOWN` → look the payment up at the provider (`gatewayPaymentId` is on the payment), decide with the provider's record, then: refunded upstream → reconcile again once it reports `REFUNDED`; not refunded → reconcile again once it reports `SUCCESS`. Do not retry before one of these.

## 3. Provisional defaults (explicit, configurable)

| Setting | Default | Range | Env var | Behaviour |
|---|---|---|---|---|
| Approval validity | **24 h (provisional — not a business rule, needs owner confirmation)** | 1–8760 h | `APPROVAL_DEFAULT_VALIDITY_HOURS` | Read when a request is made and stored as its `expiresAt`; never changes existing requests; a matching policy's `expiresAfterHours` overrides it; invalid values fall back to 24 (never to "no expiry"); shown in `GET /approval-policies` → `defaults` with its source |
| Stale execution window | **15 min (provisional)** | 1–1440 min | `APPROVAL_EXECUTION_STALE_MINUTES` | When an `EXECUTING` attempt counts as interrupted |

**Expiry behaviour:** applies to `PENDING` and to `APPROVED`-not-yet-executed requests; swept lazily on every read/decision/execute path in its own committed transaction, so a lapsed request is never executable and frees its subject. Does **not** apply to `EXECUTING`, to `EXECUTED`, or to an uncertain outcome.

No hotel-specific policies and no monetary limits were created. No other operation types were added to the approval engine.

## 4. Audit-trail hardening found along the way
Tests showed the runtime role could still delete approval requests/history and business-date ledger rows (default privileges on new tables are broad). Fixed with `REVOKE DELETE, TRUNCATE`, a trigger that refuses direct deletes (cascade deletes — whole tenant/property — remain possible, via `pg_trigger_depth()`), and `NO ACTION` on `approval_requests.policyId` so a policy that has been used cannot be deleted (deactivate it instead).

## 5. Migrations added by this work (all additive)
`20261030120000_p2_02a_approval_safety_closure` · `20261030130000_p2_business_date_foundation` · `20261030140000_p2_business_date_teardown_cascade` · `20261030150000_p2_business_date_ledger_delete_guard` · `20261030160000_p2_02_approval_history_delete_guard` · `20261030170000_p2_02_policy_reference_guard`. They sit after `20261028120000_p2_01_cashier_sessions` and `20261029120000_p2_02_approval_engine`. The later four exist as separate files only because the earlier ones had already been applied to the disposable test database during development (applied history is never edited). Squashing before the first real release is possible but is a separate, deliberate step.

## 6. Tests
`p202bApprovalSafetyClosure.test.ts` (16 tests, real PostgreSQL, **mocked payment provider**): every refund path vs a policy (route, kitchen/bar/coffee voids, forged approval id, per-unit scope, deactivation), interrupted attempt → not-executed, refund-committed-before-crash → executed without a second refund, provider timeout uncertain/no-expiry/no-blind-retry, provider-says-not-refunded, provider-says-refunded (no second provider call), provider unreachable/partial, definite 4xx, who may reconcile, defaults/env/validity/stale configuration.
