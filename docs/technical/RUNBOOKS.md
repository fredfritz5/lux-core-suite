# Operations Runbooks

Step-by-step, copy-pasteable procedures for concrete operational
scenarios on the `razzo-stays` production container. Each is based on a
real incident or a real, already-documented procedure in
[`docs/Server_Documentation.md`](../Server_Documentation.md), or is an
obvious operational task implied by the infrastructure described in
[`INFRASTRUCTURE.md`](INFRASTRUCTURE.md) and
[`DEPLOYMENT.md`](DEPLOYMENT.md). Business/owner-level tasks (managing
bookings, staff, branches, Business Units) belong in
[`docs/USER_GUIDE.md`](../USER_GUIDE.md), not here — this document is
server/technical administration only.

Where a step was not literally run and verified during this project's
documented history, that is stated plainly in the runbook itself — do
not treat those steps as pre-tested.

---

## Runbook: Restarting a stuck PM2 process

**When to use this:** a specific feature area is failing (e.g. API
requests hanging or erroring) but you haven't yet confirmed which
process is actually at fault, or you already know one PM2 process
(`razzo-hms-backend` or `razzo-hms-frontend`) is unhealthy and needs a
clean restart.

**Steps:**
1. SSH into the `razzo-stays` container.
2. Check current status: `pm2 status`. Look at the `status` column
   (`online` vs. `errored`/`stopped`) and the restart count for each
   process.
3. Look at recent logs before restarting blind, so you don't lose the
   evidence of what went wrong:
   `pm2 logs razzo-hms-backend --lines 30 --nostream` (or
   `razzo-hms-frontend`).
4. Restart the specific process:
   `pm2 restart razzo-hms-backend` (or `razzo-hms-frontend`).
5. Re-check status: `pm2 status`.

**Verify success:** the process shows `status: online`, and
`pm2 logs <process> --lines 30 --nostream` shows a clean startup (for
the backend: a successful database/Redis connection message; for the
frontend: the server listening message) with no repeated crash/restart
loop in the restart count.

**If it doesn't work:** if the process immediately crashes again
(restart count climbing rapidly), the problem is not "stuck," it's a
real startup failure — go to **Diagnosing "the site is down"** below,
and check for the stale-environment-variable class of bug (its own
runbook below) and for a missing/misconfigured `.env` value before
restarting again blindly.

---

## Runbook: Diagnosing "the site is down"

**When to use this:** a guest, staff member, or owner reports the site
or API is unreachable or erroring, and you don't yet know which layer
is at fault. This sequence matches the order actually used during real
incidents on this project — outermost user-facing symptom inward, but
checking the supervised application processes first since that's the
most common and fastest thing to confirm or rule out.

**Steps:**
1. **Check PM2 status first.**
   ```bash
   pm2 status
   ```
   Confirm both `razzo-hms-backend` and `razzo-hms-frontend` show
   `online`. If either is `errored`/`stopped`, that's very likely your
   root cause — go to **Restarting a stuck PM2 process** above.
2. **Check logs** for both processes, even if `pm2 status` looked fine
   (a process can be "online" but still erroring on every request):
   ```bash
   pm2 logs razzo-hms-backend --lines 30 --nostream
   pm2 logs razzo-hms-frontend --lines 30 --nostream
   ```
   Look for connection errors (database, Redis), unhandled exceptions,
   or repeated crash-restart cycles.
3. **Check Nginx** if PM2 processes look healthy but the site is still
   unreachable from outside:
   ```bash
   sudo nginx -t                 # config syntax check
   sudo systemctl status nginx   # is it running at all
   ```
   Confirm the routing rules documented in `INFRASTRUCTURE.md` §2.3
   still match `/etc/nginx/sites-enabled/`.
4. **Check the Cloudflare Tunnel** if Nginx and both PM2 processes look
   healthy but the site is still unreachable from the public internet
   (this points at the outermost layer, per `INFRASTRUCTURE.md` §2.4):
   ```bash
   sudo systemctl status cloudflared
   sudo journalctl -u cloudflared -n 50 --no-pager
   ```
   Confirm the service is active and not looping on reconnect errors.
   Remember: the domain-to-port mapping itself lives on Cloudflare's own
   dashboard, not on this server — if the tunnel process is healthy but
   routing still seems wrong, that configuration can only be inspected
   or changed there, not on the container.
