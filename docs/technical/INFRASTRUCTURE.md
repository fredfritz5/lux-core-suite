# Infrastructure and Systems Documentation

Standalone reference for the production infrastructure behind
`stay.razzorisiti.com`. This document is self-contained — it pulls
forward every fact needed to understand and operate the system without
requiring a reader to first read the narrative migration log — but for
the full story of *how* the current setup came to be (every command run,
every incident, every fix), see
[`docs/Server_Documentation.md`](../Server_Documentation.md), which
remains the authoritative primary source these facts were drawn from.
See also [`docs/PROJECT_DOCUMENTATION.md`](../PROJECT_DOCUMENTATION.md)
for the application architecture (tenant isolation, the reservation
ledger, the event bus) that runs on top of this infrastructure.

## 1. Topology overview

```
Guest / Staff browser
        |
        |  HTTPS (stay.razzorisiti.com, api.razzorisiti.com)
        v
   Cloudflare (edge)
        |
        |  Cloudflare Tunnel (outbound-only, no public inbound port)
        v
+-------------------------------------------------------------+
|  Proxmox LXC container: razzo-stays  (~1GB RAM, ~20GB disk) |
|                                                               |
|   cloudflared.service (systemd) ---- private tunnel client   |
|            |                                                 |
|            v                                                 |
|   Nginx  (listens locally, routes by hostname/path)          |
|      |                                    |                  |
|      | stay.razzorisiti.com (non-/api/)   | /api/* and       |
|      | -> port 3000                       | api.razzorisiti.com |
|      v                                    v -> port 4001     |
|  +---------------------+          +---------------------+    |
|  | PM2: razzo-hms-      |          | PM2: razzo-hms-      |   |
|  | frontend (port 3000) |          | backend (port 4001)  |   |
|  | TanStack Start /     |          | Node/Express API     |   |
|  | Vite build           |          |                       |  |
|  +---------------------+          +----------+------------+   |
|                                               |                |
|                              +----------------+----------------+
|                              v                                 v
|                    PostgreSQL (local)                Redis (local)
|                    db: hospitality_core               room/facility locks,
|                    role: app_user (RLS-scoped,         event-bus stream
|                    not superuser)                                        |
+-------------------------------------------------------------+
```

The container also hosts several other, unrelated projects (including
at least one with a similarly-sounding name) — `razzo-stays` is the
**only** container relevant to this application; the others are out of
scope for this document and for any operational action taken against
this system.

## 2. Component inventory

### 2.1 Proxmox container — `razzo-stays`

| Property | Value |
|---|---|
| Type | LXC (Linux container) under Proxmox |
| RAM | ~1GB |
| Disk | ~20GB |
| Role | Hosts every component below: Nginx, PM2 (both app processes), PostgreSQL, Redis, `cloudflared` |

**This is a small box, and it is a real, present capacity constraint —
not a hypothetical one.** At last recorded check (`Server_Documentation.md`
§4), the container had roughly 800MB of the 1GB RAM free and 16GB of the
20GB disk free under light, mostly-test-data load. The 1GB ceiling has
already forced a concrete operational workaround: Node's default
auto-scaled V8 heap can exceed what's available when compiling/building
the larger `epic-1-business-platform` codebase, so both the backend
build and the frontend Vite build must be run with an explicit
`NODE_OPTIONS="--max-old-space-size=896"` cap, scoped to just that one
command, or the build fails outright rather than merely running slowly.
This is documented in full in `Server_Documentation.md` Appendix A
("Installing dependencies and building, on the 1GB server") and is
baked into [`scripts/deploy.sh`](../../scripts/deploy.sh) as
`BUILD_MEM=896`. Any future move to a larger box should treat that
constant as the first thing to revisit.

### 2.2 PM2 processes

| Process name | Port | What it runs | Restarts observed |
|---|---|---|---|
| `razzo-hms-backend` | 4001 | Node/Express API (`backend/`, compiled to `dist/`) | 4 restarts over a 13-day healthy window as of the last recorded check — read as normal operational churn, not instability |
| `razzo-hms-frontend` | 3000 | TanStack Start / Vite-built frontend (`web/`) | — |

Both processes together used roughly 230MB of the ~1GB available RAM at
last check, healthy headroom under light load — though see §2.1 on why
that headroom does not extend to build-time memory use.

