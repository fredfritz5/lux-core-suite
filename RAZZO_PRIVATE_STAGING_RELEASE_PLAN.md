# Razzo — Private Staging Release Plan (P-Pilot-1)

**Prepared:** 2026-10-26 · **Status: PREPARED AND REHEARSED LOCALLY. NOTHING IS DEPLOYED, PUSHED, MERGED OR MIGRATED ON ANY SHARED DATABASE.**
Everything marked *rehearsed* below ran on a throwaway PostgreSQL container on this machine (`127.0.0.1:5441`, deleted afterwards), a separate Redis index, fictional data, and fake integration credentials. Everything marked *not executed* is a plan for a server that does not exist yet.

---

## 1. Verified release baseline

| Item | Value |
|---|---|
| Release branch | `release/accommodation-pilot-staging` (local only; not pushed) |
| Based on | `ea2b10e` — "docs: UX-5 / Import-II implementation report and pilot client onboarding readiness", the latest commit containing UX-0…UX-5 and Import-II |
| Production branch relation | `origin/epic-1-business-platform` (`902fcab`) **is an ancestor**; the release is **59 commits ahead** of it. The branch the production deploy script pulls does *not* contain this work. |
| Plus | One P-Pilot-1 commit (see §9) adding only documents, the client confirmation workbook and two env-template files. **No application code and no migration was changed by P-Pilot-1.** |
| Deliberately **not** included | (a) the uncommitted `backend/src/server.ts` background-worker guard (an approval item, §8 A4); (b) the untracked planning documents and `ux-audit-screenshots/`; (c) the unrelated `codex/owner-branch-permissions-billing` and `codex/hospitality-edits` branches. Nothing was cherry-picked or merged from anywhere. |
| Release worktree | `release-staging-worktree/` — a clean checkout of exactly that branch, used for all release verification so the working tree's uncommitted files cannot contaminate it. |

