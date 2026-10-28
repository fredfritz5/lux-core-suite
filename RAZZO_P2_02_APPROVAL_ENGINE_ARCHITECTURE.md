# P2-02 — Shared Approval Engine: Architecture

Branch `feature/phase2-p2-02-approval-engine` (stacked on `feature/phase2-p2-01-cashier-sessions`). Design sources: Blueprint §11 and §39, decisions **D14, D75, D76, D77, D78, D79**. Two of the named reading-list documents (`HOSPITALITY_CORE_FULL_PRODUCT_DEVELOPMENT_ROADMAP.md`, `HOSPITALITY_CORE_PRODUCT_GAPS_AND_DECISIONS_REGISTER.md`) are not present in this repository checkout; the Blueprint's decision list and open-items list (exact thresholds are explicitly *unresolved*) were used instead. Nothing in this package invents a threshold.

## Principles

1. **An approval is permission to attempt, not proof of success.** Two independent state machines live on one row: the *decision* and the *execution outcome*. Approving never touches a balance.
2. **One service, many operations.** The engine is generic; each operation is a registry entry (`approvalOperations.ts`) that supplies how to load its subject, who may request, who may decide/execute, and how to run it **through its own authoritative service**. No registry entry → cannot be requested (`UNKNOWN_OPERATION`). It does not depend on Accommodation.
3. **Authority is evaluated against the subject's recorded scope** (property + Business Unit) with the WP-8C/Phase 1(b) per-assignment resolver (D77). Never against client-selected context (D78). Nothing is pooled across role assignments.
4. **No hidden behaviour change.** With no policy configured, every existing flow behaves exactly as before. Policies can only *require* approval for their scope, or set validity; they never grant authority.

## Lifecycle

```
decision:   PENDING ──approve──▶ APPROVED ──(time passes unexecuted)──▶ EXPIRED
               ├──reject───▶ REJECTED   (final)
               ├──cancel───▶ CANCELLED  (final, requester only)
               └──(time)───▶ EXPIRED    (final)
execution:  NOT_EXECUTED ─claim─▶ EXECUTING ─▶ EXECUTED (final)
                 ▲                    └────▶ EXECUTION_FAILED ──retry──▶ EXECUTING
```

Enforced in PostgreSQL (trigger `approval_requests_transition_guard`, CHECKs, partial unique index) as well as in code:

| Rule | Mechanism |
|---|---|
| Identity/snapshot/scope/amount/reason/expiry immutable | trigger |
| REJECTED / CANCELLED / EXPIRED / EXECUTED frozen | trigger |
| Decision (who/when/note) write-once | trigger |
| Requester never approves/rejects | CHECK `no_self_decision` **and** service (`SELF_APPROVAL_FORBIDDEN`) |
| Only valid execution transitions | trigger |
| One live request per subject+operation | partial unique index (pending, or approved-not-yet-executed) |
| Single winner for decide / execute | compare-and-swap `updateMany` on status/executionStatus |
| History append-only | trigger on `approval_events` |
| Tenant isolation | RLS forced on all three tables |

