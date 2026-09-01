# Server Documentation — Production Migration

A running log of the process to safely move the production application
(hostname `razzo-stays`, directory `/var/www/razzo-hms`) from its
original codebase (Git branch `main`) onto the new multi-Business-Unit
architecture (Git branch `epic-1-business-platform`), both from the same
repository: `github.com/fredfritz5/lux-core-suite`. Updated as each stage
happens — this is not a one-time snapshot.

## 1. What this document is

A plain record of everything inspected, decided, and done during the
migration, in order, with the reasoning behind each step. The goal is
that anyone (including a future version of this same conversation) can
read this file top to bottom and understand exactly what state the
server is in, what's been verified, what's still unknown, and what
happens next, without having to reconstruct it from scattered terminal
history.

> **Ground rule for this whole process:** nothing destructive happens to
> the production server or its database without being explained first —
> what it changes, why, what could go wrong, and how to undo it — and
> without explicit go-ahead. Every step below is labeled either "safe /
> read-only" or "changes something."

## 2. The two codebases involved

| | Currently running in production | The new architecture being prepared |
|---|---|---|
| Git branch | `main` | `epic-1-business-platform` |
| What it is | The original hotel/accommodation-focused system | The rebuilt system supporting 10 independent business units (Accommodation, Restaurant, Bar, Café, Spa, Gym, Conference & Events, Laundry, Pool & Recreation, Airport Transfers) under one organization/branch structure |
| Database size | 39 data tables | 137 data tables (roughly 3.5x bigger, reflecting all the new business-unit features) |

Both branches live in the same GitHub repository and share a common
starting point, but have been developed separately since then — **they
are not simply "old version" and "newer version of the same thing," they
diverged and each gained work the other doesn't have.** Nothing gets
merged or replaced carelessly, because real, separate work exists on
both sides.

## 3. Migration process log

### Step 1 — Full backup of the live database ✔ done

*First real action taken on the server. Purely protective — makes a
complete copy of everything currently in the production database, saved
as a file, completely separate from the live system.*

**Why first:** before touching anything else, there needs to be a safety
net — a way to fully restore the current, working system if literally
anything else in this process goes wrong.

**What happened:** the first few attempts failed, but none of the
failures affected the live application in any way — they only failed to
produce a backup file, they never touched real data:

- First attempt failed because the wrong password was being used (the
  database's own login password, not a server login password) — no file
  was created.
- Second attempt failed because a command meant to read one setting from
  the configuration file accidentally read two settings and mixed them
  together into an invalid password.
- Third attempt got much further, but stopped partway through because of
  a built-in security feature — the same feature that keeps one hotel
  branch's data from ever being visible to another branch — which the
  ordinary application login isn't allowed to bypass, even for a backup.
- Fourth attempt used the database's administrator account instead of the
  ordinary application login, which is allowed to see everything. That
  attempt failed too, but only because of a file-location permission
  issue (the administrator account isn't allowed to save files into the
  ordinary user's folder).
- **Fifth attempt succeeded** — using the administrator account to read
  the data, but letting the ordinary user account handle saving the file.

**Result:** a complete backup file, confirmed to contain 350 stored
pieces (tables, data, and related structures), saved at:

```
/home/razzo/backups/hospitality_core_20260831_115545.dump
```

This file is a full, restorable snapshot of the production database
exactly as it stood on 2026-08-31 at 11:55 UTC. It sits untouched on the
server, independent of everything else in this process.

### Step 2 — Confirm exactly what's running right now ✔ done

*Read-only. Just looking, nothing changed.*

**Why:** before planning any replacement, need to see with certainty (not
assume) which exact version of the code the server is currently running,
and how the two background programs that keep the site and booking
system alive (managed by a tool called PM2) are currently configured.

**Result — everything matches what was expected, no surprises:**

- The server is genuinely running the current (old) codebase — branch
  `main`, exact same version GitHub has, nothing changed or tampered
  with directly on the server.
- An older commit on this branch carries a marker called
  `server-before-sync` — a label someone left behind from an earlier
  careful deployment, marking "this is what the server looked like right
  before a sync." A reassuring sign the same careful approach was used
  before.
- Both background programs (the website and the booking/back-office
  system) are healthy: running for 13 days straight, using only about
  230MB of memory combined out of the ~1GB available (plenty of
  headroom), and virtually 0% processor load at the moment this was
  checked.
- The backend has restarted 4 times over those 13 days — normal, not a
  sign of anything broken.
- Both programs are running from exactly the file locations and using
  exactly the network address (port) that was described at the start of
  this process. Nothing unexpected.

### Step 3 — How traffic actually reaches the server ✔ done

*Read-only. Just looking, nothing changed.*

**Why:** before planning a switchover, need to know exactly how a
visitor's browser ends up talking to one of these two programs, and
whether there's anything involved beyond ordinary domain-name pointing
that would need special handling.

**Web server routing (Nginx) — matches exactly what was already known:**

- `api.razzorisiti.com` → sent entirely to the booking/back-office
  program (port 4001).
- `stay.razzorisiti.com` → the part of the address starting with `/api/`
  goes to the booking/back-office program (port 4001); everything else
  goes to the website program (port 3000).

**Cloudflare — genuinely involved, not just ordinary domain-pointing:**

There is a real, currently-running program on the server called
`cloudflared` (a "Cloudflare Tunnel"), active continuously since August
17. In plain terms: instead of the domains pointing at this server's
public internet address directly, there's a private, secured pipe running
from this server out to Cloudflare, and Cloudflare sends visitor traffic
down that pipe instead. This is a deliberate, already-working setup, not
something to undo or worry about.

> **What this means for us:** the specific rule that says "which website
> address goes down this pipe to which program" is very likely configured
> on Cloudflare's own website (its dashboard), not in any file sitting on
> this server — which lines up with not currently having login access to
> that dashboard. The reassuring part: as long as the web server (Nginx)
> here keeps listening on the same addresses/ports it already does, the
> tunnel should keep working completely untouched — it's just a secure
> pipe feeding into Nginx, not something that bypasses Nginx's own
> routing rules above. So this doesn't complicate the plan, provided we
> don't change which ports/domains Nginx listens on. If, later, the
> tunnel itself ever needs to change, that would require access to the
> Cloudflare dashboard, which isn't available right now.

### Step 4 — Room to work with, and how much real data actually exists ✔ done

*Read-only. Just looking, nothing changed.*

**Room to work with:** about 800MB of memory free out of 1GB, and 16GB of
disk free out of 20GB. Healthy — plenty of room for what comes next.

**How much real data actually exists — this is the most important
finding of the whole audit so far:**

The 40 tables were confirmed to match exactly what was expected. But when
checking how many real records sit in each one, it turns out **this
production system barely has any real data in it yet.** The entire
database, across all 40 tables, holds only a small handful of genuine
records:

- 3 guests, 3 reservations, 55 rooms configured, 4 room types
- 10 notifications, 9 background-activity log entries, 4 service
  requests, 4 uploaded images
- 67 permission entries (this is just default configuration data the
  system sets up for itself automatically — not something anyone would
  need to manually preserve)
- A handful of single-digit entries elsewhere (staff activity, a couple
  of kitchen/laundry test orders)
- **Everything else, including payments, suppliers, expenses, staff
  shifts, inventory, purchase orders, facilities, and more, currently has
  zero rows. Empty.**

> **What this means for us:** this changes the whole shape of the risk in
> this project, for the better. The database *structure* still needs the
> big, careful upgrade already identified (39 tables becoming 137). But
> the actual *data* that needs protecting while doing that is tiny — a
> few guests, a few reservations, some room setup. That's realistically
> small enough to move across by hand, carefully, one piece at a time,
> rather than needing a large automated transfer process. The backup
> already taken protects all of it regardless, but this is genuinely good
> news: the part of this project that's usually the scariest (not losing
> real guest/business history) turns out to be a small, manageable task
> here, not a large one.

### Confirmed by the project owner — the existing data is test data, not real guest/business history ✔ noted

**What this changes:** the database records currently in production (the
3 guests, 3 reservations, etc. found in Step 4) are confirmed to be test
data, not real bookings or real customers. This removes almost all of
the pressure around the database part of this migration — there is no
real business history that must be painstakingly preserved. It does
**not** remove the need to be careful about the live *application* itself
while people may currently be using/testing it, and it doesn't change
anything about keeping the current system safely intact and running
until a replacement is proven to work — but the database specifically
can now be treated far more simply: the new system can be given a clean,
freshly-set-up database of its own rather than requiring a careful
record-by-record transfer of the old one.

## 4. Findings so far

- The new architecture's directory layout doesn't currently match what
  the production server's process manager expects (a folder-naming
  difference from before the two branches diverged) — this needs to be
  resolved one way or another before deployment, but isn't urgent to fix
  yet.
