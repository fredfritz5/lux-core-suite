# Backup, Disaster Recovery, and Business Continuity

Sources for Part A: `docs/Server_Documentation.md` (the primary,
authoritative record of every backup actually taken, and the exact
commands used) and a direct search of this repository for cron/scheduler
configuration. Part B is explicitly a gap-and-template document, not
invented policy — see the Critical Rule this document was written under,
repeated at the top of every section where it applies.

---

## Part A — What's real today

### A.1 Backups that have actually been taken

Two dated, confirmed backup events exist on record, both from
`docs/Server_Documentation.md`:

| When | Purpose | File |
|---|---|---|
| 2026-08-31, 11:55 UTC | Pre-migration backup — "before touching anything else, there needs to be a safety net" | `/home/razzo/backups/hospitality_core_20260831_115545.dump` |
| Immediately before the switchover (§7, "A fresh backup, right before anything changed") | Pre-switchover backup, taken on top of the pre-migration one | A second `.dump` file in the same directory, following the same naming pattern (exact timestamp not restated in the source document beyond "taken immediately before the switchover began") |

Both were confirmed to succeed — the first was verified directly to
contain 350 stored pieces (tables, data, and related structures) as a
full, restorable snapshot of the production database as it stood at
that moment.

**The actual command** (from `Server_Documentation.md` Appendix A):

```bash
sudo -u postgres pg_dump -d hospitality_core -F c > ~/backups/hospitality_core_$(date +%Y%m%d_%H%M%S).dump
```

This specific form exists because ordinary application-login backups
failed: row-level security blocks even a full read across every tenant
at once for a non-superuser role (`app_user`), so the command uses the
Postgres superuser (via `sudo`) to read the data, but writes the file
with plain shell redirection (`>`) rather than `pg_dump`'s own `-f`
flag — this way the file lands under the calling Linux user's own
permissions rather than under `postgres`'s.

### A.2 Where backups are stored — a real, meaningful gap

Every backup file on record lives at `/home/razzo/backups/` — **on the
same server** that runs the production application and database. This
is stated plainly, not softened: **backups are not currently stored
off-server or off-site.** If this container (`razzo-stays`) were lost —
disk failure, accidental deletion, the host node itself failing — the
backup files documented here would be lost along with the live
database they were meant to protect against exactly that kind of event.
This is a real, current gap, not a theoretical one; see B.3 for what an
off-site strategy would need to look like.

### A.3 Automated vs. manual

**Backups today are manual, ad-hoc events tied to specific migration
work — not a running automated schedule.** A direct search of this
repository (backend source, deployment scripts, and both documentation
files) found no cron entry, no `node-cron` or equivalent scheduling
library invocation for backups, and no systemd timer referencing
`pg_dump` or a backup script. Every backup described in
`Server_Documentation.md` was triggered manually, at a specific moment
justified by a specific upcoming risky operation (the pre-migration
backup, the pre-switchover backup) — there is no evidence of, for
example, a nightly backup job running on any regular cadence. This
should be read as an honest gap: if no risky operation happens for an
extended period, no new backup gets taken in that period either, under
the process as currently documented.

### A.4 The fallback code copy — application code only, not the database

`/var/www/razzo-hms-old` holds the complete, untouched pre-migration
application code, moved there intact (not deleted) during the
switchover's folder swap (`sudo mv /var/www/razzo-hms
/var/www/razzo-hms-old`). Per `Server_Documentation.md` §7 and §8, this
is being kept deliberately as a real, current rollback option for the
**application code specifically** — removing it is an explicit, later,
owner-approved step, not something scheduled or automatic. This is not
a database backup and should not be treated as one: it protects against
"the new application code has a problem," not against "the database
was lost or corrupted." The two `pg_dump` files described in A.1 are
the only database-level recovery points on record.

---

## Part B — Disaster Recovery / Business Continuity planning

> **Status: NOT YET IN PLACE.** No formal, tested Disaster Recovery
> plan and no formal Business Continuity plan exist anywhere in this
> repository today. There is no defined Recovery Time Objective (RTO),
> no defined Recovery Point Objective (RPO), no documented failover
> procedure, no off-site backup (A.2), and no restore drill on record —
> the two backups in A.1 have never been restored anywhere as a test,
> as far as this repository's documentation shows. Everything below
> this line is an honest gap-and-template document: real technical
> content where the technical content is standard and well-understood
> (a `pg_restore` command, being the direct counterpart of the
> documented `pg_dump` command), and explicit `[TO BE DEFINED BY THE
> BUSINESS]` placeholders everywhere the answer is a business decision
> this document cannot make on its own.

### B.1 Recovery targets

| Target | Value |
|---|---|
| Recovery Time Objective (RTO) — how long the business can tolerate the system being down | `[TO BE DEFINED BY THE BUSINESS]` |
| Recovery Point Objective (RPO) — how much data loss (measured in time since the last good backup) is acceptable | `[TO BE DEFINED BY THE BUSINESS]` |

No number is guessed here in either row. Given that backups today are
manual and ad-hoc (A.3) rather than scheduled, the current *de facto*
RPO is "however long it has been since the last manually-triggered
backup" — which, worth stating plainly, could be a large, undefined
span of time under the process as it exists today. Defining a real RPO
target is also implicitly a decision to start taking backups on a
regular schedule, since an RPO target has no meaning without one.

### B.2 Restore procedure

The restore counterpart to the documented `pg_dump -F c` backup command
is `pg_restore`, since the backup was taken in PostgreSQL's custom
(`-F c`) format specifically because that format is restorable (unlike
plain SQL text dumps, it supports selective restore and parallel
jobs). This command is standard, well-documented PostgreSQL tooling —
not a Razzo-specific invention — and is provided here as real technical
content:

```bash
# Restore into a fresh, empty database (recommended over restoring
# directly on top of a live database):
sudo -u postgres createdb hospitality_core_restored
sudo -u postgres pg_restore -d hospitality_core_restored \
  /home/razzo/backups/hospitality_core_<timestamp>.dump

