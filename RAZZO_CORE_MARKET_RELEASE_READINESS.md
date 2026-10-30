# Razzo Core — Market Release Readiness (Accommodation, Restaurant, Bar & Lounge)

**Assessed:** 2026-10-30 · **Branch:** `feature/phase5-bar-workspaces` (stacked on Phases 1–4) · **Nothing is pushed, merged, deployed or migrated.**
**Method:** repository inspection plus the local test evidence in the phase reports. Automated tests and an isolated local stack do **not** prove production readiness; this document therefore keeps four levels apart for every area:

- **L — Locally implemented** (code exists on the branch).
- **E — End-to-end tested** (real PostgreSQL tests and/or browser journeys on an isolated stack with fictional data).
- **D — Production deployed.**
- **C — Live customer accepted.**

## 1. Verdict
**Not yet deployable to a live customer. Ready for a controlled private-staging rehearsal and a fictional-data pilot dry run, after the P0 items in §4 are closed.** The product is functionally complete for a single-property hotel with a Restaurant and a Bar, and the core financial and security controls are strong for a local build — but **nothing from Phases 1–5 has ever run on the production server, the production migration stack has not been rehearsed against a copy of production data, mobile-money/card acceptance for POS sales has never been exercised against the provider, and fiscal (eTIMS) receipts do not exist.** No single one of these is cosmetic.

## 2. Readiness by area
| Area | L | E | D | C | Notes |
|---|---|---|---|---|---|
| **Accommodation** (reservations, availability ledger, Front Desk, amendments, check-in/out, folio, housekeeping, maintenance, management panels, night audit) | ✅ | ✅ Phase 3 harness 47/48 (re-run on Phase 4 and 5 code); full backend suite | The **earlier** accommodation releases (production at `90b58e6`, simplification release prepared) only. **Phases 1–5 are not deployed.** | No evidence in the repository | Repricing of agreed-price stays, room moves, housekeeping release/escalate are not built (documented). |
| **Restaurant** (Order Pad, Kitchen Display, Floor, Bills, Manager) | ✅ | ✅ 38/38 browser (Phase 4), re-run on Phase 5 code; 9 real-PostgreSQL concurrency tests | ❌ | ❌ | By-item split UI, waitlist, kitchen "86", variants/combos on the pad are not built. |
| **Bar & Lounge** (Bar Order Pad, Bartender Queue, Bills, Manager, tabs) | ✅ | ✅ 34/34 browser; 10 real-PostgreSQL tests incl. races | ❌ | ❌ | Bar totals have no tax/service-charge line (existing gap); no per-line prep state; no Bar table status. |
| **Shared cashier and payments** (sessions, count/close, reconciliation, part payments, pending states) | ✅ | ✅ locally, cash path fully; card/M-Pesa **not** against a provider | ❌ | ❌ | See §3. |
| **Receipts and refunds** | ✅ immutable receipts, refund notes, approval-gated refunds | ✅ receipts in browser; refund execution in backend suites only (gateway off in the test stack) | ❌ | ❌ | **Receipts are payment receipts, not KRA eTIMS invoices** (they say so). |
| **Security and role assignments** | ✅ multi-role per-branch assignment, narrow keys, own-order scope, RLS | ✅ negative tests per phase; revocation tested (≤ 30 s cache, immediate in-process) | ❌ | ❌ | No historical grant widened; narrow roles are opt-in templates an Owner must create. |
| **Production migration stack** | ✅ 141 migrations, all additive | ✅ applied to a fresh disposable DB many times; old code run against the newer schema | ❌ **16 migrations on top of the 125 the live database has** | — | **Not rehearsed on a copy of the production database with this stack.** Known trap: one earlier migration must run as `postgres`, not the app role (see the rollout checkpoint). |
| **Database pool stability** | ✅ crash root cause fixed, 503 mapping, health counters, bounded lists | ✅ reproduced and re-tested on a 2-connection pool (process survives) | ❌ | — | Production host is **1 vCPU / 1 GB RAM** with the database on the same machine — smaller than anything tested; §5. |
| **M-Pesa / card integration** | ✅ initiation → PENDING → provider webhook → settle; idempotency; status-downgrade protection | ⚠️ unit/integration level with the gateway **disabled**; no live or sandbox provider run for Restaurant/Bar sales | ❌ for POS sales (Razzo Pay is live for accommodation payments) | ❌ | Remaining provider acceptance gate in §3. |
| **Client configuration and training** | ⚠️ role templates, unit settings screens exist | ⚠️ role setup exercised via the seed, not via a customer onboarding run | ❌ | ❌ | No training material, quick-reference cards or onboarding checklist for the POS roles exist yet. |
| **Backups, monitoring, rollback** | ⚠️ `/health` now reports pool + DB error counts; a restore-verify procedure existed for the earlier release | ⚠️ restore rehearsed for the earlier stack, not this one | ❌ no alerting configured for the new signals | — | §6. |

