# P2-02 Shared Approval Engine — Implementation Report

Branch `feature/phase2-p2-02-approval-engine` (worktree `phase2-p202-worktree`), stacked on `feature/phase2-p2-01-cashier-sessions` @ `b8fdaec`. Nothing pushed, merged, deployed or migrated in production. Design: `RAZZO_P2_02_APPROVAL_ENGINE_ARCHITECTURE.md`.

## Status levels

| Level | Status |
|---|---|
| Backend implemented | **Yes** — generic engine, policies, API, audit |
| Integrated with an operation | **Yes, one: `PAYMENT_REFUND`** (request → decide → explicit execute through `refundPayment`) |
| Operational interface implemented | **No** — specs only; browser testing **not applicable** |
| Tested with real workflows | Backend on real PostgreSQL (24 tests); no browser acceptance |
| Production released | **No** |

## Implemented endpoints
`POST /approvals`, `GET /approvals/mine`, `GET /approvals/pending`, `GET /approvals`, `GET /approvals/:id`, `POST /approvals/:id/{approve,reject,cancel,execute}`, `GET|POST /approval-policies`, `PATCH /approval-policies/:id`. Direct `PATCH /payments/:id/refund` gains an opt-in gate (`409 APPROVAL_REQUIRED`) only where a `REQUIRE_APPROVAL` policy matches and only for callers who could otherwise refund; with no policy it is unchanged.

## Database changes (migration `20261029120000_p2_02_approval_engine`, additive)
Enums `ApprovalStatus`, `ApprovalExecutionStatus`, `ApprovalDirectExecution`, `ApprovalPolicyStatus`; tables `approval_policies`, `approval_requests`, `approval_events` (RLS forced, grants to `app_user`); CHECKs (decision consistency, no self-decision, execution-after-approval, executed consistency, amounts); partial unique index (one live request per subject); triggers (`approval_requests_transition_guard`, `approval_events_no_update`). No existing table or column is altered.

## Permissions
New key `approvals.policy.manage` (implied by nothing; backend catalog + frontend mirror). Requesting/deciding/executing use the **operation's own authority** (refund: collect key to request; `payments.refund` or the unit's refund key to decide/execute) evaluated by the Phase 1(b) resolver against the payment's property and unit.

## Supported approval operations
| Operation | State |
|---|---|
| `PAYMENT_REFUND` | **Integrated end to end** |
| Void, payment adjustment, discount, complimentary, cash-variance write-off, stock adjustment, wastage, rate override, period reopen | **Awaiting integration** — refused as `UNKNOWN_OPERATION`, still behind existing permissions |
| Void-linked automatic refunds | not routed through approvals; unchanged |

## Automated test results
- New `p202ApprovalEngine.test.ts`: **24/24** on real PostgreSQL. Covers: restaurant-only, accommodation-only, restaurant+bar, two properties, cross-tenant, cross-property and cross-unit denial, self-approval (service and database), multi-role scopes, unauthorized request/reviewer, approve/reject, cancel, repeated and concurrent requests, concurrent approval, revocation mid-workflow, resource changed (before approval and before execution), expiry (pending and approved), concurrent/repeated execution (one refund, one audit row), failed financial operation after approval, audit/history completeness and append-only, policies (scope, band, version, authority incl. organization-wide), only-integrated-operations, cashier-session regression, existing refund-authorization regression, P2-01 implication/ceiling review, attribution boundary.
- **Full backend suite, single worker, one run: 43 files passed (1 skipped); 798 tests passed, 10 skipped; 0 failed.**
- Backend `tsc` clean. Frontend: 244/244 tests, `tsc` clean, `bun run build` succeeds.
- Test-seam note: expiry is exercised through the injectable `approvalClock`, not privileged database edits.

## Migration compatibility and order
Apply `20261028120000_p2_01_cashier_sessions` then `20261029120000_p2_02_approval_engine`, **before** deploying code that uses them. Old code against the migrated schema: verified — P2-01 code (`b8fdaec`) ran the whole 774-test suite green against a database that already had the P2-02 migration. New code against an un-migrated database fails (tables missing) — hence migration first. Rollback = drop the three P2-02 tables, functions, enums (no dependents). Production migration is **not** applied and needs the separate approved release procedure (audit_logs-style ownership caveats from the rollout notes still apply).

## Local commits
P2-01 tree: `78d75b9`, `7715651`, `b8fdaec`. P2-02: see `git log` on the branch (code + tests; docs).

## Known limitations
- Single-step approval only; multi-step, delegation, escalation, emergency flow, configurable self-approval exceptions are not built (design D76).
- `DEFAULT_APPROVAL_VALIDITY_HOURS = 24` is a safety default, **not a business threshold — needs owner confirmation**. No monetary threshold is seeded anywhere.
- Execution crash window: a process death after the operation ran but before the outcome is stored leaves the request `EXECUTING` for manual investigation (the refund's own compare-and-swap still prevents a second refund). No automated recovery yet.
- A request cannot be cancelled once approved; it lapses by expiry.
- A listing scans a bounded window (300 pending / 5×100 history) and filters by authority; very large backlogs may need a stored-scope index later.
- No notifications are sent (Notification, Work and Approval stay separate concepts, D79).
- No UI.

## Release readiness
Backend feature is complete for its one integrated operation and safe to merge into a staging branch after review; it changes no behaviour until a policy is configured or a client calls the new endpoints. **Not production-ready** until: migrations are applied through the approved procedure, an owner confirms the validity default, and a UI exists for the inbox/request flows.

## Next Phase 2 package
Business-date / operating-day service (property timezone prerequisite), then receipts (P2-03), then connecting further operations (void, discount) to the approval registry one at a time. Not started.
