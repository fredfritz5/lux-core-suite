# Phase 5 — Final Implementation Report (Bar & Lounge Workspaces and Core POS Reliability)

**Branch / worktree:** `feature/phase5-bar-workspaces` in `phase5-worktree`. **Starting commit:** `46e4cfc` (the actual Phase 4 tip; the full stacked history from `966c563` is intact). **Safety:** nothing was pushed, merged, deployed or migrated in production; no real data, payment provider or e-mail was touched; no test attempts a provider call.

## 1. Verdict
**Locally accepted.** A standalone Bar runs its service through separate staff screens — *Bar Waiter takes the order → Bartender prepares → drinks served → Cashier settles → receipt → session reconciled → Manager oversees* — and Restaurant and Accommodation are unaffected. **Not released to production**, and `RAZZO_CORE_MARKET_RELEASE_READINESS.md` explains why it is not yet ready for a live customer.

## 2. Checkpoint commits (new, on top of `46e4cfc`)
| Commit | Content |
|---|---|
| `d956af0` | Bar backend + POS reliability: narrow keys, own-order scope, idempotent orders / add-items / collection, compare-and-set transitions, bartender queue, bills, operations, served notification; add-items request keys; async-middleware crash fix; 503 mapping; process guard; bounded lists; migration |
| `9a7b60f` | Bar Order Pad, Bartender Queue, Bar Bills, Bar Operations; narrow-key landing and navigation; open-orders-only polling; frontend tests |
| `977f023` | Bar browser acceptance harness and results; pool-stress and transaction-cost tools; POS reliability report |
| `562c9f1` | Tenant-bootstrap transaction limit; template catalogue test; readiness, Bar and acceptance reports; status update |
| final commit | this report |

## 3. Section 3 — critical reliability gaps (details in `RAZZO_PHASE5_POS_RELIABILITY_REPORT.md`)
- **3.1 Add-items idempotency (Restaurant and Bar):** `order_request_keys` (append-only, RLS-forced, unique per organization + scope + key, stores order id and payload hash; written in the same transaction as the items). Same key → items once, even under a six-way race; a different payload or order → `409 REQUEST_KEY_REUSED`; a rejected add leaves no key. Bar also gained idempotent order creation and idempotent, **row-locked** collection (it had the same double-collection race the Restaurant had before Phase 4).
- **3.2 Database stability:** reproduced the crash on a 2-connection pool (process died; 104 connection resets). **Root cause:** an unguarded async Express middleware (`requireBusinessUnit`; also the guest-portal gate) — a pool timeout became an unhandled rejection that terminated the process. Fixed at the source (`safeMiddleware`), plus controlled `503 DATABASE_BUSY` with `Retry-After`, a health check that answers instead of throwing, a process guard (transient DB rejections are counted, anything else exits for the supervisor), startup pool logging, `/health` pool + error counters, `?open=1` and a 1000-row cap on order lists. Re-tested: the same storm now yields controlled 503s and the process stays up and serves. Measured **~9 transactions per authenticated request**; caching that overhead was **not** done because it changes revocation freshness (recorded P1). Recommended pool for the real **1 vCPU / 1 GB** host: `connection_limit=8&pool_timeout=10`. No timeout was raised globally; only the two **tenant-bootstrap** seeders got 30 s, after repeated suite flakes traced to them.
- **3.3 Restaurant regression:** `p4Restaurant` 9/9, `p206RoomCharges` 11/11 and the full suite; the 38-journey Restaurant browser harness passes **38/38** on this code.

## 4. Backend changes
Migration `20261103100000_p5_request_keys_and_bar_idempotency` (additive: new table + one nullable column with a unique index). New keys `bar.orders.takeOwn` and `bar.orders.progress` (both implied by `bar.orders.take`/`manage`); opt-in templates `BAR_WAITER`, `BAR_PREP`, `BAR_CASHIER`. New/changed routes: `GET /bar/display`, `GET /bar/bills`, `GET /bar/operations`; `POST /bar/orders`, `POST /bar/orders/:id/items`, `PATCH /bar/orders/:id/pay` (+ `clientRequestId`); `GET /bar/orders` (own-orders for `takeOwn`-only logins, `?open=1`); `PATCH …/preparing|served|cancel|hold|resume` re-gated and own-order-scoped; `POST /kitchen-orders/:id/items` (+ `clientRequestId`); event `bar_order.served` → operational notification.