## 3. Payments: what is and is not proven
- **Cash:** end-to-end proven locally — session attribution, double-submit protection (concurrent and keyed), part payments, reconciliation, receipts, close, manager figures.
- **Card / M-Pesa for Restaurant and Bar:** the code path is the shared gateway path (initiation creates a PENDING payment, the order stays unpaid, the provider webhook settles it; a late FAILED cannot un-settle a COMPLETED payment — tested). **Not verified:** a real or sandbox STK push / card checkout for a `kitchen_order` or `bar_order`, webhook delivery and signature in the deployed environment, reconciliation of a payment whose webhook is lost, and refund execution through the provider. This environment has no safe provider credentials and the integrations are deliberately disabled; **a disabled gateway is not evidence of a working one.**
- **Acceptance gate before any live POS money:** in a staging environment with sandbox credentials — (1) one M-Pesa and one card payment per unit completing through the webhook; (2) one failed and one abandoned payment (order stays unpaid, no receipt); (3) a duplicated webhook (no double settlement); (4) a lost webhook recovered by reconciliation; (5) one refund executed and the receipt refund-note linked; (6) cashier-session totals reconcile with the provider statement.
- **Fiscal receipts:** the system issues non-fiscal payment receipts and states that it does not submit to KRA eTIMS. Whether a given client must issue eTIMS invoices is a legal/accounting question to settle **with the client's accountant before go-live**; if yes, that is a blocker for that client, not a polish item.

## 4. Outstanding issues
### P0 — block any live customer
1. **Production migration rehearsal.** Restore a copy of the production database, apply the 16 pending migrations (as the correct database role), run the application and the old/new compatibility checks, time it, verify restore. Not done.
2. **Provider acceptance for POS sales** (§3). Not done.
3. **Fiscal receipt decision** per client (§3). Open.
4. **Production host sizing and supervision.** 1 vCPU / 1 GB with PostgreSQL on the same machine and a build that already runs out of memory on that host; the API must run under a supervisor with a tuned pool (§5). Build/deploy path is artifact-based (not on the host).
5. **Backup, restore and rollback rehearsal for this stack**, including a tested rollback that does not require reversing migrations (they are additive, so the previous application build must keep running on the new schema — verified in tests; rehearse it on the real topology).

### P1 — fix before the second customer or within the pilot
1. Per-request database cost (~9 transactions) — cache session / access / entitlement with explicit invalidation (a security-sensitive design: revocation freshness must be preserved).
2. Bar: tax/service-charge line; per-line preparation state; table status.
3. Restaurant: by-item split-bill UI, kitchen "86" board and per-line cancellation, waitlist, dedicated `tables.seat` permission.
4. Push-based realtime (screens poll every 10–45 s; ready dishes/drinks can be up to ~20 s late).
5. Training and onboarding material; a documented procedure for creating the opt-in narrow roles; pilot data-confirmation checklist exists for Accommodation only.
6. Alerting on the new health signals (§6) and a log-retention decision.
7. Re-run the full browser acceptance against the **production bundle** on staging (all runs so far use the Vite dev server) and on a mid-range Android phone over mobile data.

### Resolved in this phase (for the record)
Duplicate adds to an open order (Restaurant and Bar); process termination on database-pool exhaustion; health probe throwing; unbounded order lists; Bar financial race (double collection); Bar ordering/transition authorization too broad.

## 5. Database pool: recommended settings for the real host
Measured: a typical authenticated request costs ~9 short transactions; each connection serves one transaction at a time.
- On the 1 vCPU / 1 GB host with PostgreSQL local: **`connection_limit=8&pool_timeout=10`** (not 20 — memory is the limit), PostgreSQL `max_connections` ≥ 30, `shared_buffers` modest; keep polling intervals as shipped. If the API and database are later separated, `connection_limit=20&pool_timeout=10` per 2-vCPU API instance.
- Expect roughly 30 open polling screens to need ~18 transactions/s; a one-vCPU host is close to that ceiling — **do not enable many polling screens per branch before measuring on the real host**.
- Overload now degrades into fast, retryable `503 DATABASE_BUSY` answers instead of a crash, and `GET /health` reports `db.transient.total`.

## 6. Backups, monitoring and rollback — minimum before launch
- Daily logical backup + a tested restore (the earlier release has a restore-verify procedure; repeat for this stack); take a snapshot immediately before the cutover.
- Alerts: `/health` non-200; `db.transient.total` increasing; HTTP 5xx/503 rate; PostgreSQL connection count vs `max_connections`; process restarts; any `FATAL unhandled` log line; free memory on the host.
- Rollback: because every migration is additive, rolling back is "redeploy the previous application artifact" (old code on the new schema was verified); database restore is the last resort. Rehearse both on staging.

## 7. Recommended path to a first pilot
1. Private staging with fictional data, integrations **disabled**, production-bundle build, the whole Phase 3–5 browser suite re-run there.
2. Production-copy migration rehearsal (P0-1) and restore rehearsal (P0-5).
3. Sandbox provider acceptance (P0-2) on staging.
4. Per-client decisions: fiscal receipts (P0-3), tax/service-charge settings, which narrow roles to create, who the cashier is.
5. Staff training (half a day per role group) and a supervised first week: one branch, one unit at a time (Accommodation → Restaurant → Bar), with an explicit rollback owner.
6. Only then, a live-money pilot with a small limit and daily reconciliation against the provider statement.