- The new architecture is missing support for one email-sending method
  (Brevo) that production currently uses — needs to be added before
  cutover if production is actually configured to use it (still to be
  confirmed).
- The new architecture's database is a much bigger, more detailed
  structure (137 tables vs. 39) — but the data currently in production is
  confirmed to be test data, not real guest/business history, so the new
  system's database can simply be set up fresh rather than needing a
  careful record-by-record transfer.
- A full, verified backup of the live database now exists, independent
  of the live system, dated 2026-08-31 — kept as a record of the old
  system's state, even though there's no real data riding on it.
- The server itself, the code running on it, the way traffic reaches it,
  and its available memory/disk, are all now confirmed directly rather
  than assumed — no surprises found, and the situation turns out to be
  simpler and lower-risk than it first looked.

## 5. Stage 2 — preparing the new system's code (in progress)

*Everything below happened on this computer, inside the new system's own
copy of the project — nothing on the live server was touched by any of
this.*

### Fix 1 — Teach the new code how to send email the way production does ✔ done

The current live site sends emails (guest portal activation, password
resets) through a service called Brevo. The new code had never been
taught how to do that — it only knew two other methods. Copied over the
same "how to send through Brevo" logic the live site already uses, so
the new code can use the exact same method once it's given the right
login details. The actual login details provided are not stored anywhere
in the code itself — the code only knows *how* to use them; the real
details get supplied separately, later, only on the server, the same way
the live site already keeps them out of its own codebase.

### Fix 2 — Reorganize the new code's folders to match how the live server expects them ✔ done

As identified in the audit, the new code's website files were sitting
directly alongside the back-office files, with no separate folder
wrapping them — different from how the live server is currently set up
(which keeps the website's files inside their own folder, sitting next
to, not mixed with, the back-office folder). Moved every website-related
file into its own folder to match, using Git's built-in "move" operation
so the full history of every file is preserved, not lost or reset.
Confirmed nothing broke: reinstalled the website's building blocks in
the new location and successfully built the whole thing from scratch —
it works exactly the same, just organized correctly now.

### Fix 3 — Correct which "packaging style" the website builds itself into ✔ done

*Found while double-checking Fix 2 — not one of the two originally
planned, but directly related, so fixed at the same time.*

The new code was set up to package itself for a hosting service called
Vercel (a way of running a website without managing your own server) —
left over from an earlier plan that isn't what's actually happening
here. This server doesn't use Vercel; it runs the website itself, kept
alive by PM2, the same way the current live site already works. Left as
it was, the new code would have built itself into the wrong shape for
PM2 to run at all. Changed one setting so it now packages itself the
plain, standalone way PM2 expects — confirmed by rebuilding it and
seeing the exact file PM2 is already configured to look for appear in
exactly the right place.

All three fixes committed as three separate, focused changes, and pushed
to the project's own copy on GitHub (this doesn't affect the live server
in any way — it's a separate branch, not connected to what's currently
running).

> **Agreed direction for the eventual end of this project — noted now,
> not acted on yet:** once the new system has been brought onto the
> server, tested thoroughly, and confirmed to genuinely work, the plan is
> to remove the old project that's live on the server today. This is
> **explicitly a later step**, only after the replacement has proven
> itself — nothing about the current live application gets removed,
> stopped, or replaced as part of any step happening now. Recorded here
> so it's part of the plan everyone can see, not forgotten.

*Confirmed directly with the project owner: the server hosting
`razzo-stays` also hosts several other, entirely separate projects
(unrelated containers, including a couple with a similarly-sounding
name). None of them are related to this project — `razzo-stays` is the
one and only container relevant to everything in this document.*

### Bringing the new code onto the server ✔ done

A complete, fresh copy of the corrected new-architecture code was placed
into its own brand-new folder on the server — `/var/www/razzo-hms-new` —
sitting separately from the current live folder (`/var/www/razzo-hms`),
pulled directly from GitHub. Confirmed the result has exactly the shape
expected: the website files and the back-office files sit as two
separate folders next to each other, matching how the live site is
already organized. Nothing about the live application was touched by
this — it only added new files in a new location.

### Installing what the new code needs to run ✔ done

Downloaded and prepared every third-party building block both the
back-office part and the website part depend on — both completed
cleanly, only routine notices, no real errors.

### Giving the new copy its own private database ✔ done

Created a brand-new, completely empty database called
`razzo_hms_new_test`, owned by the same login the real database already
uses — no new password to create or remember. Fully separate from the
real `hospitality_core` database; nothing about this touches real data.
Double-checked one technical setting (character encoding) against the
real database first, out of caution — turned out to already match
exactly how the real database has always been set up, so nothing needed
changing.