5. If all four layers above look healthy individually, test end to end
   directly from the container itself (bypassing Cloudflare) to isolate
   whether the problem is actually inside the container or is a
   Cloudflare-side issue:
   ```bash
   curl -i http://localhost:3000/          # frontend, direct
   curl -i http://localhost:4001/health     # backend, direct (confirm actual health route name in code first)
   ```

**Verify success:** `stay.razzorisiti.com` and `api.razzorisiti.com`
both load correctly in a real browser/`curl` from outside the
container, and `pm2 status` shows both processes `online` with a
stable (non-climbing) restart count.

**If it doesn't work:** if every layer above checks out individually
but the site is still down, escalate to checking PostgreSQL and Redis
directly (`INFRASTRUCTURE.md` §4.3–4.4 — neither has a documented
automated recovery, so a hung database or cache is a real, undocumented
class of failure that would require manual investigation of the
database/Redis service itself, e.g. `sudo systemctl status
postgresql`, `redis-cli ping`).

---

## Runbook: Safely running a new Prisma migration in production (RLS-aware)

**When to use this:** a code change you're deploying includes a new
Prisma migration file, and it needs to be applied to the real
production database.

**Steps:**
1. **Read the migration file first**, in full, before running anything.
   Specifically check: does it bulk-insert or bulk-update rows across
   *existing* tenants using raw SQL? If so, confirm it sets
   `app.current_tenant_id` per row before that row's own write (see
   `DEPLOYMENT.md` §4.3 for the exact pattern and why this matters — a
   naive bulk write can look fine on an empty database and only fail
   once real tenant rows exist).
2. Take a fresh backup first (see **Restoring from a backup** below for
   the exact command) — cheap insurance before any structural change.
3. Clear stale shell environment variables before running anything
   (see **Recovering from stale shell environment variables** below) —
   this has caused real failures in this exact step before.
4. Run the migration:
   ```bash
   cd backend
   npx prisma migrate deploy
   ```
5. **If the migration fails with a row-level-security violation** on a
   bulk write across existing tenants (the specific, documented failure
   mode — see `DEPLOYMENT.md` §4.3–4.4), and there is no time to
   rewrite the migration as a per-tenant loop in the moment, use the
   scoped, immediately-reverted privilege escalation:
   ```sql
   -- as postgres superuser
   ALTER ROLE app_user BYPASSRLS;
   ```
   ```bash
   # then, as app_user:
   npx prisma migrate deploy
   ```
   ```sql
   -- immediately after, as postgres superuser again:
   ALTER ROLE app_user NOBYPASSRLS;
   ```
6. **Never** run `prisma migrate reset` or a blind `prisma db push`
   against production — both are explicitly ruled out by this project's
   safety rules.

**Verify success:** `npx prisma migrate deploy` reports all migrations
applied with no errors. If you used the `BYPASSRLS` escalation, verify
the privilege was actually revoked:
```sql
SELECT rolbypassrls FROM pg_roles WHERE rolname = 'app_user';
-- must return false (f)
```
Then spot-check the affected tables directly (e.g. confirm a starter
row now exists for every real tenant, not just some) before considering
the migration done.

**If it doesn't work:** if the migration is only partially applied or
left the migration history in an inconsistent state, use
`npx prisma migrate resolve --rolled-back <migration-name>` to
reconcile Prisma's own bookkeeping of which migrations have run (this
does not undo schema changes already applied — see `DEPLOYMENT.md` §6
on rollback limitations). If you're unsure whether a partially-applied
migration left the schema in a bad state, restore from the backup taken
in step 2 rather than guessing.

---

## Runbook: Recovering from stale shell environment variables

**When to use this:** an install, build, or migration command is
behaving as if it's reading the wrong database, wrong port, or wrong
memory limit — even though the project's `.env` file looks correct.
This exact class of bug has caused multiple real failures during this
project's migration (a password built from two mixed-together config
values, a port collision, a database pointed at the wrong target) — see
`Server_Documentation.md` Appendix A, "The recurring gotcha: stale shell
environment variables."

**Root cause:** `dotenv` never overwrites a variable that's already set
in the process's shell environment. If `DATABASE_URL`, `PORT`,
`NODE_OPTIONS`, or similar were exported earlier in the same open
terminal session (even in an unrelated command), they silently win over
whatever `.env` actually says, with no error or warning.

**Steps:**
1. Explicitly unset the suspect variables:
   ```bash
   unset DATABASE_URL DIRECT_DATABASE_URL PORT NODE_OPTIONS
   ```
