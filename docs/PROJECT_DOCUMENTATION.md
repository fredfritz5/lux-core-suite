# Razzo Stay / Hospitality Core — Project Documentation

This is the authoritative, standalone reference for what this project is, how it is built, where it runs, and how it got here. It is written for a new engineer joining cold, a stakeholder who needs the real picture, or a future AI assistant session picking this project back up with no memory of the conversations that built it. Every factual claim in this document was verified against the actual source in this repository (`backend/src`, `web/src`, `backend/prisma/schema.prisma`, migration files, and `git log`) rather than assumed from naming conventions or prior notes.

For the full, blow-by-blow production migration narrative (every command run, every incident hit, every fix applied), see [`docs/Server_Documentation.md`](Server_Documentation.md) — this document summarizes that history in Section 5 but does not repeat it in full. For day-to-day developer commands (local setup, build, safety rules), see the repository [`README.md`](../README.md).

## Table of contents

1. [What this project is](#1-what-this-project-is)
2. [Architecture, in depth](#2-architecture-in-depth)
   - [2.1 Tenant isolation](#21-tenant-isolation-row-level-security)
   - [2.2 Branch isolation](#22-branch-isolation-property-context)
   - [2.3 The reservation ledger and the no-double-booking guarantee](#23-the-reservation-ledger-and-the-no-double-booking-guarantee)
   - [2.4 The event bus](#24-the-event-bus-transactional-outbox--redis-streams)
   - [2.5 The Channel Adapter interface and OTA sync](#25-the-channel-adapter-interface-and-ota-sync)
   - [2.6 Business Unit installation model](#26-business-unit-installation-model)
   - [2.7 Permissions model](#27-permissions-model)
3. [Full tech stack](#3-full-tech-stack)
4. [Current repository status](#4-current-repository-status)
5. [History: the split from the previous architecture](#5-history-the-split-from-the-previous-architecture)
6. [Recent work (this session)](#6-recent-work-this-session)
7. [Known gaps / backlog](#7-known-gaps--backlog)

---

## 1. What this project is

Razzo Stay (internally, "Hospitality Core") is a multi-tenant hospitality management platform built for hospitality businesses in Kenya — hotels first, but architected to cover any hospitality-adjacent operation, not just room rental. It solves a specific business problem: a hotel or resort in Kenya typically doesn't just rent rooms — it also runs a restaurant, a bar, maybe a spa, a gym, a pool deck, an airport shuttle, and so on, and today those are usually run as disconnected systems (a paper ledger here, a separate POS there, a WhatsApp group for housekeeping) with no shared guest identity, no shared reporting, and no shared staff/permissions model. Razzo Stay is one platform that covers both the guest-facing side (a bookable, brandable guest website and a post-booking Guest Portal) and the internal operations side (front desk, housekeeping, POS, inventory, staff, finance, reporting) across all of these operations at once, while still letting a property that is *only* a restaurant, or *only* a gym, use the platform without ever touching Accommodation.

The organizing model is **Organization → Branch → Business Unit**:

- An **Organization** (modeled in the database as `Tenant`) is the actual paying customer — a hospitality company. It can own multiple physical locations.
- A **Branch** (modeled as `Property`) is one physical location belonging to an Organization — e.g. a specific hotel building or resort site. An Organization with two hotels has two `Property` rows under one `Tenant`.
- A **Business Unit** is an independent operational module — Accommodation, Restaurant, Bar, and so on. Each Branch independently turns Business Units on or off; one Branch might run Accommodation + Restaurant + Spa while a sister Branch under the same Organization runs only Restaurant + Bar. Installing a unit at one Branch never enables it, or leaks its data, at another.

The ten Business Units that exist in code today (read directly from `backend/src/modules/businessUnits/definitions/*.ts`, each with its own registered id, navigation, resources, routers, and Guest Portal presence) are:

| # | Business Unit | Registry id | What it actually covers (from its own definition file) |
|---|---|---|---|
| 1 | Accommodation | `accommodation` | Rooms, room types, reservations, front desk, housekeeping (room status), concierge, guest requests, maintenance, lost & found, OTA channel sync. The foundational unit — the only one with `subscription.requiresSubscription: false` (always included, no add-on gating). |
| 2 | Restaurant | `restaurant` | Dining areas, tables, menu + categories, recipes (shared with Bar/Coffee Shop), reservations, promotions, POS order-taking (`/dashboard/kitchen`). Standalone-capable: every model is `tenantId`-only, no dependency on Accommodation. |
| 3 | Bar & Lounge | `bar` | Areas, tables **and** seats (two distinct seating concepts — sitting at a table vs. at the bar counter), drinks + categories, modifiers, orders. `BarDrink.isAlcoholic` is a real compliance-relevant data flag. First unit built with no pre-existing placeholder to convert. |
| 4 | Coffee Shop / Cafeteria | `coffee_shop` | Counters, seating areas, menu + categories, modifiers (reusable option groups like "Size"/"Milk Type" — the first unit to need this concept), orders. |
| 5 | Spa & Wellness | `spa` | Treatments + categories, treatment rooms, therapists, packages, a real live-calendar appointment engine (double-booking prevention via a Postgres exclusion constraint, full `BOOKED..PAID` lifecycle), retail sales. Distinct from the older, unrelated generic `FacilityType.SPA` booking system. |
| 6 | Gym & Fitness | `gym` | Membership plans, members (with a real membership-status state machine via `gymMemberService.changeMembershipStatus`), trainers, fitness areas, equipment, classes, attendance/check-in, 1:1 Personal Training (same double-booking guarantee as Spa appointments), retail sales. |
| 7 | Conference & Events | `conference_events` | Venues, seating configurations, bookings with a full `INQUIRY→QUOTED→TENTATIVE→CONFIRMED→IN_PROGRESS→COMPLETED→PAID` lifecycle (a quotation is deliberately not the same as a confirmed booking). |
| 8 | Laundry Services | `laundry_services` | A real production pipeline: catalog + categories, orders following `Received→Inspection→Sorting→Washing→Drying→Ironing→Folding→Quality Check→Ready→Collected/Delivered`, room-charge and M-Pesa payment, Guest Portal booking. Namespaced `laundry_services` (not `laundry`) because an older, now-retired, ungated `LaundryRequest` module used to occupy that name. |
| 9 | Pool & Recreation | `pool_recreation` | Pools, activity catalog + categories (sessions, day passes, lessons), instructors, cabana/lounger/equipment rentals, a booking engine with application-level session-capacity enforcement. Deliberately *not* reduced to the generic Facility-booking module — this unit owns its own source-of-truth tables. |
| 10 | Airport Transfers & Transportation | `transportation` | Vehicles (with a real state machine: `AVAILABLE/ASSIGNED/IN_TRIP/MAINTENANCE/OUT_OF_SERVICE`, driven by the booking lifecycle), drivers, service categories/services and pricing, pickup/dropoff/airport locations, a full `REQUESTED..PAID` dispatch lifecycle. |

Every unit besides Accommodation also carries a per-Business-Unit **Inventory**, **Staff**, **Finance**, and **Settings** page (added as an "EPIC1 gap-closure" pass across all nine, per code comments dated 2026-08-30) distinct from the cross-Business-Unit rollup views (`/dashboard/inventory`, `/dashboard/staff`, `/dashboard/finance`), so a department head can see just their own unit's numbers without the aggregate view disappearing for Owners/GMs who want it.

The product is genuinely three surfaces built on one backend: a guest-facing marketing/booking site (per-Organization, reachable at `/$tenantSlug/guest/*` routes), a post-booking self-service **Guest Portal** (`/account/*` routes — room info, dining, spa booking, laundry, transportation, and so on, gated per Business Unit and per guest access level), and an internal **staff/owner dashboard** (`/dashboard/*` routes) whose sidebar is itself assembled dynamically per tenant from whichever Business Units are actually installed and active for the branch currently selected.

## 2. Architecture, in depth

### 2.1 Tenant isolation (row-level security)

Every tenant-scoped table in the database carries a `tenantId` column, and Postgres itself — not application code — is the thing that enforces that a query can only ever see rows belonging to the currently active tenant. This is done with Postgres **row-level security (RLS)**. A representative migration (`backend/prisma/migrations/20260713133931_reservation_ledger/migration.sql`) shows the exact pattern applied to essentially every tenant-owned table across ~49 migration files in this codebase:

```sql
ALTER TABLE "reservations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "reservations" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "reservations"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));

GRANT SELECT, INSERT, UPDATE, DELETE ON "reservations" TO app_user;
```

`FORCE ROW LEVEL SECURITY` is what makes this a real guarantee rather than a convenience: without it, the table's owner role (which `app_user` effectively is here, having been granted these privileges) would bypass RLS entirely, defeating the point. The policy itself compares each row's `tenantId` against a Postgres session variable, `app.current_tenant_id` — a value that starts unset for every new database connection and is meaningless (and therefore matches nothing) until something sets it.

The application sets that variable through exactly one code path: `withTenant()`, in `backend/src/shared/db/tenantContext.ts`:

```ts
export async function withTenant<T>(
  tenantId: string,
  run: (tx: Prisma.TransactionClient) => Promise<T>,
  existingTx?: Prisma.TransactionClient,
): Promise<T> {
  if (existingTx) {
    await existingTx.$executeRaw`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`;
    return run(existingTx);
  }
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`;
    return run(tx);
  });
}
```

Every service function in the backend that touches tenant-owned data wraps its Prisma calls in `withTenant(tenantId, tx => ...)`. Because `set_config`'s third argument (`true`) makes the setting **transaction-local**, and every call opens (or reuses) a real Postgres transaction, there is no way for one request's tenant context to leak into another connection or another request — the setting simply does not exist outside that transaction. The `existingTx` parameter exists so that a caller already inside its own `prisma.$transaction(...)` (signup is the concrete example — tenant creation, permission seeding, and Business Unit installation all need to succeed or fail together) can reuse that same connection instead of Prisma attempting an unsupported nested transaction.

The practical guarantee this produces: even if application code has a bug — a missing `WHERE tenantId = ...` clause, a forgotten filter, a copy-pasted query from the wrong module — the database itself will silently return zero rows for anything outside the current tenant rather than leaking another organization's data. This is why the July 2026 decision recorded in the project's working agreement chose PostgreSQL over MongoDB specifically: RLS makes tenant isolation a database-level guarantee that application code cannot accidentally bypass, rather than a discipline that has to be perfectly maintained by every future engineer touching every query.

### 2.2 Branch isolation (property context)

RLS answers "which Organization can this request see." It says nothing about "which Branch within that Organization." That second, finer-grained isolation is enforced in `backend/src/shared/http/propertyContext.ts`, and it is a purely application-layer (not database-RLS-enforced) mechanism — worth being explicit about, since it is easy to assume every isolation boundary in this system works the same way.

The core function is `getUserBranchScope(auth)`:

```ts
export async function getUserBranchScope(auth: AuthContext): Promise<UserBranchScope> {
  const role = await getRole(auth.tenantId, auth.role);
  if (role?.bypassesPermissionChecks) return { restricted: false, ownPropertyId: null };

  const staff = await withTenant(auth.tenantId, (tx) =>
    tx.staff.findFirst({ where: { userId: auth.userId }, select: { primaryPropertyId: true } }),
  );
  if (!staff?.primaryPropertyId) return { restricted: false, ownPropertyId: null };
  return { restricted: true, ownPropertyId: staff.primaryPropertyId };
}
```

A user is **unrestricted** (may request any branch in the tenant, or none at all for tenant-wide "All properties" views) in exactly two cases: their Role has `bypassesPermissionChecks` set — which today means `OWNER` and `AI_SERVICE` — or they have no branch assignment on record at all (no linked `Staff` row, or a `Staff` row with a null `primaryPropertyId` — "floating"/portfolio staff). Every other authenticated staff member is **restricted** to exactly the one branch on their `Staff.primaryPropertyId`, full stop.

`attachPropertyContext` is the Express middleware that turns this into actual enforcement on every request. It runs after `requireAuth`, reads a client-supplied `propertyId` (from the query string, JSON body, or the `x-property-id` header, in that precedence order), and — for a restricted user — rejects outright (`403`, "You don't have access to that branch.") if the requested branch disagrees with their own assignment, rather than silently substituting the correct one. This is a deliberate design choice: a silent substitution would hide a stale or misconfigured frontend instead of surfacing it immediately. If the restricted user sent no `propertyId` at all, their own branch is used automatically. The resolved result is attached to `req.propertyContext` exactly once per request, and every downstream check (`requireBusinessUnit`, `assertPropertyContextMatch`, and any "propertyId undefined = tenant-wide" query) reads that single value rather than re-deriving it.

This pattern is genuinely additive for every tenant that existed before it: an Owner or GM (both bypass) and any staff member without a `primaryPropertyId` set on their `Staff` row (which is every pre-existing staff account, since no flow set that field before branch assignment existed) continue to see everything exactly as before. Enforcement only activates once a manager actually assigns a specific staff member to one branch.

**A concrete illustration of why this matters — the cross-branch bug found and fixed this session.** Three routes in `backend/src/modules/businessUnits/businessUnitRoutes.ts` (`GET /my-business-units`, `POST /business-units/:id/install`, `PATCH /business-units/:id`) predated the `attachPropertyContext`/`getUserBranchScope` mechanism and had never been migrated onto it — they were still using an older, narrower helper (`resolvePropertyContext`) that only confirmed a given `propertyId` belonged to the caller's own *tenant*, never their own *branch*. This was caught through live testing on the side-by-side test deployment (documented in `docs/Server_Documentation.md`, and in commit `a219415`): a Front Desk staff account restricted to one branch could successfully request a *different* branch's active Business Unit list by simply passing that branch's `propertyId` directly, and got a genuine `200` with real data back instead of a refusal. The same gap applied to installing a Business Unit or changing its status at the wrong branch, not just reading. The fix switched all three routes to `attachPropertyContext`, matching the pattern already used everywhere else in the backend; the commit message notes that a follow-up search confirmed no other route in the backend still called the older `resolvePropertyContext` directly, so this was an isolated gap rather than a systemic pattern. This is exactly the kind of defect that RLS *cannot* catch — the requester genuinely belongs to the correct tenant, so RLS's tenant-scoping was satisfied at every step; only the branch-scoping check (a deliberate, application-layer decision, not a database constraint) could have caught it, and until this fix, three routes didn't call it.

### 2.3 The reservation ledger and the no-double-booking guarantee

The single guarantee named as the reason this project chose PostgreSQL over MongoDB in the first place is enforced by a Postgres **exclusion constraint**, found in `backend/prisma/migrations/20260713133931_reservation_ledger/migration.sql`:

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "reservations" ADD CONSTRAINT no_overlapping_reservations
  EXCLUDE USING gist (
    "roomId" WITH =,
    daterange("checkIn", "checkOut") WITH &&
  )
  WHERE ("status" = 'CONFIRMED');
```

`btree_gist` is required because a GiST index normally only supports genuinely range-shaped types; this extension lets a plain equality column (`roomId`) participate in the same GiST index as a range type (`daterange`) inside one exclusion constraint. The constraint itself reads as: for any two rows where `status = 'CONFIRMED'`, Postgres refuses to allow both to exist if they share the same `roomId` **and** their `daterange(checkIn, checkOut)` ranges overlap (`&&`). `daterange()` defaults to `[)` bounds — check-in inclusive, check-out exclusive — so a new booking that starts exactly on another reservation's check-out date is correctly *not* treated as an overlap, matching how same-day hotel turnover actually works. The `WHERE` clause scoping the constraint to `CONFIRMED` rows means cancelling a reservation (setting its status away from `CONFIRMED`) immediately frees the room for the same dates again — no separate cleanup step needed. A later migration, `20260714123309_checked_in_blocks_double_booking`, extends this same guarantee to also block overlaps against `CHECKED_IN` reservations, and the Spa/Gym appointment engines (added under EPIC 1 gap-closure) reuse the identical exclusion-constraint pattern for their own real-time appointment calendars.

This is enforced **at the data layer itself** — a bug in application code, a race between two near-simultaneous booking requests, or a request that skips the normal service layer entirely (a raw SQL migration, a future integration writing directly) cannot create a double-booking, because Postgres itself will reject the `INSERT`/`UPDATE` with a constraint violation. Application code (`reservationService.createReservation`) still catches this violation and turns it into a clean, typed `RoomNotAvailableError` for the API to return — but the guarantee does not depend on that catch existing or being correct.

In front of this database-level guarantee sits a fast-fail Redis lock (`backend/src/shared/redis/roomLock.ts`, `withRoomLock`/`withFacilityLock`), which is explicitly *not* the source of the guarantee itself — its own header comment describes it as avoiding "two near-simultaneous requests both wasting a database round trip before one of them was always going to lose anyway." The lock is acquired with `SET key token PX 5000 NX` (a 5-second TTL, set-if-not-exists) and released with a Lua script that only deletes the key if it still holds the same token this request set — a standard safe-unlock pattern that avoids one request accidentally releasing a different request's lock after its own TTL expired.

The `ReservationSource` enum (`DIRECT | WALK_IN | EXTERNAL_CHANNEL`) is the concrete implementation of the "hold source" concept the project's working agreement calls for from Phase 0: every reservation row — regardless of whether a guest booked directly, front desk created a walk-in, or an OTA calendar sync created it — carries this field, so the reservation ledger already treats hold provenance as first-class data rather than something bolted on later when real OTA integrations arrive.

### 2.4 The event bus (transactional outbox → Redis Streams)

Cross-module reactions (a payment completing should notify Housekeeping, a reservation changing should notify the Kitchen queue, and so on) go through an internal event bus built on the **transactional outbox** pattern rather than direct synchronous calls between modules. The write side, `backend/src/shared/events/outbox.ts`, is deliberately tiny:

```ts
export async function publishEvent(
  tx: Prisma.TransactionClient,
  tenantId: string,
  type: string,
  payload: Prisma.InputJsonObject,
): Promise<void> {
  await tx.eventLog.create({ data: { tenantId, type, payload } });
}
```

Because this always takes the same Prisma transaction client the calling service is already using (typically inside a `withTenant(...)` block), the event row is written to the `event_log` table in the *same* database transaction as the business change that caused it — a reservation being created and the "reservation created" event being logged either both commit or both roll back together. This is the core benefit of the outbox pattern: it eliminates the classic dual-write failure mode where a service successfully writes its own state but then fails to publish the corresponding event (or the reverse), leaving the two out of sync. As of this session, nine modules call `publishEvent`: `reservationService`, `paymentService`, `roomStatusService`, `kitchenService`, `guestServiceRequestService`, `inventoryService`, `staffShiftService`, plus the outbox module itself.

The read/dispatch side, `backend/src/shared/events/dispatcher.ts`, runs a simple polling loop (once per second, batches of 50) that picks up every `EventLog` row with `processedAt: null`, pushes each onto a Redis Stream named `domain-events` via `XADD`, and marks it processed:

```ts
async function dispatchPendingEvents(): Promise<void> {
  const pending = await prisma.eventLog.findMany({ where: { processedAt: null }, orderBy: { createdAt: "asc" }, take: BATCH_SIZE });
  for (const event of pending) {
    await redis.xadd(DOMAIN_EVENTS_STREAM, "*", "id", event.id, "tenantId", event.tenantId, "type", event.type, "payload", JSON.stringify(event.payload));
    await prisma.eventLog.update({ where: { id: event.id }, data: { processedAt: new Date() } });
  }
}
```

Downstream, several modules subscribe to this stream to react without the originating module needing to know they exist: `notificationEventSubscriber.ts` (guest/staff notifications), `automationEventSubscriber.ts` (automation rules), `housekeeping/reservationEventSubscriber.ts` (room-status reactions to reservation changes), and `guestAuth/checkoutPasswordExpirySubscriber.ts` (portal access expiry on checkout). This is the mechanism that lets, for example, Reservations, Housekeeping, and Notifications each own their own logic while staying reactive to one another's changes, rather than every module needing direct knowledge of every other module — the "internal event bus" the project's working agreement calls for so modules react to reservation-ledger changes instead of polling each other.

### 2.5 The Channel Adapter interface and OTA sync

The concrete OTA integration that exists today is **iCal/ICS polling**, implemented across three files: `channelService.ts` (CRUD for `Channel` rows, plus generating this property's own outbound availability `.ics` feed via `icsExport.ts` so an OTA can pull *from* this system too), and `otaSyncPoller.ts`, which runs every 15 minutes (`POLL_INTERVAL_MS = 15 * 60 * 1000`) and, for every tenant and every configured `Channel`, fetches that channel's `importUrl` with the `node-ical` library, and for every `VEVENT` in the feed, calls `createReservation` with `source: "EXTERNAL_CHANNEL"` and a synthetic, deduplicating `externalUid` (`${channel.id}:${event.uid}`). A calendar feed (Booking.com's export is the concrete example cited in code comments) rarely carries real guest identity, so imported reservations get an honest placeholder guest name (e.g. `"booking.com guest"`) rather than a guessed one. Errors that are expected on every poll after the first (an already-imported event hitting the unique `externalUid` constraint, or dates already blocked by a lock/exclusion-constraint conflict) are caught and silently skipped; anything else is logged against that `Channel`'s `lastSyncError` field so a failing feed is visible without crashing the poller for every other channel.

`ChannelPlatform` in the schema today has three values — `BOOKING_COM`, `AIRBNB`, `OTHER` — meaning the data model already anticipates multiple named platforms even though only generic ICS polling (not a certified, platform-specific API) is implemented for any of them. There is no separate, formally-named `ChannelAdapter` interface file for OTA sync specifically — the abstraction that exists today is the combination of the `Channel` model (which platform, which import URL) and `ReservationSource`, not a pluggable-strategy TypeScript interface with multiple implementations. The closest thing to a realized "one interface, swappable implementations" pattern in this codebase is actually in a *different* module — `backend/src/modules/notifications/channelAdapter.ts` — whose own header comment explicitly frames itself as following "the same Channel Adapter pattern as OTA sync is planned around." That file defines a real `NotificationChannelAdapter` interface (`send(message): Promise<{delivered, error?}>`) with a console-logging placeholder implementation (`ConsoleChannelAdapter`) standing in for SMS/email until a real provider (Africa's Talking, SendGrid, Postmark) is configured. So: **the pluggable-adapter architectural pattern itself is real and already applied once (notifications), and the working agreement's intent to design the OTA Channel Adapter contract from Phase 0 is honored at the data-model level (`ChannelPlatform`, `Channel`, `ReservationSource` all already treat "which platform" and "which hold source" as first-class, extensible concepts) — but a certified Booking.com/Jumia Travel API integration, and a formal `OtaChannelAdapter` TypeScript interface with multiple concrete implementations, do not exist in code yet.** This should be read as accurate today rather than assumed to still be true without checking, since it is exactly the kind of gap that gets closed incrementally.

### 2.6 Business Unit installation model

`BusinessUnitInstallation` (`backend/prisma/schema.prisma`) is the row that makes a Business Unit's presence at an Organization or Branch a real, queryable database fact rather than something inferred:

```prisma
model BusinessUnitInstallation {
  id             String                         @id @default(cuid())
  tenantId       String
  businessUnitId String
  propertyId     String?
  status         BusinessUnitInstallationStatus @default(ACTIVE)
  settings       Json?
  installedAt    DateTime                       @default(now())

  tenant   Tenant    @relation(fields: [tenantId], references: [id])
  property Property? @relation(fields: [propertyId], references: [id])

  @@unique([tenantId, businessUnitId, propertyId])
  @@index([tenantId])
  @@index([propertyId])
  @@map("business_unit_installations")
}
```

The nullable `propertyId` is the deliberate, documented **two-mode model** described at length in `businessUnitService.ts`'s comments: a row with `propertyId: null` is a **tenant-wide install** (the unit is active at every branch of the organization); a row with a concrete `propertyId` is a **property-scoped install** (active only at that one branch). These are two genuinely distinct rows that can coexist — an organization could have Restaurant installed tenant-wide while also having a property-scoped Spa install at just one branch. `isBusinessUnitActive(tenantId, businessUnitId, propertyId?)` is deliberately **strict**: called with no `propertyId`, it checks only the tenant-wide row; called with a `propertyId`, it checks only the row scoped to exactly that property, with no fallback to a tenant-wide row — a fallback would silently leak a tenant-wide unit into a property that was never actually given it, defeating the entire point of per-branch toggling.

Because a live HTTP request has to accept *either* install mode as valid ("is this unit usable right now, wherever this request is actually operating"), a second function, `isBusinessUnitActiveForRequest`, composes the strict check twice — once tenant-wide, once at the request's own property — and returns true if either matches. This is what `requireBusinessUnit` (in `businessUnitMiddleware.ts`) actually calls, and it is a genuine bug fix in its own right: before this composition existed, a unit installed *only* at one specific property (not tenant-wide) would 403 on every one of its own operational routes even though it correctly showed as active in navigation, because the old check only ever asked "is there a tenant-wide row."

Installation and entitlement are explicitly two separate axes, enforced together by `requireBusinessUnit`:

```ts
const [active, entitled] = await Promise.all([
  isBusinessUnitActiveForRequest(req.auth.tenantId, businessUnitId, propertyId),
  isBusinessUnitEntitled(req.auth.tenantId, businessUnitId),
]);
if (!entitled) { res.status(403).json({ error: `... doesn't include the "${businessUnitId}" business unit.` }); return; }
if (!active)   { res.status(403).json({ error: `... doesn't have the "${businessUnitId}" business unit installed and active.` }); return; }
```

"Entitled" comes from the separate Subscription/Entitlement system (`subscriptionService.ts`): a `Subscription` row (with a `SubscriptionPlan` capping `maxBusinessUnits`/`maxProperties`) and per-unit `Entitlement` rows answer "what is this organization *allowed* to use," while `BusinessUnitInstallation` answers "what is actually *turned on*, and where" — the schema's own comments are explicit that these are deliberately kept separate rather than conflated. Critically, `getSubscription`/`isBusinessUnitEntitled` **grandfather** any tenant with no `Subscription` row at all — every tenant that existed before the entitlement system shipped keeps working exactly as before, with no plan-based enforcement applied retroactively. Each of the ten Business Unit definition files declares its own `subscription: { tier, requiresSubscription }` — Accommodation alone is `{ tier: "core", requiresSubscription: false }` (always available, no paid add-on gate); every other unit is `{ tier: "addon", requiresSubscription: true }`.

Both `isBusinessUnitActive` and `isBusinessUnitActiveForRequest` are backed by a 30-second in-memory cache (mirroring the identical pattern used for permissions and roles), invalidated explicitly whenever an install's status changes — a deliberate latency/staleness tradeoff, justified in code comments by the fact this check runs on every single request into a gated route, while the underlying value (an Owner installing or suspending a unit) changes rarely.

### 2.7 Permissions model

Permissions are role-based and tenant-data-driven (not a hardcoded enum) via two tables: `Role` (nine system roles seeded per tenant at signup — `OWNER`, `GM`, `FRONT_DESK`, `HOUSEKEEPING`, `KITCHEN`, `LAUNDRY`, `SECURITY`, `ACCOUNTING`, `AI_SERVICE`, defined in `roleCatalog.ts`) and `RolePermission` (which `(role, resource)` pairs are granted, per tenant). `OWNER` and `AI_SERVICE` both carry `bypassesPermissionChecks: true` on their `Role` row — meaning they are never checked against the `RolePermission` table at all: an Owner can never lock themselves out of their own organization by misconfiguring the permission grid, and `AI_SERVICE` (the account backing the AI features described in Section 3) isn't a human staff member an Owner provisions through the ordinary staff form, so it stays entirely out of the configurable grid. The other seven roles are the ones an Owner can actually assign permissions to.

`hasPermission(tenantId, role, resource)` and `requirePermission(resource)` (the Express middleware wrapping it) are the enforcement points, backed by the same 30-second cache pattern as Business Unit installs. `getPermissionGrid(tenantId)` returns the full matrix — every configurable role × every resource, with granted ones flagged — which is what powers the Owner-facing Staff Permissions settings page; `setRoleResources` replaces one role's entire granted set in a single call, matching how that page submits a full grid of checkboxes at once rather than toggling rows individually.

The **per-Business-Unit permission grid** referenced in the working agreement is realized through `ResourceContribution` entries each Business Unit definition file declares in its own `resources` array — for example, Bar & Lounge declares eleven resources such as `bar.dashboard.view`, `bar.drinks.manage`, `bar.orders.view`/`bar.orders.manage`, each tagged with a `tier` of `"view"` or `"manage"`. These are self-describing metadata (which permission resources a unit's own routes gate behind) rather than something merged at runtime into the platform's central resource catalog (`permissionCatalog.ts`) — a genuinely new resource string a future Business Unit introduces still has to be added to `permissionCatalog.ts` by hand, the same way every module in this codebase always has. This mirrors the same "self-describing but not auto-merged" design already used for a unit's `NavContribution` sidebar entries (each carrying its own `roles: string[]` and optional `resource` gate) — a Business Unit definition file is the single place both its navigation visibility and its permission surface are declared, even though the actual enforcement tables live centrally.

## 3. Full tech stack

**Backend** — Node.js / TypeScript, Express 4, Prisma 5 → PostgreSQL, Redis (via `ioredis`) for the room/facility lock and the event-bus Stream. (Correction: permission, role, and Business Unit installation checks are cached in-process, via plain JS `Map` objects with a 30-second TTL — not Redis; confirmed directly in `permissionService.ts`/`businessUnitService.ts`, and `backend/src/shared/redis/` contains only `redis.ts` and `roomLock.ts`, nothing cache-related. See [`docs/technical/INFRASTRUCTURE.md`](technical/INFRASTRUCTURE.md) §2.6.) `npm` is the backend's package manager (its own `package.json`/`package-lock.json`, independent of the frontend). CI (`.github/workflows/ci.yml`) runs the backend job on **Node 22**, executing `npm ci`, `npx prisma generate` (schema-only, against a placeholder `DATABASE_URL` — never connects), and `npm run build` (a plain `tsc` compile to `dist/`).

**Frontend** — TanStack Start (Vite + React **19.2.0** + TanStack Router **1.170** + TanStack Query **5.101**, TypeScript), using **Bun** as its package manager (`bun.lock` present at `web/`, independent of the backend's npm). UI components are shadcn/ui — Radix UI primitives plus `class-variance-authority` and `tailwind-merge` — styled with Tailwind CSS (v4, via `@tailwindcss/vite`). Motion uses **GSAP** (`^3.15.0`); `framer-motion` does **not** appear in `web/package.json`'s dependencies as of this session, so the earlier open question in the project's working agreement ("confirm whether Framer Motion is actually used before deciding whether to remove it") is effectively resolved — it is not a current dependency. CI's frontend job runs on Bun (`oven-sh/setup-bun@v2`), executing `bun install --frozen-lockfile`, `bunx tsc --noEmit`, and `bun run build`.

**Integrations, and their real implementation status:**

| Integration | Status | Where |
|---|---|---|
| M-Pesa Daraja (Paybill/Till) | Implemented | `backend/src/modules/payments/mpesaClient.ts`, `paymentService.ts`, `paymentRoutes.ts`; `.env.example` carries real sandbox-shaped config (`MPESA_CONSUMER_KEY`, `MPESA_SHORTCODE`, `MPESA_PASSKEY`, `MPESA_ENVIRONMENT`) |
| Anthropic API / Gemini / Groq (LLM providers for AI features) | Implemented, provider-swappable | `backend/src/modules/ai/llmAdapter.ts` + `providers/anthropicAdapter.ts`, `geminiAdapter.ts`, `groqAdapter.ts`; selected via one env var, `LLM_PROVIDER` |
| AI Operations Intelligence (daily ops summary, housekeeping priority suggestions) | Implemented, advisory-only | `backend/src/modules/ai/aiService.ts` — see below |
| WhatsApp Business API / "AI Front Desk" | **Not implemented** — architectural intent only | Referenced only in a design-rationale code comment in `llmAdapter.ts` ("the WhatsApp AI Front Desk... call only this interface, never a specific provider's SDK directly"); no WhatsApp API client, webhook, or route exists anywhere in the codebase |
| Brevo SMTP (transactional email) | Implemented | `backend/src/shared/email/email.ts` |
| Gmail SMTP / Resend (transactional email, alternate providers) | Implemented, provider-swappable | Same file; selected via `EMAIL_PROVIDER` |
| Cloudinary (media/image uploads) | Implemented | `.env.example`'s `CLOUDINARY_*` vars; used by the media module |
| iCal/ICS OTA sync | Implemented | See Section 2.5 |
| Certified OTA APIs (Booking.com, Jumia Travel) | **Not implemented** — planned | No API client code found; `ChannelPlatform` enum anticipates it |
| KRA eTIMS (compliant receipts) | **Not implemented** — no code found | A repo-wide search for `eTIMS`/`KRA` returns no matches anywhere in `backend/src` |
| PesaPal | **Not implemented** — no code found | A repo-wide search for `PesaPal`/`pesapal` returns no matches anywhere in `backend/` |

The two AI features that actually exist today — `generateDailyOpsSummary` and `generateHousekeepingPriority` in `aiService.ts` — are both explicitly **advisory, read-only, and human-in-the-loop**: each gathers real facts from the tenant's own data (arrivals/departures, revenue, low-stock items, open maintenance, staff absences for the daily summary; room status and today's arrivals for housekeeping) via ordinary tenant-scoped Prisma queries, hands those facts as plain text to whichever LLM provider is configured, and returns generated prose. Code comments are explicit that "the model never sees raw database rows and never writes anything back — this is advisory only, the same 'never act autonomously without a human in the loop' posture" applied throughout. Both are exposed as `POST` (not `GET`) endpoints in `aiRoutes.ts` specifically because generating a real completion costs real time and, on most providers, real money, so it should only happen on a deliberate click.

## 4. Current repository status

This repository's root is `C:\Users\Administrator\Documents\Razzo Risiti Hospitality - EPIC1\web` (confirmed via `git rev-parse`/`git remote -v` in this session), on branch `epic-1-business-platform`, tracked to two remotes:

- `origin` → `github.com/fredfritz5/lux-core-suite.git` — the original repository this branch has always lived in, alongside the old `main` branch (see Section 5). Both branches, same repo.
- `razzo-stay` → `github.com/Razzo-Africa-Ltd/Razzo-Stay.git` — this branch's content pushed directly as its own primary copy, mapped to that repository's `main`.

The observable relationship between the two: `Server_Documentation.md`'s own commands (`git clone -b epic-1-business-platform https://github.com/fredfritz5/lux-core-suite.git razzo-hms-new`) show `origin`/`lux-core-suite` was the working source used to bring the new architecture onto the production server during the migration. `razzo-stay`/`Razzo-Stay` is described in that same document as "the new-architecture code pushed here directly, as its own primary copy" — i.e., a second, organization-owned home for this branch's code, separate from the original developer's personal `lux-core-suite` repository. Beyond what is stated directly in that document, this repository cannot independently confirm the full business reasoning for maintaining both (e.g., whether `Razzo-Stay` is intended to eventually become the sole remote); that should be treated as worth confirming with the project owner rather than assumed.

Repository layout at the root:

```
backend/          Node.js/TypeScript API — modular monolith, one module per domain
web/               TanStack Start frontend — guest site, owner/GM dashboard, staff apps
docs/              Server_Documentation.md (this session added PROJECT_DOCUMENTATION.md and USER_GUIDE.md here too)
scripts/deploy.sh  The routine production-deploy sequence, runnable as a script
.github/workflows/ci.yml   Backend + frontend typecheck/build CI, added this session
README.md          Repo overview, local dev setup, deploy pointer, safety rules — added this session
```

`backend/` and `web/` are independently versioned Node projects (their own `package.json`, `node_modules`, lockfile) sharing one repository and deploying together — there is intentionally no shared top-level `src/` or monorepo package manager.

**Production hosting** (facts drawn from `docs/Server_Documentation.md`'s Appendix A, which is the verified source of truth for these details — reproduced here, not re-derived):

| Item | Value |
|---|---|
| Proxmox container | `razzo-stays` (LXC, ~1GB RAM, ~20GB disk) — the server also hosts several other, unrelated containers/projects; `razzo-stays` is the only one relevant to this project |
| Live app directory | `/var/www/razzo-hms` |
| Old (pre-migration) code, kept as fallback | `/var/www/razzo-hms-old` |
| Process manager | PM2 |
| PM2 process — backend | `razzo-hms-backend` (port 4001) |
| PM2 process — frontend | `razzo-hms-frontend` (port 3000) |
| Web server | Nginx, config at `/etc/nginx/sites-enabled/` |
| Tunnel | Cloudflare Tunnel (`cloudflared.service`, systemd) — traffic reaches the server through a private tunnel to Cloudflare rather than a direct public IP; the tunnel-to-domain mapping lives in Cloudflare's own dashboard, not on the server |
| Domains | `stay.razzorisiti.com` (site + `/api/` routed to backend), `api.razzorisiti.com` (backend only) |
| Database engine | PostgreSQL, reached via `psql -h 127.0.0.1` (host must be explicit, or auth falls back to OS-identity "peer" auth) |
| Production database | `hospitality_core` |
| Database application role | `app_user` (subject to RLS; not a superuser) |

## 5. History: the split from the previous architecture

Both `main` and `epic-1-business-platform` live in the same original GitHub repository (`github.com/fredfritz5/lux-core-suite`) and share a common starting point, but diverged from there and each gained real, separate work the other does not have:

- **`main`** — the original, Accommodation-only architecture. **~39 data tables.** This was what was actually running in production (hostname `razzo-stays`, directory `/var/www/razzo-hms`) until the switchover described below.
- **`epic-1-business-platform`** — the rebuilt architecture supporting all ten independent Business Units described in Section 1, under one Organization/Branch structure. **~137 data tables** (roughly 3.5x larger, reflecting the breadth of the new Business-Unit features) — this repository, at this branch, is that codebase.

**The migration**, condensed from the full narrative in `docs/Server_Documentation.md` (sections 1–9 of that document carry every command and every incident in full):

1. **Backup first.** A full `pg_dump` of the live `hospitality_core` database was taken before anything else — after four failed attempts (wrong credentials, a malformed password from a config-parsing mistake, RLS blocking a non-superuser's full read, and a file-permission issue), the fifth attempt succeeded using the Postgres superuser to read and the ordinary user to write the file.
2. **Audit the live server, read-only.** Confirmed the server was genuinely running the expected `main` build with no drift, both PM2 processes healthy, and traffic routing (Nginx + the Cloudflare Tunnel) understood in full before planning any change.
3. **The real-data finding that changed the risk profile of the whole project.** The 39-table production database, while structurally as expected, held almost no genuine data — 3 guests, 3 reservations, 55 rooms, 4 room types, and zero rows across most operational tables (payments, suppliers, staff shifts, inventory, and more). The project owner confirmed directly that this handful of rows was test data, not real guest/business history — which meant the new system's database could be built completely fresh rather than requiring a careful record-by-record transfer.
4. **Prepare the new code.** Three fixes applied to the `epic-1-business-platform` branch itself: added Brevo SMTP support (which production's old code already used but the new architecture didn't yet), reorganized the new code's folders to match the live server's expected layout (website files in their own folder, not mixed with backend files), and corrected a leftover Vercel-shaped build output setting so the frontend would build in the plain, PM2-compatible form the server actually needed.
5. **Stand up a parallel test deployment.** The new code was cloned into a separate directory (`/var/www/razzo-hms-new`) alongside the live one, given its own disposable test database (`razzo_hms_new_test`), and its own settings file. Building the new database's structure from scratch surfaced one genuine migration-ordering gap (a step that assumed a detail already existed, true on older already-patched databases but not on a truly fresh one), which was fixed properly in the recorded migration history, not worked around.
6. **Real functional testing against the parallel deployment**, not just a visual check: real sign-up creating a genuine test organization with three Business Units active; verified Owner-level branch isolation (a second branch correctly saw only its own installed units); found and fixed a genuine staff-level branch isolation gap (the cross-branch bug described in Section 2.2, in three specific route actions that predated the branch-protection mechanism); and verified the core no-double-booking guarantee directly — a conflicting booking attempt was flatly refused by the database.
7. **The real switchover.** A fresh backup was taken immediately beforehand. Both PM2 processes were stopped (the actual downtime window), the old code moved intact to `/var/www/razzo-hms-old`, and the new code took its place at the exact path already expected — so nothing about PM2's or Nginx's configuration needed to change. Real settings (database connection, real email/payment/image credentials) were carried forward from the old code, and the frontend's real API base URL was set before building it (since TanStack Start bakes that in at build time). Replaying the new architecture's full migration history against the *real* database (not the disposable test copy) surfaced a second genuine gap — several early migrations tried to seed starter rows for every existing organization at once in a way that only worked by coincidence when there were zero organizations to seed, which is what the test copy had but the real database didn't — resolved by granting `app_user` a temporary, immediately-revoked `BYPASSRLS` privilege for the few minutes needed to complete the replay. All 105 recorded structural changes then applied cleanly, bringing the real database to its full new structure (confirmed at 143 tables). Both processes were restarted from the new code and confirmed live and working on the real public domain.

The old code remains intact and untouched at `/var/www/razzo-hms-old`, kept deliberately as a fallback; removing it for good is an explicit, later, owner-approved step once the new system has proven itself under real, everyday use — not something done automatically once the switchover completed.

## 6. Recent work (this session)

Reading `git log --oneline -20` in this repository, the most recent substantive application changes (before this session's own documentation/scaffolding work) were:

- **Room type/room management moved from the Branches page to the Rooms page** (`314afd5`). Previously, creating and editing room types and individual rooms lived inline on the Branches page — the only Business Unit managed that way, inconsistent with every other unit (Restaurant, Bar, Spa, and so on), which each manage their own catalog from their own dedicated page, scoped to whichever branch is currently selected in the sidebar. Accommodation now follows the same pattern; the Branches page instead shows a simple link into the Rooms page once a branch has Accommodation turned on. A real bug (the Branches page referencing shared page logic it no longer actually imported, which would have broken the page entirely) was caught by the TypeScript compiler before it reached production.
- **Branch deletion bug fixed** (same commit, `314afd5`). Deleting a branch with no real operational history was silently failing whenever any Business Unit had ever been activated for it — which, in practice, meant almost every branch, since turning on Accommodation is how a branch becomes usable at all. Root cause: `business_unit_installations` has a required foreign key to `Property` with the default `ON DELETE RESTRICT`, and `deleteProperty()` had never been taught to clear those rows first, unlike rooms/room types/facilities, which it already cleaned up correctly. Fixed by adding that one missing cleanup step in `backend/src/modules/tenants/propertyService.ts`, in the same place and manner as the existing ones — installation rows are config data, the same category as room types, not protected operational history.
- **A related migration-backfill fix** (`35b6b3a`), found while replaying migrations against the real production database: the original bulk `INSERT` seeding a default Accommodation install for every existing tenant at once never set the per-row `app.current_tenant_id` that RLS requires, so it only ever "worked" by coincidence against a database with zero existing tenants. Rewritten as a per-tenant `DO $$ ... LOOP` that sets the session's tenant context immediately before each tenant's own insert — the same pattern the application's own `withTenant()` uses at runtime.
- **Em dashes removed from all user-visible text** (`cb39a50`). Em dashes throughout guest-facing copy, the staff/owner dashboard, toasts, and outgoing email/SMS templates were identified as a recognizable AI-writing tell, not the impression the live product should give a guest, staff member, or owner. Rewritten to read naturally with ordinary punctuation (comma, period, colon, semicolon, parentheses) without changing meaning, across 28 files spanning business unit definitions, guest auth, notifications, permissions, and more. Code comments (never seen by an end user) were deliberately left untouched.
- **Repo scaffolding added** (`cb644cd`, plus `9ed171b` for the server documentation itself): the root `README.md`, `.github/workflows/ci.yml` (backend + frontend typecheck/build CI, described in Section 3), `scripts/deploy.sh` (the routine deploy sequence as a runnable script, mirroring `Server_Documentation.md`'s Appendix A exactly), and `.gitignore` fixes at the repo root.

This document, and a companion `docs/USER_GUIDE.md` being written in parallel, are the next additions on top of that scaffolding.

## 7. Known gaps / backlog

Confirmed directly by searching the codebase (not inferred from any external note):

- **PesaPal payment integration** — not started. No `PesaPal`/`pesapal` reference exists anywhere in `backend/`. Only M-Pesa Daraja is implemented today.
- **KRA eTIMS compliant receipts** — not started. No `eTIMS`/`KRA` reference exists anywhere in `backend/src`.
- **WhatsApp Business API / the guest-facing "AI Front Desk"** — not started as an integration. The architectural intent is real and referenced in a design-rationale comment in `llmAdapter.ts` (the LLM provider abstraction is explicitly built so a future WhatsApp Front Desk could reuse it without a rewrite), but no WhatsApp client, webhook receiver, or guest-facing conversational route exists in code. The two AI features that do exist (`aiService.ts`) are internal-staff-facing advisory tools (a daily ops summary, a housekeeping-priority suggestion), not a guest-facing channel.
- **Certified OTA APIs (Booking.com, Jumia Travel)** — not started. Only generic iCal/ICS polling exists (Section 2.5); the `ChannelPlatform` enum's specific values (`BOOKING_COM`, `AIRBNB`) exist in the schema as forward-looking data modeling, not as evidence of a working certified integration.
- **A formally-named, pluggable `ChannelAdapter` interface for OTA sync specifically** — not yet built as its own TypeScript interface with multiple implementations, unlike the equivalent, already-realized pattern in the notifications module (`NotificationChannelAdapter`). This is a real architectural gap worth flagging precisely because the working agreement calls for designing this contract early, and today's OTA code, while data-model-ready, is a single concrete ICS implementation rather than an interface with swappable backends.
- **Deploy verification, in progress as of the last recorded entry in `Server_Documentation.md`.** The three post-switchover changes (Rooms-page move, branch-deletion fix, em-dash pass) were committed, pushed, pulled onto the live server, rebuilt, and both PM2 processes restarted and stayed healthy — but that document's own status marks live click-through verification as still being confirmed directly, rather than fully closed out, as of its last entry. One log line referencing the exact database protection involved in the branch-deletion bug was seen post-restart, read by the document's author as very likely a stale record of the *original* bug being hit before the fix went live rather than a new failure, but explicitly flagged there as "being confirmed directly, live, rather than simply assumed" — worth a direct spot-check rather than treating as settled.
- No explicit architecture-audit or TODO-tracking file (a dedicated backlog document, a `TODO.md`, or similar) was found anywhere in the repository beyond the two documents already referenced (`Server_Documentation.md` and this one) — the gaps above are drawn from direct code absence, not from a stated roadmap file, so this list should not be treated as an exhaustive project backlog, only as what is honestly verifiable as "referenced as planned but not yet built."