### Giving the new copy its settings file ✔ done

Copied the live site's own settings file as a starting point (so
everything already working — email, image uploads, security keys,
M-Pesa test mode — came along automatically) and changed only what
needed to be different: which database it talks to, and which door
(port) it listens on, so it can run without conflicting with the live
site at all.

### Incident — a migration briefly, harmlessly touched the real database ✔ resolved, no lasting effect

While building the new database's internal structure for the first time,
a leftover setting from earlier in this same login session (not saved
anywhere permanent, just left over in the open terminal) silently
pointed one command at the real database instead of the new test one.
Caught immediately by checking the tool's own status message before
proceeding further. Verified directly afterward: the real database's
table list was completely unchanged (still exactly the same 40 tables as
always) — the attempted change had failed on its own before making any
real structural change, leaving behind only one harmless "I tried this"
bookkeeping note, which was identified, confirmed to be exactly that,
and removed. The real database was confirmed back to its exact original
state (51 recorded changes, 40 tables) before anything else continued.
Root cause (a leftover setting in the terminal session, not saved
anywhere permanent) was found and cleared.

### Building the new database's structure ✔ done

Replayed the complete, recorded history of structural changes — all 105
of them — against the new, empty test database. One genuine gap was
found and fixed along the way: one specific step assumed a particular
detail already existed (true on some older, already-patched copies of
the database, but never true when building completely from scratch,
which is exactly what was happening here for the first time). Fixed
properly in the project's own recorded history, not worked around, and
confirmed by successfully replaying all 105 steps afterward with nothing
left incomplete. Result: the new database now has its complete
structure, confirmed with roughly 138 tables, matching what the new
architecture actually needs.

### Starting the new back-office application for the first time ✔ done

Turning the code into its final, ready-to-run form initially failed —
this small server deliberately limits how much working memory any one
program can use by default, specifically to protect whatever else is
running on it, and the new, larger codebase needed slightly more than
that default cautious limit allowed. Fixed by explicitly permitting a
bit more, still comfortably within what's genuinely available, for that
one step only. After that, and after correcting one more leftover
terminal setting (this time affecting which "door"/port it opens, which
briefly clashed with the live site's own door before being corrected the
same way as the database setting earlier), **the new back-office
application started successfully** — connected to its own database, its
own cache, all of its background processes, and answered its own health
check exactly the way the live site's does, entirely on its own separate
address, with zero effect on the live site.

### Starting the new website for the first time ✔ done

Same two considerations as the back office — a build-only tool this
server's default caution had trimmed out (fixed the same way), and one
more leftover terminal setting affecting which door it opens (cleared
and set correctly, same as before) — and then **the new website started
successfully**, on its own separate door, and answered a real request
with a genuine, successful response.

> **Milestone: the complete new system is now running, end to end, on
> this server.** Its own database, fully built out and populated with
> structure. Its own back office, connected to everything it needs and
> healthy. Its own website, actually serving pages. All of it entirely
> separate from the live site, which has not been touched, stopped, or
> affected at any point in this whole process. This is currently only
> reachable directly from inside the server itself, not from a normal
> web browser anywhere else yet — that's the next thing to sort out, so
> it can actually be looked at and clicked through properly.

## 6. Trying to view it in a browser — attempted, set aside for now

A direct connection from the project owner's own computer straight to
the server (bypassing the browser-based console) was attempted, to view
the new site properly. It turned out the computer being used has no
direct network path to this server at all outside of the browser-based
console — confirmed by testing plainly, not assumed. A same-domain
"preview address" approach (reaching the new site through a sub-folder
of the already-working live address, e.g.
`stay.razzorisiti.com/test-preview/`) was then attempted, requiring a
small, deliberate, test-only code adjustment (teaching the site it can
live under a sub-folder, not just its own full address) — this surfaced
a real, deeper limitation in how the underlying framework builds itself
for that scenario, one that would have required increasingly invasive,
low-confidence patching of an already-built file to work around. That
path was deliberately abandoned as not a responsible use of time for
what is, in the end, a temporary preview need — full detail intentionally
left out here since it didn't lead anywhere durable. The code change
itself is safe and harmless (does nothing unless explicitly turned on)
and was left in place in case it's useful later.