2. Re-read the real values straight from `.env`, using an anchored,
   single-match `grep` (this detail matters — see the warning below):
   ```bash
   export DATABASE_URL=$(grep -m1 '^DATABASE_URL=' .env | cut -d '=' -f2-)
   export DIRECT_DATABASE_URL=$(grep -m1 '^DIRECT_DATABASE_URL=' .env | cut -d '=' -f2-)
   export PORT=$(grep -m1 '^PORT=' .env | cut -d '=' -f2-)
   ```
3. **Warning, from a real incident:** an earlier, looser `grep` pattern
   without the `-m1` flag and the anchoring `^` matched both
   `DATABASE_URL=` and `DIRECT_DATABASE_URL=` in the same pass and
   mashed the two together into one invalid, newline-joined value. Use
   the exact pattern above, not a shortened version.
4. Re-run whatever command was failing.

**Verify success:** print the variable back out
(`echo "$DATABASE_URL"`) and confirm it matches exactly one line from
`.env`, not a concatenation of two, before proceeding with anything
sensitive (a migration, a production build).

**If it doesn't work:** if the value is still wrong after this, check
whether it's being set somewhere more persistent than the current shell
session (a `.bashrc`/`.profile` export, a systemd unit's own
`Environment=` line for the PM2-managed process) rather than assuming
it's a one-off terminal leftover.

---

## Runbook: Restoring from a backup (`pg_restore`)

**When to use this:** production data needs to be restored from a
`pg_dump` backup file — e.g. after a bad migration, accidental data
loss, or as part of disaster recovery.

> **Verification note:** the backup command below (`pg_dump`) was
> actually run and confirmed working in production (see
> `Server_Documentation.md` §3, Step 1 — five attempts, the fifth
> succeeded, producing a verified 350-object dump file). The **restore**
> command (`pg_restore`) below is its standard, documented counterpart
> for a custom-format (`-F c`) dump — it has **not** been run against
> this production database during any session recorded in this
> project's documentation. Treat it as the correct, expected command
> for this dump format, not as something already proven in this
> project's own production environment. Spot-check it against a
> disposable test database before relying on it during a real incident,
> the same way the migration's own test deployment
> (`razzo_hms_new_test`) was used to rehearse risky steps before running
> them for real.

**Steps:**
1. Identify the backup file to restore, e.g.:
   ```
   /home/razzo/backups/hospitality_core_20260831_115545.dump
   ```
2. **Stop the backend process first** so nothing is writing to the
   database mid-restore:
   ```bash
   pm2 stop razzo-hms-backend
   ```
3. Restore into the target database using the Postgres superuser (the
   same reasoning as the backup command itself — RLS blocks a
   non-superuser role from a full cross-tenant operation):
   ```bash
   sudo -u postgres pg_restore -d hospitality_core --clean --if-exists -F c /home/razzo/backups/hospitality_core_20260831_115545.dump
   ```
   - `-d hospitality_core` — target database (use a disposable test
     database name here instead when rehearsing this procedure).
   - `--clean --if-exists` — drops existing objects before recreating
     them, so the restore doesn't collide with what's already there;
     omit `--clean` if restoring into a genuinely empty database.
   - `-F c` — matches the custom format the backup was taken in.
4. Restart the backend:
   ```bash
   pm2 restart razzo-hms-backend
   ```

**Verify success:** connect with `psql` and spot-check row counts on a
few known tables against what the backup was expected to contain; check
`pm2 logs razzo-hms-backend --lines 30 --nostream` for a clean startup
and successful database connection.

**If it doesn't work:** if `pg_restore` reports permission errors,
confirm it's being run as the `postgres` superuser, not `app_user` (the
same RLS-driven distinction that made the original backup command need
the superuser). If the restore partially completes and leaves the
database in an inconsistent state, do not attempt to "fix it forward" —
restore again from a known-good backup into a fresh/emptied database.

---

## Runbook: Rolling back a bad deploy

**When to use this:** a deploy just went out and is causing real
problems, and the fastest safe path is reverting rather than
forward-fixing.

> There is no automated or scripted rollback mechanism in this project
> (see `DEPLOYMENT.md` §6). The steps below are the honest manual shape
> of what reverting would involve, not a rehearsed, pre-tested runbook.

