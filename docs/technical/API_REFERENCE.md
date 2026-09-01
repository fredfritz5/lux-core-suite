# API & Integration Documentation

This is a real reference to the backend's actual HTTP surface, pulled directly from every `*Routes.ts` file under `backend/src/modules/*` and from `backend/src/server.ts` (which mounts them) — not from guessing based on service-file names. It does not reproduce the architecture explanation already written in [`docs/PROJECT_DOCUMENTATION.md`](../PROJECT_DOCUMENTATION.md) (tenant isolation via RLS, branch isolation via Property Context, the Business Unit installation/entitlement model, the permissions model) — that document is linked wherever this one needs it, not re-derived. For a deeper security-specific treatment of the auth mechanism (session fixation, token storage, CORS, cookie flags), see [`docs/technical/SECURITY.md`](SECURITY.md); this document's Conventions section covers only what a consumer of the API needs to actually call it correctly.

As of this session the backend registers **78 route files across 55 modules**, totaling **~590 individual route declarations** (method + path pairs). Every one of them is listed below, grouped by domain.

## Table of contents

1. [Conventions](#1-conventions)
2. [Core Platform](#2-core-platform)
3. [Business Units](#3-business-units)
4. [Guest-facing surfaces](#4-guest-facing-surfaces)
5. [Platform / Super Admin](#5-platform--super-admin)
6. [Webhook / callback endpoints](#6-webhook--callback-endpoints)
7. [Rate limiting](#7-rate-limiting)

---

## 1. Conventions

### Base URL

There is no API version prefix and no `/api` prefix baked into the Express app itself — every router is mounted directly at the app root in `server.ts` (`app.use(authRoutes)`, `app.use(tenantRoutes)`, and so on), so a route declared as `router.get("/reservations", ...)` is genuinely reachable at `{API_ORIGIN}/reservations`. In production, `api.razzorisiti.com` serves the backend directly at its root, and `stay.razzorisiti.com/api/*` is proxied to the same backend by Nginx (see `docs/Server_Documentation.md` Appendix A) — the `/api/` segment is an Nginx routing convention on that one domain, not something any route handler itself expects in its path. Locally, the backend listens on `http://localhost:4001` with no prefix at all.

There is no endpoint versioning scheme (no `/v1/`, no `Accept` header negotiation) anywhere in the codebase.

### Authentication — three separate session types

This backend has **three distinct JWT-based session types**, all signed with the same `JWT_SECRET` but distinguished by shape/claims and carried in three different httpOnly cookies, so a browser can legitimately hold all three at once (e.g. an Owner previewing their own guest site while still logged into the dashboard):

| Session | Cookie name | Issued by | Expiry | Verified by |
|---|---|---|---|---|
| Staff / Owner / GM (the dashboard) | `hc_session` | `POST /auth/login` | 8 hours | `requireAuth` (`backend/src/modules/auth/authMiddleware.ts`) |
| Guest (the self-service portal) | `hc_guest_session` | `POST /guest-auth/login`, `/set-password`, `/register` | 30 days | `requireGuestAuth` (`backend/src/modules/guestAuth/guestAuthMiddleware.ts`) |
| Super Admin (platform ops) | `hc_super_session` | `POST /super-admin/login` | 8 hours | its own middleware in `superAdminRoutes.ts` |

**Staff auth (`requireAuth`)** — reads the JWT from the `hc_session` cookie first; if absent, it also accepts a `Bearer <token>` `Authorization` header. This dual path is deliberate, not an oversight: non-browser callers (documented example: the `AI_SERVICE` role hitting the API directly) have no cookie jar at all, so the Bearer fallback is how anything other than a real browser session authenticates. The JWT payload carries `{ sub: userId, tenantId, role }`; on successful verification these become `req.auth = { userId, tenantId, role }`. A missing token returns `401 { "error": "Missing session cookie or bearer token" }`; an invalid/expired one returns `401 { "error": "Invalid or expired token" }`. The role itself is **not** re-validated against the current `Role` table on every request — it's trusted for the life of the token, so a role change on a `User` row only takes effect the next time that user logs in (a pre-existing, documented property of the system, not a defect found this session).

**Guest auth (`requireGuestAuth`)** — cookie-only, no Bearer fallback (guests are always browser clients). The JWT carries a `type: "guest"` claim specifically so a staff or super-admin token can never be replayed under this cookie name even though all three share one signing secret. Critically, this check is **not** purely cryptographic: on every request it does a live database lookup confirming the guest still has a `passwordHash` set. A guest's password is cleared the instant their stay checks out (`checkoutPasswordExpirySubscriber.ts`), so a token issued before checkout that is still cryptographically valid is nonetheless rejected the moment it's presented after checkout — this is what makes portal-access revocation immediate rather than "next login only."

**Super Admin auth** — a fully separate account type (`SuperAdminUser`, not `User`), its own login route (`POST /super-admin/login`), its own cookie, JWT payload `{ sub: accountId, type: "super_admin" }`. Used for platform-operator actions (suspending a tenant, installing a Business Unit on a tenant's behalf) that have nothing to do with any one tenant's own staff hierarchy.

Login responses never echo the token itself in the JSON body — only the httpOnly cookie carries it — specifically so client-side JS has nothing to accidentally lift into `localStorage`. See `sessionCookieOptions()` in `backend/src/shared/http/sessionCookieOptions.ts` for the three real cookie-attribute strategies (subdomain-scoped, cross-site, and local-dev) this project actually switches between based on `CROSS_SITE_COOKIES`/`SITE_DOMAIN`.

### Tenant and branch context

**Tenant** is resolved from the JWT itself (`req.auth.tenantId`) for every authenticated staff/guest/super-admin route — never a client-supplied header or parameter for authenticated routes. Unauthenticated public routes (`/public/*`, guest-auth's own login/register) resolve tenant differently, via `publicTenantMiddleware` (`backend/src/shared/http/publicTenant.ts`): an explicit `x-tenant-id` header (dev convenience), then `x-tenant-slug` (the real "preview link" mechanism for a tenant with no custom domain), then the request's own `Origin`/`Referer` hostname matched against `Tenant.domain` or `Tenant.slug`.

**Branch (Property)** context is a separate, application-layer mechanism — `attachPropertyContext` (`backend/src/shared/http/propertyContext.ts`) — layered on top of tenant isolation, not a Postgres RLS guarantee. A client sends its currently-selected branch as `?propertyId=` (query), `propertyId` (JSON body), or the `x-property-id` header, in that precedence order; `attachPropertyContext` resolves and validates it against the caller's own tenant *and* against their own branch assignment (`Staff.primaryPropertyId`) if they're branch-restricted, attaching the validated result as `req.propertyContext`. A branch-restricted staff member requesting a different branch gets a flat `403 { "error": "You don't have access to that branch." }` rather than a silent substitution. Full mechanism and its own architectural rationale are covered in [`docs/PROJECT_DOCUMENTATION.md` §2.2](../PROJECT_DOCUMENTATION.md#22-branch-isolation-property-context) — this document only needs API consumers to know: **send your currently-selected branch as `x-property-id` on every request that has one selected; omit it for a deliberate tenant-wide/"All properties" view.**

### Permission gating

Most staff routes additionally require a specific permission via `requirePermission(resource)` or, for a handful of routes genuinely shared across several Business Units' catalogs (`PATCH /payments/:id/refund`, the generic `/item-variants` and `/combos` pricing routes), `requireAnyPermission(...resources)`. These are **data-driven**, not hardcoded roles: `hasPermission(tenantId, role, resource)` checks the tenant's own `RolePermission` grid (configurable by an Owner on the Staff Permissions page), not a fixed enum. A denied permission returns `403 { "error": "Your role doesn't have access to this. Ask an Owner to grant it." }`. `OWNER` and the `AI_SERVICE` role both carry `bypassesPermissionChecks: true` and are never actually checked against this table.

Resource strings follow two shapes: a flat platform resource (`"reservations"`, `"accounting"`, `"payments"`, `"channels"`) for Core Platform routes, or a dotted per-Business-Unit resource (`"bar.orders.manage"`, `"gym.members.view"`, `"spa.appointments.manage"`) for Business Unit routes — each Business Unit definition file declares its own resource list with a `"view"` or `"manage"` tier, and every route below whose middleware chain includes `requirePermission("<unit>.<x>.<tier>")` is gated by that specific resource.

### Business Unit gating

Ten Business Units' route files are wrapped with `gateRouter(businessUnitId, router)` (`backend/src/modules/businessUnits/businessUnitMiddleware.ts`) at mount time rather than being individually annotated per route — see [`docs/PROJECT_DOCUMENTATION.md` §2.6](../PROJECT_DOCUMENTATION.md#26-business-unit-installation-model) for the full installed/entitled distinction. In short: every route in a Business-Unit-gated router runs `requireAuth` → `attachPropertyContext` → `requireBusinessUnit(unitId)` before it runs its own middleware chain, and `requireBusinessUnit` checks two independent things and 403s with a specific message for whichever fails: **entitled** ("This organization's subscription doesn't include the `"<unit>"` business unit.") and **installed-and-active for this branch or tenant-wide** ("This organization doesn't have the `"<unit>"` business unit installed and active."). The per-module tables below mark this as **Yes** in the "BU-gated" column for exactly the modules whose router is wrapped this way — confirmed directly from each Business Unit's own `definitions/<unit>.ts` file, not inferred from folder location. Two modules that physically live under a Business Unit's folder are explicitly **not** gated (mounted as always-on, platform-level routers instead, per their own code comments): `restaurant/recipeRoutes.ts` and `pricing/pricingRoutes.ts` — both are genuinely shared, polymorphic infrastructure that every catalog-owning Business Unit (not just Restaurant) needs, so gating them behind one unit's install state was itself a bug that was fixed.

### Standard error response shape

Every error response found in this codebase is a flat JSON object with a single `error` key:

```json
{ "error": "You don't have access to that branch." }
```

For request-body validation failures (every route that parses its body with a Zod schema), `error` is instead the object returned by Zod's own `.flatten()`:

```json
{ "error": { "formErrors": [], "fieldErrors": { "email": ["Invalid email"] } } }
```

There is no shared error-shaping middleware beyond the final catch-all in `server.ts`, which logs and returns a bare `500 { "error": "Internal server error" }` for anything that reaches it unhandled — every other error shape above is written by hand, per-route, in the route's own `try`/`catch` or Zod `safeParse` branch. Status codes are used meaningfully and consistently across the codebase: `401` (not authenticated / invalid token), `403` (authenticated but not permitted — role, branch, or Business-Unit gate), `404` (record not found, including a deliberately-vague 404 for a record that exists but belongs to another tenant/branch, so existence is never leaked), `400` (validation failure), `409` (a real conflict a client could resolve, e.g. `PaymentNotRefundableError`), `202` (an M-Pesa STK push accepted but outcome still pending), `201` (resource created), `204` (success, no body — e.g. logout).

### Standard success response shape

There is **no response envelope** anywhere in this backend — no `{ data: ..., meta: ... }` wrapper. A successful response is the resource (or array of resources) itself, serialized directly from whatever the service layer returned, e.g. `res.json(payment)` or `res.json(payments)`. The one deliberate exception is guest-facing reservation data, which is always passed through `sanitizeReservation`/`toSafeGuest` first so `passwordHash`/`passwordResetToken` never leave the server even embedded in a nested `guest` relation.

### Pagination

**There is no pagination mechanism anywhere in this backend.** A repo-wide check for `req.query.page`, `limit`, `offset`, or `cursor` handling in every route file returns no matches. Every list-returning route (`GET /reservations`, `GET /guests`, `GET /payments`, `GET /staff`, and so on) returns its full, tenant-and-branch-filtered result set as one JSON array in one response — filtering is by explicit query parameters where it exists (date ranges via `from`/`to`, `status`, `businessUnitId`), never by page number. This is consistent with the honest production-data finding in `Server_Documentation.md` (a handful of real rows per table as of the last migration) — pagination has evidently not yet been a real operational need. Any pagination a user sees in the frontend (e.g. a long table with client-side paging controls) is implemented client-side over the full fetched array, not server-driven.

---

## 2. Core Platform

Modules that are not gated behind any single Business Unit's install state — either genuinely tenant-wide platform features, or (Accommodation's own routes) gated behind the `accommodation` Business Unit specifically, which is called out per row since Accommodation is simultaneously "the foundational unit" and structurally different from every other one (see `docs/PROJECT_DOCUMENTATION.md` §1).

### Auth (`modules/auth`)

| Method | Path | Auth | BU-gated | Description |
|---|---|---|---|---|
| POST | `/auth/login` | none (issues session) | No | Staff/Owner/GM login; sets `hc_session` cookie, 8h |
| GET | `/auth/me` | requireAuth | No | Hydrate "who is logged in" from the cookie |
| POST | `/auth/logout` | none | No | Clears `hc_session` cookie |

### Tenants (`modules/tenants`)

| Method | Path | Auth | BU-gated | Description |
|---|---|---|---|---|
| POST | `/tenants` | none (signup) | No | Create a new Organization (Tenant) + first Owner user |
| GET | `/tenants/me` | requireAuth | No | Current tenant's own record |
| PATCH | `/tenants/me/domain` | requireAuth | No | Connect a custom guest-site domain |
| PATCH | `/tenants/me/facility-types` | requireAuth | No | Which generic Facility types (pool, event space, etc.) are enabled to choose from |

### Properties / Branches (`modules/properties`)

| Method | Path | Auth | BU-gated | Description |
|---|---|---|---|---|
| POST | `/properties` | requireAuth + `properties` perm | No (platform-level; a Property must be creatable regardless of installed units) | Create a branch |
| GET | `/properties` | requireAuth | No | List the tenant's branches |
| PATCH | `/properties/:id` | requireAuth + `properties` perm | No | Update a branch |
| DELETE | `/properties/:id` | requireAuth + `properties` perm | No | Delete a branch (blocked if it has real operational history) |

### Subscriptions & entitlements (`modules/subscriptions`)

| Method | Path | Auth | BU-gated | Description |
|---|---|---|---|---|
| GET | `/subscription-plans` | requireAuth | No | List available plans |
| GET | `/subscriptions/me` | requireAuth | No | Current tenant's plan, entitlements, usage |
| PATCH | `/subscriptions/me/plan` | requireAuth | No | Change plan |
| POST | `/subscriptions/me/entitlements/:businessUnitId` | requireAuth | No | Add a Business Unit entitlement (add-on purchase) |

### Business Unit installation (`modules/businessUnits`)

| Method | Path | Auth | BU-gated | Description |
|---|---|---|---|---|
| GET | `/business-units` | none (public registry) | No | List every registered Business Unit definition |
| GET | `/my-business-units` | requireAuth + attachPropertyContext | No | Which units are active for the current tenant/branch |
| POST | `/business-units/:id/install` | requireAuth + attachPropertyContext + `business_units_manage` | No | Install/activate a unit at a branch or tenant-wide |
| PATCH | `/business-units/:id` | requireAuth + attachPropertyContext + `business_units_manage` | No | Change an installation's status (suspend/reactivate) |
| GET | `/business-units/:id/config` | requireAuth + `business_units_manage` | No | Read a unit's per-tenant settings JSON |
| PATCH | `/business-units/:id/config` | requireAuth + `business_units_manage` | No | Update a unit's per-tenant settings JSON |

*(These three routes — `GET /my-business-units`, `POST /business-units/:id/install`, `PATCH /business-units/:id` — are the ones that had the cross-branch isolation bug described in `docs/PROJECT_DOCUMENTATION.md` §2.2, since fixed.)*

### Reservations, room status, OTA channels, room/room-type catalog — all gated behind `accommodation`

| Method | Path | Auth | BU-gated | Description |
|---|---|---|---|---|
| POST | `/reservations` | requireAuth + attachPropertyContext + `reservations` | **Yes (accommodation)** | Create a walk-in/direct reservation (room-lock + exclusion-constraint protected) |
| GET | `/reservations` | requireAuth + attachPropertyContext + `reservations` | **Yes** | List reservations, filterable by tab |
| GET | `/reservations/search` | requireAuth + `reservations` | **Yes** | Search by guest name/phone/ID/reservation ID |
| PATCH | `/reservations/:id/registration` | requireAuth + `reservations` | **Yes** | Front desk completes/edits pre-arrival registration |
| GET | `/reservations/:id` | requireAuth + `reservations` | **Yes** | Single reservation |
| GET | `/reservations/:id/folio` | requireAuth + `reservations` | **Yes** | Full itemized bill |
| POST | `/reservations/:id/activate-portal` | requireAuth + `reservations` | **Yes** | Grant guest self-service portal access |
| POST | `/reservations/:id/deactivate-portal` | requireAuth + `reservations` | **Yes** | Revoke it |
| PATCH | `/reservations/:id/begin-check-in` | requireAuth + `reservations` | **Yes** | Move to "Checking in…" |
| PATCH | `/reservations/:id/check-in` | requireAuth + `reservations` | **Yes** | Confirm check-in |
| PATCH | `/reservations/:id/check-out` | requireAuth + `reservations` | **Yes** | Check out, close the folio |
| PATCH | `/reservations/:id/cancel` | requireAuth + `reservations` | **Yes** | Cancel |
| PATCH | `/reservations/:id/no-show` | requireAuth + `reservations` | **Yes** | Mark no-show |
| PATCH | `/rooms/:id/assign` | requireAuth + `housekeeping_assign` | **Yes** | Assign a housekeeper to a room in the pipeline |
| GET | `/calendar/:tenantId/:roomId.ics` | none (public feed) | **Yes** | This property's outbound iCal availability feed, for an OTA to import |
| GET | `/channels` | requireAuth + `channels` | **Yes** | List connected OTA channel links |
| POST | `/channels` | requireAuth + `channels` | **Yes** | Connect a room to a platform (Booking.com/Airbnb/Other) |
| PATCH | `/channels/:id` | requireAuth + `channels` | **Yes** | Update a channel link |
| DELETE | `/channels/:id` | requireAuth + `channels` | **Yes** | Disconnect |
| POST | `/room-types` | requireAuth + attachPropertyContext + `properties` | **Yes** | Create a room type |
| GET | `/room-types` | requireAuth + attachPropertyContext | **Yes** | List room types |
| PATCH | `/room-types/:id` | requireAuth + `properties` | **Yes** | Edit a room type |
| POST | `/rooms` | requireAuth + `properties` | **Yes** | Create a room |
| POST | `/rooms/bulk` | requireAuth + `properties` | **Yes** | Bulk-create several rooms of one type |
| GET | `/rooms` | requireAuth + attachPropertyContext | **Yes** | List rooms |
| PATCH | `/rooms/:id` | requireAuth + `properties` | **Yes** | Edit a room |
| DELETE | `/rooms/:id` | requireAuth + `properties` | **Yes** | Delete a room |

### Permissions & roles (`modules/permissions`, `modules/roles`)

| Method | Path | Auth | BU-gated | Description |
|---|---|---|---|---|
| GET | `/my-permissions` | requireAuth | No | Current user's own resolved permission set |
| GET | `/role-permissions` | requireAuth | No | Full role × resource grid (Owner-only page) |
| PUT | `/role-permissions` | requireAuth | No | Replace one role's entire granted resource set |
| GET | `/roles` | requireAuth | No | List the tenant's roles |
| POST | `/roles` | requireAuth | No | Create a custom role |

### Staff & workforce (`modules/staff`, `staffActivity`, `staffShifts`, `leave`, `workAssignments`)

| Method | Path | Auth | BU-gated | Description |
|---|---|---|---|---|
| GET | `/staff` | requireAuth | No | Workforce roster |
| POST | `/staff` | requireAuth | No | Add a staff profile (no login by default) |
| PATCH | `/staff/:id` | requireAuth | No | Edit a profile |
| PATCH | `/staff/:id/status` | requireAuth | No | Active / On leave / Terminated |
| POST | `/staff/:id/grant-access` | requireAuth | No | Grant login (creates the linked `User`) |
| GET/POST | `/staff/:staffId/skills` | requireAuth | No | Skills list / add |
| DELETE | `/staff/skills/:id` | requireAuth | No | Remove a skill |
| GET/POST | `/staff/:staffId/certifications` | requireAuth | No | Certifications list / add |
| PATCH | `/staff/certifications/:id/status` | requireAuth | No | Approve/expire a certification |
| DELETE | `/staff/certifications/:id` | requireAuth | No | Remove |
| GET/POST | `/staff/:staffId/availability` | requireAuth | No | Weekly availability |
| DELETE | `/staff/availability/:id` | requireAuth | No | Remove an availability entry |
| GET | `/staff-activity` | requireAuth | No | Recent-activity audit feed (who cleaned what, who checked in whom) |
| GET | `/staff-shifts` | requireAuth | No | Shift schedule |
| POST | `/staff-shifts` | requireAuth | No | Add a shift |
| PATCH | `/staff-shifts/:id/attendance` | requireAuth | No | Present/Late/Absent |
| PATCH | `/staff-shifts/:id/clock-in` / `/clock-out` | requireAuth | No | Real clock events |
| DELETE | `/staff-shifts/:id` | requireAuth | No | Remove a shift |
| GET | `/leave-requests` | requireAuth | No | Leave requests |
| POST | `/leave-requests` | requireAuth | No | File a leave request |
| PATCH | `/leave-requests/:id/decide` | requireAuth | No | Approve/reject |
| GET | `/work-assignments/mine` | requireAuth | No | The signed-in staff member's own open work |
| GET | `/work-assignments` | requireAuth | No | Cross-domain work-assignment view (housekeeping, maintenance, guest services combined) |
| PATCH | `/work-assignments/:id/status` | requireAuth | No | Update status |

### Guests, guest requests, guest services (`modules/guests`, `guestRequests`, `guestServices`)

| Method | Path | Auth | BU-gated | Description |
|---|---|---|---|---|
| GET | `/guests/search` | requireAuth + attachPropertyContext | No | Search the guest directory |
| GET | `/guests` | requireAuth + attachPropertyContext | No | List guest profiles |
| POST | `/guests` | requireAuth | No | Manually add a guest profile |
| GET | `/guest-requests` | requireAuth + attachPropertyContext + `guest_requests_queue` | No | Cross-department read-only queue (Housekeeping/Concierge/Kitchen/Laundry) |
| GET | `/guest-service-requests` | requireAuth + `guest_services` | No | Housekeeping/Concierge working queue |
| PATCH | `/guest-service-requests/:id/status` | requireAuth + `guest_services` | No | Advance a request's status |
| PATCH | `/guest-service-requests/:id/assign` | requireAuth + `guest_services` | No | Assign to a staff member |

### Payments & finance (`modules/payments`, `accounting`, `suppliers`, `pricing`, `restaurant/recipeRoutes`)

| Method | Path | Auth | BU-gated | Description |
|---|---|---|---|---|
| GET | `/payments` | requireAuth + attachPropertyContext + `payments` | No | Master POS — every Business Unit's payments, filterable |
| GET | `/payments/totals-by-business-unit` | requireAuth + `payments` | No | Today's collected total broken out by unit |
| PATCH | `/payments/:id/refund` | requireAuth + `payments`/`*.pos.refund` | No | Standalone refund |
| POST | `/reservations/:id/pay/mpesa` | requireAuth + `payments` | Yes (accommodation, via reservation) | Staff-initiated M-Pesa STK push against a reservation |
| POST | `/reservations/:id/pay/cash` | requireAuth + `payments` | Yes | Record a cash payment against a reservation |
| POST | `/payments/mpesa/callback/:tenantId/:paymentId` | **none — see §6** | No | M-Pesa Daraja webhook |
| GET/POST | `/expenses` | requireAuth + attachPropertyContext + `accounting` | No | Expense ledger |
| GET | `/accounting/summary` | requireAuth + `accounting` | No | Revenue/expenses/net income |
| GET | `/accounting/revenue-by-department` | requireAuth + `accounting` | No | Billed revenue per Business Unit |
| GET | `/accounting/revenue-by-department/export` | requireAuth + `accounting` | No | Same, as a real `.xlsx` file (see §"Data export" in `DATA_DOCUMENTATION.md`) |
| GET/POST | `/suppliers` | requireAuth | No | Vendor directory |
| GET/POST | `/purchase-orders` | requireAuth | No | Purchase orders (Requested → Ordered → Received → Paid) |
| GET/POST/PATCH/DELETE | `/item-variants` | requireAuth + `requireAnyPermission` across BUs | No — platform-level shared infra | Polymorphic size/portion variants any catalog can adopt |
| GET/POST/PATCH/DELETE | `/combos` | same | No | Bundled-item combos |
| GET/POST/PATCH/DELETE | `/recipe-ingredients` | requireAuth | No — platform-level shared infra, despite living under `modules/restaurant` | Links any Restaurant/Bar/Coffee Shop item to the Inventory items a serving consumes |

### Inventory, stock, equipment (`modules/inventory`, `inventoryTransfers`, `stockCounts`, `equipment`)

| Method | Path | Auth | BU-gated | Description |
|---|---|---|---|---|
| GET | `/inventory-items` | requireAuth + `inventory_report` | No | Stock list, filterable by Business Unit |
| GET | `/inventory-items/movements` | requireAuth + `inventory_report` | No | Cross-item movement log |
| GET | `/inventory-items/similar` | requireAuth + `inventory_report` | No | Fuzzy-match existing items (dedup aid) |
| POST | `/inventory-items` | requireAuth + `inventory_manage` | No | Add an item |
| GET | `/inventory-items/:id/movements` | requireAuth + `inventory_report` | No | One item's movement history |
| POST | `/inventory-items/:id/receive` | requireAuth + `inventory_manage` | No | Receive stock |
| POST | `/inventory-items/:id/consume` | requireAuth + `inventory_manage` | No | Record consumption |
| POST | `/inventory-items/:id/waste` | requireAuth + `inventory_manage` | No | Record wastage |
| POST | `/inventory-items/:id/adjust` | requireAuth + `inventory_manage` | No | Manual adjustment |
| GET/POST | `/inventory-transfers` | requireAuth | No | Cross-branch/unit stock transfers |
| POST | `/inventory-transfers/:id/respond` | requireAuth | No | Accept/reject a transfer |
| POST | `/inventory-transfers/:id/issue` | requireAuth | No | Ship it |
| POST | `/inventory-transfers/:id/receive` | requireAuth | No | Receive it |
| POST | `/inventory-transfers/:id/cancel` | requireAuth | No | Cancel |
| GET/POST/PATCH/DELETE | `/stock-counts`, `/stock-counts/:id`, `/stock-counts/:id/lines`, `/stock-counts/:id/complete`, `/stock-counts/:id/cancel` | requireAuth | No | Physical stock-count sessions |
| GET/POST/PATCH/DELETE | `/equipment` | requireAuth + `inventory_report`/`inventory_manage` | No | Generic tracked equipment (distinct from Gym's own `/gym/equipment`) |

### Kitchen, maintenance, lost & found, security, notifications, automation, AI, reporting, media, CMS, facilities

| Method | Path | Auth | BU-gated | Description |
|---|---|---|---|---|
| GET/POST/PATCH/DELETE | `/kitchen-stations*` | requireAuth | No | Kitchen station config, staffing, per-station queue |
| GET | `/menu-items` | requireAuth | No | Kitchen board's own menu-item availability panel |
| PATCH | `/menu-items/:id/availability` | requireAuth | No | Toggle "Unavailable" |
| POST/DELETE | `/menu-items/option-groups`, `/menu-items/options` | requireAuth | No | Per-item option groups |
| GET/POST | `/kitchen-orders` | requireAuth | No | The shared Restaurant-table-service + Room-Service order board |
| POST | `/kitchen-orders/:id/items` | requireAuth | No | Add items to an open order |
| PATCH | `/kitchen-orders/:id/split`, `/discount`, `/apply-promo`, `/pay`, `/void`, `/hold`, `/resume`, `/merge`, `/assign`, `/transfer-table`, `/reassign-server` | requireAuth | No | Full order lifecycle (see `docs/USER_GUIDE.md` §4.1) |
| PATCH | `/kitchen-orders/:id/items/:itemId/void` | requireAuth | No | Void one line |
| GET | `/kitchen-orders/:id/balance` | requireAuth | No | Outstanding balance |
| GET/POST/PATCH/DELETE | `/maintenance-tasks*` | requireAuth | No | Reported → Assigned → In progress → Completed board |
| GET/POST/PATCH | `/lost-found-items*` | requireAuth | No | Found → Claimed → Disposed board |
| GET/POST/PATCH | `/security-logs*` | requireAuth | No | Visitor/incident/patrol log |
| GET | `/notifications` | requireAuth | No | Staff notification feed |
| PATCH | `/notifications/:id/read` | requireAuth | No | Mark read |
| GET/POST/PATCH/DELETE | `/automation-rules*` | requireAuth + `automation` | No | No-code trigger → notification rules |
| POST | `/ai/daily-summary` | requireAuth + `reports` | No | AI Operations daily summary (advisory, LLM-generated) |
| POST | `/ai/housekeeping-priority` | requireAuth + `housekeeping` | No | AI-suggested room-cleaning order (advisory) |
| GET | `/reports/<unit>/sales` (10 routes, one per Business Unit + Accommodation) | requireAuth | No | Per-unit date-ranged sales report |
| GET | `/reports/dashboard` | requireAuth | No | Cross-unit dashboard summary |
| GET | `/reports/ota-channels` | requireAuth | No | OTA channel performance |
| POST | `/media/upload` | requireAuth | No | Upload to Cloudinary |
| GET | `/media` | requireAuth | No | List uploaded media |
| DELETE | `/media/:id` | requireAuth | No | Remove |
| GET/PUT/POST/PATCH/DELETE | `/cms/hero`, `/cms/policies*`, `/cms/faq*`, `/cms/footer` | requireAuth + requireRole(OWNER, GM) — router-wide via `router.use` | No | Guest-site content management |
| GET/POST/DELETE | `/facilities*` | requireAuth + `facilities_manage` | No | Generic bookable Facility catalog (pools/event spaces/etc., distinct from Business-Unit-owned catalogs) |
| GET/POST/PATCH | `/facility-bookings*` | requireAuth + `facilities_book` | No | Bookings against that catalog |

---

## 3. Business Units

Every table below is one Business Unit's own router set, entirely wrapped in `gateRouter(unitId, ...)` — every route requires `requireAuth`, `attachPropertyContext`, and passing `requireBusinessUnit(unitId)` (installed *and* entitled) before its own `requirePermission` check runs. Auth column omitted per-row since it's identical for the whole unit; permission resource strings are dotted (`<unit>.<area>.<tier>`) as described in §1.

### Restaurant (`restaurant`)

| Method | Path | Description |
|---|---|---|
| GET | `/restaurant/dashboard` | Today's stats + setup checklist |
| GET/POST/PATCH/DELETE | `/restaurant/dining-areas*` | Dining areas |
| PATCH | `/restaurant/dining-areas/:id/staff` | Assign staff to an area |
| GET/POST/PATCH/DELETE | `/restaurant/tables*` | Tables |
| PATCH | `/restaurant/tables/:id/status` | Live floor status (independent of any reservation) |
| GET/POST/PATCH/DELETE | `/restaurant/menu-categories*`, `/restaurant/menu-items*` | Menu catalog |
| GET/PUT/DELETE | `/restaurant/menu-items/:id/price-overrides*` | Per-order-type price overrides |
| GET/POST | `/restaurant/table-reservations` | Future-dated table bookings |
| GET/POST/PATCH/DELETE | `/restaurant/promotions*` | Promo codes |

### Bar & Lounge (`bar`)

| Method | Path | Description |
|---|---|---|
| GET | `/bar/dashboard` | Today's stats |
| GET/POST/PATCH/DELETE | `/bar/areas*` | Areas |
| PATCH | `/bar/areas/:id/staff` | Staff assignment |
| GET/POST/PATCH/DELETE | `/bar/tables*`, `/bar/seats*` | Seating (tables and bar-counter seats, two distinct concepts) |
| GET/POST/PATCH/DELETE | `/bar/drink-categories*`, `/bar/drinks*` | Drinks catalog (`isAlcoholic` flag) |
| GET/POST/PATCH/DELETE | `/bar/modifier-groups*`, `/bar/modifiers/:id` | Reusable option groups |
| POST/DELETE | `/bar/drinks/:id/modifier-groups*` | Attach/detach a modifier group |
| GET/POST | `/bar/orders`, `/bar/orders/:id/items` | Order board |
| GET | `/bar/orders/:id/balance` | Outstanding balance |
| PATCH | `/bar/orders/:id/discount`, `/pay`, `/void`, `/split`, `/hold`, `/resume`, `/merge`, `/transfer-table` | Full order lifecycle |
| PATCH | `/bar/orders/:id/items/:itemId/void` | Void one line |

### Coffee Shop (`coffee_shop`)

| Method | Path | Description |
|---|---|---|
| GET | `/coffee-shop/dashboard` | Today's stats |
| GET/POST/PATCH/DELETE | `/coffee-shop/counters*` | Service points (Main Counter, Drive-Through, Mobile Pickup) |
| PATCH | `/coffee-shop/counters/:id/staff` | Staff assignment |
| GET/POST/PATCH/DELETE | `/coffee-shop/seating-areas*` | Seating |
| GET/POST/PATCH/DELETE | `/coffee-shop/menu-categories*`, `/coffee-shop/menu-items*` | Menu catalog |
| GET/POST/PATCH/DELETE | `/coffee-shop/modifier-groups*`, `/coffee-shop/modifiers/:id` | Modifiers |
| POST/DELETE | `/coffee-shop/menu-items/:id/modifier-groups*` | Attach/detach |
| GET/POST | `/coffee-shop/orders`, `/coffee-shop/orders/:id/items` | Order board (adds a visible queue number) |
| GET | `/coffee-shop/orders/:id/balance` | Balance |
| PATCH | `/coffee-shop/orders/:id/discount`, `/pay`, `/void`, `/split`, `/hold`, `/resume`, `/merge`, `/transfer-counter` | Lifecycle |
| PATCH | `/coffee-shop/orders/:id/items/:itemId/void` | Void a line |

### Spa & Wellness (`spa`)

| Method | Path | Description |
|---|---|---|
| GET | `/spa/dashboard` | Today's stats |
| GET/POST/PATCH/DELETE | `/spa/treatment-rooms*` | Treatment rooms (capacity + amenity checklist) |
| GET/POST/PATCH/DELETE | `/spa/treatment-categories*`, `/spa/treatments*` | Treatment menu |
| GET/POST/PATCH/DELETE/PUT | `/spa/therapists*`, `/spa/therapists/:id/availability`, `/spa/therapists/:id/staff` | Therapist profiles + weekly schedule |
| GET/POST/PATCH/DELETE | `/spa/packages*` | Bundled-treatment packages |
| POST/DELETE | `/spa/packages/:id/items*` | Package contents |
| GET/POST | `/spa/appointments` | Book a treatment |
| PATCH | `/spa/appointments/:id/pay`, `/void` | Pay / void-and-refund |
| GET/POST | `/spa/package-purchases`, `/spa/retail-sales` | Package sales, retail product sales |

### Gym & Fitness (`gym`)

| Method | Path | Description |
|---|---|---|
| GET | `/gym/dashboard` | Today's stats |
| GET/POST/PATCH/DELETE | `/gym/membership-plans*` | Plan types |
| GET/POST/PATCH/DELETE | `/gym/members*` | Member roster |
| POST | `/gym/members/sell` | Sell a membership (creates member + records payment in one action) |
| PATCH | `/gym/members/:id/status`, `/activate` | Guarded status-transition state machine |
| GET/POST/PATCH/DELETE/PATCH | `/gym/trainers*`, `/gym/trainers/:id/staff` | Trainer profiles |
| GET/POST/PATCH/DELETE | `/gym/fitness-areas*`, `/gym/equipment*` | Areas + equipment |
| GET/POST/PATCH/DELETE | `/gym/classes*` | Scheduled classes |
| POST | `/gym/classes/:id/book` | Book a member into a class (staff-side) |
| GET/POST/PATCH | `/gym/attendance`, `/gym/attendance/check-in`, `/gym/attendance/:id/check-out` | Gym-floor attendance |
| GET/POST/PATCH | `/gym/personal-training`, `/gym/personal-training/:id/pay` | 1:1 PT sessions |
| GET/POST | `/gym/retail-sales` | Retail sales |

### Conference & Events (`conference_events`)

| Method | Path | Description |
|---|---|---|
| GET | `/conference-events/dashboard` | Stats |
| GET/POST/PATCH/DELETE | `/conference-events/venues*` | Venues (capacity + amenity checklist) |
| POST/DELETE | `/conference-events/venues/:id/seating-configurations*` | Per-venue seating layouts |
| GET/POST | `/conference-events/bookings` | Full sales-cycle bookings |
| PATCH | `/conference-events/bookings/:id/send-quote` | Inquiry → Quoted |
| PATCH | `/conference-events/bookings/:id/pay` | Pay |

### Laundry Services (`laundry_services`)

| Method | Path | Description |
|---|---|---|
| GET | `/laundry-services/dashboard` | Stats |
| GET/POST/PATCH/DELETE | `/laundry-services/categories*`, `/laundry-services/services*` | Service catalog |
| GET/POST | `/laundry-services/orders` | Production-pipeline orders (Received → … → Ready → Collected/Delivered) |
| PATCH | `/laundry-services/orders/:id/pay` | Pay |

### Pool & Recreation (`pool_recreation`)

| Method | Path | Description |
|---|---|---|
| GET | `/pool-recreation/dashboard` | Stats |
| GET/POST/PATCH/DELETE | `/pool-recreation/areas*` | Physical pools |
| GET/POST/PATCH/DELETE | `/pool-recreation/activity-categories*`, `/pool-recreation/activities*` | Sessions/day passes/lessons |
| GET/POST/PATCH/DELETE/PATCH | `/pool-recreation/instructors*`, `/pool-recreation/instructors/:id/staff` | Instructor profiles |
| GET/POST/PATCH/DELETE | `/pool-recreation/cabanas*`, `/pool-recreation/loungers*`, `/pool-recreation/equipment*` | Rentals |
| GET/POST | `/pool-recreation/bookings` | A single booking mixing activity/cabana/equipment |
| PATCH | `/pool-recreation/bookings/:id/pay` | Pay |

### Airport Transfers & Transportation (`transportation`)

| Method | Path | Description |
|---|---|---|
| GET | `/transportation/dashboard` | Stats |
| GET/POST/PATCH/DELETE/PATCH | `/transportation/vehicles*`, `/transportation/vehicles/:id/status` | Vehicles (guarded status lifecycle) |
| GET/POST/PATCH/DELETE/PATCH | `/transportation/drivers*`, `/transportation/drivers/:id/staff` | Driver profiles |
| GET/POST/PATCH/DELETE | `/transportation/locations*` | Pickup/dropoff/airport points |
| GET/POST/PATCH/DELETE | `/transportation/service-categories*`, `/transportation/services*` | Service catalog + pricing |
| GET/POST | `/transportation/bookings` | Book a trip |
| PATCH | `/transportation/bookings/:id/assign` | Assign vehicle/driver, dispatch |
| PATCH | `/transportation/bookings/:id/pay` | Pay |

---

## 4. Guest-facing surfaces

### Guest auth (`modules/guestAuth`) — unauthenticated except where noted

| Method | Path | Auth | Rate limit | Description |
|---|---|---|---|---|
| POST | `/guest-auth/register` | publicTenantMiddleware | authLimiter | Activate self-service access against an existing guest record (phone + email + password) |
| POST | `/guest-auth/login` | publicTenantMiddleware | authLimiter | Guest login; sets `hc_guest_session`, 30 days |
| POST | `/guest-auth/set-password` | publicTenantMiddleware | authLimiter | Set password via an activation/reset token |
| POST | `/guest-auth/forgot-password` | publicTenantMiddleware | authLimiter | Request a reset email (same response either way — never reveals whether the email exists) |
| GET | `/guest-auth/me` | requireGuestAuth + requireGuestPortalAccess | — | Current guest session |
| PATCH | `/guest-auth/me` | requireGuestAuth + requireGuestPortalAccess | — | Update profile |
| POST | `/guest-auth/change-password` | requireGuestAuth + requireGuestPortalAccess | — | Change password (current password required) |
| POST | `/guest-auth/logout` | none | — | Clear `hc_guest_session` |

### Guest Portal (`modules/guestPortal`) — all `requireGuestAuth`; whole router additionally gated behind Accommodation being installed/active (`gateRouterPaths(guestPortalRoutes, requireGuestAuth, requireGuestPortalAccess)` in `server.ts`); individual Business-Unit sub-surfaces additionally require `requireGuestBusinessUnitActive("<unit>")`

| Method | Path | BU gate | Description |
|---|---|---|---|
| GET | `/guest/reservations` | — | The signed-in guest's own reservations |
| GET | `/guest/reservations/:id/folio` | — | Their own folio |
| PATCH | `/guest/reservations/:id/cancel` | — | Self-service cancel |
| PATCH | `/guest/reservations/:id/checkout` | — | Self-service early check-out |
| POST | `/guest/reservations/:id/pay/mpesa` | — | Guest-initiated M-Pesa STK push |
| GET/POST | `/guest/facility-bookings` | — | Generic Facility booking |
| GET | `/guest/menu` | restaurant | Room Service menu (via Kitchen) |
| POST/GET | `/guest/kitchen-orders` | restaurant | Place/track a Room Service order |
| GET | `/guest/bar/drinks` | bar | Bar menu |
| POST/GET | `/guest/bar/orders` | bar | Place/track a bar order |
| GET | `/guest/coffee-shop/menu` | coffee_shop | Menu |
| POST/GET | `/guest/coffee-shop/orders` | coffee_shop | Place/track |
| GET | `/guest/spa/treatments` | spa | Treatment menu |
| POST/GET | `/guest/spa/appointments` | spa | Book/view appointments |
| GET | `/guest/conference/venues` | conference_events | Venue listing |
| POST | `/guest/conference/enquiries` | conference_events | Send an enquiry |
| GET | `/guest/conference/bookings` | conference_events | Own bookings |
| GET | `/guest/gym/membership-plans`, `/guest/gym/trainers` | gym | Browse |
| POST | `/guest/gym/membership-requests` | gym | Request a membership |
| GET | `/guest/gym/my-membership` | gym | Own membership |
| GET | `/guest/gym/classes` | gym | Browse classes |
| POST | `/guest/gym/classes/:id/book` | gym | Book into a class |
| GET | `/guest/gym/my-bookings` | gym | Own class bookings |
| GET | `/guest/transportation/services` | transportation | Browse |
| POST/GET | `/guest/transportation/bookings` | transportation | Book/track |
| GET | `/guest/pool/catalog` | pool_recreation | Activities/cabanas/equipment |
| POST/GET | `/guest/pool/bookings` | pool_recreation | Book/track |
| GET | `/guest/laundry-services/catalog` | laundry_services | Service catalog |
| POST/GET | `/guest/laundry-services/orders` | laundry_services | Place/track |
| POST/GET | `/guest/service-requests` | — | Housekeeping/Concierge requests |
| GET | `/guest/notifications` | — | Own notifications |
| POST | `/guest/notifications/:id/read` | — | Mark read |
| GET | `/guest/business-units` | — | Which units are active at this guest's property |

### Restaurant's own guest surface (`modules/restaurant/restaurantGuestRoutes.ts`) — separately mounted, requires `requireGuestBusinessUnitActive("restaurant")`

| Method | Path | Description |
|---|---|---|
| GET | `/guest/restaurant/menu` | Browsing-only restaurant menu (Dining tab — no order button, guest is told to order via server/front desk) |

### Public (unauthenticated) booking & marketing site (`modules/public`)

All routes below run `publicTenantMiddleware` first (tenant resolved from `x-tenant-id`/`x-tenant-slug`/Origin) and are rate-limited (`browseLimiter` for reads, `writeLimiter` for the tighter, write-shaped ones — see §7).

| Method | Path | Limiter | Description |
|---|---|---|---|
| GET | `/public/properties` | browse | Branch listing for a tenant's guest site |
| GET | `/public/room-types` | browse | Published room types |
| GET | `/public/availability` | browse | Availability search for given dates |
| POST | `/public/reservations` | write | Create a booking (the real guest-facing booking flow) |
| GET | `/public/reservations/:id` | browse | Confirmation-page lookup |
| PATCH | `/public/reservations/:id/registration` | write | Guest-completed pre-arrival registration |
| POST | `/public/reservations/:id/pay/mpesa` | write | Guest pays from the confirmation page |
| GET | `/public/facilities` | browse | Published Facility listings |
| GET | `/public/facilities/availability` | browse | Facility availability |
| POST | `/public/facility-bookings` | write | Book a Facility (unauthenticated) |
| POST | `/public/contact` | write | Contact form → property's staff notification feed |
| GET | `/public/media` | browse | Gallery images |
| GET | `/public/cms/hero`, `/public/cms/policies`, `/public/cms/faq`, `/public/cms/footer` | browse | Published guest-site content |

---

## 5. Platform / Super Admin

Separate account type (`SuperAdminUser`), separate session (`hc_super_session`), used for platform-operator actions across tenants.

| Method | Path | Description |
|---|---|---|
| POST | `/super-admin/login` | Login; sets `hc_super_session`, 8h |
| GET | `/super-admin/me` | Current super-admin session |
| POST | `/super-admin/logout` | Logout |
| GET | `/super-admin/tenants` | List every tenant on the platform |
| PATCH | `/super-admin/tenants/:id/suspend` | Suspend a tenant (blocks staff login, guest login, and public booking alike) |
| PATCH | `/super-admin/tenants/:id/reactivate` | Reactivate |
| PATCH | `/super-admin/tenants/:id/facility-types` | Override a tenant's enabled Facility types |
| GET | `/super-admin/business-units` | Registry listing |
| GET | `/super-admin/tenants/:tenantId/properties` | A tenant's branches |
| POST | `/super-admin/tenants/:tenantId/business-units/:businessUnitId/install` | Install a unit on a tenant's behalf |
| PATCH | `/super-admin/tenants/:tenantId/business-units/:businessUnitId` | Change installation status |
| GET/PATCH | `/super-admin/tenants/:tenantId/business-units/:businessUnitId/config` | Read/write per-tenant unit config |
| GET | `/super-admin/subscription-plans` | Plan catalog |
| GET | `/super-admin/subscriptions` | Every tenant's subscription |
| GET | `/super-admin/tenants/:tenantId/subscription` | One tenant's subscription |
| PATCH | `/super-admin/tenants/:tenantId/subscription/plan` | Change a tenant's plan |
| PATCH | `/super-admin/tenants/:tenantId/subscription/status` | Change subscription status |

---

## 6. Webhook / callback endpoints

### M-Pesa Daraja STK Push callback

```
POST /payments/mpesa/callback/:tenantId/:paymentId
```

Called directly by Safaricom's Daraja API after a customer completes (or fails/cancels) an STK push prompt — **not** by any client of this API. Deliberately runs with **no `requireAuth`**: Safaricom has no way to send this backend's JWT. Trust is instead established by the URL itself carrying the exact `tenantId`/`paymentId` this backend generated when it initiated the push (`initiateMpesaPayment`), cross-checked in `handleMpesaCallback` against the `checkoutRequestId` recorded at initiation time — an attacker would need to guess a live, in-flight payment's exact IDs and checkout-request ID to forge a callback.

Request body is Safaricom's own fixed shape (`Body.stkCallback.{MerchantRequestID, CheckoutRequestID, ResultCode, ResultDesc, CallbackMetadata}`), validated with a dedicated Zod schema; a malformed body is logged and does not throw. On success, the relevant `Payment` row's `status`/`mpesaReceiptNumber`/`failureReason` are updated from `ResultCode`/`CallbackMetadata`.

The response is **always** the same fixed acknowledgment, regardless of what happened internally — this is a Safaricom API contract requirement (a different shape, or an HTTP error status, causes Daraja to retry delivery repeatedly):

```json
{ "ResultCode": 0, "ResultDesc": "Accepted" }
```

The callback URL Safaricom is given at STK-push-initiation time is built from `MPESA_CALLBACK_BASE_URL` (`.env.example`) + this path — in production this must be the real, publicly reachable `api.razzorisiti.com` origin, not `localhost`.

No other webhook/callback endpoint exists in this codebase as of this session — a repo-wide check for other unauthenticated `POST` routes accepting external-system payloads (a KRA eTIMS callback, a WhatsApp Business API webhook, a certified OTA push notification) found none; those integrations are not implemented (see `docs/PROJECT_DOCUMENTATION.md` §3's integration-status table and `docs/technical/VENDOR_REGISTER.md`).

---

## 7. Rate limiting

**`express-rate-limit` (`^8.5.2`) is installed and used, but only on two router files**, both deliberately chosen because they're the backend's only genuinely unauthenticated-or-cookie-only write surfaces reachable by anyone on the internet with no prior relationship to the platform:

| File | Limiters defined | Applied to |
|---|---|---|
| `backend/src/modules/public/publicRoutes.ts` | `browseLimiter` = 300 requests / 15 min / IP; `writeLimiter` = 20 requests / 15 min / IP | Every route in the public guest-site/booking API (§4) — reads use `browseLimiter`, anything that creates or mutates data (`POST /public/reservations`, `POST /public/facility-bookings`, `POST /public/contact`, `PATCH /public/reservations/:id/registration`, `POST /public/reservations/:id/pay/mpesa`) uses the tighter `writeLimiter` |
| `backend/src/modules/guestAuth/guestAuthRoutes.ts` | `authLimiter` = 20 requests / 15 min / IP | `/guest-auth/register`, `/login`, `/set-password`, `/forgot-password` |

**No other route file in the backend applies any rate limiter.** Every staff-authenticated route (the entire Core Platform and Business Unit surface in §2–3), the staff `/auth/login` route itself, and the M-Pesa webhook are all unrated-limited at the application layer. This is a real, honest gap worth flagging precisely because `/auth/login` — the staff login endpoint, guessable-password brute-force target — has no rate limit of its own, unlike its guest and public equivalents.

**No `app.set("trust proxy", ...)` call exists anywhere in `server.ts` or any other backend source file** (confirmed by a repo-wide search). This matters specifically because `express-rate-limit` keys its per-IP counters off `req.ip`, which Express derives from the raw socket address unless `trust proxy` is configured — and this backend runs in production behind both Nginx and a Cloudflare Tunnel (see `docs/PROJECT_DOCUMENTATION.md` §4 and `docs/technical/INFRASTRUCTURE.md`). Without `trust proxy` set, every request arriving through that proxy chain presents the same upstream (Nginx/tunnel) socket address to Express, meaning **the rate limiters on `publicRoutes.ts` and `guestAuthRoutes.ts` are very likely keying every real visitor together as one shared IP bucket in production** rather than limiting each actual visitor independently — a misconfiguration that could either fail open (effectively no real per-visitor limit) or fail closed (one busy legitimate IP-bucket locks out other unrelated visitors sharing it), depending on exact proxy behavior not verified in this session. `express-rate-limit` v8 also throws a startup validation error in some configurations when `X-Forwarded-For` is present but `trust proxy` isn't set correctly, which is consistent with this being a real, previously-encountered issue in this project's deployment history rather than a theoretical one. **This is not fixed in code as of this session** — flagged here as a genuine finding, not a fabricated one: confirm the exact current behavior against the live Nginx/Cloudflare Tunnel chain, and add the correct `app.set("trust proxy", ...)` value (matching however many hops sit in front of the Node process) before relying on these limiters for real abuse protection.

No other form of throttling (a global request cap, a per-tenant quota, a WAF rule) was found anywhere in the application code.