## 5. Screens
`/dashboard/bar-pad` (Bar Waiter), `/dashboard/bar-display` (Bartender), `/dashboard/bar-bills` (Bar Cashier, with shared Cashier/Approvals), `/dashboard/bar-ops` (Bar Manager). Landing by narrow key only; every existing Bar role keeps its landing page; multi-role staff see their combined workspaces. Restaurant Order Pad now also sends a per-intention key when adding to an open order.

## 6. Verified results
| Gate | Result |
|---|---|
| Backend full suite, single worker, nothing else running | **53 files passed, 1 skipped; 899 tests passed, 10 skipped, 0 failed** (1211 s). Earlier full runs on this branch had one failure each — a test count I had changed on purpose (updated), and setup-time bootstrap timeouts (root-caused and fixed); every one passed alone. |
| New backend tests (`p5Bar`) | 10/10 (real PostgreSQL: races, scope, no-PII queue, serialized collection, tab lifecycle, notification, manager, standalone Bar, bounded database failure incl. a genuinely exhausted pool) |
| Frontend tests | 265 pass, 0 fail (10 new) |
| Backend / frontend typecheck | clean / clean |
| Frontend production build | succeeds; route tree committed |
| Phase 5 browser acceptance | **34/34** (three stages; desktop, 820 px tablet, 375 px phone) |
| Restaurant harness re-run | 38/38 |
| Phase 3 harness re-run | 47/48 (same as its baseline) |
| Old code on the new schema | Phase 4 branch suites (`p4Restaurant` 9, `p206RoomCharges` 11, `p201CashierSessions` 20, `p3Workspaces` 9, `wp8bAuditLogAndPaymentAttribution` 43) all pass against the migrated database |
| `git diff --check` over the phase | clean |

## 7. Tests changed (and why — none weakened)
1. *Phase 1(b) "narrow keys imply nothing"* — `bar.orders.take` now implies two sub-keys that name abilities it always had; the test states exactly that and adds assertions that the new keys imply nothing and never yield a financial or supervisory key.
2. *Role-template catalogue count* — 38 original templates (36 tenant-applicable) are still asserted individually; the three opt-in Bar templates are asserted by name.

## 8. Database migration implications
One additive migration after the Phase 4 pair. The production database is at 125 migrations; this branch has 141, so **16 are pending in production** and have **not** been rehearsed on a copy of production data (P0 in the readiness document). Old application code on the new schema was verified. One earlier migration must be run as the `postgres` role, not the application role (rollout checkpoint).

## 9. Remaining limitations
- No per-line preparation state for Bar tabs (adding to a served tab sends the whole ticket back); no Bar table status, so no Bar floor; no variants/combos on the Bar pad; Bar totals have no tax/service-charge line (existing); no unpaid-tab, credit-limit or deposit policy — an unpaid tab simply stays open (**business rule needed before launch**).
- Card and M-Pesa for Restaurant/Bar sales are **not** verified against a provider (gateway disabled in every test stack); remaining acceptance gate listed in the readiness document. Receipts are not KRA eTIMS invoices.
- Screens poll (10–45 s) rather than push.
- Role grants are cached in-process for 30 s (immediate when changed through the application).
- All browser runs use the Vite dev server, not the production bundle, on a machine running near its memory limit.
- Per-request database overhead (~9 transactions) is the largest remaining scaling lever.

## 10. What exists, by layer
| Capability | Backend exists | Interface implemented | End-to-end tested | Locally accepted | Production released |
|---|---|---|---|---|---|
| Bar Order Pad / tabs | ✅ | ✅ | ✅ | ✅ | no |
| Bartender queue | ✅ | ✅ | ✅ | ✅ | no |
| Bar cashier (cash, part pay, receipt, close) | ✅ | ✅ | ✅ | ✅ | no |
| Bar card / M-Pesa | ✅ | ✅ | ❌ (gateway off) | partial | no |
| Bar manager operations | ✅ | ✅ | ✅ | ✅ | no |
| Bar charge to room | ✅ | ✅ | ✅ | ✅ | no |
| Served-drink notification | ✅ | ✅ | ✅ (real event chain) | ✅ | no |
| Add-items idempotency (Restaurant + Bar) | ✅ | ✅ | ✅ | ✅ | no |
| DB-failure containment | ✅ | n/a | ✅ (disposable overload test) | ✅ | no |

**Stopped after Phase 5** as instructed: no Coffee Shop workspaces, no other units, no Flutter, no new accounting ledger, no push, merge or deployment.
