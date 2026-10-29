# Phase 2 Business-Date Foundation + P2-02 Safety Closure — Implementation Report

Branch `feature/phase2-p2-02-approval-engine` (worktree `phase2-p202-worktree`), stacked on `feature/phase2-p2-01-cashier-sessions`. Starting point `3610bb8`. **Nothing pushed, merged or deployed; no production database touched.**

> Note on the assignment text: the message I received ended mid-sentence in section 8 ("The P2-02 migration filename is reported as"), so any later sections (tests / deliverables / stop conditions) did not arrive. I implemented sections 1–7 and the visible part of 8, kept to the stated stop point (no receipts, accounting, journal posting or role-specific UIs), and named the deliverables myself. If the missing text asked for something else, tell me.

## Status levels

| Level | Status |
|---|---|
| Backend implemented | **Yes** — refund gate on every path, uncertain-outcome handling + reconciliation, timezone utility, business-date state/ledger/close, cashier-session business-date read model |
| Integrated with payments / cashier sessions / approvals | Yes — see the three integration points below |
| Operational interface implemented | **No** (specs only; browser testing not applicable) |
| Tested with real workflows | Backend on real PostgreSQL; provider mocked only for the refund-outcome cases |
| Production released | **No** |

## 1. Document verification

Found in the main checkout `web/` (not in the P2 worktrees): `HOSPITALITY_CORE_FULL_PRODUCT_DEVELOPMENT_ROADMAP.md` (2026-10-16) and `HOSPITALITY_CORE_PRODUCT_GAPS_AND_DECISIONS_REGISTER.md` (2026-10-17). The Phase-2 Blueprint exists in every worktree (identical 216,549-byte copy in all P2/Phase1b/WP8C trees; the `web/` copy is an older, smaller one). Nothing was recreated.

Recorded sequencing/decisions: Roadmap **Phase 2** bundles approvals, cashier sessions, receipts, refund UI, notifications, **business date per property with a day-close service**, and charge-to-room, after Phase 1 (keys/own-work). DEC-19: *business date in Phase 2; persistence decided with night audit*. GAP-RP01: no business date, reports use UTC midnight. AMB-12 (which reports use the business date) remains open. D-A05 approval thresholds remain open (no thresholds were invented). **No material conflict** with this assignment. One deliberate deviation: the roadmap's database note says `Property.timezone/businessDate`; the date is held in a separate state table plus an append-only ledger (a column on `properties` could not record who advanced it, when, or what was carried over). `properties.timezone` is a column as described.

## 2. Refund safety closure (details: `RAZZO_P2_02_SAFETY_CLOSURE_REPORT.md`)
- Policy gate moved from the route into `refundPayment`; the four **void** flows (kitchen, bar, coffee shop, spa) that flipped payments to `REFUNDED` directly now run the same check before any change; forged approval ids cannot skip it.
- **Open high-severity finding (decision needed, unchanged):** void flows mark gateway-paid payments refunded locally without any provider reversal.
- Crash window: provider failures classified certain vs **uncertain**; uncertain/interrupted attempts block retry and expiry; `POST /approvals/:id/reconcile` reads the payment/provider record and never repeats the refund; unresolved executions block the business-day close.
- 24 h approval validity and 15 min stale window are explicit, bounded, env-configurable and labelled provisional.

## 3. Business date (details: `RAZZO_PHASE2_BUSINESS_DATE_ARCHITECTURE.md`)
- `shared/time/zonedTime.ts`: IANA-only, DST-safe day bounds (23/25 h days, skipped midnight), no default zone.
- `properties.timezone` (nullable, CHECK-constrained); existing properties stay unconfigured and the feature refuses to start without it.
- `property_business_dates` (only +1 day, version+1, enforced by trigger) and append-only `business_day_closures`; the business date of an instant is **derived** (null before tracking) — no historical record is stamped or reinterpreted.
- Close = **operational rollover** only: single transaction, locked, compare-and-swap, stale/duplicate/concurrent safe, blockers (open cashier sessions, pending payments, unresolved financial executions) need explicit named acknowledgement + reason, warnings never block, never closes cashier sessions, never posts adjustments; responses state `financialClose: NOT_PERFORMED`.
- Permissions `operatingDay.view|manage|close` (manage/close implied by nothing; cashier-session close does not imply day close).
- Cashier integration: read-only `GET /cashier-sessions/:id/business-dates` — each payment on the business date active at its own timestamp; P2-01 financial semantics untouched.

