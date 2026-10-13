# Hospitality Core — Database Recovery and Safety Report

Date: 2026-10-13 (EAT, UTC+3)
Branch: `epic-1-business-platform`, HEAD `b0e7930`. Nothing was committed, pushed or deployed.
All credentials below are redacted (`***`). New local dev passwords were generated randomly and exist only in the gitignored `web/backend/.env`.

**Outcome:** There is a new, clean, separate development database with the 117 committed migrations applied. Permanent safety tooling is in place and tested. The incident-state database has been preserved untouched. The uncommitted Milestone A migration has **not** been applied anywhere.

---

## 1. Phase 1: Recovery check (resolved)

- The agent could not run `vssadmin list shadows` because its shell is not elevated (exit 2). The user then ran the checks from an elevated prompt:
  - **Shadow copies of C:** three, created 2026-10-12 01:43:15, 2026-10-12 20:48:02 and 2026-10-13 03:04:53 (local time).
  - **Shadow storage:** 3.89 GB used, 4.21 GB allocated, 4.75 GB max.
  - **System Restore:** one restore point, 2026-10-12 20:46:51.
- **The wipe was at 2026-10-11 18:14:38 UTC, which is 21:14 EAT.** The agent independently confirmed the machine's time zone is E. Africa Standard Time (UTC+3).
- **Every snapshot and the restore point was created after the wipe.** None of them is a recovery source.
- Earlier investigation had already ruled out the other sources: no dumps, no WAL archive, and `razzo-hospitality-core_postgres_data` is an empty 46-second-old cluster.
- **Conclusion: no viable recovery source exists.** Work went ahead to Phases 2 and 3.

---

## 2. Phase 2: Permanent safeguards (implemented and tested)

### 2.1 Key finding that shaped the design

A throwaway test proved that **taking schema ownership away from the migrator is not enough**:

1. When Prisma resets a database, it first runs `DROP SCHEMA "public" CASCADE`.
2. If that fails because the role doesn't own the schema, Prisma falls back to `DROP TABLE _prisma_migrations` and then drops every object one by one.
3. A migrator that owns the tables can do that.

In that unguarded test, a sentinel row was wiped. So the protection had to be enforced in the database itself, as well as in the credentials and the wrapper.

### 2.2 What was built

