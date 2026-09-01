# Deployment and DevOps Documentation

How code moves from a developer's machine to production, honestly
described: what's automated, what's manual, and exactly what commands
run at each stage. Primary sources: [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml),
[`scripts/deploy.sh`](../../scripts/deploy.sh), and
[`docs/Server_Documentation.md`](../Server_Documentation.md) Appendix A
(the verified command reference this document summarizes rather than
re-copies in full).

## 1. Continuous Integration (CI) — real and automated

CI exists and runs automatically. Defined in
`.github/workflows/ci.yml`, workflow name `CI`.

**Triggers:** `push` to `main`, and every `pull_request` (against any
base branch, since no branch filter is set on the `pull_request`
trigger). Note this means CI runs on pushes to `main` specifically, not
on pushes to `epic-1-business-platform` — only PRs opened against any
branch (which would include one opened against
`epic-1-business-platform`) exercise it on that branch's line of work.

Two independent jobs, both required to pass for the workflow to succeed:

### `backend` — Backend typecheck & build

Runs on `ubuntu-latest`, working directory `backend/`:

1. `actions/checkout@v4`
2. `actions/setup-node@v4`, Node **22**, with npm caching keyed to
   `backend/package-lock.json`
3. `npm ci`
4. `npx prisma generate` — **schema-only**, against a placeholder
   `DATABASE_URL: postgresql://ci:ci@localhost:5432/ci`. This does not
   connect to any real database; the placeholder exists purely to
   satisfy Prisma's requirement that `env("DATABASE_URL")` resolve to
   *something* at generate time. CI never touches a real or even a real
   test Postgres instance.
5. `npm run build` — a plain `tsc` compile to `dist/`

### `frontend` — Frontend typecheck & build

Runs on `ubuntu-latest`, working directory `web/`:

1. `actions/checkout@v4`
2. `oven-sh/setup-bun@v2`
3. `bun install --frozen-lockfile`
4. `bunx tsc --noEmit` — typecheck only, no output
5. `bun run build`

**What CI does *not* do:** run any test suite (no `npm test`/`bun test`
step exists in the workflow — this reflects the actual repository
state, not an oversight to paper over), run database migrations,
deploy anything, or produce/publish any build artifact. It is a
typecheck-and-build gate only.

## 2. Continuous Deployment (CD) — does not exist; deployment is manual

**There is no automated CD pipeline.** Deployment today is a manual,
scripted process run by hand, on the server, by a human who has decided
a change is ready:

1. A change is committed and pushed to `epic-1-business-platform` on
   GitHub.
2. Someone logs into the `razzo-stays` container.
3. `scripts/deploy.sh` is run by hand from `/var/www/razzo-hms`.

Nothing in this repository triggers that script automatically on push,
merge, or CI success. CI passing is not wired to deployment in any way
— a green CI run and a live deploy are two fully independent events
today. If automated CD is wanted in the future, that would be new work,
not something partially in place already.

## 3. The deploy sequence

The authoritative, runnable version of the sequence is
[`scripts/deploy.sh`](../../scripts/deploy.sh); the identical sequence
is also documented command-by-command in `Server_Documentation.md`
Appendix A ("Deploying a normal code change"). Rather than re-copy every
line here, this is the shape of what it does, plus what the script's own
comments call out explicitly:

1. Guards that it's being run from `/var/www/razzo-hms` (refuses
   otherwise).
2. `git pull origin epic-1-business-platform`.
3. **Backend**: clears any stale shell environment variables
   (`DATABASE_URL`, `DIRECT_DATABASE_URL`, `PORT` — see §5 below for
   why this matters), `npm install --include=dev`, `npm run build`,
   `pm2 restart razzo-hms-backend`.
4. **Frontend**: clears stale `PORT`, `npm install --include=dev`,
   builds with `NODE_OPTIONS="--max-old-space-size=896"` (the 1GB-server
   memory constraint documented in `INFRASTRUCTURE.md` §2.1),
   `pm2 restart razzo-hms-frontend`.
