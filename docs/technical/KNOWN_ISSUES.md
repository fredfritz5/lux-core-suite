# Troubleshooting and Known Issues Register

Two parts: historical incidents already resolved (kept so the same root
cause is recognized faster if it recurs), and currently known gaps or
open issues. Primary sources:
[`docs/Server_Documentation.md`](../Server_Documentation.md) (all
historical incidents) and
[`docs/PROJECT_DOCUMENTATION.md`](../PROJECT_DOCUMENTATION.md) §7 (the
known-gaps list, cross-referenced not duplicated here), plus a direct
`TODO`/`FIXME` search of the codebase for this document.

## Part 1: Historical incidents (resolved)

| # | Symptom | Root cause | Fix | Where documented |
|---|---|---|---|---|
| 1 | First database backup attempt failed with no file produced | Wrong password used — the database's own login password was tried, not a server login password | Used the correct credential type on a later attempt (see #2–4 for the full sequence to the eventual fix) | `Server_Documentation.md` §3, Step 1 |
| 2 | Second backup attempt failed with an invalid password error | A command meant to read one setting from a config file used a loose `grep` pattern that matched two similarly-named settings at once and mashed them together into one invalid, newline-joined value | Anchored, single-match `grep` (`grep -m1 '^VAR='`) instead of a loose pattern | `Server_Documentation.md` §3 Step 1, and Appendix A "The recurring gotcha" (same root cause recurred later — see #10) |
| 3 | Third backup attempt got further but stopped partway through | Row-level security correctly blocked the ordinary application login (`app_user`, not a superuser) from a full read across every tenant at once, even for a backup | Used the Postgres superuser account instead for the read | `Server_Documentation.md` §3, Step 1 |
| 4 | Fourth backup attempt (using the superuser) still failed | File-location permission issue — the `postgres` superuser account isn't allowed to write files into the ordinary Linux user's home folder | Superuser reads the data via `pg_dump`, but the file is written with plain shell redirection (`>`) under the calling user's own permissions rather than `pg_dump`'s own `-f` flag | `Server_Documentation.md` §3 Step 1, and Appendix A ("the command that actually succeeded") |
| 5 | Fifth attempt succeeded — full backup produced | N/A (this is the resolution of #1–4) | `sudo -u postgres pg_dump -d hospitality_core -F c > ~/backups/hospitality_core_<timestamp>.dump` | `Server_Documentation.md` §3 Step 1 |
| 6 | A migration briefly, unexpectedly targeted the real production database instead of the new disposable test database | A leftover environment-variable setting from earlier in the same open terminal session (not saved anywhere permanent) silently pointed the command at the real database | Caught immediately via the tool's own status message before any real change was made; verified the real database's table list was unchanged; root cause (the leftover session variable) found and cleared | `Server_Documentation.md` §5, "Incident — a migration briefly, harmlessly touched the real database" |
| 7 | Building the new architecture's database structure from a truly empty database failed partway through, on the disposable test copy | One migration step assumed a particular detail already existed — true on older, already-patched databases, but never true when building completely from scratch, which was happening here for the first time | Fixed properly in the project's own recorded migration history (not worked around); confirmed by successfully replaying all 105 migration steps afterward | `Server_Documentation.md` §5, "Building the new database's structure" |
| 8 | Starting the new back-office application for the first time failed during the build step | The server's default, cautious memory ceiling for any one process was smaller than the new, larger codebase's build needed | Explicitly raised via `NODE_OPTIONS="--max-old-space-size=896"`, scoped to just that one build command | `Server_Documentation.md` §5, "Starting the new back-office application for the first time"; also `Server_Documentation.md` Appendix A, "Installing dependencies and building, on the 1GB server" |
| 9 | Both the new back-office and new website briefly failed to start with a port conflict (`EADDRINUSE`-shaped failure) | A leftover terminal environment variable for `PORT` (left over from earlier in the same session) briefly clashed with the live site's own port | Corrected the same way as the earlier database-targeting incident (#6) — cleared the stale variable and re-read the real value from `.env` | `Server_Documentation.md` §5, "Starting the new back-office application for the first time" and "Starting the new website for the first time" |
| 10 | Recurring theme across several of the incidents above: commands silently used the wrong database URL, port, or memory setting despite `.env` being correct | `dotenv` never overwrites a variable that is already set in the shell's process environment — a value exported earlier in the same open terminal session always wins over `.env` | Explicitly `unset` the suspect variables and re-export them straight from `.env` with an anchored, single-match `grep`, before every sensitive command; codified as a standing procedure, not just a one-off fix | `Server_Documentation.md` Appendix A, "The recurring gotcha: stale shell environment variables"; runbook form in `RUNBOOKS.md` |
| 11 | An ordinary, branch-restricted staff account could successfully read (and, separately, install/change) another branch's Business Unit data by directly passing that branch's ID, when it should have been flatly refused | Three specific routes (`GET /my-business-units`, `POST /business-units/:id/install`, `PATCH /business-units/:id`) predated the project's branch-isolation mechanism (`attachPropertyContext`/`getUserBranchScope`) and were still using an older, narrower helper that only confirmed the request belonged to the caller's own *tenant*, never their own *branch* | Switched all three routes to `attachPropertyContext`, matching every other route in the backend; confirmed via a follow-up codebase search that no other route still called the older helper directly — an isolated gap, not a systemic pattern | `Server_Documentation.md` §6, "Real gap found, fixed, and confirmed closed"; also `PROJECT_DOCUMENTATION.md` §2.2 (full technical detail, including the exact old vs. new helper names and commit `a219415`) |
| 12 | Mid-switchover, replaying the full migration history against the *real* production database (not the disposable test copy) failed on migrations that seed starter rows for every existing organization at once | Several early migrations only worked, by coincidence, when there were zero existing organizations to seed against — true of the disposable test copy, not true of the real database, which had real existing organizations. Underlying cause is the same shape of RLS/session-context problem as the per-tenant bulk-insert issue (see `DEPLOYMENT.md` §4.3) | Diagnosed and fixed properly at the source for the first migration that hit it (rewritten as a per-tenant loop); for the same shape of problem recurring across many further migrations, with time limited mid-switchover, granted `app_user` a temporary, immediately-revoked `BYPASSRLS` privilege to complete the replay in one pass, then confirmed `rolbypassrls = f` afterward | `Server_Documentation.md` §7, "Rebuilding the real database's structure — a second real gap found and fixed, mid-switchover"; exact SQL in Appendix A, "The RLS-vs-migration incident, and its exact fix" |
| 13 | Deleting a branch with no real operational history silently failed whenever that branch had ever had a Business Unit turned on for it — in practice, almost every branch | The `business_unit_installations` table has a required foreign key to `Property` with the default `ON DELETE RESTRICT`; `deleteProperty()` had never been taught to clear those rows first, unlike rooms/room types/facilities, which it already cleaned up correctly | Added the missing cleanup step to `backend/src/modules/tenants/propertyService.ts`, in the same place and manner as the existing ones — installation rows are config data, not protected operational history | `Server_Documentation.md` §9, "Branch deletion, fixed"; `PROJECT_DOCUMENTATION.md` §6, commit `314afd5` |
| 14 | The Branches page had a latent bug that would have broken the whole page in production | The page referenced a piece of shared page logic it no longer actually imported (left over from the Rooms-page refactor) | Caught by running the project's own TypeScript type checker before deploying, not discovered live | `Server_Documentation.md` §9, "Room type and room management moved onto the Rooms page" |

**Note on incidents #1–5 and #9:** these are presented as a connected
sequence (the same overall task — first the backup, then the port
conflict) rather than fully independent, unrelated incidents; they are
listed as separate rows because each had a distinct symptom and a
distinct specific fix, even though several share the same underlying
root-cause family (RLS-vs-superuser permissions, or stale shell
environment variables).

## Part 2: Currently known gaps and open issues

### 2.1 Cross-reference: `PROJECT_DOCUMENTATION.md` §7

The following are documented at length in
[`PROJECT_DOCUMENTATION.md`](../PROJECT_DOCUMENTATION.md) §7 ("Known
gaps / backlog") and are not re-explained in full here — see that
section for complete detail:

- **PesaPal payment integration** — not started. No reference anywhere
  in `backend/`.
- **KRA eTIMS compliant receipts** — not started. No reference anywhere
  in `backend/src`.
- **WhatsApp Business API / guest-facing "AI Front Desk"** — not
  started as an integration; only the architectural intent exists (a
  design-rationale comment in `llmAdapter.ts`). The two AI features that
  do exist today are internal-staff-facing advisory tools, not a
  guest-facing channel.
- **Certified OTA APIs (Booking.com, Jumia Travel)** — not started; only
  generic iCal/ICS polling exists today.
- **A formally-named, pluggable `ChannelAdapter` interface for OTA sync
  specifically** — not yet built as its own TypeScript interface with
  multiple implementations, unlike the equivalent already-realized
  pattern in the notifications module (`NotificationChannelAdapter`).
- **Live click-through verification of the three most recent
  post-switchover changes** (Rooms-page move, branch-deletion fix,
  em-dash pass) was still marked as "in progress, not fully closed out"
  as of the last recorded entry in `Server_Documentation.md` — one log
  line referencing the branch-deletion bug's exact database protection
  was seen post-restart, read as very likely a stale record of the
  *original* bug rather than a new failure, but explicitly flagged as
  worth a direct spot-check rather than treated as settled.

### 2.2 One additional precision note found while writing this document set

Not a bug, but worth flagging as a documentation-accuracy gap: **README.md**
and **`PROJECT_DOCUMENTATION.md`'s own tech-stack summary line** both
describe integrations (WhatsApp Business API, KRA eTIMS in the README;
Redis backing "permission/role/business-unit caches" in
`PROJECT_DOCUMENTATION.md` §3) in ways that don't fully match direct
code inspection:

- The root `README.md`'s tech-stack bullet lists "WhatsApp Business API
  and the Anthropic API... KRA eTIMS" as part of the stack without
  qualification. Direct code search (confirmed independently for this
  document set) finds **no WhatsApp API client, webhook, or KRA
  eTIMS integration code anywhere in the repository** — both are
  architectural intent only, as `PROJECT_DOCUMENTATION.md` §3 and §7
  already state correctly and in more detail. The README's phrasing is
  the less precise of the two; `PROJECT_DOCUMENTATION.md` is the one to
  trust.
- `PROJECT_DOCUMENTATION.md` §3 states Redis backs "the room/facility
  lock, permission/role/business-unit caches, and the event-bus
  Stream." Direct inspection of `backend/src/shared/redis/` (only
  `redis.ts` and `roomLock.ts` exist there) and of
  `permissionService.ts`/`businessUnitService.ts` shows the
  permission/role and business-unit-installation caches are actually
  **in-process JavaScript `Map` objects with a 30-second TTL**, not
  Redis-backed. Redis's confirmed real role is the room/facility lock
  and the event-bus stream only — see `INFRASTRUCTURE.md` §2.6 for the
  full detail and the operational implication (cache staleness is
  per-process, not cluster-wide).

Neither of these is a functional bug — the application behaves
correctly either way — but both are worth a maintainer's attention next
time those documents are revised, so the stack description stays
accurate.

### 2.3 `TODO`/`FIXME` search results

A repository-wide search for `TODO` and `FIXME` was run against both
`backend/src` and `web/src` as part of writing this document.

**Result: no matches in either directory.** No `TODO` or `FIXME`
comments exist anywhere in the application source code at the time of
this search. This is itself worth noting as a genuine, positive data
point (no undocumented, load-bearing shortcuts flagged inline by past
authors) rather than a gap — but it also means this codebase's real
known gaps are the ones already surfaced through direct testing and
documented in §2.1 above and in `PROJECT_DOCUMENTATION.md` §7, not
through inline code markers.

### 2.4 Infrastructure-level gaps (cross-referenced from `INFRASTRUCTURE.md`)

Summarized here for completeness; full detail in
[`INFRASTRUCTURE.md`](INFRASTRUCTURE.md) §4–5:

- No confirmed automated recovery for Nginx, PostgreSQL, Redis, the
  Cloudflare Tunnel, or the whole container going down — only PM2's
  own process-restart behavior is a confirmed, real automated recovery
  mechanism.
- No standing staging environment distinct from production (see
  `DEPLOYMENT.md` §7) — the one parallel test deployment used during
  the architecture migration was explicitly temporary and has since
  been retired.
- No automated CD pipeline and no scripted/tested rollback mechanism
  (see `DEPLOYMENT.md` §2 and §6).
- The 1GB RAM ceiling on the `razzo-stays` container is a real, current
  constraint that has already required manual `NODE_OPTIONS` tuning to
  get production builds to succeed at all — not a hypothetical future
  concern.