**Expiry.** `expiresAt` = request time + (matching policy's `expiresAfterHours` ?? `DEFAULT_APPROVAL_VALIDITY_HOURS` = 24). The 24 h default is a *safety bound, not a business threshold* — flagged for owner confirmation. Expiry is applied lazily (in its own committed transaction) on every read/decision/execute path, so a lapsed request is never executable and frees its subject. Time comes only from `approvalClock` (injectable for tests).

## Execution (three short steps, no transaction held across the operation)

1. **Gate + claim:** executor must hold live decision authority for the subject's scope; the *recorded approver must still hold it* (`APPROVER_AUTHORITY_REVOKED`); the subject must be unchanged since the request (`SUBJECT_CHANGED`, recorded as `EXECUTION_FAILED`); then CAS `NOT_EXECUTED|EXECUTION_FAILED → EXECUTING`. Exactly one concurrent caller wins.
2. **Run** the operation's real service (for refunds: `refundPayment`, which re-authorizes, reverses the gateway charge, and flips the payment status by its own compare-and-swap).
3. **Record** `EXECUTED` or `EXECUTION_FAILED` (error captured) with history + audit.

Residual risk (documented, not hidden): if the process dies between 2 and 3 the request remains `EXECUTING` for investigation; the operation's own CAS still prevents a second refund.

## Policies (`approval_policies`)

Fields: operation, optional property, optional Business Unit, optional `minAmount`/`maxAmount` band (NULL = unbounded on that side; **none seeded**), `directExecution` (`ALLOW` | `REQUIRE_APPROVAL`), `expiresAfterHours`, status, version. Matching: most specific wins (property > unit > band), newest breaks ties. A request records `policyId`/`policyVersion`. Managing policy needs the new key **`approvals.policy.manage`** (implied by nothing; Owner bypass or explicit grant). A property-scoped policy needs the key at that property; an organization-wide policy additionally needs an organization-wide (unrestricted) login — the resolver treats "no property" as legacy branch-agnostic, so this is checked explicitly.

Deferred (design names them; not built): multi-step approval, delegation, escalation, emergency workflow, per-role approval levels, configurable self-approval exceptions (`allowSelfApproval` deliberately absent — maker-checker is unconditional for now).

## Authorization matrix (PAYMENT_REFUND, the integrated operation)

| Action | Who | Scope |
|---|---|---|
| Request | collects at that outlet (the unit's settle key, `payments` for Accommodation) **or** holds refund authority | the payment's own property + unit |
| Approve / reject / execute | refund authority (`payments.refund`, or the unit's refund key — exactly `assertRefundAuthorized`) | the payment's own property + unit; never the requester |
| Cancel | the requester | pending only |
| View / list | requester, or anyone who could decide it | else **404** (existence not disclosed) |
| Direct refund route | unchanged; blocked with `409 APPROVAL_REQUIRED` only for refund-authorized callers whose scope has a `REQUIRE_APPROVAL` policy |

## API

`POST /approvals` · `GET /approvals/mine` · `GET /approvals/pending` · `GET /approvals` (history; filters status/operation, cursor/limit) · `GET /approvals/:id` (with history) · `POST /approvals/:id/approve|reject|cancel|execute` · `GET|POST /approval-policies` · `PATCH /approval-policies/:id`.

Stable error codes: `UNKNOWN_OPERATION, REASON_REQUIRED, SUBJECT_NOT_FOUND, SUBJECT_NOT_ELIGIBLE, SUBJECT_CHANGED, APPROVAL_ALREADY_OPEN, APPROVAL_NOT_FOUND, APPROVAL_NOT_PENDING, APPROVAL_NOT_APPROVED, APPROVAL_EXPIRED, SELF_APPROVAL_FORBIDDEN, NOT_AUTHORIZED_TO_EXECUTE, APPROVER_AUTHORITY_REVOKED, EXECUTION_IN_PROGRESS, ALREADY_EXECUTED, EXECUTION_FAILED (502), APPROVAL_REQUIRED (on the direct refund route), POLICY_NOT_FOUND, POLICY_VERSION_STALE, INVALID_AMOUNT, INVALID_REQUEST, NOT_AUTHORIZED`.

Audit: `approval.requested|request_denied|approved|rejected|cancelled|expired|decision_denied|executed|execution_failed|execution_denied`, `approval_policy.created|updated` (category `approvals`). Mutations write audit inside their transaction; refusals use the denied-audit path.

## What is and is not integrated

| Operation | Status |
|---|---|
| `PAYMENT_REFUND` (any Business Unit) | **Integrated end to end** — request → decide → explicit execute through `refundPayment`; direct route gated only by an opt-in policy |
| Payment void, payment adjustment, discount, complimentary, cash-variance write-off, stock adjustment, wastage, rate override, period reopen | **Awaiting integration** — refused as `UNKNOWN_OPERATION`; these stay behind their existing permission checks |

Void-linked automatic refunds (a void refunds an order's completed payments) are *not* routed through approvals; they stay behind the existing void permission. A policy therefore governs the standalone refund route and approval-executed refunds only.