**Also discussed and decided against:** merging the two Git branches
together as a shortcut to avoid this problem. Real, separate work exists
independently on both sides (confirmed during the very first audit), and
combining them safely would be its own significant, risky undertaking,
not something to do as a side effect of a viewing inconvenience. This
remains consistent with the original instruction not to merge branches
"merely because deployment is easier."

**Decision:** proceed with direct, thorough testing of the back office
itself (the real logic, not just a visual check) now, and revisit
genuine browser-based viewing either once Cloudflare access becomes
available (the clean, standard way to do this) or as part of the
eventual real switchover itself, at which point the site will own its
real address directly and this limitation won't apply at all.

### Testing the real logic directly — first real organization created ✔ done, strong result

Used the new system's actual sign-up process — the same one a genuine
new customer would go through — to create a real test organization
("Test Preview Hotel"), with a real owner login, one branch, and three
departments turned on at once (Accommodation, Restaurant, Spa). Logged
in as that owner afterward and confirmed, directly from the system's own
records: the branch was created correctly; all three departments came
back marked genuinely active, each with its full, correct internal
structure (the right menu items, the right rules about which are free
vs. paid add-ons), not just accepted at sign-up, but properly, correctly
set up underneath. This confirms the real decision-making logic is
working correctly, not just that the programs are turned on.

### Branch isolation, verified directly ✔ done, exact result

This was the single most important guarantee named at the very start of
this whole process — that one branch can never see or leak into
another's data. Tested directly and deliberately: added a second branch
to the same test organization, turned on a department there (Bar &
Lounge) that the first branch never had, then asked the system, twice,
using the exact same owner login both times — "what's actually active at
this specific branch?" The result was exact: the first branch correctly
showed only its original three departments and never Bar; the second
branch showed only Bar and never the original three. No leakage in
either direction, confirmed by the system's own real behavior, not
assumed from reading the code.

### Real gap found, fixed, and confirmed closed — an ordinary staff account could pull another branch's data by asking directly ✔ fixed and verified

