# Phase 5 — POS Reliability (items 3.1, 3.2, 3.3)

## 3.1 Open-order item idempotency (Restaurant and Bar tabs)

**Problem (from Phase 4):** adding items to an already-open order had no server-side duplicate protection — a retry after a lost response could append the same lines twice.

**Fix:** a shared helper (`shared/idempotency/orderRequestKey.ts`) and one append-only table, `order_request_keys` (additive migration `20261103100000`):
- The key row is inserted **in the same transaction** as the item rows, with `INSERT … ON CONFLICT DO NOTHING RETURNING` (a caught unique violation would abort a PostgreSQL transaction). First request: inserts the key, adds the items. Repeat: finds the key, adds nothing, returns the order. Two requests racing: the second waits on the unique index until the first commits, then sees the key. If the add fails and rolls back, the key rolls back with it, so the corrected retry is applied.
- Scope and validation: unique per **organization + scope** (`kitchen_order_items` / `bar_order_items`) + key; each key also stores the **order id and a hash of the payload**. Re-using a key for a different order or different items is a client bug and is refused with `409 REQUEST_KEY_REUSED`, never silently replayed.
- Database enforcement: unique index, tenant row-level security (forced), runtime role limited to SELECT/INSERT.
- Wired into `POST /kitchen-orders/:id/items` and `POST /bar/orders/:id/items` (optional `clientRequestId`; no key = old behaviour). Both Order Pads send a per-intention key (also for the add path, which had none before). **Bar tabs inherit it from day one.**
- Also new for Bar: idempotent order creation (`bar_orders.clientRequestId`), idempotent and **serialized collection** (row lock; balance re-read after the lock; payment `clientRequestId`), and compare-and-set status changes — the same guarantees Restaurant got in Phase 4.

**Tests (real PostgreSQL):** six simultaneous identical adds → items once; distinct additions still apply; same key with a different payload / on a different order → 409; a rejected add leaves no key behind; the same checks for Restaurant orders; five racing order-creates → one order; five simultaneous full payments → one collection; keyed part payment sent twice → one payment.

## 3.2 Database connection and transaction stability

**Reproduced first** (disposable stack, 2-connection pool, 2 s pool timeout, 150 concurrent authenticated requests): 15 succeeded, 31 returned a generic 500, and **the Node process died** (104 connection resets).

**Root cause (from the crash dump):** `requireBusinessUnit` — an `async` Express middleware with no error handling. Express 4 ignores the promise an async middleware returns, so a pool timeout (`P2024`) or expired transaction (`P2028`) inside it became an **unhandled rejection that terminated the process** — for every user, not just the failing request. The same shape existed in a guest-portal middleware, and the `/health` probe itself threw when the database was unreachable, so the probe meant to detect trouble could cause it.

**Targeted fixes (no timeout was raised):**
1. `safeMiddleware` wrapper on the unsafe async middlewares (business-unit gate, guest-portal gate) → errors reach the error handler.
2. The error handler classifies capacity/connectivity errors (`P2024`, `P2028`, `P1001/2/8`, `P1017`) and answers **`503` + `Retry-After` + `DATABASE_BUSY`**, logging one compact summary every 5 s instead of a stack per request; genuine bugs remain `500`.
3. `/health` answers 503 with pool details instead of throwing; it now reports the configured pool and counts of transient DB errors (a monitoring signal).
4. A process-level last line of defence: a transient DB rejection is counted and the process keeps serving; **anything else is logged in full and the process exits** so the supervisor restarts a clean one. (The supervisor is the second defence, not the only one.)
5. Startup logs the pool settings in force.
6. Unbounded lists capped: `GET /kitchen-orders` and `GET /bar/orders` accept `?open=1` (orders still in play — what the polling screens use) and are otherwise capped at the newest 1000; bill lists were already one-transaction/capped.
7. Earlier in Phase 4 (kept): single-transaction bill list, sequential queries inside a transaction, slower polling that pauses when the tab is hidden.

**Re-run of the same storm after the fixes:** 150 requests → 29 succeeded, 105 controlled `503 DATABASE_BUSY`, 16 correct `403` (the test user lawfully lacks one endpoint's key), **process alive, next normal request 200**, `/health` reports the counts. A second storm: 69 × 200, 63 × 503, 18 × 403, process alive.

**Measured cost:** a typical authenticated request costs **about 9 database transactions** (kitchen display 8.7, order list 8.9, menu 8.2, permission catalog 2.4, health 0.1; measured from PostgreSQL's commit counter over 20 requests each). Nearly all of it is fixed per-request overhead before the handler runs: session check, access snapshot, business-unit installation + entitlement checks, permission lookup. This — not the handlers — is what a pool must absorb.

**Not done, deliberately:** caching session / access-snapshot / entitlement results across requests would cut the overhead by more than half but changes revocation freshness (role changes and session revocation are authoritative on the very next request today); that is a security-sensitive design decision for its own work package. Recommendation recorded below.

### Tenant bootstrap transaction limit (found by the repeated full-suite flakes)
Across several full-suite runs a *different* test failed each time at **setup**, always in tenant bootstrap (seeding every default role and permission in one transaction) hitting Prisma's 5 s limit while the machine was starved of memory. The same code runs at real signup on a small VM, so this is a product risk, not only a test nuisance. Fix: `withTenant` accepts an optional per-call transaction limit, and **only** the two bootstrap seeders use 30 s (max wait 15 s). The 5 s default is deliberately **not** raised for ordinary requests — a short limit is what turns overload into a fast, clean failure.

### Recommended production settings and monitoring
- `DATABASE_URL` pool: the live host recorded in the rollout checkpoint is **1 vCPU / 1 GB with PostgreSQL on the same machine**, so use **`connection_limit=8&pool_timeout=10`** there (memory, not connections, is the limit) with PostgreSQL `max_connections` ≥ 30. If the API and database are ever separated, `connection_limit=20&pool_timeout=10` per 2-vCPU API instance and `max_connections` ≥ (API instances × 20) + 20. Keep `pool_timeout` modest so overload becomes a fast, clean 503 rather than a long queue. (These are recommendations from measurement on a different, larger machine; confirm on the real host before launch.)
- Keep polling screens at their current 10–45 s intervals (paused when hidden). Rule of thumb: one polling screen ≈ 9 transactions per refresh; 30 open screens at 15 s ≈ 18 transactions/s.
- Monitor: `GET /health` → `db.transient.total` (alert if it grows by > 0 over 5 min), HTTP 503 rate, PostgreSQL connection count vs `max_connections`, request p95, and API process restarts (supervisor). Alert on any "FATAL unhandled" log line.
- Run the API under a supervisor (systemd / pm2 / container restart policy) **in addition** to the fixes above.
- Free memory matters: this test machine fell to ~66 MB free and every database-heavy step slowed until Prisma's 5 s transaction limit tripped; size the production VM with headroom for PostgreSQL's working set.

## 3.3 Existing Restaurant regression
After the shared POS changes: `p4Restaurant` 9/9, `p206RoomCharges` 11/11, `phase1bGranularAuthorization` 23/23 (one assertion updated — see below), `p205Notifications` 8/8, and the full backend suite (single worker) — see the final report. The Phase 4 browser harness (38 checks) was re-run on the Phase 5 stack.

**One assertion was changed, not weakened:** Phase 1(b) asserted "a narrow key implies nothing". `bar.orders.take` now implies two sub-keys that name abilities it always had (`bar.orders.progress`, `bar.orders.takeOwn`), so no existing role gains or loses anything. The test now states exactly that, and adds new assertions that the two new keys imply nothing and never yield a financial or supervisory key.