# Once verified, promote it (application-level cutover — update
# DATABASE_URL / DIRECT_DATABASE_URL to point at the restored database,
# or rename databases at the Postgres level, following the same care
# taken during the folder-swap switchover in Server_Documentation.md §7).
```

**This exact command has not been run against this project's real
backup file in this session, or, as far as this repository's
documentation shows, at any point in this project's history.** It is
provided as the standard, well-known technical counterpart to the
`pg_dump` command already in use — not as a tested, verified procedure.
Before this restore procedure is relied upon in a real emergency, it
should be **run once, deliberately, against a disposable test database**
(the same pattern already used during the EPIC 1 migration itself —
`razzo_hms_new_test` was exactly this kind of disposable target) to
confirm it actually produces a working, queryable database from a real
backup file. That drill has not happened yet.

A restore also needs to account for the row-level-security detail
already documented in `docs/Server_Documentation.md`: `pg_restore` run
as the Postgres superuser bypasses RLS the same way `pg_dump` did, so
the restored data should be reachable in full — but any *post-restore*
step that runs as `app_user` (the application's own connection role)
will be subject to RLS exactly as it always is, meaning
`app.current_tenant_id` must be set correctly for any such step to see
tenant data, the same requirement already documented for the
migration-replay process.

### B.3 Off-site backup strategy

`[TO BE DEFINED]` as a specific choice — described here only in
generic terms, since no evidence exists in this repository that a
specific off-site vendor or service has been chosen:

A real off-site strategy needs, at minimum, a way to copy each backup
file out of `/home/razzo/backups/` to a location that is not the
`razzo-stays` container and not the same physical/virtual host it runs
on — for example (named as categories of option, not as a
recommendation of one specific paid vendor this document has no
evidence the business has selected): syncing backup files to an
object-storage bucket on a schedule, pushing them to a separate backup
server or account the business controls, or using a managed
Postgres-backup service if the database is ever moved to managed
hosting. Whichever option is chosen, it should run on the same
automated schedule the business defines when it closes the gap in A.3
(there is no value in an off-site copy of a backup that itself is only
ever created manually and irregularly).

### B.4 Failover procedure

`[TO BE DEFINED]`. No documented failover procedure exists in this
repository — there is currently a single production container
(`razzo-stays`) running both the database and both PM2-managed
application processes; if that container becomes unreachable, there is
no documented secondary environment, standby database, or
traffic-redirection procedure to fail over to. Defining this is a real
architectural and cost decision for the business (a warm standby, a
documented cold-start-from-backup procedure with an agreed RTO, or an
explicit acceptance that recovery means restoring from the off-server
backup described in B.3 onto new infrastructure) — none of these is
assumed or recommended here as already decided.

### B.5 Communication plan for an outage

`[TO BE DEFINED]`. A template structure for what this should eventually
contain:

| Question | Answer |
|---|---|
| Who is notified when an outage is detected? | `[TO BE DEFINED]` |
| Who decides whether an outage is severe enough to invoke this plan? | `[TO BE DEFINED]` |
| How are guests/staff currently using the system notified of an outage or expected downtime? | `[TO BE DEFINED]` |
| Who is authorized to communicate externally (to guests, to partners) about an incident? | `[TO BE DEFINED]` |
| Where is the outage tracked/logged once resolved, and who writes the post-incident summary? | `[TO BE DEFINED]` |

No names, phone numbers, or email addresses are filled in above. None
exist in this repository for this purpose, and inventing any would
misrepresent this document as describing a real, staffed process that
does not yet exist.