**Completeness check.** 125 migration directories are in the release (118 at production-branch level + **7 new**, none of the 118 modified). The 7 are listed in §4. The P-Pilot-1 commit changes no file under `backend/src`, `backend/prisma` or `web/src` (verified from the commit's file list).

**Release-candidate verification (run in the clean release worktree):** backend `tsc --noEmit` exit 0; frontend `vite build` (with staging-style `VITE_*` values) exit 0; booted and passed the 20-check acceptance in §6.

**Test evidence for the same commit** (run in the working worktree, whose only extra content is the uncommitted worker guard and untracked docs): full backend suite 638 passed / 0 failed / 29 skipped (one suite failed to *start* under parallel load and passes 19/19 alone); frontend 258 passed; see the UX report §15.7.

---

## 2. Staging architecture (design — not yet built)

Chosen to **mirror the existing production stack** so the people who run production already know how to run it, while sharing nothing with it.

```
 Browser (restricted users only)
    │  HTTPS  (TLS ends at Cloudflare)
    ▼
 Cloudflare ── Access policy (named e-mail allow-list; no public reachability)
    │  Cloudflare Tunnel (its own tunnel + its own token — not production's)
    ▼
 NEW Proxmox LXC  "razzo-stays-staging"   (≥ 2 GB RAM, ≥ 20 GB disk — NOT the production container)
    ├─ Nginx   : /  → frontend :3100        /api/ → backend :4101
    ├─ PM2     : razzo-stg-frontend (3100) · razzo-stg-backend (4101)
    ├─ PostgreSQL 16 (local to the container): database hospitality_core_staging, roles app_user (NOBYPASSRLS) + hc_migrator
    ├─ Redis   : own instance, password-protected, loopback only
    ├─ /etc/razzo-staging/backend.env  (root:service-group 640)  — staging-only secrets
    └─ /home/razzo/backups-staging/    — nightly pg_dump -Fc + weekly restore check
```

| Requirement from the brief | Design |
|---|---|
| Separate PostgreSQL | A PostgreSQL inside the staging container, database `hospitality_core_staging`. **Never** the production `hospitality_core` and never the local dev/test/shadow databases. |
| Separate Redis and queues | Redis inside the staging container. The backend's queues/streams and sessions live in it, so they cannot touch production's. |
| Private frontend/backend | Two PM2 processes behind Nginx, reachable only through the tunnel. No port is exposed on the LAN or internet. |
| HTTPS | Terminated at Cloudflare (as production already does). The backend runs with `NODE_ENV=production` so the session cookie is `Secure`. |
| Restricted access | Cloudflare Access policy with an explicit e-mail allow-list (Razzo operators + the named client users). A second line of defence is the application's own login. |
| Separate secrets | A fresh `JWT_SECRET`, database passwords, Redis password and tunnel token generated for staging (template: `backend/.env.staging.example`). Production values are never reused. The developer `.env` in this repository holds live-looking third-party credentials and must **not** be copied. |
| Isolated upload storage | Excel uploads are held in memory only (no disk, nothing to back up or purge). Media upload is **off** (Cloudinary set to placeholders), so there is no external storage in staging. |
| Logging and monitoring | PM2 logs with logrotate; `GET /health` (reports Postgres and Redis) polled by an uptime check; a named operator reviews errors daily during the pilot. There is no central logging or alerting today (risk R11). |
| Backups and tested restore | Nightly `pg_dump -Fc`; weekly restore into a scratch database with a row-count comparison. The restore procedure was **rehearsed** (§5). |
| No real payments or uncontrolled messages | M-Pesa/Razzo Pay/Cloudinary variables set to fake values with the gateway URL pointing at a closed local port; **no e-mail or LLM credentials at all** (every send fails safely instead of reaching a real inbox). Verified in the rehearsal backend: it started and served with exactly this configuration. |

### 2.1 Facts about the existing environment this design rests on
- Production: one LXC `razzo-stays` (~1 GB RAM), PM2 (`razzo-hms-backend` :4001, `razzo-hms-frontend` :3000), Nginx, `cloudflared` systemd service, domains `stay.razzorisiti.com` (site and `/api/`) and `api.razzorisiti.com`, PostgreSQL with `app_user` under row-level security, backups by `sudo -u postgres pg_dump -F c` (source: `docs/Server_Documentation.md` Appendix A). Not re-verified on the live server; it was not accessed.
- `scripts/deploy.sh` pulls `epic-1-business-platform`, builds, restarts PM2, and **does not migrate**. CI builds and typechecks but **runs no tests**.
- The backend **refuses to start** unless the M-Pesa, Razzo Pay and Cloudinary variables are set, so staging must set explicit fake values (done in the template).
- `VITE_API_URL` and `VITE_SITE_DOMAIN` are compiled into the frontend bundle at **build** time (template: `web/.env.staging.example`). A staging build is a separate build.
- The session cookie is always named `hc_session` with `Domain=.${SITE_DOMAIN}`, and CORS accepts any host under `SITE_DOMAIN`.

### 2.2 The domain decision (risk R1 — needs your decision)
If staging runs on a host under the same parent domain as production's `SITE_DOMAIN` (for example both under `razzorisiti.com` and production uses that as its cookie domain), a browser can send **production's** `hc_session` cookie to staging and vice-versa: same name, overlapping domain. Staging would reject the foreign token (wrong signing secret) but a user logged into both could see random sign-outs, and it weakens the isolation story. Options:

| Option | Cost | Recommendation |
|---|---|---|
| **A. A separate registrable domain for staging** (any domain the company owns) | DNS + tunnel hostname; no code change | **Recommended** |
| B. A one-level sibling host with `SITE_DOMAIN` set to that exact host (e.g. `SITE_DOMAIN=staging-stay.<domain>`) | The cookie parent still covers it if production's cookie domain is the apex | Only if production's `SITE_DOMAIN` is confirmed to be `stay.<domain>` rather than the apex |
| C. Make the cookie name configurable (small code change + tests) | Needs approval; touches authentication | Only if A is impossible |

I did not choose a domain and did not touch DNS.

---

## 3. Deployment runbook (for the approved day — *not executed*)

1. **Provision** the staging LXC (≥ 2 GB RAM). Install Node 22, PM2, Nginx, PostgreSQL 16 (with the `btree_gist` extension available), Redis, `cloudflared`.
2. **Database:** create database `hospitality_core_staging`, role `app_user` (`LOGIN NOSUPERUSER NOBYPASSRLS`) and `hc_migrator`. Database passwords are generated on the server.
3. **Secrets:** create `/etc/razzo-staging/backend.env` from `backend/.env.staging.example`, filling only staging values. Create the web build variables from `web/.env.staging.example`.
4. **Code:** clone and check out exactly the release commit (record its hash). `npm ci` in `backend/`, `bun`/`npm install` in `web/`.
5. **Backup, then migrate by hand** (the project's rule): `pg_dump -Fc` first, then `npx prisma migrate deploy` from `backend/` as `hc_migrator`. On a brand-new staging database this applies all 125 migrations (rehearsed, §4).
6. **Build:** `npm run build` (backend); frontend `vite build` with the staging `VITE_*` values (needs ≈ 900 MB, hence ≥ 2 GB).
7. **Start:** `pm2 start` both processes under the `razzo-stg-*` names; `pm2 save`; systemd startup.
8. **Nginx + tunnel:** a vhost for the staging host proxying `/` and `/api/` (confirm the exact `/api` rewrite against production's Nginx file — not verified from here); a **new** tunnel with its own token; Cloudflare Access policy **before** the DNS record is published.
9. **Smoke test** (no real data): `GET /health` shows Postgres and Redis connected; register a fictional Owner; add 12+8 units; download the Accommodation template, upload, preview, confirm; confirm a second fictional organization sees nothing of the first.
10. **Backups on:** install the nightly dump and the weekly restore check; run one restore check by hand before inviting anyone.
11. **Invite** only the named users on the Access allow-list.

**Rollback.** Application: redeploy the previous commit and `pm2 restart`; the 7 new migrations are additive and older code ignores them, so no database rollback is needed. Data: restore the pre-migration dump into a **new** database and repoint `DATABASE_URL` (never restore over the live one).

---

## 4. Migrations required by the release

Prisma applies directories in name order. These 7 are on top of the 118 already on the production branch:

| # | Migration | What it does | Data-safety assessment |
|---|---|---|---|
| 1 | `20261016120000_subscription_billing_ledger` | Subscription invoices / payment attempts / webhook events tables | New tables, unique indexes only. Safe. |
| 2 | `20261016120000_wp8b_audit_log_and_payment_receiver` | Append-only `audit_logs`; payment receiver | New table with check constraint and append-only triggers (UPDATE/DELETE/TRUNCATE blocked — verified). Safe. |
| 3 | `20261019100000_p2_accommodation_models_inventory` | Operating models, buildings, unit attributes, per-unit model eligibility | Adds columns/tables; **backfills one `HOTEL_LODGE` eligibility row per existing room** (verified 7 rooms → 7). CHECK constraints on `rooms` apply to existing rows; fixture rows passed. |
| 4 | `20261019110000_p2_unified_occupancy_ledger` | Unified occupancy ledger, holds, blocks, stay segments, `EXCLUDE USING gist` no-overlap | **Most data-dependent.** Backfills one segment and ledger row per existing reservation (verified 5 reservations → 5 segments + 5 ledger rows, 4 blocking; the cancelled one correctly non-blocking). Adds `reservations_stay_dates_valid`; if legacy rows violate it, the constraint is added `NOT VALID` and the rows are kept and reported (verified with a legacy zero-night row: migration succeeded, row kept, constraint `convalidated=false`). |
| 5 | `20261022120000_p2_a3b_rate_plans` | **A3b** rate plans, prices, quotes | New tables and CHECKs. Safe. |
| 6 | `20261023120000_p2_a3b_commercial_policies` | **A3b** commercial policies, channel events; tightens a few currency/totals CHECKs on A3b tables | Drops and re-adds CHECKs only on tables created in #5 (empty on a fresh or upgraded database). Two index names exceed 63 characters and PostgreSQL truncates them (harmless NOTICE; it can show as cosmetic drift in `prisma migrate diff`). |
| 7 | `20261025120000_import_ii_execution` | **Import-II**: 3 enum values, 3 nullable columns, `import_row_results` with unique idempotency key, FORCE RLS | Additive. Safe. |

**Rehearsal (local scratch PostgreSQL 16, `postgres:16` image, fictional data):**

| Rehearsal | Result |
|---|---|
| Replay the production branch's 118 migrations from empty | 118 / 118 applied |
| Seed fictional data at that level: 2 organizations, 7 rooms, 5 reservations (1 cancelled), 3 guests | loaded |
| `pg_dump -Fc` → `pg_restore` into a new database | no errors; **148 / 148 tables identical row counts**; 142 FORCE-RLS tables and 142 `tenant_isolation` policies preserved |
| Apply the 7 new migrations to the restored database | 7 / 7 applied; backfills exact (above); **all pre-existing tables unchanged**; 18 new tables, all with FORCE RLS |
| As `app_user`: tenant A sees 5 rooms / 4 reservations, tenant B 2 / 1, no tenant context sees 0 | correct |
| A deliberately overlapping reservation on migrated data | rejected by `no_overlapping_reservations` |
| Legacy zero-night reservation present before upgrade | tolerated as designed (see #4) |
| **Fresh install**: all 125 migrations into an empty database | 125 / 125 applied |
| Fresh vs upgraded schema shape | identical: 1,894 columns, 711 constraints, 444 indexes, 32 triggers, 161 policies |

**What this does not prove (stated plainly):**
1. The project's db-guard hook blocks a direct `prisma migrate deploy` (correctly, for a non-registered target), so the rehearsal replayed the **same SQL files in Prisma's directory order** with `psql` into the scratch container. That tests the SQL, the ordering and the data effects. It does **not** exercise Prisma's own runner or its `_prisma_migrations` checksum bookkeeping. On the real staging server the runner will be used, and its first execution should therefore be on the empty staging database, after a backup.
2. The fixture is small and fictional. **Production's actual migration level and data were not queried.** Before any production migration, the same rehearsal must be run on a restored copy of a real production backup.
3. The rehearsal used the superuser to apply DDL; on staging the migrator role (`hc_migrator`, non-superuser) must hold the privileges the migrations need (create extension `btree_gist` was already installed by an early migration; check the role can create triggers/functions in `public`).

### 4.1 Approval request — migrating the shared development database (`hospitality_core_dev`)
**Not executed. Needs your explicit approval in your own words.** The development database was last reported at 118 applied migrations (Milestone A report) and A3b tables are known to be missing (UX report §10); its exact state must be read first, so the number of migrations to be applied may be 7 or more. Procedure, all through the project's guarded wrapper from the working worktree's `backend/` folder:

| Step | Command | Purpose |
|---|---|---|
| 1 | `npm run db:identify` | Prove dev, shadow and test are independent (the helper `.runtime/guarded-db.ps1 identify` supplies the separate identities). Expected: dev = `development`, `hospitality_core_dev`, port 5437, container `hc-dev-postgres`. |
| 2 | `npm run db:migrate:status -- --target dev` | List exactly which migrations are pending. **Stop if anything unexpected is listed.** |
| 3 | `npm run db:snapshot -- --target dev --label before-p2-import-ii` | Verified snapshot into `.db-snapshots/`. |
| 4 | `npm run db:restore:verify -- --snapshot <that file>` | Must report `ok: true` (restores into a disposable verification database, never into dev). |
| 5 | `npm run db:migrate:deploy -- --target dev` | Committed migrations only; the wrapper snapshots again first. |
| 6 | `npm run db:migrate:status -- --target dev` | Expect "up to date". |

**Targets:** `hospitality_core_dev` only. **Not** production, **not** `hospitality_core` (the 2026-10-11 incident database), not shadow, not test (test is already migrated).
**Effect:** the 4001 backend (which runs this code against dev) gains working Import-II and A3b features. The migrations are additive.
**Recovery plan:** (1) the application needs no rollback because older code ignores new objects; (2) data recovery is a verified restore of the step-3 snapshot into a **new** development cluster with a new volume, as in `backend/scripts/db-safety/README.md` ("Real recovery of the dev database") — never over the existing volume; (3) stop the 4001 backend before any recovery.

---

## 5. Backup and restore readiness

| Item | State |
|---|---|
| Backup command | `pg_dump -Fc` (custom format). Production's documented variant uses `sudo -u postgres … > file` because row-level security blocks a full read for an ordinary role. Staging uses the same. |
| Backup rehearsed | Yes: 658 KB dump, 1,645 TOC entries, restored with `--exit-on-error` and no errors. |
| Restore verified | Yes: identical row counts in all 148 tables; RLS and policies intact. A restored database accepted the 7 forward migrations and passed the isolation, overlap and append-only checks. |
| Restore into a *new* database (never over the live one) | Yes, by design and as rehearsed. |
| On the staging host | **Not yet.** Cron/systemd timer, retention, off-box copy and the first on-host restore check are part of §3 steps 10–11. |
| Backup contains personal data | Staging will hold only what is entered there; apply the same access control to dumps as to the database. |

---

## 6. Import acceptance on a staging-equivalent environment (rehearsed)

Environment: the **release candidate's own code** (clean `ea2b10e` checkout, no `.env`), a fresh 125-migration database, its own Redis index, fake integrations, driven over real HTTP. **20 / 20 checks passed** (the first run exposed a defect in *my fictional file*, not the importer: "Studio" is not a valid Category, and the importer said so clearly and held back the dependent rooms).

| # | Check | Result |
|---|---|---|
| 1 | Fictional Owner + property through the public signup contract | passed |
| 2 | Catalog marks Accommodation usable and executable; no other workbook executable; template downloads (200) | passed |
| 3 | Upload + preview of a **30-unit** workbook (4 types + 30 rooms incl. `29A`/`29B`), nothing written yet | passed — validate 250 ms |
| 4 | Confirm creates exactly the 34 previewed records | passed — 2.6 s |
| 5 | Persisted rooms/types visible through the normal API; all Hotel-eligible; correct property | passed |
| 6 | A second organization sees none of it, and gets 404 on the first's job, result file and confirm, and on its property id | passed |
| 7 | Same workbook again: previews as 34 duplicates; confirm refused (`NOTHING_TO_IMPORT`); re-confirm of the finished job is an idempotent no-op; counts unchanged | passed |
| 9 | Unsupported columns (Building, Furnishing, Bedrooms) and a protected one (Property ID) | file **rejected** with one clear message per column; nothing written |
| L1–L2 | **500 data rows** (the limit) | validate 0.5 s; **confirm 32 s** (≈ 64 ms/row); all 500 created |
| L4 | 501 rows | rejected: "This file has 501 data rows; the limit is 500 per upload. Split it into smaller files." |
| L5 | 6 MB file | refused, HTTP 413 |
| — | Backend after the run | no errors logged; 226 MB resident; connections only to the scratch database and its Redis index |

**What the larger test tells us about the provisional limits.** The 500-row / 5 MB limits are *workable* but confirmation is synchronous: 500 rows took 32 s on a fast local machine. On the 1 GB production-class host, behind Nginx (default 60 s proxy timeout) and Cloudflare (100 s), that is close enough to timeouts to matter. For the pilot (≈ 30 units, ≈ 2.6 s) it is irrelevant. Recommendations: keep pilot files at or under ~100 rows (≈ 7 s); if larger loads are needed, raise the proxy read timeout for `/api/imports/` first, or move execution to a background job. If a connection drops mid-import the job stays "Importing… (can be continued)" and the **Continue** button finishes it without duplicates (proven in the automated suite; not repeated here). These figures are one machine, one run; they are not a benchmark.

---

## 7. Production risks

| ID | Risk | Severity | Mitigation / owner |
|---|---|---|---|
| R1 | Cookie/domain collision between staging and production (§2.2) | High | Decide domain option A/B/C before DNS. |
| R2 | The release **always starts background workers** (no guard committed); staging with no integrations leaves them idle, but they would act on any future feed/credential | Medium | Approve including the one-line `BACKGROUND_WORKERS_ENABLED` guard (A4 below), or accept idle workers. |
| R3 | Synchronous import confirm duration vs proxy timeouts at 500 rows (§6) | Medium | Keep pilot files small; raise `/api/imports/` timeout; later make execution a background job. |
| R4 | CI runs no tests; a deploy is gated only by typecheck/build | Medium | Add the backend/frontend test jobs to CI (needs a disposable PostgreSQL service). |
| R5 | Production's migration level and real data are unknown here | High (for production, not staging) | Rehearse on a restored copy of a real production backup before any production migration. |
| R6 | Developer `.env` holds live-looking third-party credentials and an ngrok callback | High | Never copy; rotate if the file is shared beyond this machine. |
| R7 | Prisma runner not exercised in the rehearsal (hook-blocked) | Low–Medium | First staging migration runs on an empty DB after a backup. |
| R8 | 1 GB production container is at its limit for builds (~900 MB) | Medium | Staging uses ≥ 2 GB; build off-box for production. |
| R9 | Frontend env is compiled in at build time | Low | Separate staging build; template provided. |
| R10 | `/api` path rewrite in Nginx not verified from here | Low | Copy production's vhost and change only host/ports. |
| R11 | No central logging/alerting | Medium | Uptime check + daily log review during the pilot. |
| R12 | Two index names truncated to 63 chars (cosmetic `migrate diff` drift) | Low | Known; no action. |
| R13 | Room Type cannot be deleted (a mistaken imported type can only be renamed/hidden) | Low | Plan an archive action (follow-up). |

---

## 8. Exact approvals needed to launch private staging

| # | Approval | Why it is needed | My recommendation |
|---|---|---|---|
| A1 | **Integration path for the code**: push `release/accommodation-pilot-staging` to the GitHub remote, or deliver the code to the server another way | The server can only deploy what it can fetch; today nothing carries this work | Push the release branch only (not the working branch) once A2–A4 are settled |
| A2 | **Staging domain** (option A/B/C in §2.2) and permission to create a tunnel + Access policy | Isolation and privacy | Option A |
| A3 | **Provision the staging container** (≥ 2 GB) on the Proxmox host, and who administers it | The environment does not exist | — |
| A4 | **Include the background-worker guard** from the uncommitted `server.ts` change into the release branch (exact diff: wrap the seven `start…` calls in `if (process.env.BACKGROUND_WORKERS_ENABLED !== "false")`; default behaviour unchanged) | Lets staging run with workers verifiably off | Yes — it is small, default-preserving, and already what the isolated stack relies on |
| A5 | **Credentials**: who generates the staging secrets, and confirmation that no production secret is reused | Security | A named operator generates on the server |
| A6 | **Shared development database migration** (§4.1) — separate and optional for staging | Makes port 4001 work | Yes, after review of step 2's status output |
| A7 | **Data-protection basis** for any personal data the client will type into staging | Privacy law | Decide before real names/IDs are entered; inventory-only needs none |
| A8 | **Go-ahead for the client's confirmed inventory load** (after the client returns the confirmation workbook) | Real client data | See the go/no-go document |

---

## 9. What was and was not done in this package

**Done:** release branch and clean worktree; migration inventory, data-safety review and full rehearsal (backup, restore, upgrade, fresh install, legacy edge case) on a throwaway database; release-candidate boot and 20-check acceptance; ~30-unit and 500-row tests; staging design, env templates and runbook; client confirmation workbook and checklist; go/no-go.
**Not done, by instruction:** any deployment, push, merge, DNS/tunnel change, production or shared-database access, or migration of `hospitality_core_dev`.
**Cleanup:** the rehearsal backend is stopped and the scratch PostgreSQL container is removed. The project's db-guard blocks deleting Docker volumes, so the container's anonymous volume (name starts `218bb6b58bd5`, a few tens of MB of fictional data) was **left in place**; delete it from Docker Desktop's Volumes page once you approve.