Key PM2 commands (full reference in `Server_Documentation.md` Appendix
A, and see `RUNBOOKS.md` for step-by-step incident procedures):

```bash
pm2 status
pm2 show razzo-hms-backend
pm2 logs razzo-hms-backend --lines 30 --nostream
pm2 restart razzo-hms-backend
```

### 2.3 Nginx

Config location: `/etc/nginx/sites-enabled/`.

Routing rules, confirmed directly against the running config:

| Incoming host | Path | Routed to |
|---|---|---|
| `api.razzorisiti.com` | any | backend, port 4001 |
| `stay.razzorisiti.com` | `/api/*` | backend, port 4001 |
| `stay.razzorisiti.com` | everything else | frontend, port 3000 |

Nginx listens only on local/internal addresses that `cloudflared` and
(historically) any direct connection would reach — it is not, itself,
doing TLS termination for public internet traffic, because public
traffic never reaches this container directly (see §2.4).

### 2.4 Cloudflare Tunnel

A `cloudflared` process runs continuously as a systemd service
(`cloudflared.service`), started as:

```
cloudflared --no-autoupdate tunnel run --token-file /etc/cloudflared/<token-file>
```

This is a real, deliberate architectural choice, not incidental: instead
of the container exposing a public inbound port that Nginx listens on
directly, `cloudflared` opens an **outbound-only** connection out to
Cloudflare's edge, and Cloudflare forwards visitor traffic down that
private pipe to Nginx. The practical effect is that the container has no
public inbound attack surface for these domains — nothing to port-scan
or connect to directly from the open internet.

The mapping of "which domain routes down this tunnel to which local
port" is configured on Cloudflare's own dashboard, not in any file on
this server. As of the last recorded check, dashboard access was not
available to the engineer doing the migration work — meaning **that
mapping's configuration is not independently documented anywhere in this
repository or this container**; it can only be inspected or changed
through the Cloudflare dashboard itself. As long as Nginx keeps
listening on the same local ports it already does, the tunnel continues
working transparently; changing those ports would require touching both
Nginx's config and (separately, via the dashboard) Cloudflare's tunnel
routing.

### 2.5 PostgreSQL

| Property | Value |
|---|---|
| Reached via | `psql -h 127.0.0.1 ...` — the host must be given explicitly; omitting it triggers OS-identity ("peer") auth instead of password auth |
| Production database | `hospitality_core` |
| Application role | `app_user` — subject to row-level security (RLS), **not** a superuser |
| Table count | ~143 tables (post-migration; the pre-migration `main`-branch schema was ~39–40 tables) |

Every tenant-scoped table has RLS enabled and forced (`ENABLE ROW LEVEL
SECURITY` + `FORCE ROW LEVEL SECURITY`), with a policy comparing each
row's `tenantId` against the Postgres session variable
`app.current_tenant_id`. `app_user` is deliberately not a superuser and
does not have `BYPASSRLS` in normal operation — the one exception
(temporarily granting and immediately revoking `BYPASSRLS` to run a
specific bulk-insert migration against a database with existing tenant
rows) is a documented, exceptional incident-response procedure, not a
standing configuration. See `docs/PROJECT_DOCUMENTATION.md` §2.1 for the
full RLS mechanism and `DEPLOYMENT.md` / `RUNBOOKS.md` for the
migration-time BYPASSRLS procedure.

The no-double-booking guarantee (a Postgres `EXCLUDE USING gist`
constraint on room + date-range) also lives here — see
`PROJECT_DOCUMENTATION.md` §2.3.

### 2.6 Redis

Client: `ioredis`, instantiated once in `backend/src/shared/redis/redis.ts`
from `REDIS_URL`.

**Confirmed, code-verified real uses of Redis** (checked directly
against `backend/src/shared/redis/` and the event-bus dispatcher):

1. **Room/facility booking lock** (`backend/src/shared/redis/roomLock.ts`)
   — a fast-fail lock (`SET key token PX 5000 NX`, released via a
   compare-and-delete Lua script) used by `withRoomLock`/
   `withFacilityLock`. Its own header comment is explicit that this is
   **not** the source of the no-double-booking guarantee — that
   guarantee is the Postgres exclusion constraint (§2.5). The Redis lock
   exists purely to avoid two near-simultaneous requests both burning a
   full database round trip before one of them was always going to lose
   the exclusion-constraint check anyway.