| Requirement | Implementation |
|---|---|
| Dedicated disposable shadow DB | Separate cluster `hc-shadow-postgres` on 127.0.0.1:5438, db `hospitality_core_shadow`, role `hc_shadow`, tmpfs storage. Classified `disposable-shadow`. |
| Separate integration-test DB | Separate cluster `hc-test-postgres` on 127.0.0.1:5439, db `hospitality_core_test`, roles `hc_test_migrator` and `app_user`, tmpfs storage. Classified `disposable-test`. `vitest.config.ts` and `scripts/db-safety/vitest-global-setup.ts` route all tests there and refuse anything else. |
| Checked migration workflow | `npm run db:migrate:deploy`, `db:migrate:status` and `db:migrate:diff` in `scripts/db-safety/db-safe.ts`. Deploy applies **only migrations committed at git HEAD** unless `--include-uncommitted` is passed. It refuses databases that already hold migrations it doesn't know about, refuses superuser migrator URLs, and refuses when the app URL and migrator URL point at different databases. Development deploys take a `pg_dump` snapshot first. Prisma only ever sees a temporary schema copy whose datasource reads `HC_SAFE_TARGET_URL`, which is set only after verification. |
| Identity checks that see through URL aliases | Each target is identified by what the server itself reports: cluster `system_identifier` from `pg_control_system()`, plus `current_database()`, plus a random `instance_id` stored in a superuser-owned `hc_safety.database_identity` row. The URL text is never used. |
| Protected names and environment classes | The classes are `development`, `disposable-shadow`, `disposable-test` and `disposable-restore-check`. Protected names (`hospitality_core`, `hospitality_core_dev`, `postgres`, `template0`, `template1`) and the set of environments allowed destructive operations are **hard-coded**. The config file can only add to them. `development` can never be treated as destructive. |
| Fail closed | The wrapper refuses in all of these cases: the target is unreachable, has a wrong password, has no marker, has a mismatched name, carries a marker copied from another database, uses a superuser connection, or shares a cluster with dev or with another configured target. It also refuses any destructive operation if the development DB's identity can't be established. |
| `db:snapshot` and retention | `pg_dump -Fc` via the verified container. Each dump gets a `.json` sidecar recording its sha256, the migration names with checksums, per-table row counts and RLS counts. Retention keeps a snapshot if any rule applies: label `keep-*` (kept forever), less than 14 days old, or among the newest 10 per database. `db:snapshot:prune` is a dry run unless `--apply` is passed. Documented in `scripts/db-safety/README.md`. |
| Restore verification | `npm run db:restore:verify` restores into a scratch database `hc_restore_check_<ts>` on the **test** cluster. It checks the checksum, tables, every table's row count, migration names and checksums, and RLS counts, then drops the scratch database. |
| Claude Code hooks | `scripts/db-safety/claude-db-guard-hook.mjs` is a PreToolUse hook for Bash and PowerShell. It blocks `prisma migrate reset/dev/deploy/resolve`, `db push/execute`, `--shadow-database-url` and `shadowDatabaseUrl`, `dropdb`, DROP DATABASE/SCHEMA/OWNED, TRUNCATE, `pg_restore --clean/--create`, Docker volume removal or prune, `compose down -v`, stopping or removing protected containers, and writes to the preservation folder. Wrapper invocations are allowed, but every other segment of a chained command is still checked. Unparseable input fails closed. **The hook is staged but not yet active**; see §8. |
| Credentials and roles that stop a shadow workflow touching dev | See §2.3. |

### 2.3 Role and credential separation