## 4. Endpoints added
`/business-date` (GET, PUT /timezone, POST /initialize, GET /close-readiness, POST /close, GET /history, GET /resolve) · `POST /approvals/:id/reconcile` · `GET /cashier-sessions/:id/business-dates` · `GET /approval-policies` now returns `defaults`.

## 5. Migrations (all additive; none applied to production)
Order: `20261028120000_p2_01_cashier_sessions` → `20261029120000_p2_02_approval_engine` → `20261030120000_p2_02a_approval_safety_closure` (adds `executionUncertain`, `executionStartedAt`; replaces the transition trigger) → `20261030130000_p2_business_date_foundation` → `…140000_p2_business_date_teardown_cascade` → `…150000_p2_business_date_ledger_delete_guard` → `…160000_p2_02_approval_history_delete_guard` → `…170000_p2_02_policy_reference_guard`. Ordering checked against the WP-8C and Phase 1(b) migrations: every P2 timestamp is later than every earlier migration, so there is no ordering conflict. The last four are separate files only because earlier ones were already applied to the disposable test DB. Old application code on the migrated schema was verified earlier (P2-01 suite green against the P2-02 schema); new code requires the migrations first. Rollback: drop the new tables/columns/functions (no existing table loses anything).

## 6. Tests
New: `zonedTime.test.ts` (9, no DB), `p202bApprovalSafetyClosure.test.ts` (16), `p203BusinessDate.test.ts` (14), plus P2-02/P2-01/Phase 1(b) suites adjusted for teardown and the new implied keys (`operatingDay.view`). Final full-suite and frontend figures: see "Verification" appended below.

## 7. Known limitations
- No UI; no accounting close/night audit/journal posting; existing reports still use UTC / server-local "today" (deliberately not rewired — AMB-12).
- Spa void gate is code-identical to the tested kitchen/bar/coffee gates but has no dedicated test.
- Reconciliation depends on the provider's read endpoint; `PARTIALLY_REFUNDED` and unreachable cases are left for a person.
- No organization-level default timezone; each property is set explicitly.
- Concurrency of the approval *listings* and the `EXECUTING` stale window are bounded heuristics, documented.
- Test-infrastructure note: DB-heavy suites can fail their `beforeAll` when the machine is also running a build/another suite; run them alone, single-worker.

## 8. Readiness
Local-only, merge-ready for a staging branch after review. Not production-ready until: the migration set is applied through the approved procedure, the void-refund provider gap is decided, owners confirm the provisional defaults and who receives `operatingDay.*`, and each property's timezone is set deliberately.

## 9. Next package
Receipts (P2-03) can now record the business date at issue time. Then: route reports through the business date (after AMB-12), connect void/discount to the approval registry, and decide the void/gateway reversal.

## Verification (final tree)

| Check | Result |
|---|---|
| Entire backend suite, **one** run, single worker (`--maxWorkers=1 --minWorkers=1`) | **46 files passed, 1 skipped; 837 tests passed, 10 skipped (benchmarks); 0 failed; 0 transaction timeouts in the log** |
| Backend `tsc --noEmit` | clean |
| Frontend tests (`bun test tests`) | 244 pass, 0 fail |
| Frontend `tsc --noEmit` | clean |
| Frontend `bun run build` | succeeds |
| Browser testing | not applicable (no UI built) |

**Honesty note on earlier runs.** Three earlier full runs on this tree failed, none by a product defect: (1) one Phase 1(b) assertion that needed the new implied key `operatingDay.view` added to its expectation (test updated); (2) two older suites timing out in their 10 s `beforeAll` hook; (3) seven failures in P2-02/WP-8A1 tests whose logs show Prisma's 5 s interactive-transaction limit exceeded by trivial queries ("9141 ms passed") while the shared Docker VM (3.7 GiB, running several other projects' containers) was loaded. Every failing file passed when run alone, and the fourth full run was clean. `hookTimeout` in `vitest.config.ts` was raised to 90 s for the first cause. The remaining flake class (5 s transaction limit under machine load) is pre-existing and not masked by retries. Do not run a build or another suite at the same time as the full suite.