**Steps:**
1. Confirm via **Diagnosing "the site is down"** (or direct log
   inspection) that the problem is actually caused by the just-deployed
   change, not an unrelated infrastructure issue.
2. If the deploy included a migration, decide whether the schema change
   itself needs undoing, or just the application code. **Undoing an
   already-applied migration has no automated path** — see
   `DEPLOYMENT.md` §6. If in doubt, restore from the pre-deploy backup
   (you should have taken one before deploying anything that included a
   migration — see the migration runbook above) rather than attempting
   to hand-write a down-migration under pressure.
3. Revert the application code:
   ```bash
   cd /var/www/razzo-hms
   git log --oneline -5        # identify the last known-good commit
   git checkout <last-known-good-commit>   # or: git revert <bad-commit>
   ```
4. Rebuild and restart, same sequence as a normal deploy
   (`scripts/deploy.sh`, or the manual steps in `DEPLOYMENT.md` §3):
   ```bash
   cd backend && unset DATABASE_URL DIRECT_DATABASE_URL PORT && npm install --include=dev && npm run build && pm2 restart razzo-hms-backend
   cd ../web && unset PORT && npm install --include=dev && NODE_OPTIONS="--max-old-space-size=896" npx vite build && pm2 restart razzo-hms-frontend
   ```
5. If a migration's schema change genuinely needs undoing and no clean
   down-migration exists, restoring the pre-deploy backup (see
   **Restoring from a backup** above) is the realistic path — treat
   that as a heavier, more disruptive action than a plain code revert,
   and confirm with whoever owns the decision before doing it.

**Verify success:** `pm2 status` shows both processes healthy, logs
show clean startup, and the specific problem the rollback was meant to
fix is confirmed gone by direct testing (not just "the process didn't
crash").

**If it doesn't work:** if reverting the code doesn't resolve the
issue, the root cause may not have been the deploy at all — return to
**Diagnosing "the site is down"** and check infrastructure-level causes
(Postgres, Redis, Nginx, the tunnel) before continuing to churn on code
changes.

---

## System Administration

Server/technical-level administration tasks, distinct from the
business-level Owner/GM tasks already covered in
[`docs/USER_GUIDE.md`](../USER_GUIDE.md) (staff accounts, branches,
Business Units, permissions inside the application itself — see that
document, not duplicated here).

### Granting or revoking server SSH access

No SSH key management tooling or documented user-provisioning process
exists in this repository — this is standard Linux/Proxmox-LXC user and
`authorized_keys` administration, outside anything this codebase
automates. At minimum:
- Granting: add the person's public key to
  `~/.ssh/authorized_keys` for the relevant user on the container (or
  create a new Linux user for them, per your own least-privilege
  policy — this project does not document a specific policy for
  who gets their own account vs. shares one).
- Revoking: remove their key from `authorized_keys` (or disable/delete
  their Linux user), and rotate any credentials they had independent
  access to (database password, `.env` secrets) if their departure is
  not fully trusted.

### Checking disk space

Relevant given the ~20GB constraint noted in `INFRASTRUCTURE.md` §2.1:
```bash
df -h /
du -sh /var/www/razzo-hms /var/www/razzo-hms-old /home/razzo/backups
```
Watch particularly `/home/razzo/backups` (dump files accumulate over
time and are not documented as being pruned automatically) and
`node_modules` under both `/var/www/razzo-hms/{backend,web}`.

### Rotating log files

No log-rotation configuration for PM2 or Nginx logs was found documented
in this repository. PM2's own log files (default location
`~/.pm2/logs/`) and Nginx's (`/var/log/nginx/`) will grow unbounded
without one. If not already handled by the OS's standard `logrotate`
(check `/etc/logrotate.d/` for an `nginx` entry, which is common on a
default Ubuntu/Debian install), a PM2-specific rotation can be added
with the `pm2-logrotate` module:
```bash
pm2 install pm2-logrotate
```
This was not verified as already installed on `razzo-stays` — check
before assuming it's active.

### Checking for pending OS updates on the container

Standard Debian/Ubuntu LXC administration, not specific to this
project:
```bash
sudo apt update
apt list --upgradable
```
Given the ~1GB RAM / ~20GB disk constraint (`INFRASTRUCTURE.md` §2.1),
be deliberate about running `apt upgrade` — confirm free disk space
first (`df -h /`) and prefer doing this during a planned maintenance
window rather than reactively, since a kernel or major package update
may require a container restart.