| Cluster | Role | Superuser | BYPASSRLS | Owns |
|---|---|---|---|---|
| dev | `postgres` | yes | yes | the database, schema `public`, `hc_safety` |
| dev | `hc_migrator` | **no** | yes (so migration backfills aren't silently filtered by FORCE RLS) | tables only. It has no CREATEDB, can't drop the database or schema, and can't change the identity marker. |
| dev | `app_user` | **no** | **no** | nothing. It has DML on the 148 app tables, schema USAGE only, no TRUNCATE, and no access to `_prisma_migrations`. |
| shadow | `hc_shadow` | no | yes | `hospitality_core_shadow`, so Prisma can reset it |
| test | `hc_test_migrator`, `app_user` | no | yes / no | `hospitality_core_test` |

On top of the roles:

- **Data-layer guard on dev only:** a `sql_drop` event trigger, `hc_guard_destructive_drops`, owned by the superuser.
  - It always rejects dropping schema `public`, anything in `hc_safety`, or the table `public._prisma_migrations`.
  - It rejects dropping more than 10 tables in one transaction unless that transaction ran `SET LOCAL hc.allow_bulk_drop='on'` (the largest committed migration drops 2).
  - It also fires for superusers, which covers the exact 2026-10-11 path.
- **Shadow and test credentials can't even authenticate against the dev cluster** (tested).

### 2.4 Self-test result: `npm run db:safety:selftest` — **66/66 PASS**

The self-test ran only against three throwaway tmpfs clusters it created itself: `hc-selftest-dev`, `-shadow` and `-test` on ports 5446–5448. It removed them afterwards, and the **Docker volume list was unchanged**.

Highlights:

- **Aliased targets.** These URL variants all resolved to the **same identity** as dev, and each was refused when used as the shadow:
  - `localhost` versus `127.0.0.1`
  - an upper-case host
  - a different user (`app_user`)
  - the superuser URL (the incident's shape)
  - extra query parameters

  A percent-encoded database name can't be resolved by Prisma, so it was refused as unreachable. That is the fail-closed path.
- **Same-cluster, unclassified and copied databases.** A shadow-labelled database living on the dev cluster was refused (same cluster). An unclassified DB, an unreachable port, a wrong password, an unknown dev identity, a test target pointed at the shadow cluster, and a copied identity marker were all refused.
- **Wrapper end-to-end:**
  - On the stand-in dev it ran identify, deploy (with automatic pre-deploy snapshot), status, `test:prepare`, a shadow reset, and `migrate:diff`. The dev fingerprint was unchanged afterwards.
  - It refused `reset:disposable --target dev`.
  - It refused the shadow, reset and test commands whenever their URL pointed at dev, whether via the migrator URL, `localhost` or the superuser URL.
  - It refused a superuser migrator URL and mismatched app/migrator URLs.
  - Snapshot plus restore-verify matched on 149/149 tables and 123/123 rows, migrations and RLS, and the scratch DB was dropped.
  - Restore-verify into the dev cluster was refused.
  - The retention plan and `--apply` behaved as specified.
- **Bypassing the wrapper entirely**, against the stand-in dev holding a sentinel:
  - The **raw incident command** (`prisma migrate diff --shadow-database-url <dev URL>`) failed with Prisma P3016, as both migrator and superuser.
  - A raw `prisma migrate reset` also failed with P3016, as both.
  - `DROP SCHEMA public CASCADE` as superuser was rejected.
  - The migrator couldn't `DROP DATABASE`.
  - A bulk drop of 11 tables was rejected, and the explicit `hc.allow_bulk_drop` opt-in worked.
  - The migrator couldn't re-label the environment marker.
  - **The sentinel fingerprint stayed `2|117|149` throughout.**
- **Hook self-test** (`npm run db:hook:selftest`): 29 block cases (including the exact incident command), 19 allow cases and 6 end-to-end stdin cases. All pass.

---

## 3. Phase 3: Clean development environment

| Step | Result |
|---|---|
| 1. Preserve incident DB and volume | Untouched (see §6). |
| 2. Separate clean dev DB | New cluster `hc-dev-postgres` (compose project `hospitality-core-dev`) on 127.0.0.1:5437, db `hospitality_core_dev`, **new volume `hospitality_core_dev_pgdata`**. This isn't a drop-and-recreate of the wiped database. |
| 3. Apply only the committed migrations | `npm run db:migrate:deploy -- --target dev` built the migration set from git HEAD (117) and applied **117/117**. `20261011120000_import_milestone_a_job_sections` was not in the set. |
| 4. Application-role privileges | Re-asserted and audited (see §4.3). |
| 5. RLS and tenant isolation | Verified (see §4.3). |
| 6. Migration status | `117 migrations found … Database schema is up to date!` (see §4.2). |
| 7. App can connect | Ran `tsx src/server.ts` briefly. `GET /health` returned `{"ok":true,"postgres":"connected","redis":"ready"}`, and `pg_stat_activity` showed it connected as **`app_user`** to `hospitality_core_dev`. The incident DB had 0 connections from the app. The server was stopped afterwards. |
| 8. Integration-test DB is separate | `npm run db:test:prepare` applied the 117 committed migrations to `hospitality_core_test` on its own cluster. The full real-database security suite (`src/__tests__/security`, 10 files) gave **169/169 passed** against the test DB. The dev DB still had 0 tenants afterwards. Pointing the test URLs at dev made vitest **refuse to start**, flagging it as "THE DEVELOPMENT DATABASE ITSELF … even though the URL text differs". |
| 9. Safety tooling tested on disposable DBs only | 66/66 (see §2.4). |

**Issue found and fixed during Phase 3.** WP-4 Case 9/10/11, a concurrency test, failed deterministically: the losing transaction got Prisma P2028 ("Unable to start a transaction in the given time") instead of `StaffAlreadyHasAccountError`.

- **Cause:** the new ports are bound to 127.0.0.1 only. With `localhost` URLs, Prisma's engine on this Windows host opened new pooled connections slowly enough to exceed its 2-second transaction `maxWait`. The old incident container also listened on IPv6.
- **Fix:** every database URL now uses `127.0.0.1`, and this is documented in `docker-compose.yml` and `.env.example`.
- **After the fix:** the race behaves as designed and 169/169 tests pass. No application code was changed.

---

## 4. Phase 4: Verification

### 4.1 Database names, roles and connection isolation (secrets redacted)

| Env var | Redacted URL | Database | Cluster system id | Environment |
|---|---|---|---|---|
| `DATABASE_URL` | `postgresql://app_user:***@127.0.0.1:5437/hospitality_core_dev` | `hospitality_core_dev` | 7695948394521186341 | development |
| `DIRECT_DATABASE_URL` | `postgresql://hc_migrator:***@127.0.0.1:5437/hospitality_core_dev` | same database (verified) | 7695948394521186341 | development |
| `SHADOW_DATABASE_URL` | `postgresql://hc_shadow:***@127.0.0.1:5438/hospitality_core_shadow` | `hospitality_core_shadow` | 7695948394508726311 | disposable-shadow |
| `TEST_DIRECT_DATABASE_URL` | `postgresql://hc_test_migrator:***@127.0.0.1:5439/hospitality_core_test` | `hospitality_core_test` | 7695948394502320168 | disposable-test |
| `TEST_DATABASE_URL` | `postgresql://app_user:***@127.0.0.1:5439/hospitality_core_test` | same database (verified) | 7695948394502320168 | disposable-test |
| *(incident, not configured)* | `postgresql://postgres:***@localhost:5435/hospitality_core` | `hospitality_core` | — | **unclassified, so always refused** |

- `npm run db:identify` reports dev, shadow and test as **three independent clusters**, and each app URL as the **same database** as its migrator URL.
- All new ports are bound to 127.0.0.1 only.
- The superuser passwords for each cluster are separate and are used only by `docker exec` inside the containers.
- Before any change, `.env` was backed up to `web/backend/.env.backup-pre-db-recovery-2026-10-13`, which is gitignored.

### 4.2 Migration count and status

| Database | Committed (git HEAD) | Applied | Pending | Applied but not committed | Milestone A applied |
|---|---|---|---|---|---|
| `hospitality_core_dev` | 117 | **117** | 0 | 0 | **no** (`import_jobs.includedWorkbookTypes` absent) |
| `hospitality_core_test` | 117 | **117** | 0 | 0 | **no** |

Prisma reports: `117 migrations found in prisma/migrations — Database schema is up to date!`. The working tree contains 1 uncommitted migration, which the wrapper reports and never applies automatically: `20261011120000_import_milestone_a_job_sections`.

### 4.3 RLS and application-role verification (dev)

**Roles:**
- `app_user`: super=false, bypassrls=false, createdb=false, createrole=false.
- `hc_migrator`: super=false, bypassrls=true, createdb=false, createrole=false.

**Ownership and access:**
- The database is owned by `postgres` (ACL: `hc_migrator=Tc`, `app_user=Tc`).
- Schema `public` is owned by `pg_database_owner`, which resolves to `postgres`. Its ACL is `hc_migrator=UC`, `app_user=U`.
- **`app_user` has USAGE on `public`**, which is the privilege lost in the incident, and no CREATE.
- 149 tables, all owned by `hc_migrator`. `app_user` has full SELECT/INSERT/UPDATE/DELETE on all 148 app tables and TRUNCATE on none.
- After every deploy and reset, the wrapper revokes `app_user`'s access to `_prisma_migrations` (the app never reads it). It's currently select=false, delete=false.
- There are no sequences.
- `app_user` can read the identity marker but can't update it.
- Event trigger `hc_guard_destructive_drops` is enabled on `sql_drop`.

**RLS coverage:**
- Enabled on 142 of 149 tables, forced on 142, with 142 policies.
- 144 tables have a `tenantId` column. Two of those have no RLS, both deliberate in the committed migrations:
  - `users`: documented as intentional.
  - `event_log`: the migration says "Deliberately NOT row-level-secured" because the outbox dispatcher reads across tenants.
- The incident DB has the identical 142/142 pattern (checked read-only), so this matches what the committed migrations produce.

**Functional isolation test**, run as `app_user` inside one transaction that was rolled back, leaving 0 rows:

| # | Check | Result |
|---|---|---|
| 1 | Rows visible with no tenant context | 0 |
| 2 | Rows visible in tenant A's context | only A's row |
| 3 | Tenant A reading B's row by id | 0 |
| 4 | Tenant A updating B's row | 0 rows affected |
| 5 | Tenant A deleting B's row | 0 rows affected |
| 6 | Tenant A inserting a row for tenant B | rejected: "new row violates row-level security policy" |
| 7 | Tenant A moving its own row to tenant B | rejected (same error) |
| 8 | B's row after the attempts | unchanged |
| 9 | TRUNCATE | "permission denied" |
| 10 | `SET row_security=off` | rejected: "query would be affected by row-level security policy" |

The real-database security suites gave **169/169 passed** on the isolated test DB.

### 4.4 Backup creation and restore test (real dev DB)

- **Snapshot** `.db-snapshots/hospitality_core_dev/2026-10-13T02-06-28-187Z_keep-baseline-117-committed.dump`
  - 676,329 bytes, made with pg_dump 16.14
  - sha256 `17c9377ff6c2573b4c31e6a13f97c2745c368ce9313d32f22985f56d9cb61f41`
  - retained permanently by its `keep-` label
- **Restore verification** into scratch DB `hc_restore_check_1791857212915` on the **test** cluster:
  - checksum OK
  - 149/149 tables
  - 121/121 rows, with 0 per-table mismatches
  - 117 migration names and checksums identical
  - RLS identical: 142 enabled, 142 forced, 142 policies
  - scratch DB dropped afterwards (0 left behind)
  - **ok: true**
- **Other snapshots:** two `pre-deploy` snapshots, taken automatically by the wrapper. One is from before the first deploy (an empty database). The second was taken before a later run in which the wrapper misread the applied migrations, a fail-open bug that has since been fixed so the wrapper now aborts instead.
- **Prune plan:** keep 3, remove 0.

### 4.5 Safety checks against identical and aliased targets

The full results are in §2.4.

**On the real configuration:**
- `db:identify` resolves the 5 URLs to 3 independent clusters.
- Using dev URLs as the vitest test target is refused, with all five violations listed.

**On throwaway stand-ins**, every alias of the dev DB used as a shadow or test target was refused: `localhost`/`127.0.0.1`, upper-case host, `app_user`, superuser, and extra query parameters. A shadow-labelled database on the dev cluster was refused as being on the same cluster.

**With the wrapper bypassed entirely**, the incident command and `prisma migrate reset` were stopped at the data layer by the event trigger. This held for both migrator and superuser connections.

---

## 5. Docker and file inventory

**Created:**
- Volume `hospitality_core_dev_pgdata` (the only new volume).
- Containers `hc-dev-postgres`, `hc-shadow-postgres` and `hc-test-postgres`. Shadow and test use tmpfs, so no volumes.

**Removed** (all created during this task):
- Throwaway containers `hc-selftest-probe`, `hc-selftest-dev`, `hc-selftest-shadow` and `hc-selftest-test`. All were tmpfs-backed, so no volumes.

**No Docker volume was removed.**

**Repo changes (uncommitted):**

| Status | Path | Note |
|---|---|---|
| Modified | `backend/docker-compose.yml` | New three-cluster layout. It no longer references `backend_postgres_data`. |
| Modified | `backend/.env.example` | Placeholders only. |
| Modified | `backend/.gitignore` | Adds `.env.backup-*` and `.db-snapshots/`. |
| Modified | `backend/package.json` | Adds `db:*` scripts. |
| New | `backend/docker/init-hc/001-hc-roles-and-database.sh` | |
| New | `backend/scripts/db-safety/` | `db-safe.ts`, `lib/core.ts`, `db-targets.json`, `selftest.ts`, `vitest-global-setup.ts`, `claude-db-guard-hook.mjs`, `hook-selftest.mjs`, `claude-settings.hook-snippet.json`, `README.md` |
| New | `backend/vitest.config.ts` | |
| New | `HOSPITALITY_CORE_DATABASE_RECOVERY_AND_SAFETY_REPORT.md` | This report. |

**Unchanged:**
- The old `backend/docker/init-db/001-app-role.sql`, which the incident container still mounts.
- All Milestone A files.

**Local only (gitignored):**
- `backend/.env`, edited: database URLs plus 9 new generated passwords.
- `backend/.env.backup-pre-db-recovery-2026-10-13`
- `backend/.db-snapshots/`

---

## 6. Original incident-state database: preserved

Before-and-after fingerprints are **identical**:

- **Container** `razzo-hospitality-core-postgres-1` (id `c4ab0076…`)
  - started 2026-09-27T16:42:34Z, running, 0 restarts
  - never stopped, restarted or modified
  - still on port 5435
- **Volumes**
  - `backend_postgres_data`: created 2026-09-10
  - `razzo-hospitality-core_postgres_data`: created 2026-09-23
  - `incident_recovery_candidate_copy_20261011`: present
- **Container** `incident_recovery_pg_isolated`: still exited, untouched.
- **Read-only fingerprint of `hospitality_core`:** public tables 148, tenants 0, `_prisma_migrations` absent, database size 20,012,055 bytes.

Nothing was written to the incident DB. It was only used for the read-only SELECTs above.

---

## 7. Milestone A source changes: intact

- `sha256sum -c _incident_2026-10-11_milestone_a_preservation\sha256_working_tree_files.txt` gives **15/15 OK**, before and after this work.
- The preservation artifacts verify OK: `tracked_changes_vs_b0e7930.patch` and `untracked_files.tar`.
- The preservation folder is unmodified; its file timestamps are still from 2026-10-11 21:37.
- The Milestone A migration file is present in the working tree and **applied nowhere**: dev and test each show `milestone_a_applied=0`.
- No Milestone A feature work was resumed.

The security test suites were *run* against the test DB. They exercise code in the working tree, including the Milestone A-modified `wp1SessionRevocation.test.ts`, but no source file was edited.

---

## 8. Remaining items and decisions (none block the database environment)

1. **Activating the Claude Code hook needs the user's own approval.** It changes Claude Code configuration, and an agent's instruction doesn't count as approval for that.
   - The hook is built and tested.
   - To activate it, merge `web/backend/scripts/db-safety/claude-settings.hook-snippet.json` into `<EPIC1 root>/.claude/settings.json`.
   - Until then, the data-layer guard, the role and cluster separation, and the wrapper still give protection.
2. **Committing the safety tooling.** This is the user's decision. It should go in a commit separate from Milestone A.
3. **Snapshots are stored locally on C:,** the same disk as Docker. Copy `keep-` snapshots off the machine.
4. **The tmpfs shadow and test clusters lose their data whenever their containers restart.** Run `npm run db:test:prepare` before running tests after a restart. The shadow is reset automatically by `db:migrate:diff`.
5. **Optional clean-up, which needs the user's approval:**
   - container `incident_recovery_pg_isolated`
   - volume `incident_recovery_candidate_copy_20261011`
   - eventually, the incident evidence itself
6. **`progress_razzo.html`** (the project log) hasn't been updated for this work yet.
7. **Applying Milestone A later** should use `npm run db:migrate:diff` for review, then either commit it and run `npm run db:migrate:deploy -- --target dev`, or run the deploy with `--include-uncommitted` explicitly. Either way, a pre-deploy snapshot is taken automatically.

Milestone A has **not** been resumed.

**DATABASE ENVIRONMENT RESTORED — READY FOR MILESTONE A REVIEW**