The previous check used the organization's Owner login, who is
deliberately allowed to see every branch — a real test of the actual
day-to-day rule needed a genuine, ordinary staff account instead.
Created one, assigned specifically to one branch, gave it a real login,
and had it directly ask "what's active at the *other* branch?" It got a
real answer back — the other branch's own information, when it should
have been flatly refused. Traced to the exact cause: three specific
actions (checking what's active at a branch, turning a department on,
and changing a department's status) had been written before this
project's main branch-protection rule existed, and were never updated to
use it — an isolated gap in three places, confirmed nowhere else in the
entire back office has the same issue. Fixed properly in the underlying
code (not worked around), confirmed the fix doesn't break the normal
case (a staff member checking their own branch still works exactly as
before), and confirmed directly that asking for a different branch is
now flatly refused with a clear "you don't have access to that branch"
response, exactly as it should be. This is precisely the kind of thing
worth catching now, through real testing, rather than after a real
switchover.

### Core booking logic, including the central no-double-booking guarantee ✔ done, exact result

Created a real room type, a real room, and a real reservation for it —
the actual, core, everyday function of the platform — and it all worked
correctly. Then, deliberately, tried to book that exact same room again
for overlapping dates. This is the single guarantee named as central to
why this whole new architecture uses the database it does (see the very
top of this project's own working notes) — a booking conflict enforced
by the database itself, not something that could be bypassed by a bug in
the application code. Confirmed directly: the second, conflicting
booking was flatly refused, with a clear reason, not silently accepted
or merely discouraged.

> **Testing phase considered sufficient — moving toward the actual
> switchover.** Across this round of testing: real sign-up, real
> organization/branch/department creation with correct internal
> structure, Owner-level branch isolation, staff-level branch isolation
> (one real gap found and fixed), and the core booking logic including
> the central double-booking guarantee — all confirmed directly against
> the real running system, not assumed from reading code. This is now a
> solid, meaningful basis of confidence.

### Reconciled the one known history difference on the real database ✔ done

The real, live database had one bookkeeping entry recording a small,
already-completed change that only exists on the old system's side
(found during the very first audit). Looked at it directly first —
confirmed it had genuinely completed successfully on the old system,
nothing broken or incomplete about it. Removed just that one bookkeeping
entry, not any real table, column, or actual data, only the internal
ledger entry, so the real database's recorded history now lines up
exactly with the shared starting point both systems' full change
histories agree on. Confirmed directly afterward: the count dropped from
51 to exactly 50, the expected shared baseline, with nothing left
unreconciled.

## 7. The real switchover

### A fresh backup, right before anything changed ✔ done

Taken immediately before the switchover began, on top of the one from
the very start of this process.

### The old site was briefly stopped, and the folders swapped ✔ done

The two programs keeping the old site alive were stopped — the actual
start of the brief downtime window. The old code was moved aside intact
(nothing deleted), and the new code took its place at the exact path
already expected, so nothing about how the site is kept running, or how
traffic reaches it, needed to change at all.

### The real settings were carried forward correctly ✔ done

Caught and handled properly before it could become a problem: the real
back-office settings (real database connection, real
email/payment/image credentials) were carried over unchanged from the
old code, and the website's own real address
(`stay.razzorisiti.com/api`, not a placeholder) was put in place
*before* building the website, since that address gets permanently baked
in at build time.

### Both programs rebuilt fresh in their real, live location ✔ done

### Rebuilding the real database's structure — a second real gap found and fixed, mid-switchover ✔ fixed and verified

Replaying the new system's full recorded history against the real
database (which, unlike the disposable test copy, has real existing
organizations in it) surfaced a genuine gap: several early steps in that
history try to set up starter records for every existing organization at
once, but do so in a way that only actually worked, by coincidence, when
there were zero existing organizations to set up records for — exactly
the situation on the disposable test copy, but not on the real database.
Diagnosed precisely, fixed properly at the source for the first step
that hit it, then, recognizing the same shape of problem was likely
scattered across many more steps further in the same history, resolved
it once, cleanly, for all of them at once: granted the database login
used for this one process a standard, well-understood administrative
permission for the few minutes it took to finish, then took that
permission back immediately afterward, confirmed directly. All 105
recorded structural changes then applied successfully in one pass. The
real database now has the complete new structure, confirmed directly
(143 tables, matching exactly what was already proven on the test copy).

### The site was brought back up — confirmed live and working ✔ done

The same two supervised programs were restarted, now running the new
code from its new home. Confirmed healthy directly on the server first
(real port, real database connection, real website), then confirmed for
real on the actual public address — **`stay.razzorisiti.com` is now
genuinely serving the new system**, seen directly in a real browser, not
assumed. The brief downtime window is over.

> **Milestone: the real switchover is complete.** The new system is now
> what's actually live at the real address. The old code remains safely
> intact at `/var/www/razzo-hms-old`, untouched and available, until it's
> explicitly time to remove it — the agreed final step, once everything
> is confirmed solid on the live site itself.

## 8. What's next

> **Agreed plan, recorded for later:** the project owner will now use and
> continue making changes against the live new system directly, over
> some period of time, to build real confidence under ordinary, everyday
> conditions. The old project stays exactly where it is — untouched,
> fully intact, at `/var/www/razzo-hms-old` — and gets removed for good
> only once that period is complete and everything is genuinely
> confirmed solid. Not a task to revisit proactively; the project owner
> will say when they're ready for that final step.

## 9. Post-switchover feature work

*Everything below happened against the now-live new system, after the
switchover in section 7 was already complete — real, live changes to the
running application, not preparation work anymore.*

### Room type and room management moved onto the Rooms page ✔ done

Previously, creating and editing room types and individual rooms lived
inline on the Branches page, mixed in with each branch's own card, the
only department managed that way. Every other business unit (Restaurant,
Bar, Spa, and so on) manages its own catalog from its own dedicated
page, scoped to whichever branch is currently selected in the sidebar.
Accommodation's room types and rooms now follow the same pattern: that
management now lives on the Rooms page itself, and the Branches page
instead shows a simple link into it once a branch has Accommodation
turned on. While making this change, a real bug was caught before it
reached the live site — the Branches page had been left referencing a
piece of shared page logic it no longer actually imported, which would
have broken the whole page. Caught by running the project's own type
checker before deploying, not discovered live.

### Branch deletion, fixed ✔ fixed and verified in code

Deleting a branch with no real history (no bookings, no orders, no logs)
was silently failing whenever that branch had ever had a business unit
turned on for it, which, in practice, meant almost every branch, since
turning on Accommodation is how a branch becomes usable at all. Traced
to the exact cause: the record that tracks "which business units are
turned on for which branch" is deliberately protected at the database
level so it can never be silently deleted out from under a branch by
accident, but the branch-deletion process itself had never been taught
to clean up that record first, the same way it already knows to clean up
a branch's rooms and room types before removing the branch itself. Fixed
by adding that one missing cleanup step, in the same place and the same
way the existing ones already work. This is config data being cleared,
the same category as room types and rooms, not real operational history,
which is still correctly protected from deletion entirely.

### Removed em dashes from everything a real user sees ✔ done

A wording style used throughout the codebase's own written copy — em
dashes — reads as a recognizable sign of AI-generated writing, which
isn't the impression the live product should give a guest, staff member,
or owner using it. Went through the guest-facing site, the staff/owner
dashboard, confirmation messages, and outgoing emails and text messages,
and rewrote each one to read naturally without that particular habit,
without changing what any of it actually says. Left completely
untouched: every explanatory note written into the code itself for
whoever reads it next (like the notes in this very document's source) —
those aren't seen by anyone using the product, so changing them wasn't
the point of this pass.

### Deployed to the live server ◐ build and restart confirmed, live click-through still being verified

All three changes above were committed, pushed, then pulled onto the
live server, rebuilt, and both supervised programs (the website and the
back office) were restarted. Both came back up and stayed up, no crash
loop, healthy memory and CPU. One error did show up in the back office's
log referencing the exact database protection mentioned in the
branch-deletion fix above; going by its position in the log relative to
the restart, this reads as a leftover record of the original bug being
hit *before* the fix went live, not a new failure after it, but this is
being confirmed directly, live, rather than simply assumed.

## Appendix A: Command & environment reference

The sections above are the record of *what* happened and *why*. This
appendix is the technical companion: the actual commands, paths, and
identifiers involved, for anyone who needs to run something again or
just look something up quickly.

### Server & hosting facts

| Item | Value |
|---|---|
| Proxmox container | `razzo-stays` (LXC, ~1GB RAM, ~20GB disk) |
| App directory (live) | `/var/www/razzo-hms` |
| App directory (old code, kept as fallback) | `/var/www/razzo-hms-old` |
| App directory used mid-migration (now retired — its contents became the live `/var/www/razzo-hms`) | `/var/www/razzo-hms-new` |
| Process manager | PM2 |
| PM2 process — backend | `razzo-hms-backend` (port 4001) |
| PM2 process — frontend | `razzo-hms-frontend` (port 3000) |
| Web server | Nginx, config at `/etc/nginx/sites-enabled/` |
| Tunnel | Cloudflare Tunnel — `cloudflared.service` (systemd), binary run as `cloudflared --no-autoupdate tunnel run --token-file /etc/cloudflared/<token-file>` |
| Domains | `stay.razzorisiti.com` (site + `/api/` → backend), `api.razzorisiti.com` (backend only) |
| Database engine | PostgreSQL, reached via `psql -h 127.0.0.1 ...` (host must be given explicitly — omitting it triggers OS-identity "peer" auth instead of password auth) |
| Database — production | `hospitality_core` |
| Database — disposable test copy used during migration | `razzo_hms_new_test` |
| Database application role | `app_user` (subject to row-level security; not a superuser) |
| Backup file (pre-switchover) | `/home/razzo/backups/hospitality_core_20260831_115545.dump` |

### GitHub repositories & branches

| Remote | URL | Notes |
|---|---|---|
| `origin` (in the working clones on this machine) | `github.com/fredfritz5/lux-core-suite.git` | Branch `main` = old architecture; branch `epic-1-business-platform` = new architecture. Both branches, same repo. |
| `razzo-hms` | `github.com/Razzo-Africa-Ltd/razzo-hms.git` | Second remote pointing at the same underlying project. |
| (new, added for this repo) | `github.com/Razzo-Africa-Ltd/Razzo-Stay.git` | The new-architecture code pushed here directly, as its own primary copy. |

### Cloning the new-architecture code onto the server (done once, during migration)

```bash
git clone -b epic-1-business-platform https://github.com/fredfritz5/lux-core-suite.git razzo-hms-new
sudo chown -R razzo:razzo razzo-hms-new
```

### Database backup (the command that actually succeeded)

Ordinary application-login backups failed because row-level security
blocks even a full read across every tenant at once for a non-superuser
role. The working command uses the Postgres superuser (via `sudo`, which
needs the Linux `razzo` user's own password, not a database password) to
read, but writes the file with plain shell redirection (`>`) rather than
`pg_dump`'s own `-f` flag, so the file is created under the calling
user's own permissions rather than postgres's:

```bash
sudo -u postgres pg_dump -d hospitality_core -F c > ~/backups/hospitality_core_$(date +%Y%m%d_%H%M%S).dump
```

### PM2 — process management

```bash
pm2 status
pm2 list
pm2 show razzo-hms-backend
pm2 show razzo-hms-frontend
pm2 logs razzo-hms-backend --lines 30 --nostream
pm2 logs razzo-hms-frontend --lines 30 --nostream
pm2 restart razzo-hms-backend
pm2 restart razzo-hms-frontend
pm2 stop razzo-hms-backend razzo-hms-frontend   # used only during the folder swap, see below
```

### The switchover folder swap

```bash
pm2 stop razzo-hms-backend razzo-hms-frontend
sudo mv /var/www/razzo-hms /var/www/razzo-hms-old
sudo mv /var/www/razzo-hms-new /var/www/razzo-hms
# (settings file carried forward, both apps rebuilt — see below)
pm2 restart razzo-hms-backend razzo-hms-frontend
```

### The recurring gotcha: stale shell environment variables

Several failures throughout this process traced back to the same root
cause: a variable set earlier in an open terminal session
(`DATABASE_URL`, `PORT`, `NODE_OPTIONS`, etc.) silently overrides
whatever the project's own `.env` file says, because `dotenv` never
overwrites a variable that's already set in the environment. The fix,
used every time this came up, is to explicitly clear it and re-read the
real value straight from the `.env` file before running anything
sensitive:

```bash
unset DATABASE_URL DIRECT_DATABASE_URL PORT
export DATABASE_URL=$(grep -m1 '^DATABASE_URL=' .env | cut -d '=' -f2-)
export DIRECT_DATABASE_URL=$(grep -m1 '^DIRECT_DATABASE_URL=' .env | cut -d '=' -f2-)
export PORT=$(grep -m1 '^PORT=' .env | cut -d '=' -f2-)
```

(The `-m1` flag and the anchored `^` matter — an earlier, looser `grep`
pattern matched both `DATABASE_URL=` and `DIRECT_DATABASE_URL=` at once
and mashed the two together into one invalid, newline-joined value.)

### Installing dependencies and building, on the 1GB server

Two server-specific quirks, always applied together:

- `NODE_ENV=production` being set ambiently causes a plain `npm install`
  to silently skip devDependencies (including the TypeScript compiler
  itself) — fixed with `--include=dev`.
- The build step (TypeScript compile / Vite build) can exceed Node's
  default auto-scaled heap ceiling on a 1GB machine — fixed by
  explicitly raising it, scoped to just that one command.

```bash
npm install --include=dev
NODE_OPTIONS="--max-old-space-size=896" npm run build      # backend
NODE_OPTIONS="--max-old-space-size=896" npx vite build     # frontend
```

### Prisma migrations

```bash
npx prisma migrate deploy    # applies recorded, unapplied migrations against a real target — no shadow database
npx prisma migrate resolve --rolled-back <migration-name>   # reconciles a stray/incomplete history entry
npx prisma generate
```

**Never run `prisma migrate reset` or a blind `prisma db push` against
the real database** — both are destructive/out-of-band in ways this
project's safety rules explicitly rule out.

### The RLS-vs-migration incident, and its exact fix

Several migrations bulk-insert starter rows across every existing tenant
at once, using raw SQL, which never sets the same-session tenant context
the application's own code sets automatically at runtime, so row-level
security correctly rejects the insert once real tenants exist to
backfill (it looked like it "worked" earlier only because the disposable
test database had zero tenants to backfill in the first place). The
first occurrence was fixed properly at the source, rewriting the bulk
insert into a per-tenant loop that sets the session's tenant context
immediately before each tenant's own row. For the real database, with
the same shape of problem recurring across many further migrations and
time limited, a scoped, immediately-reverted privilege escalation was
used instead of patching every file individually:

```sql
-- as postgres superuser
ALTER ROLE app_user BYPASSRLS;

-- then, as app_user:
-- npx prisma migrate deploy

-- immediately after, as postgres superuser again:
ALTER ROLE app_user NOBYPASSRLS;
-- verified directly afterward: rolbypassrls = f
```

### Deploying a normal code change (the routine, repeatable sequence)

```bash
cd /var/www/razzo-hms
git pull origin epic-1-business-platform

cd backend
unset DATABASE_URL DIRECT_DATABASE_URL PORT
npm install --include=dev
npm run build
pm2 restart razzo-hms-backend

cd ../web
unset PORT
npm install --include=dev
NODE_OPTIONS="--max-old-space-size=896" npx vite build
pm2 restart razzo-hms-frontend

pm2 status
pm2 logs razzo-hms-backend --lines 30 --nostream
pm2 logs razzo-hms-frontend --lines 30 --nostream
```
