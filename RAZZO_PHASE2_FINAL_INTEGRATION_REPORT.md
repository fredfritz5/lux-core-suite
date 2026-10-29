# Phase 2 — Shared Operational Services: Final Integration Report (P2-03 … P2-06)

## 1. Git baseline
Branch `feature/phase2-p203-p206-shared-services`, worktree `phase2-p203-worktree`, created from `feature/phase2-p2-02-approval-engine` @ `9444daa` (verified, not assumed). Full ancestry preserved: Accommodation simplification → WP-8C → Phase 1(b) → P2-01 cashier sessions → P2-02 approvals + safety closure → business-date foundation → **this package**. Nothing pushed, merged or deployed; no production database or data touched; all testing on the disposable test cluster with fictional organizations.

Local commits in this package (on top of `9444daa`):
`ad19d8e` provider-paid voids blocked, refund honours provider status, **P2-04 receipts** · `0976f07` **P2-05 notifications** · `af313fe` **P2-06 charge-to-room** · `c33bf23` UI (inbox, operating-day page, Charge-to-room action) · final documentation/test-config/e2e-artifact commit (this report).

## 2. Packages
| Package | Backend | Integrated | UI | Tested end to end | Released |
|---|---|---|---|---|---|
| P2-03 Business dates & timezones (verify + stabilize) | complete | cashier sessions, receipts, day-close preconditions | small `/dashboard/operating-day` page | backend + browser | no |
| P2-04 Unified receipts | complete | refund service, 4 void flows, business date | **none** (API + printable HTML) | backend only | no |
| P2-05 Operational notifications | complete | approvals, cashier, work assignments, housekeeping, kitchen | inbox page + bell | backend + browser | no |
| P2-06 Shared charge-to-room | complete for Restaurant/Bar/Coffee Shop | order creation, folio, checkout, refund/void | shared action on those three order screens | backend + browser | no |

## 3. Existing code reused
Authorization resolver (`hasPermissionInContext`), property context, scoped assignments and grant ceiling; `withTenant`/RLS; `recordAuditEvent`; transactional outbox → Redis stream consumer; `syncWorkAssignmentForEntity`; approval engine (`assertRefundNotGated`, reconciliation); `refundPayment`/`completeLocalRefund`; cashier sessions; business-date ledger resolver; computed folio (`getReservationFolio`); `OpsShell`, route registry, `useCan`; role templates; existing Playwright/Chrome e2e harness.

## 4. New / changed APIs
* **Receipts:** `POST /receipts`, `GET /receipts`, `GET /receipts/:id`, `GET /receipts/by-payment/:paymentId`, `GET /receipts/:id/print`, `POST /receipts/:id/reprint`.
* **Notifications:** `GET /my-notifications`, `GET /my-notifications/unread-count`, `POST /my-notifications/:id/read|acknowledge`, `POST /my-notifications/read-all`.
* **Charge-to-room:** `POST /room-charges`, `POST /room-charges/:id/reverse`, `GET /room-charges`, `GET /room-charges/lookup`.
* **Behaviour changes:** refund API may answer `202 REFUND_PENDING`, `502 PROVIDER_REFUND_FAILED`, `409 APPROVAL_REQUIRED`; the four void endpoints may answer `409 PROVIDER_REFUND_REQUIRED` / `409 APPROVAL_REQUIRED`; order creation with a `reservationId` now validates property and `CHECKED_IN` status (previously unchecked); checkout takes an exclusive lock on the stay.

## 5. Migrations (all additive, all applied only to the disposable test DB)
Order after `20261028120000_p2_01…`, `20261029120000_p2_02…`: `20261030120000_p2_02a_approval_safety_closure` → `…130000_p2_business_date_foundation` → `…140000_p2_business_date_teardown_cascade` → `…150000_p2_business_date_ledger_delete_guard` → `…160000_p2_02_approval_history_delete_guard` → `…170000_p2_02_policy_reference_guard` → **`20261031100000_p2_04_receipts` → `20261031110000_p2_05_operational_notifications` → `20261031120000_p2_06_room_charge_postings`**. Timestamps are later than every earlier migration (no ordering conflict). No applied migration was edited; the "follow-up" migrations exist only because earlier ones were already applied to the test DB. No history was fabricated: no receipts, notifications, postings or business dates are back-filled.

## 6. Permissions added
`operatingDay.view|manage|close` (view implied by payment/settle keys and the two others; manage/close implied by nothing), `approvals.policy.manage`, `receipts.view|issue|reprint`, `roomCharge.post|reverse` — the last five implied by nothing. Default collection keys do the practical work (unit settle keys post room charges and issue receipts for **their own unit only**). **No existing user or default role gained any new financial or day-close power.** Opt-in templates Night Auditor and Area Manager now list `operatingDay.close`.

## 7. Financial-integrity guarantees (all tested on real PostgreSQL)
* A provider-paid sale is never marked refunded because its order was voided; a provider refund is "returned" only on provider `SUCCESS`; pending/unknown outcomes never allow a blind second refund and are resolved by reconciliation.
* A receipt exists only for a COMPLETED payment, once, with a gap-free per-property number; refunds add linked notes and never edit the original; receipt content is exactly the recorded figures, labelled "not a fiscal document".
* A room charge is a folio receivable, never a collection; it stays attributed to its source unit; one live charge per sale; checkout cannot race it; duplicate/concurrent submissions charge once.
* Every approval, refund, receipt, room-charge and day-close mutation is audited; trails (approvals, receipts, ledger, postings) refuse update/delete for the application role.
* Operational day close is never reported as a financial close (`financialClose: NOT_PERFORMED`).