5. Prints `pm2 status` and reminds the operator to tail both processes'
   logs before trusting the deploy.

**The script's own comments are explicit about one deliberate
exclusion**, quoted directly from `scripts/deploy.sh`:

> This script does NOT run database migrations — those are deliberately
> manual (see the RLS-vs-migration section of the docs). Run
> `npx prisma migrate deploy` yourself, from backend/, only when a
> change actually includes a migration, and read what it's about to do
> first.

This is a safety-motivated design choice, not a gap: migrations get
human review before they run against the real database, every time,
rather than being fired automatically as a side effect of a routine code
deploy. See §4 for the real procedure.

## 4. Migration deployment

This is the most operationally sensitive part of deploying this
project, and it has already caused two real incidents during the
production migration (both documented in full in
`Server_Documentation.md` §5–7). The procedure below is drawn directly
from that record.

### 4.1 The routine command

```bash
cd backend
npx prisma migrate deploy    # applies recorded, unapplied migrations against a real target — no shadow database
```

Run by hand, only when a change actually includes a new migration file,
never as part of the automated (such as it is) deploy script.

### 4.2 Never run these against the real database

```bash
npx prisma migrate reset     # destructive — wipes and rebuilds
npx prisma db push           # blind schema push, out of band with migration history
```

Both are explicitly ruled out by this project's safety rules (also
stated in the repository root `README.md`).

### 4.3 The RLS-per-tenant-row requirement for bulk-insert migrations

**This is the critical, hard-won piece of operational knowledge.** A
migration that bulk-inserts starter rows across *every existing tenant*
at once, using raw SQL, must set the Postgres session variable
`app.current_tenant_id` **per row, immediately before that row's own
insert** — the same thing the application's own `withTenant()` helper
does automatically at runtime (see `PROJECT_DOCUMENTATION.md` §2.1). If
it doesn't, row-level security correctly rejects the insert once real
tenant rows exist to backfill against, because the session performing
the raw bulk insert never established which tenant it's acting on
behalf of.

**Why this is easy to miss:** a naive bulk `INSERT` can appear to work
completely fine against an empty or freshly-created database with zero
existing tenants — RLS has nothing to reject because there's nothing to
backfill. The bug only surfaces once the same migration runs against a
database that actually has tenant rows in it, which is exactly what
happened twice during this project's own production migration (once
against the disposable test database once real organizations existed
in the parallel test deployment, and again — a second, distinct
instance of the same shape of bug — against the real production
database during the actual switchover).

**The correct fix, at the source:** rewrite the bulk insert as a
per-tenant loop that sets the session's tenant context immediately
before each tenant's own row, e.g. (the actual pattern used in this
project's migration `35b6b3a`, described in
`PROJECT_DOCUMENTATION.md` §6):

```sql
DO $$
DECLARE
  t RECORD;
BEGIN
  FOR t IN SELECT id FROM "tenants" LOOP
    PERFORM set_config('app.current_tenant_id', t.id, true);
    -- ... the per-tenant INSERT here ...
  END LOOP;
END $$;
```

### 4.4 The documented `BYPASSRLS`/`NOBYPASSRLS` incident-response pattern

When the *first* occurrence of this bug was fixed properly at the
source (rewritten as the per-tenant loop above), a second, later
instance of the exact same shape of problem was found scattered across
**many further migrations** in the same recorded history, discovered
while replaying the full migration history against the real production
database mid-switchover (which, unlike the disposable test copy, had
real existing organizations in it). With time limited during an active
switchover, the response was a scoped, immediately-reverted privilege
escalation rather than patching every individual file in the moment:

```sql
-- as postgres superuser
ALTER ROLE app_user BYPASSRLS;

-- then, as app_user:
-- npx prisma migrate deploy

-- immediately after, as postgres superuser again:
ALTER ROLE app_user NOBYPASSRLS;
-- verified directly afterward: rolbypassrls = f
```

**Treat this as an exceptional incident-response pattern, not a
routine step.** `app_user` does not carry `BYPASSRLS` under normal
operation; granting it is a deliberate, temporary, and immediately
reverted action, verified afterward by checking `rolbypassrls = f`
directly. See `RUNBOOKS.md` for this turned into a copy-pasteable
runbook.