2. **Event-bus stream** (`backend/src/shared/events/dispatcher.ts`) — a
   polling loop picks up pending rows from the `event_log` outbox table
   and `XADD`s each one onto a Redis Stream named `domain-events`.
   Several backend modules (`notificationEventSubscriber.ts`,
   `automationEventSubscriber.ts`,
   `housekeeping/reservationEventSubscriber.ts`,
   `guestAuth/checkoutPasswordExpirySubscriber.ts`) consume that stream
   to react to reservation/payment/etc. changes without directly calling
   the module that caused them. See `PROJECT_DOCUMENTATION.md` §2.4 for
   the full transactional-outbox pattern.

**One precision correction against `PROJECT_DOCUMENTATION.md`'s own
tech-stack summary line:** that document's Section 3 lists Redis as
backing "the room/facility lock, permission/role/business-unit caches,
and the event-bus Stream." Direct inspection of
`backend/src/shared/redis/` (only `redis.ts` and `roomLock.ts` exist
there) and of `backend/src/modules/permissions/permissionService.ts`
and `backend/src/modules/businessUnits/businessUnitService.ts` shows the
permission/role and business-unit-installation caches are actually
**in-process JavaScript `Map` objects with a 30-second TTL**, not Redis
— each PM2 process holds its own independent copy of these caches, not
a shared one. This has a real operational implication worth knowing: a
permission or business-unit-installation change can take up to 30
seconds to become visible, and that cache is per-process, not
cluster-wide (only relevant if the backend is ever scaled to more than
one PM2 instance, which it is not today — a single `razzo-hms-backend`
process). Redis's real, confirmed role is limited to the two uses listed
above.

### 2.7 Email (Brevo SMTP, plus alternates)

`backend/src/shared/email/email.ts` supports multiple providers,
selected by `EMAIL_PROVIDER`: **Brevo** (added to the
`epic-1-business-platform` branch specifically to match what production
already used on `main`, per `Server_Documentation.md` "Fix 1"), plus
Gmail SMTP and Resend as alternates. See §3 below for the environment
variable shape.

## 3. Environment variable categories

The real `.env` file (server-side only, never committed) is not
reproduced here. Categories that exist, drawn from
`backend/.env.example`'s structure without exposing any real values:

| Category | What it covers |
|---|---|
| **Server/runtime** | `PORT`, `SITE_DOMAIN`, `FRONTEND_URL`, CORS-related origins, cross-site cookie flag |
| **Database** | `DATABASE_URL`, `DIRECT_DATABASE_URL` (Postgres connection strings) |
| **Redis** | `REDIS_URL` |
| **Auth secrets** | `JWT_SECRET` |
| **Payments (M-Pesa Daraja)** | `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE`, `MPESA_PASSKEY`, `MPESA_ENVIRONMENT`, `MPESA_CALLBACK_BASE_URL` |
| **Email providers** | `EMAIL_PROVIDER` (selector) plus provider-specific blocks: Gmail (`GMAIL_USER`, `GMAIL_APP_PASSWORD`, `GMAIL_FROM_ADDRESS`), Resend (`RESEND_API_KEY`, `RESEND_FROM_ADDRESS`), Brevo (`BREVO_SMTP_USER`, `BREVO_SMTP_PASSWORD`, `BREVO_FROM_ADDRESS` — required when `EMAIL_PROVIDER=brevo`, confirmed directly in `email.ts`, though not listed in the current `.env.example`) |
| **AI / LLM providers** | `LLM_PROVIDER` (selector) plus `ANTHROPIC_API_KEY`/`ANTHROPIC_MODEL`, `GEMINI_API_KEY`/`GEMINI_MODEL`, `GROQ_API_KEY`/`GROQ_MODEL` — only the selected provider's key is actually required at runtime |
| **Media/upload (Cloudinary)** | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` |

No real values, secrets, or credentials are reproduced anywhere in this
document.

## 4. "What happens if X goes down" — component failure behavior

This section states plainly, for each component, whether a real
automated recovery mechanism exists today. Where none exists, that is
stated directly rather than describing a best-practice as if it were
already implemented.

### 4.1 A PM2 process crashes (`razzo-hms-backend` or `razzo-hms-frontend`)

**Automated recovery: yes, real.** PM2 is a process supervisor — its
core job is restarting a process that exits unexpectedly. This is a
genuine, already-functioning mechanism, not aspirational. What is
**not** automated: PM2 restarting a process does not itself diagnose
*why* it crashed (bad env var, OOM, unhandled exception) or notify
anyone — a human still has to notice the restart (via `pm2 status` /
`pm2 logs`, or a user report) and investigate. See `RUNBOOKS.md` for the
diagnostic sequence.

### 4.2 Nginx goes down

**Automated recovery: not confirmed / likely none beyond the OS's own
service manager.** No evidence in this repository or in
`Server_Documentation.md` of a monitoring/alerting layer watching Nginx
specifically, or of PM2/systemd being configured to restart it with
retries beyond systemd's own default unit behavior (which was not
verified as part of this documentation pass). If Nginx is down, both
`stay.razzorisiti.com` and `api.razzorisiti.com` become unreachable even
though the PM2 processes behind it may be perfectly healthy — this is
exactly the failure mode the "site is down" runbook in `RUNBOOKS.md` is
built to distinguish from a PM2-level failure.

### 4.3 PostgreSQL goes down

**Automated recovery: none documented.** No evidence of a
managed/clustered Postgres setup, replica, or automated failover
anywhere in this project's documentation or configuration — this is a
single local PostgreSQL instance on the same small container as
everything else. If it goes down, both PM2 processes will fail their
database calls (the backend will effectively be non-functional; the
frontend will serve pages but API-backed data will fail) until Postgres
is manually restarted and its health confirmed. Recovery is manual.
There is a real, tested backup (`pg_dump`, documented in
`Server_Documentation.md` and in `RUNBOOKS.md`) but no automated restore
or failover.

### 4.4 Redis goes down

**Automated recovery: none documented.** Same situation as Postgres —
single local instance, no documented clustering or failover. Concretely,
if Redis is unreachable: the room/facility booking lock (§2.6) can no
longer be acquired, which would affect the fast-fail pre-check in front
of new bookings (the actual no-double-booking guarantee, the Postgres
exclusion constraint, is unaffected and still holds — see §2.5), and the
event-bus dispatcher can no longer `XADD` to the `domain-events` stream,
meaning cross-module reactions (notifications, automation rules,
housekeeping room-status updates, guest-portal checkout expiry) would
stop being dispatched until Redis is restored — though the underlying
`event_log` outbox rows are still written inside the same Postgres
transaction as the business change itself, so events are not lost, only
delayed until Redis (and the dispatcher polling loop) comes back.
Recovery is manual.

### 4.5 The Cloudflare Tunnel (`cloudflared`) goes down

**Automated recovery: not confirmed.** It runs as a systemd service, so
whatever systemd's own default restart policy for that unit is would
apply, but this was not independently verified as part of this
documentation pass — no explicit `Restart=` policy or monitoring was
found documented anywhere. If the tunnel is down, no traffic reaches
this container at all for either domain, even though Nginx and both PM2
processes may be perfectly healthy — this is the "outermost" layer to
check last (or, when diagnosing "everything is unreachable but the
server itself looks fine," first) in the site-down runbook.

### 4.6 The whole `razzo-stays` container goes down

**Automated recovery: none documented.** No evidence of Proxmox HA
(high availability) configuration, automated container restart policy,
or off-container standby for this specific container. If the container
itself is down (host issue, resource exhaustion, manual stop), every
component above is down simultaneously, and recovery depends entirely on
Proxmox-host-level administration outside the scope of anything
documented in this repository. This is a genuine single point of
failure worth naming plainly rather than glossing over.

## 5. Summary of real vs. absent recovery mechanisms

| Component | Automated recovery today |
|---|---|
| PM2 process crash | **Yes** — PM2 restarts it |
| Nginx down | Not confirmed beyond OS defaults |
| PostgreSQL down | None — manual restart, manual backup/restore |
| Redis down | None — manual restart; effects are degraded, not silently wrong (see §4.4) |
| Cloudflare Tunnel down | Not confirmed beyond systemd defaults |
| Whole container down | None — single point of failure |

For concrete, step-by-step procedures to diagnose and recover from each
of these, see [`RUNBOOKS.md`](RUNBOOKS.md).