## 8. Test results
| Check | Result |
|---|---|
| **Entire backend suite, one run, single worker** (`--maxWorkers=1 --minWorkers=1`, nothing else running) | **50 files passed, 1 skipped; 871 tests passed, 10 skipped (benchmarks); 0 failed; 0 transaction-timeout messages** |
| New backend tests in this package | refund truthfulness 7 · receipts 8 · notifications 8 · room charges 11 (plus the previous package's 9 + 16 + 14) |
| Backend `tsc --noEmit` | clean |
| Frontend tests (`bun test tests`) | 244 pass, 0 fail |
| Frontend `tsc --noEmit` / `bun run build` | clean / succeeds |
| **Browser (isolated stack: backend :4014 → test DB, Vite :8094, system Chrome)** | **19/19 checks passed** — see §9 |
| Old application code on the new schema | the previous branch's code (`9444daa` tree) ran 5 suites (cashier sessions, approvals, safety closure, business date, WP-8C integration) = 84 tests green against the fully migrated database |
| New code on an un-migrated database | not supported (tables missing) — migrations first |

Honesty note: two earlier full runs on this tree failed for non-product reasons — a 5 s per-test timeout in two suites (run 1) and a 180 s setup hang in one suite (run 2) — while every failing file passed alone (e.g. WP-8A1: 91/91 in 45 s). The shared Docker VM is small and crowded with other projects' containers; Prisma's 5 s interactive-transaction limit is exceeded when it is loaded. I raised vitest's default hook (90 s) and test (30 s) timeouts to remove the false failures; the 5 s transaction limit in application code is unchanged. Run 3 was clean. Do not run builds or other suites alongside the full suite.

## 9. Browser-tested workflows (fictional org, mobile and desktop)
Cleaner sees the real "New task assigned" notification (high priority), marks it read → 0 unread (server agrees) · Manager sees "Approval needed" with no amount/customer text; the requesting cashier is not asked to approve · after approval the cashier sees "Request approved" · a colleague's notification cannot be touched (404) · inbox at 375 px has no horizontal overflow · Owner sees "no time zone / not started", sets `Africa/Nairobi`, starts the business date, sees the "operating-date change only" wording, closes the day → date advances exactly one day · Cashier sees the date but no controls and gets 403 on close/timezone · Cleaner denied the page and API · Cashier charges a Restaurant order (900.00) to **Room 12** after the guest's name is shown → recorded as Restaurant, POSTED, no payment collected · other-branch cashier and wrong-branch stay refused (404) · a repeated click returns the same posting (200). Screenshots under `.runtime/e2e/shots-p203/`; scripts in `e2e/p203/`.
**Not browser-tested (no UI exists):** receipts (API + printable HTML only).

## 10. Known limitations and remaining integration gaps
1. Receipts have no screen, no PDF, no email/WhatsApp, no auto-issue, no guest-portal access, no eTIMS (decision DEC-07). Currency is the platform's single operating currency (stated, not per-payment).
2. Notifications: no push/email/SMS; no deep link for approvals, cash reviews or tasks until those screens exist; bar/coffee "ready" events do not exist in the backend; redis replay path implemented but not covered by an automated Redis test.
3. Charge-to-room: Spa, Gym PT, Pool, Laundry, Conference/Events and Transportation still use their own unvalidated stay lookups — migrate to `resolveChargeableStay`; charge-privilege/credit limits (DEC-05) undecided, none invented; no reversal UI; no post-checkout exception workflow.
4. Approvals: still only `PAYMENT_REFUND` is integrated (void, discount, adjustment, etc. still behind their existing permissions); no approval screens.
5. Reporting still uses UTC / server-local "today" (conversion planned for the Finance phase, AMB-12); no accounting close/night audit/journal.
6. Cash and non-provider voids reverse locally (existing, truthful); sessionless human cashier collections remain allowed (no breaking enforcement until a Cashier interface and client rollout exist).
7. Operator choices still needed: who receives `operatingDay.close/manage`; the 24 h / 15 min provisional defaults (configurable); validity of charging policy.

## 11. Release and migration compatibility — safe deployment order (when authorized later)
1. Back up; apply the nine P2 migrations in timestamp order with the approved release procedure (the audit_logs-style ownership caveat from the rollout notes applies; migrations must run as the owner role).
2. Deploy backend (new code needs the tables); verify `/health` and run the read-only checks (an empty `/my-notifications`, `/business-date` answering `TIMEZONE_NOT_CONFIGURED`).
3. Deploy frontend (routes are inert for people without the keys).
4. Owners then set each property's timezone, start the business date and decide the `operatingDay.*` assignments.
Rollback: code rollback is safe at any step (old code ignores the new tables/columns). Do **not** rely on dropping receipt, posting, approval, notification or ledger tables — they are financial/audit evidence; keep them and redeploy the previous code.

## 12. Is Phase 2 ready for final acceptance?
**Yes, as backend shared-service infrastructure**, with the explicit exceptions above (receipt screens, further charge-to-room units, further approval operations, reporting conversion). Production-readiness is **no**: migrations unapplied, provisional defaults unconfirmed, and each of the new surfaces is released only by a deliberate, separately authorized step.

## 13. Recommended Phase 3 starting point
Start the **Front Desk / Accommodation role workspaces** (Phase 3) and, in parallel on the Restaurant side, the **Cashier + Waiter** interfaces, since both now have what they need underneath: cashier sessions, the approvals inbox contract, receipts API (build the receipt view/print and issue-on-payment into the cashier and front-desk "take payment" flows first), the notification inbox, the operating-day page (as the seed of Night Audit), and the shared charge-to-room action. First tasks: (a) cashier open/close/receipt screens; (b) approvals inbox + refund-request dialog; (c) move the six remaining units onto `resolveChargeableStay`; (d) answer AMB-12 so the Finance phase can convert reports. Stopped here as instructed — no Phase 3/4 workspaces or Flutter were started.