## 5. The recurring stale-shell-environment-variable class of bug

Worth calling out here because it has caused multiple real deploy-time
failures (documented across several steps of `Server_Documentation.md`
§5): a variable set earlier in an open terminal session (`DATABASE_URL`,
`DIRECT_DATABASE_URL`, `PORT`, `NODE_OPTIONS`) silently overrides
whatever the project's real `.env` file says, because `dotenv` never
overwrites a variable that is already set in the process environment.
Both `scripts/deploy.sh` and the manual sequence in
`Server_Documentation.md` `unset` these variables explicitly before
every install/build step for exactly this reason. See `RUNBOOKS.md` for
the full recovery procedure when this bug is suspected.

## 6. Rollback

**There is no automated or scripted rollback mechanism.** Searching
this repository (`scripts/`, CI config, `package.json` scripts) turns
up no rollback script, no blue/green or canary deployment tooling, and
no documented one-command rollback path. What exists, confirmed
directly from `Server_Documentation.md`:

- The pre-migration code is kept intact at `/var/www/razzo-hms-old` on
  the server — a deliberate fallback, not automatically wired to
  anything. Reverting to it would mean manually stopping the current
  PM2 processes, swapping the `/var/www/razzo-hms` and
  `/var/www/razzo-hms-old` directories (the reverse of the switchover
  documented in `Server_Documentation.md` §7), and restarting PM2 — the
  same shape of operation as the original switchover, done by hand,
  not a tested "rollback button."
- For a routine code change (not a full architecture switchover),
  rolling back means a manual `git checkout` to the prior commit (or
  `git revert` + redeploy) followed by re-running the deploy sequence
  in §3.
- For a bad migration specifically, `npx prisma migrate resolve
  --rolled-back <migration-name>` is the real, documented command for
  reconciling a stray/incomplete migration history entry (used once for
  real, during the migration, to reconcile one known history
  difference — see `Server_Documentation.md` §6, "Reconciled the one
  known history difference"). This reconciles Prisma's own bookkeeping
  of *which migrations have run*; it does not itself undo schema
  changes a migration already applied — undoing an applied schema
  change would require its own hand-written down-migration or a
  restore from backup.

**Do not treat any of the above as a tested, one-command rollback
runbook** — it is the honest shape of what manual recovery would
involve based on what actually exists, not a rehearsed procedure. See
`RUNBOOKS.md` §"Rolling back a bad deploy" for this turned into
step-by-step form, with the same caveat repeated there.

## 7. Environments

As far as this repository shows, **there is no standing staging
environment distinct from production.**

The one parallel deployment that did exist —
`/var/www/razzo-hms-new` with its own database `razzo_hms_new_test` —
was a **temporary, one-off test deployment created specifically for the
`main` → `epic-1-business-platform` architecture migration**, not a
standing staging environment kept around for ongoing use. Confirmed
directly from `Server_Documentation.md`:

- Appendix A's own table marks `/var/www/razzo-hms-new` as "used
  mid-migration (**now retired** — its contents became the live
  `/var/www/razzo-hms`)."
- Section 7 of that document describes the switchover explicitly moving
  the *contents* of `razzo-hms-new` into the live path — the directory
  itself, as a separate thing, stopped existing as a distinct location
  once the switchover completed.
- `razzo_hms_new_test` is described throughout as a "disposable test
  copy" — nothing in the document describes it as intended for ongoing
  use after the migration.

**Practical implication:** as of this document, testing a new change
before it reaches production means either testing locally (`npm run
dev` / `bun run dev`, per the root `README.md`'s local development
section) or, for anything that specifically needs verifying against
production-like conditions (the 1GB memory ceiling, real Nginx/Cloudflare
routing, a real Postgres with RLS active), standing up a new temporary
parallel deployment the same way the migration did — there is no
always-on staging box to deploy to instead. If a standing staging
environment becomes worth having, that is new infrastructure work, not
something partially set up already.
