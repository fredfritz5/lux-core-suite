# Hospitality Core — database safety (scripts/db-safety)

Added 2026-10-13 after the 2026-10-11 incident: an agent ran
`prisma migrate diff ... --shadow-database-url <DIRECT_DATABASE_URL>`. That URL
was the dev database's own superuser connection, so Prisma reset it as if it
were disposable shadow scratch space. Full account:
`../../../HOSPITALITY_CORE_DATABASE_RECOVERY_AND_SAFETY_REPORT.md`.

## Layers (each independent of the others)

| Layer | What it stops | Where |
|---|---|---|
| Separate clusters | Shadow/test credentials can't even log in to the dev cluster | `docker-compose.yml` |
| Role and ownership split | `hc_migrator` is not a superuser and doesn't own the dev database or schema `public`. `app_user` is NOBYPASSRLS. Neither can edit the identity marker | `docker/init-hc/001-hc-roles-and-database.sh` |
| Data-layer reset guard | `sql_drop` event trigger on the dev DB blocks `DROP SCHEMA public`, `DROP TABLE _prisma_migrations`, anything in `hc_safety`, and more than 10 table drops per transaction. Fires for superusers too | same init script |
| Identity-checked wrapper | Every target is identified by cluster system id + database + instance id, never URL text. Unknown, unreachable or ambiguous targets are refused. Migrations come from git HEAD only | `db-safe.ts`, `lib/core.ts`, `db-targets.json` |
| Test isolation | vitest refuses to start unless the test target is the disposable-test DB on its own cluster | `../../vitest.config.ts`, `vitest-global-setup.ts` |
| Claude Code hook | Stops agents from starting known-dangerous command shapes directly | `claude-db-guard-hook.mjs` (activation: `claude-settings.hook-snippet.json`) |
| Snapshots | `pg_dump` before every dev deploy, plus on demand | `npm run db:snapshot` |

## Environment classes (stored in each DB's `hc_safety.database_identity`)

| Class | Database | Cluster / port | Destructive ops | migrate deploy |
|---|---|---|---|---|
| `development` | `hospitality_core_dev` | `hc-dev-postgres` :5437, volume `hospitality_core_dev_pgdata` | **never** | yes (snapshot first) |
| `disposable-shadow` | `hospitality_core_shadow` | `hc-shadow-postgres` :5438, tmpfs | yes | no |
| `disposable-test` | `hospitality_core_test` | `hc-test-postgres` :5439, tmpfs | yes | yes |
| `disposable-restore-check` | `hc_restore_check_<ts>` | scratch DBs on the test cluster | yes | no |
| *(unclassified)* | anything else, including the incident DB `hospitality_core` on :5435 | — | **refused** | **refused** |

Protected names, enforced in code (config can only add to them): `hospitality_core`,
`hospitality_core_dev`, `postgres`, `template0`, `template1`.

## Commands (run from `web/backend`)

```
npm run db:identify                         # classify every target, show URL aliasing
npm run db:migrate:status -- --target dev   # committed vs applied vs uncommitted
npm run db:migrate:deploy -- --target dev   # COMMITTED migrations only; snapshots first
npm run db:migrate:deploy -- --target dev --include-uncommitted   # explicit opt-in (e.g. after Milestone A review)
npm run db:migrate:diff                     # working tree diff via the verified shadow DB
npm run db:migrate:diff -- --committed      # git HEAD only
npm run db:reset:disposable -- --target shadow|test
npm run db:test:prepare                     # reset + migrate the test DB (needed after the tmpfs test cluster restarts)
npm run db:snapshot -- --label <label>      # pg_dump of dev
npm run db:snapshot:list
npm run db:snapshot:prune [-- --apply]
npm run db:restore:verify [-- --snapshot <path>] [--keep]
npm run db:safety:selftest                  # full self-test on throwaway clusters
npm run db:hook:selftest
```

Never run `prisma migrate reset|dev|deploy|resolve`, `prisma db push|execute`, or
anything with `--shadow-database-url` directly.

## Snapshot retention policy

Snapshots live in `web/backend/.db-snapshots/<database>/` (gitignored). Each one
is a `.dump` file (pg_dump custom format, schema `hc_safety` excluded) plus a
`.json` file recording its sha256, migration list with checksums, row counts
per table and RLS counts.

A snapshot is **kept** if **any** of these rules keeps it:

1. its label starts with `keep-` (for example `keep-baseline-117-committed`), which keeps it forever;
2. it's less than **14 days** old;
3. it's among the **10 newest** for its database.

Everything else is listed by `npm run db:snapshot:prune` (a dry run) and only
deleted with `--apply`. Prune only ever deletes files inside `.db-snapshots/`.

Snapshots sit on the same disk as Docker (C:). Copy any `keep-` snapshot you
care about off the machine.

## Restore-verification procedure

`npm run db:restore:verify` runs these steps:

1. It verifies the test cluster is `disposable-test`, on a different cluster
   from dev, and that container `hc-test-postgres` is the very server the URL
   reaches.
2. It verifies the snapshot's sha256 against its metadata.
3. It creates a scratch database `hc_restore_check_<ts>` on the **test**
   cluster and marks it `disposable-restore-check`.
4. It runs `pg_restore --no-owner --no-privileges --exit-on-error`, filtering
   out the dev-only event trigger.
5. It compares the restore with the snapshot metadata: table count, the row
   count of every table, the migration names and checksums, and the RLS
   enabled/forced/policy counts.
6. It drops the scratch database (unless `--keep` is passed). It exits non-zero
   on any mismatch.

Run it after any snapshot you might need to rely on, and at least weekly.

## Real recovery of the dev database (needs explicit human approval)

The wrapper deliberately has no "restore into dev" command. The steps are:

1. `npm run db:restore:verify -- --snapshot <file>`. This must report `ok: true`.
2. Create a **new** dev cluster with a new volume name, for example by editing
   `docker-compose.yml`. Never restore over the existing volume.
3. Restore into it as the superuser, with the same TOC filter, and as
   `--role hc_migrator` so that the migrator owns the restored tables.
4. Run `npm run db:identify` and `npm run db:migrate:status -- --target dev`, then
   rerun the RLS check from the report.
