# Hospitality Core — WP-8A2 Capability-Based Frontend Authorization Report

**Scope:** replace the frontend's hardcoded role-name route guards, the `ROLE_HOME` landing map and the role-based nav fallbacks with a capability model driven by the backend's effective permissions; fix the permission-grid discrepancy (OPS-04/OPS-05); add action-level controls; fix the frontend-only WP-8A1 usability gaps. Paths are relative to the git root `web/`.

**Result:** implemented and tested locally; one focused local commit (§11). Nothing pushed or deployed. No migration, no schema change, no change to any backend authorization rule, default grant, legacy implication, role semantic or payment code. The only backend change is the authorized read-only catalog endpoint (§3.2). Items that need backend authority/default-grant changes are documented and **stopped for review** (§12), not worked around.

---

## 1. Git baseline

| Fact | Verified value |
|---|---|
| Branch | `epic-1-business-platform` |
| HEAD at start | `c57fc95` "merge: bring in Codex branch (owner/branch property boundaries, onboarding validation)" |
| History below HEAD | `6d402a7` (onboarding: plan + branch required; local CORS), `58161dc` (PAY-01/PAY-03 emergency hotfix), `8546b5a` (owner/branch property boundaries), `9ed2f77` (owner portfolio vs branch operations), `902fcab` (WP-8A1), `e9bba3c` + `3856637` (Excel Milestone A), `28f9432`, `47ccf69` (DB safety), `b0e7930` (Import-I), `2188117` (WP-7), `3830b89` (WP-6) |
| Payment-security commits | `58161dc` present (legacy Daraja callback → unconditional 410; compare-and-swap status writes). **Not modified by WP-8A2.** |
| Discrepancy vs the brief's description | None. The description matched the verified history. |
| Tracked files modified at start | `web/src/routeTree.gen.ts` — line-ending difference only (no content diff). Left alone; not committed. |
| Untracked at start (untouched) | the 9 `HOSPITALITY_CORE_*` audit/roadmap/import/acceptance/hotfix `.md` files, `backend/.payment-health-check.ts`, `backend/.payment-webhook-check.ts`, `backend/src/__tests__/acceptance/` |
| **Concurrent foreign edits** (preserved, NOT committed) | Another actor edited tracked files in the same working tree during this session: `web/src/lib/api/client.ts` (loopback-hostname cookie fix), `web/src/routes/portal.tsx` (signup-draft persistence), `web/src/routes/dashboard.owner.properties.tsx` ("Enter branch" UI calling this work's new `landingForBranch`). Their processes (several backend `tsx watch` dev servers, Vite dev servers, a Codex runtime) were also running. For those files the commit contains only the WP-8A2 hunks (index built from HEAD + WP-8A2 edits); the other edits remain in the working tree exactly as found. No foreign process was stopped. |
| Migrations | 118; test DB 118/118 (`npm run db:migrate:status -- --target test`) |
| DB safety | `npm run db:identify`: dev `hospitality_core_dev` :5437 (development), test `hospitality_core_test` :5439 (disposable-test, separate cluster), shadow :5438. Only the disposable test DB was used (vitest global setup). No raw Prisma/psql/DROP/TRUNCATE, no `db:test:prepare`, no dev-DB access beyond `db:identify`. |

---

## 2. Route inventory and original hardcoded restrictions

- `web/src/routes/` has **161** `dashboard*.tsx` files: **149 pages** calling `useRequireAuth`, **11 layout routes** (`dashboard.tsx`, `dashboard.owner.tsx`, and the nine unit layouts `dashboard.{bar,coffee-shop,conference-events,gym,laundry-services,pool-recreation,restaurant,spa,transportation}.tsx`), and `dashboard-login.tsx`.
- **146** pages passed a hardcoded role list to `useRequireAuth([...])`; 3 (`access-unavailable`, `branches`, `data-import`) required only a session. A role not in the list was redirected to `/dashboard-login` (looked like being logged out), whatever the backend allowed.
- Other role-name authorization (all removed or replaced):
  - `ROLE_HOME` (`hooks/use-auth.ts`): 9 system roles only; `LAUNDRY → /dashboard/laundry`, a route that does not exist (OPS-02); no home for custom roles;
  - `role-nav.tsx`: every static entry carried `roles: [...]`; entries without `resource` (Guests, Invoices, Analytics, Rooms, Portfolio pages, Subscription, Staff Permissions) fell back to `roles.includes(role)`; Business-Unit entries without `resource` likewise;
  - `useNavForRole(user?.role ?? "OWNER")` on every page (Owner's role as the loading fallback);
  - Owner-by-name checks: Property Switcher portfolio option, `PropertyProvider` portfolio scope, BU permission panels on 10 staff pages, Settings domain/facility editing, the "manage" checks on Inventory/Lost & Found/Maintenance (`… || role === "OWNER"`), Housekeeping assignment (`OWNER || GM`);
  - grant-access dialogs offered only the 7 seeded role keys (custom roles could not be provisioned from the UI);
  - the permission grid listed only the 7 seeded roles (OPS-05) and showed only explicit rows (OPS-04).

The full per-route inventory (old guard → new requirement → effect per built-in role) is the matrix in §15.

---

## 3. New capability architecture

### 3.1 Principle
Permissions determine authority; role names are labels. The frontend loads the signed-in user's **effective** authority from the backend and derives every page, nav, landing and action decision from it — never from localStorage, a role label or a client choice. It is UX only: every API call is still enforced server-side (`requireAuth → attachPropertyContext → requireBusinessUnit → requirePermission → service/RLS`), and every backend error message is still shown even when the frontend expected the action to succeed.

### 3.2 Backend: the one authorized read-only endpoint
Files: `backend/src/modules/permissions/permissionRoutes.ts`, `permissionService.ts`.

| Endpoint | Guard | Returns | Writes |
|---|---|---|---|
| `GET /permissions/catalog` | `requireAuth` (any staff) | `resources` (backend `RESOURCES` — ends the hand-copied-list drift), `legacyImplications` (code-defined `LEGACY_IMPLIED_RESOURCES`), and **only the caller's own** `me`: `role`, `roleName`, `bypassesPermissionChecks`, `branchScope` (`UNRESTRICTED`/`OWN_BRANCH`/`NO_ACCESS` from `getUserBranchScope`), `explicit`, `effective`, `impliedBy` | none |
| `GET /permissions/catalog/roles` | `requireAuth` + `requireRole("OWNER")` (same guard as the grid it describes) | every non-bypass role — **system and custom** — with `explicit`/`effective`/`impliedBy`, `scope`, `businessUnitId`; per Business Unit `installedAnywhere` and `entitled` | none |

`describeAuthority()` computes `effective` with the same `expandEffectiveResources` the gate uses (or every resource for a bypass role); `impliedBy` lists only the requirement sets currently satisfied. Explicit grants are read uncached, so a just-saved grid shows the stored truth (the gate's own 30 s cache may lag ≤ 30 s, unchanged). No implication rule, default grant, role semantic, lock or cache behaviour changed; `/my-permissions` and `/role-permissions` are unchanged.

### 3.3 Frontend core (`web/src/lib/capabilities/`, pure and unit-tested)
| Module | Responsibility |
|---|---|
| `model.ts` | `CapabilitySnapshot` from the catalog; `evaluateRequirement({anyOf, allOf, derived})`, which **fails closed** for every status except `ready`; derived platform capabilities; frontend mirror of `expandEffective` used only for grid previews |
| `route-registry.ts` | `ROUTE_RULES`: 149 rules, one per page (requirement + Business Unit(s) + optional workspace kind). `evaluateRouteAccess(path, snapshot, context)` → `allowed` / `loading` / `error` / `unauthenticated` / `denied(unregistered \| permission \| select-branch \| business-unit)`. An unregistered `/dashboard` path is denied. |
| `landing.ts` | capability-based landing (§6) |
| `nav.ts` | nav visibility = route decision ∧ nav-level resource key |
| `actions.ts` | `ACTIONS`: 16 sensitive actions → the backend key behind each (§10) |
| `grid.ts` | permission-grid states and toggle planning (§9) |
| `session.ts` | snapshot derivation from query state, per-user cache key, 401 re-check rule |

**Derived capabilities** — the only places the frontend mirrors a backend rule that is not a resource key, each in one function:
- `platform.portfolio` = the server's `bypassesPermissionChecks` (the backend grants UNRESTRICTED branch scope only to bypass roles). Gates the Owner portfolio pages, "All properties" and the portfolio switcher entry.
- `platform.ownerAdministration` = the server-reported session role is `OWNER`. This mirrors the backend's own `requireRole("OWNER")` on `GET/PUT /role-permissions`, `POST /roles`, `POST/DELETE /properties`. It is the only role-name comparison left in the frontend authorization path; it exists because the **server** rule is role-named, and it is flagged for WP-8C (§14).

### 3.4 React integration
| Piece | File | Behaviour |
|---|---|---|
| `useCapabilities()` | `hooks/use-capabilities.ts` | One React Query per signed-in user (`["capabilities", userId]`), staleTime 30 s (matches the backend cache), refetch on focus, no retry on 4xx. 401 → `unauthenticated`; other failure → `error`; catalog role ≠ auth role → `error`. |
| `useAccessContext()` / `useActiveBusinessUnits()` | same | Units active + entitled **for the current property context** (`GET /my-business-units?propertyId=`, which mirrors `requireBusinessUnit`). "Still resolving" until the property context and capabilities are known. A refused units call counts as "nothing installed" (fail closed, never an endless spinner). |
| `RouteAccessGate` | `components/ops/RouteAccessGate.tsx`, mounted in `routes/dashboard.tsx` | Looks up the current path; mounts the page only when allowed, otherwise renders `AccessDenied` in place. Only a missing session redirects (to login). |
| `AccessDenied` | `components/ops/AccessDenied.tsx` | Clear state inside the normal shell (the filtered sidebar stays usable): reason-specific text, the missing permission's label, "Go to my workspace" (capability landing; omitted when it is the same page), "Try again" on load errors, "Sign out". Never redirects by itself, so no loops. |
| `useRequireAuth()` | `hooks/use-auth.ts` | Takes no roles. `isReady` = session ∧ route allowed, so a denied page fetches nothing even without the gate. |
| `useNavForRole()` | `lib/role-nav.tsx` | No role argument; capability-filtered static + Business-Unit nav. |

---

## 4. Files changed

**Backend:** `backend/src/modules/permissions/permissionRoutes.ts` (2 read-only routes), `backend/src/modules/permissions/permissionService.ts` (`describeAuthority`, `getExplicitResourcesByRole`), new test `backend/src/__tests__/security/wp8a2PermissionCatalog.test.ts` (13 tests).

**Frontend — new:** `web/src/lib/capabilities/{model,route-registry,landing,nav,actions,grid,session}.ts`; `web/src/hooks/use-capabilities.ts`, `web/src/hooks/use-assignable-roles.ts`; `web/src/components/ops/{RouteAccessGate,AccessDenied,PermissionGrid}.tsx`; `web/tests/capabilities/fixtures.ts` + 6 suites (`model`, `route-registry`, `landing`, `nav-and-actions`, `grid`, `session`).

**Frontend — modified infrastructure:** `hooks/use-auth.ts` (ROLE_HOME removed; role-less `useRequireAuth`; query cache removed on login/logout), `hooks/use-property-context.tsx` (portfolio scope from capability; waits for capabilities; `useOptionalPropertyContext`), `lib/role-nav.tsx` (roles removed; capability nav), `lib/post-auth-routing.ts` (capability landing; `landingForBranch`), `lib/api/permissions.ts` (catalog/roles/role-list clients; `resourceLabel`; `PermissionRole = string`), `lib/format.ts` (`roleLabel` renders custom role keys — display only), `lib/business-unit-resources.ts` (Accommodation panel lists the WP-8A1 keys), `router.tsx` (global 401 → session re-check), `routes/dashboard.tsx` (gate), `package.json` (`"test": "bun test tests"`); components `BusinessUnitPermissionsPanel`, `BusinessUnitStaffPanel`, `BusinessUnitInventoryPanel`, `HeaderSearch`, `PropertySwitcher`.

**Frontend — routes:** all **149** pages migrated (`useRequireAuth([...roles])` → `useRequireAuth()`, `useNavForRole(role ?? "OWNER")` → `useNavForRole()`); action-level edits in `frontdesk`, `reservations`, `guests`, `housekeeping`, `maintenance`, `lost-found`, `inventory`, `reports`, `settings`, `properties`, `permissions`, `access-unavailable`, `branches`, `owner.index` (branch entry → `landingForBranch`), `owner.staff` (custom roles), and the 10 unit `*.staff` pages; `dashboard-login.tsx` and `portal.tsx` change one line each (`routeAfterAuth()`).

**Not changed:** payment code and the `58161dc` hotfix; schema/migrations; seeds/default grants; `LEGACY_IMPLIED_RESOURCES`; any `requirePermission`/`requireRole` call; the Excel import module; the two `.payment-*.ts` files; `routeTree.gen.ts` (no route added).

---

## 5. Permission-loading behaviour

1. **Source:** `GET /permissions/catalog` → `me.effective`, identical to what `hasPermission` answers (proven key by key in the backend suite).
2. **Loading:** until `/auth/me` and the catalog both resolve, every decision is `loading` (spinner); nothing is allowed early.
3. **Errors:** network/5xx → `error` → nothing allowed; `AccessDenied` offers "Try again". Retries only on non-4xx (≤ 2).
4. **Session expiry:** `/auth/me` 401 or catalog 401 → `unauthenticated` → redirect to login. Any other API 401 (query or mutation) triggers a global `/auth/me` re-check (`router.tsx`), excluding the auth query itself (no loop).
5. **Permission changes:** the grid invalidates the capability cache immediately; other open sessions refresh on focus or within 30 s (the backend's own cache is also 30 s). The server enforces regardless.
6. **Login, logout, account switching:** all cached queries are removed on login and logout; the capability key includes the user id; a catalog whose role differs from the auth account is rejected. No authority leaks to the next account.
7. **Explicit vs implied:** the snapshot carries `explicit`, `effective`, `impliedBy`; authorization uses `effective` only; the distinction drives the grid.
8. **One role per session**, exactly like the backend (`User.role`); no multi-role assumption.

---

## 6. Route and navigation behaviour

**Route decision (one function for gate, page, nav and landing):** authentication → registration → permission → Business Unit active + entitled for the current branch. Fails closed at each step.

**Unauthorized direct navigation** renders a clear access-denied state in place (reasons: missing permission, with its label; Owner-only area; "select a branch"; unit not installed/entitled; could not load access). It never redirects, so no route-to-route bounce; only a missing session goes to login.

**Navigation:** an entry is shown only when its destination is a route the user can open now (registry decision) **and**, where the entry carries its own nav-level `resource`, that key is effective. So a visible link never leads to a denial (tested for every built-in role and several tenant shapes). Owner toggles on nav-only keys (`concierge`, `finance`, PF-08) still hide their links. The `roles` arrays in the Business-Unit definitions are ignored.

**Header search** (`GET /reservations/search`) is offered only to users holding `accommodation.reservations.view` at a branch with Accommodation active; Kitchen, Laundry, Security, Housekeeping and Restaurant-only tenants get a spacer instead of a box that can only answer 403.

**Capability-based landing (replaces `ROLE_HOME`):** the first workspace in a fixed priority list the user can actually open, judged by the same route decision: Portfolio → property management dashboard → Front Desk → Reservations → Housekeeping → unit dashboards (Restaurant, Bar, Coffee Shop, Spa, Gym, Conference, Laundry Services, Pool, Transportation) → unit operational queues (Kitchen POS, restaurant reservations, bar/coffee orders, spa appointments, gym attendance/members, bookings) → Security, Maintenance, Guest Requests, Concierge, Lost & Found → Finance, Accounting, Master POS, Reports → Guests → Staff → stock (Laundry Services inventory, then Inventory). If none matches, the first allowed registered page; if nothing is usable, the restricted-access screen (`/dashboard/access-unavailable`, which now explains "no workspace available for your role" or "branch assignment required" and only requires a session). Verified outcomes:

| User | Full hotel (Accommodation + Restaurant + Laundry Services) | Restaurant-only tenant |
|---|---|---|
| Owner | `/dashboard/owner` | `/dashboard/owner` |
| GM | `/dashboard` | `/dashboard/restaurant` |
| Front Desk | `/dashboard/frontdesk` | — |
| Housekeeping | `/dashboard/housekeeping` | — |
| Kitchen | `/dashboard/kitchen` | `/dashboard/kitchen` |
| Laundry | `/dashboard/laundry-services/inventory` (Accommodation-only: `/dashboard/inventory`) — never the non-existent `/dashboard/laundry` (OPS-02) | — |
| Security | `/dashboard/security` | — |
| Accountant | `/dashboard` | `/dashboard/finance` |
| Custom `lost_found_report + maintenance_report` | `/dashboard/maintenance` | — |
| Custom spa therapist (`spa.appointments.view`, Spa installed) | `/dashboard/spa/appointments` | — |
| Custom cashier (`payments`) | `/dashboard/reservations` (`payments` implies the reservation view) | — |
| No usable permission | `/dashboard/access-unavailable` | same |

Existing (legacy-implication) tenants land exactly like new tenants for every built-in role (tested).

**Branch entry:** "My Branches" and the Owner portfolio's branch cards now call `landingForBranch(propertyId)` instead of `ROLE_HOME` / a hardcoded `/dashboard`, so a branch whose units don't include Accommodation opens on a workspace that exists there.

---

## 7. Custom-role support

- Custom roles are first-class everywhere: route access, nav, landing and actions come from their effective keys; nothing assumes the 9 system roles.
- The permission grid lists **custom roles** (OPS-05) via the new catalog, marked "(custom)", with a note when a role was created as `BUSINESS_UNIT`-scoped ("scope is not enforced yet: applies organization-wide", PF-03, unchanged).
- The grant-access dialogs (BU staff panels, Owner Staff) offer every non-bypass role from `GET /roles` (system and custom). Offering a role is not a promise: the WP-8A1 grant ceiling decides, and its message ("You can't grant a role that has access you don't have yourself.") is shown as-is.
- Custom role keys render as readable labels in staff tables (previously an empty badge).
- A custom role named like a system role gains nothing: portfolio scope is the server's bypass flag, not a name (tested).

---

## 8. Business-unit and property-context behaviour

- **Restaurant-only, Accommodation-only, multi-unit, multi-property, different installs per property:** route rules carry the unit(s) whose installation the backend requires for the page's primary API (Accommodation's `gateRouter` pages: Dashboard, Front Desk, Reservations, Rooms, Housekeeping, OTA Channels, Invoices) and every `/dashboard/<unit>/…` page. The check uses the units active + entitled **at the selected branch** (`GET /my-business-units?propertyId=`), so the same user gets different answers per branch (tested).
- **Platform pages whose backend is not unit-gated** (Maintenance, Lost & Found, Guest Requests, Concierge, Guests, Security, Kitchen POS, Staff, Inventory, Finance, Accounting, Payments, Reports, Suppliers, Automation, Settings) do not require a unit, so a Restaurant-only or Spa-only tenant keeps them. Their nav entries that Accommodation contributes are still only listed when Accommodation is installed (existing gate preserved; decoupling is D-P08/FI-14).
- **The shared recipes page** opens when any of Restaurant, Bar or Coffee Shop is active (mirrors the backend's any-of recipe keys).
- **Missing property selection is never unrestricted:** a restricted user without a resolved branch gets "not available here" on unit pages; the property context waits for the capability snapshot before validating a stored "All properties" selection, so an Owner's portfolio scope is not overwritten and a non-Owner's stored "ALL" never widens anything (the backend forces their own branch regardless).
- **Owner on "All properties" with per-branch installs** (OPS-06) now gets "Select a branch to open this page" instead of the misleading "not installed" text.
- **Guest Portal:** unchanged (separate auth domain, still governed by Accommodation installation and its existing middleware).
- **Single- vs multi-property:** single-branch tenants auto-select the branch at login (unchanged rule); multi-branch non-owners must resolve to exactly one branch or land on the restricted screen (unchanged Codex rule); Owners start at portfolio scope.

---

## 9. Permission-grid changes (OPS-04, OPS-05)

`dashboard.permissions.tsx` and every unit's `BusinessUnitPermissionsPanel` now render one shared `PermissionGrid` built on `GET /permissions/catalog/roles` and the backend-served resource list.

For every role and key, exactly one state is shown:
- **Granted** — an explicit `RolePermission` row (checkbox ticked);
- **Effective (implied)** — not stored, but granted anyway by a legacy compatibility rule: the box is unticked **and** an amber note says "Effective (implied) via Reservations & front desk, or Payments" — never a silent unticked box;
- **Not granted**.
Keys whose unit is not installed anywhere or not entitled are marked "No effect: … is not installed / not in your subscription".

**Unticking a key that a rule keeps effective** (e.g. `guests.view` on Front Desk while it holds `reservations`) opens a dialog **before anything is sent**: it explains that the role will still have the key, names the broader key(s) responsible, states that the current model cannot keep `reservations` while revoking `guests.view`, and offers "Remove direct grant only" or "Cancel". After any save the grid re-reads the server; if the changed key is still effective a warning toast says so; if the change also removed implied keys (e.g. unticking `reservations` removes `guests.manage` etc. where only implied), an info toast lists them. A legend explains the three states. The backend's implication rules are not changed (D-P04 remains a separate decision).

---

## 10. Sensitive action controls

Each control is shown/enabled from `ACTIONS` (`lib/capabilities/actions.ts`), mapping the action to the key the backend enforces on its API:

| Action | Backend key | UI effect |
|---|---|---|
| Create / check-in / check-out / cancel / no-show / restore / portal (Reservations page) | `reservations` | Actions menu and "New reservation" hidden for view-only roles (e.g. Accountant now sees a read-only list) |
| Collect payment, post incidental charge (Front Desk check-out) | `payments` | Hidden without `payments`, with an explanatory note |
| Refund (Accommodation) | `payments.refund` or `accommodation.payments.refund` | No staff UI calls refunds today; the rule is defined for any future control (Front Desk: not allowed) |
| Create / edit guest | `guests.manage` | "Add guest" and "Edit" hidden without it |
| Provision staff / grant access | `staff` (+ grant ceiling server-side) | Settings "New staff" and staff list gated; grant dialogs offer real roles; ceiling 403 shown as-is |
| Assign housekeeping | `housekeeping_assign` (picker needs `staff`; activity feed `staff_activity`) | Was OWNER/GM by name |
| Manage maintenance / lost & found / inventory | `maintenance_manage` / `lost_found_manage` / `inventory_manage` | Was key OR `role === "OWNER"`; assignee picker also needs `staff` |
| Reports exports | `reports` + per export: reservations view / `payments` / `guests.view` / `accounting` | Each export offered only when its API is allowed (also fixes a pre-existing rules-of-hooks bug on this page) |
| Install / activate units | `business_units_manage` | Branch cards list available units without activation buttons when not held |
| Domain, facility types | `settings` | Was `role === "OWNER"` |
| Permission grid, custom roles | `requireRole("OWNER")` mirror | Owner-only panels |
| Create / delete branch | `requireRole("OWNER")` mirror | "Add a branch" and delete hidden for non-Owners (GM with `properties` still manages existing branches) |

Backend error handling is preserved everywhere: the existing toasts show the server's message for 400/403/404/409 (payment amount/overpayment/state messages, grant-ceiling message, refund denial).

---

## 11. Test results

| Command | Result |
|---|---|
| `npx tsc --noEmit` (backend) | clean |
| `npm run build` (backend) | clean |
| `npx vitest run src/__tests__/security/wp8a2PermissionCatalog.test.ts` | **13 passed** |
| `npx vitest run` (full, run 1, default parallelism) | 12 failed / 409 passed / 42 skipped — **environmental**: 318 s instead of ~65 s on a machine loaded by other actors' dev servers; failures were 5 s/30 s/180 s timeouts, Prisma 5 s interactive-transaction expiry (P2028) and one "Can't reach database server at 127.0.0.1:5439" (WP-1 `beforeAll`). None of the failing suites mounts the new routes; none was an assertion about authorization. |
| `npx vitest run --no-file-parallelism` (full, run 2) | **17 files passed, 2 skipped; 442 passed, 21 skipped, 0 failed** (343 s) |
| `npx vitest run --no-file-parallelism` (full, run 3, consecutive) | **17 files passed, 2 skipped; 442 passed, 21 skipped, 0 failed** (323 s) |
| `npx tsc --noEmit -p .` (frontend, `web/web`) | clean |
| `npx vite build` (frontend) | clean |
| `bun test tests` (frontend, `web/web`) | **80 passed, 0 failed, 1007 assertions**, 6 files |
| **Staged-tree verification** (the exact committed tree exported with `git write-tree` + `git archive`, excluding the other actor's uncommitted edits): frontend `tsc`, `bun test tests`, `vite build`; backend `tsc` | all clean; 80/80 |

Skipped: the original 10 plus the 11 gated acceptance-harness tests (`HC_ACCEPTANCE=1` only). 442 = 426 (hotfix report baseline) + 3 (Codex branch tests) + 13 (WP-8A2).

**Coverage of §11 of the brief (frontend suites import the backend's real `permissionCatalog.ts`, so snapshots equal what the server computes):**
- Built-in roles: landing, route access, nav and actions for OWNER, GM, FRONT_DESK, HOUSEKEEPING, KITCHEN, LAUNDRY, SECURITY, ACCOUNTING.
- Custom roles: landing (lobby attendant, therapist, hostess, cashier, pool attendant), nav visibility ignoring BU `roles`, actions (custom accommodation manager can refund, custom cashier cannot); backend lists custom roles and never another tenant's.
- No-permission users: restricted landing; empty requirement only for the restricted screen.
- Expired sessions: 401 on `/auth/me` or catalog → unauthenticated; any API 401 re-checks; the auth query's own 401 does not loop.
- Permission changes: revoke → denied, grant → allowed; grid edits re-read the server.
- Explicit vs implied: legacy Front Desk keeps Reservations/Guests through implication; grid shows implied with sources; untick plan flags "remains effective"; backend implied set matches `hasPermission` for every key.
- Unauthorized direct-route access: Housekeeping → Reservations/Guests/Payments/Front Desk/Dashboard/Owner; GM → permission grid and portfolio; unregistered path denied.
- Business-unit installation differences: Restaurant-only, Accommodation-only, shared recipes, per-branch differences, unknown installs never allow.
- Single- / multi-property and restricted branch access: "select a branch" for Owner portfolio scope; restricted user without a branch stays denied; backend `branchScope` OWN_BRANCH vs NO_ACCESS.
- Capability-based landing: always a page the user can open, for every built-in role × 5 tenant shapes.
- Navigation consistency: every static and every Business-Unit nav destination is registered; a visible entry never leads to a denial; Owner sees every entry; PII links hidden from Kitchen/Laundry/Security/Housekeeping.
- Sensitive action visibility: matrix for Front Desk, GM, Accountant, Housekeeping and Owner.
- Registry integrity: every guarded page has exactly one rule and vice versa; no page passes a role list; every key used by the registry and actions exists in the backend catalog.

**Browser verification:** not performed (no browser automation in this session) — see §13.

---

## 12. Remaining limitations (documented; backend portions STOPPED for review)

1. **Default LAUNDRY role cannot use Laundry Services (OPS-01) — needs a default-grant change. Stopped.** The seeded role holds no `laundryServices.*` key, so orders/services/dashboard stay denied (now with a clear message instead of a login bounce). The frontend change only makes it land on its Laundry stock page and makes the module usable by any role an Owner grants those keys to. Granting them by default (or retiring the dead `laundry_request`/`laundry_manage` keys, FI-09) is a backend default-grant decision for WP-8D.
2. **Accountant cannot read a stay's folio (OPS-03)** — `GET /reservations/:id/folio` requires `reservations`. Needs a new key (`accommodation.folio.view`) — backend change, not made.
3. **Kitchen orders readable by any staff (SEC-05)** — `GET /kitchen-orders`/`kitchen-stations` have no permission check server-side. The frontend now hides the Kitchen POS from roles without `kitchen_orders`/`kitchen_manage`, but that is not protection; the backend fix is required.
4. **Unticking an implied key cannot revoke it (OPS-04, model limit)** — now shown honestly and explained before saving; actually revoking needs D-P04 (per-tenant opt-out of `LEGACY_IMPLIED_RESOURCES`).
5. **`platform.ownerAdministration` mirrors a role-name server rule** (`requireRole("OWNER")` on grid, roles, branch create/delete; `requireRole("OWNER","GM")` on CMS, which no dashboard route uses). Converting these to permission keys is a backend change (WP-8C / D-P09 Tenant Administrator).
6. **Housekeeping supervisor custom role** needs `staff` to see the attendant picker (`GET /staff` gate) — a key-granularity limit (`staff.view` split is a P1 item).
7. **`concierge` and `finance` are nav-only keys (PF-08)** — the pages are opened by `guest_services`/`accounting`; the nav-only keys still hide the links.
8. **Business-unit-scoped custom roles are organization-wide** (PF-03), shown as such in the grid.
9. **Rooms read is open to any staff server-side (PF-09c)**; the page is limited to room-operational capabilities in the UI only.
10. **Page-level changes vs. old role lists (all backed by existing backend authority, no new authority):** GM no longer opens unit Settings pages (`business_units_manage`, which GM never held — the page used to load and fail); Front Desk no longer opens Accommodation Inventory (no `inventory_report` — same); Housekeeping/Kitchen/Laundry can open unit Inventory pages (they hold `inventory_report`, already reachable via the shared Inventory page and already shown in their nav); Front Desk/Kitchen can open Restaurant Tables (`restaurant.tables.view` default grant); Front Desk can open Invoices and Accountant can open Analytics/Guests/Reservations(read-only)/Rooms (WP-8A1 decided these reads). Full list in §15.
11. **Per-tenant feature flag** suggested by the roadmap (§6.4) was not added: the capability path replaces the role path outright (the role path was the defect). Rollback is a `git revert` of the frontend files; the backend endpoint is additive and inert if unused.
12. **Multi-instance deploys:** grid changes reach other sessions within ~30 s (backend PF-12 cache), unchanged.
13. **The capability cache can lead the gate cache by ≤ 30 s** after a grid edit (explicit grants are read uncached; the gate's cache refreshes within 30 s).
14. **Pre-existing lint debt** (prettier formatting across the codebase, one exhaustive-deps warning in the property provider) was not addressed.

None of these leaves a WP-8A2 acceptance criterion unmet; items 1–3 and 5 are backend authority changes deliberately not made.

---

## 13. Manual browser acceptance checklist (PENDING — not performed)

Use the dev/acceptance environment only (never production); 375 px, tablet and desktop. Fixtures: `HC_ACCEPTANCE=1 HC_ACCEPTANCE_STAFF_PASSWORD=<pw> npx vitest run src/__tests__/acceptance/wp8a1OperationalAcceptance.test.ts` (WP-8A1 acceptance harness), frontend `bun run dev`.

| # | Login | Steps | Expected |
|---|---|---|---|
| CB-01 | Owner (multi-branch) | Log in | Lands on Portfolio; switcher shows "Portfolio overview" |
| CB-02 | Owner | "All properties" → open `/dashboard/frontdesk` (per-branch installs) | "Select a branch to open this page" (not "not installed"); pick Branch A → page loads |
| CB-03 | Owner | Portfolio → Branches → enter a Restaurant-only branch | Lands on a workspace that exists there, not a denial |
| CB-04 | Owner | Staff Permissions | All roles incl. custom (marked "(custom)"); legend visible |
| CB-05 | Owner | Front Desk → untick "Guests: view profiles" | Dialog: still effective via Reservations/Payments; Cancel leaves it ticked; "Remove direct grant only" saves and the row shows "Effective (implied) via …" |
| CB-06 | Owner | Untick "Reservations & front desk" on a legacy-shaped role | Info toast lists implied keys also removed |
| CB-07 | Owner | Spa keys when Spa is not installed | "No effect: Spa is not installed at any branch" |
| CB-08 | GM A | Log in; open `/dashboard/permissions` and `/dashboard/owner` by URL | Lands on Dashboard; both URLs show a clear denial with "Go to my workspace"; no redirect loop |
| CB-09 | GM A | Branches page | No "Add a branch", no delete; status toggle works |
| CB-10 | GM A | Staff → Grant access | Role list includes custom roles; granting a stronger custom role shows the ceiling message |
| CB-11 | Front Desk A | Log in | Lands on Front Desk; check-out dialog shows payment/charge controls; refund nowhere |
| CB-12 | Front Desk A | Cash above balance; cancelled reservation payment | Server messages shown (409/400 text) |
| CB-13 | Accountant A | Log in; Reservations | Lands on Dashboard; Reservations is read-only (no actions menu, no "New reservation") |
| CB-14 | Housekeeping A | Log in; header; `/dashboard/reservations` by URL | Lands on Housekeeping; no header search; denial screen with workspace button; board ranks rooms (operational summary) |
| CB-15 | Kitchen A | Log in | Lands on Orders (POS); no reservation/guest/payment links; no header search |
| CB-16 | Laundry A | Log in | Lands on Laundry Services Inventory (or Inventory); `/dashboard/laundry-services/orders` shows "needs Laundry Services: Orders (view)" (OPS-01 pending) |
| CB-17 | Security A | Log in | Lands on Security; Maintenance and Lost & Found in nav |
| CB-18 | Custom `ACC_LOBBY_ATTENDANT` | Log in | Lands on Maintenance; nav shows only Maintenance and Lost & Found |
| CB-19 | User with no usable grants | Log in | "No workspace is available to you yet" with sign-out |
| CB-20 | Any | Log out, log in as another role in the same tab | No previous user's nav/pages/data flash |
| CB-21 | Any | Revoke the session elsewhere (terminate staff) and click around | Returned to login on the next request |
| CB-22 | Restaurant-only tenant GM | Log in | Lands on Restaurant dashboard; no Accommodation nav; Maintenance/Security still reachable |
| CB-23 | All | 375 px | Denial screen readable, sidebar drawer reachable, visible keyboard focus on buttons |

---

## 14. Follow-up dependencies

**WP-8B (accountability):** audit rows for permission-grid edits (now with explicit before/after sets available from the catalog), grant-access, refunds, guest edits; `Payment.receivedByStaffId`.

**WP-8C (scoped multi-role):**
- Replace `platform.ownerAdministration` with permission keys once the backend's `requireRole("OWNER")` gates (grid, `POST /roles`, branch create/delete) become keys (D-P09 Tenant Administrator); `platform.portfolio` becomes "TENANT-scope assignment" instead of the bypass flag.
- Multi-role / scoped assignments: extend `/permissions/catalog` `me` with per-scope effective sets; `CapabilitySnapshot` and `evaluateRouteAccess` already take the property context, so the registry keeps working with a scope-aware `effective`.
- `Session.authzVersion` so role changes invalidate capabilities server-side (frontend already re-checks on 401).
- Enforce `Role.scope`/`businessUnitId` (the grid already flags BU-scoped roles).

**WP-8D (action keys, templates, workspaces):**
- OPS-01 Laundry and Kitchen default grants; retire `laundry_request`/`laundry_manage`/`concierge`/`finance` or wire them (FI-09).
- `accommodation.folio.view` (OPS-03), action-level reservation keys: add them to `ACTIONS` and the registry; the grid shows them automatically (served catalog).
- D-P04 per-tenant opt-out of legacy implications: the grid's "remains effective" dialog becomes a real revocation once opted out.
- Role templates and per-template workspaces: `LANDING_PRIORITY` and `WorkspaceKind` are the hook points.
- Backend SEC-05 (kitchen order reads) and PF-09c decision (rooms/room-types/properties/roles reads).

---

## 15. Route-by-route migration matrix

Columns: old guard (role names the page's `useRequireAuth([...])` listed — OW Owner, GM, FD Front Desk, HK Housekeeping, KI Kitchen, LA Laundry, SE Security, AC Accounting); the new requirement (effective capability from the registry); Business Unit(s) that must be active at the current branch; then each built-in role's access with new-tenant default grants and every unit active: ✔ allowed before and after · `·` denied before and after · **+** newly allowed (backend already allowed it) · **−** newly denied (backend never allowed it; the page used to load and fail). "derived" = platform capability (§3.3). Custom roles: allowed exactly when their effective keys meet the requirement.

| # | Route | Old guard (role names) | New requirement (effective capability) | Business unit(s) | OW | GM | FD | HK | KI | LA | SE | AC |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `/dashboard/access-unavailable` | any signed-in | authenticated | — | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| 2 | `/dashboard/accommodation/finance` | OW,GM,AC | any(accounting) | accommodation | ✔ | ✔ | · | · | · | · | · | ✔ |
| 3 | `/dashboard/accommodation/inventory` | OW,GM,HK,FD,AC | any(inventory_report) | accommodation | ✔ | ✔ | **−** | ✔ | **+** | **+** | · | ✔ |
| 4 | `/dashboard/accommodation/reports` | OW,GM,AC | any(reports) | accommodation | ✔ | ✔ | · | · | · | · | · | ✔ |
| 5 | `/dashboard/accommodation/staff` | OW,GM | any(staff) | accommodation | ✔ | ✔ | · | · | · | · | · | · |
| 6 | `/dashboard/accounting` | OW,GM,AC | any(accounting) | — | ✔ | ✔ | · | · | · | · | · | ✔ |
| 7 | `/dashboard/analytics` | OW,GM | any(reports) | — | ✔ | ✔ | · | · | · | · | · | **+** |
| 8 | `/dashboard/automation` | OW,GM | any(automation) | — | ✔ | ✔ | · | · | · | · | · | · |
| 9 | `/dashboard/bar/areas` | OW,GM | any(bar.areas.view) | bar | ✔ | ✔ | · | · | · | · | · | · |
| 10 | `/dashboard/bar/drink-categories` | OW,GM | any(bar.drinks.view) | bar | ✔ | ✔ | · | · | · | · | · | · |
| 11 | `/dashboard/bar/drinks` | OW,GM | any(bar.drinks.view) | bar | ✔ | ✔ | · | · | · | · | · | · |
| 12 | `/dashboard/bar/finance` | OW,GM,AC | any(accounting) | bar | ✔ | ✔ | · | · | · | · | · | ✔ |
| 13 | `/dashboard/bar` | OW,GM | any(bar.dashboard.view) | bar | ✔ | ✔ | · | · | · | · | · | · |
| 14 | `/dashboard/bar/inventory` | OW,GM,AC | any(inventory_report) | bar | ✔ | ✔ | · | **+** | **+** | **+** | · | ✔ |
| 15 | `/dashboard/bar/modifiers` | OW,GM | any(bar.modifiers.view) | bar | ✔ | ✔ | · | · | · | · | · | · |
| 16 | `/dashboard/bar/orders` | OW,GM | any(bar.orders.view) | bar | ✔ | ✔ | · | · | · | · | · | · |
| 17 | `/dashboard/bar/reports` | OW,GM,AC | any(reports) | bar | ✔ | ✔ | · | · | · | · | · | ✔ |
| 18 | `/dashboard/bar/seating` | OW,GM | any(bar.seating.view) | bar | ✔ | ✔ | · | · | · | · | · | · |
| 19 | `/dashboard/bar/settings` | OW,GM | any(business_units_manage) | bar | ✔ | **−** | · | · | · | · | · | · |
| 20 | `/dashboard/bar/staff` | OW,GM | any(staff) | bar | ✔ | ✔ | · | · | · | · | · | · |
| 21 | `/dashboard/branches` | any signed-in | authenticated | — | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| 22 | `/dashboard/channels` | OW,GM | any(channels) | accommodation | ✔ | ✔ | · | · | · | · | · | · |
| 23 | `/dashboard/coffee-shop/counters` | OW,GM | any(coffeeShop.counters.view) | coffee_shop | ✔ | ✔ | · | · | · | · | · | · |
| 24 | `/dashboard/coffee-shop/finance` | OW,GM,AC | any(accounting) | coffee_shop | ✔ | ✔ | · | · | · | · | · | ✔ |
| 25 | `/dashboard/coffee-shop` | OW,GM | any(coffeeShop.dashboard.view) | coffee_shop | ✔ | ✔ | · | · | · | · | · | · |
| 26 | `/dashboard/coffee-shop/inventory` | OW,GM,AC | any(inventory_report) | coffee_shop | ✔ | ✔ | · | **+** | **+** | **+** | · | ✔ |
| 27 | `/dashboard/coffee-shop/menu-categories` | OW,GM | any(coffeeShop.menu.view) | coffee_shop | ✔ | ✔ | · | · | · | · | · | · |
| 28 | `/dashboard/coffee-shop/menu` | OW,GM | any(coffeeShop.menu.view) | coffee_shop | ✔ | ✔ | · | · | · | · | · | · |
| 29 | `/dashboard/coffee-shop/modifiers` | OW,GM | any(coffeeShop.modifiers.view) | coffee_shop | ✔ | ✔ | · | · | · | · | · | · |
| 30 | `/dashboard/coffee-shop/orders` | OW,GM | any(coffeeShop.orders.view) | coffee_shop | ✔ | ✔ | · | · | · | · | · | · |
| 31 | `/dashboard/coffee-shop/reports` | OW,GM,AC | any(reports) | coffee_shop | ✔ | ✔ | · | · | · | · | · | ✔ |
| 32 | `/dashboard/coffee-shop/seating-areas` | OW,GM | any(coffeeShop.seatingAreas.view) | coffee_shop | ✔ | ✔ | · | · | · | · | · | · |
| 33 | `/dashboard/coffee-shop/settings` | OW,GM | any(business_units_manage) | coffee_shop | ✔ | **−** | · | · | · | · | · | · |
| 34 | `/dashboard/coffee-shop/staff` | OW,GM | any(staff) | coffee_shop | ✔ | ✔ | · | · | · | · | · | · |
| 35 | `/dashboard/concierge` | OW,GM,FD | any(guest_services) | — | ✔ | ✔ | ✔ | **+** | · | · | · | · |
| 36 | `/dashboard/conference-events/bookings` | OW,GM | any(conferenceEvents.bookings.view) | conference_events | ✔ | ✔ | · | · | · | · | · | · |
| 37 | `/dashboard/conference-events/finance` | OW,GM,AC | any(accounting) | conference_events | ✔ | ✔ | · | · | · | · | · | ✔ |
| 38 | `/dashboard/conference-events` | OW,GM | any(conferenceEvents.dashboard.view) | conference_events | ✔ | ✔ | · | · | · | · | · | · |
| 39 | `/dashboard/conference-events/inventory` | OW,GM,AC | any(inventory_report) | conference_events | ✔ | ✔ | · | **+** | **+** | **+** | · | ✔ |
| 40 | `/dashboard/conference-events/reports` | OW,GM,AC | any(reports) | conference_events | ✔ | ✔ | · | · | · | · | · | ✔ |
| 41 | `/dashboard/conference-events/settings` | OW,GM | any(business_units_manage) | conference_events | ✔ | **−** | · | · | · | · | · | · |
| 42 | `/dashboard/conference-events/staff` | OW,GM | any(staff) | conference_events | ✔ | ✔ | · | · | · | · | · | · |
| 43 | `/dashboard/conference-events/venues` | OW,GM | any(conferenceEvents.venues.view) | conference_events | ✔ | ✔ | · | · | · | · | · | · |
| 44 | `/dashboard/data-import` | any signed-in | authenticated (server filters workbooks) | — | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| 45 | `/dashboard/facilities` | OW,GM | any(facilities_manage) | — | ✔ | ✔ | · | · | · | · | · | · |
| 46 | `/dashboard/finance` | OW,GM,AC | any(accounting) | — | ✔ | ✔ | · | · | · | · | · | ✔ |
| 47 | `/dashboard/frontdesk` | OW,GM,FD | any(reservations) | accommodation | ✔ | ✔ | ✔ | · | · | · | · | · |
| 48 | `/dashboard/guest-requests` | OW,GM,FD | any(guest_requests_queue) | — | ✔ | ✔ | ✔ | · | · | · | · | · |
| 49 | `/dashboard/guests` | OW,GM,FD | any(guests.view) | — | ✔ | ✔ | ✔ | · | · | · | · | **+** |
| 50 | `/dashboard/gym/attendance` | OW,GM | any(gym.attendance.view) | gym | ✔ | ✔ | · | · | · | · | · | · |
| 51 | `/dashboard/gym/classes` | OW,GM | any(gym.classes.view) | gym | ✔ | ✔ | · | · | · | · | · | · |
| 52 | `/dashboard/gym/equipment` | OW,GM | any(gym.equipment.view) | gym | ✔ | ✔ | · | · | · | · | · | · |
| 53 | `/dashboard/gym/finance` | OW,GM,AC | any(accounting) | gym | ✔ | ✔ | · | · | · | · | · | ✔ |
| 54 | `/dashboard/gym/fitness-areas` | OW,GM | any(gym.fitnessAreas.view) | gym | ✔ | ✔ | · | · | · | · | · | · |
| 55 | `/dashboard/gym` | OW,GM | any(gym.dashboard.view) | gym | ✔ | ✔ | · | · | · | · | · | · |
| 56 | `/dashboard/gym/inventory` | OW,GM,AC | any(inventory_report) | gym | ✔ | ✔ | · | **+** | **+** | **+** | · | ✔ |
| 57 | `/dashboard/gym/members` | OW,GM | any(gym.members.view) | gym | ✔ | ✔ | · | · | · | · | · | · |
| 58 | `/dashboard/gym/membership-plans` | OW,GM | any(gym.plans.view) | gym | ✔ | ✔ | · | · | · | · | · | · |
| 59 | `/dashboard/gym/personal-training` | OW,GM | any(gym.personalTraining.view) | gym | ✔ | ✔ | · | · | · | · | · | · |
| 60 | `/dashboard/gym/reports` | OW,GM,AC | any(reports) | gym | ✔ | ✔ | · | · | · | · | · | ✔ |
| 61 | `/dashboard/gym/retail-sales` | OW,GM | any(gym.retail.view) | gym | ✔ | ✔ | · | · | · | · | · | · |
| 62 | `/dashboard/gym/settings` | OW,GM | any(business_units_manage) | gym | ✔ | **−** | · | · | · | · | · | · |
| 63 | `/dashboard/gym/staff` | OW,GM | any(staff) | gym | ✔ | ✔ | · | · | · | · | · | · |
| 64 | `/dashboard/gym/trainers` | OW,GM | any(gym.trainers.view) | gym | ✔ | ✔ | · | · | · | · | · | · |
| 65 | `/dashboard/housekeeping` | OW,GM,HK | any(housekeeping, housekeeping_assign) | accommodation | ✔ | ✔ | · | ✔ | · | · | · | · |
| 66 | `/dashboard` | OW,GM,AC,AI_SERVICE | any(reports) | accommodation | ✔ | ✔ | · | · | · | · | · | ✔ |
| 67 | `/dashboard/inventory` | OW,GM,HK,KI,LA,AC | any(inventory_report) | — | ✔ | ✔ | · | ✔ | ✔ | ✔ | · | ✔ |
| 68 | `/dashboard/invoices` | OW,GM,AC | all(payments, accommodation.reservations.view) | accommodation | ✔ | ✔ | **+** | · | · | · | · | ✔ |
| 69 | `/dashboard/kitchen` | OW,GM,KI,FD | any(kitchen_orders, kitchen_manage) | — | ✔ | ✔ | ✔ | · | ✔ | · | · | · |
| 70 | `/dashboard/laundry-services/categories` | OW,GM | any(laundryServices.services.view) | laundry_services | ✔ | ✔ | · | · | · | · | · | · |
| 71 | `/dashboard/laundry-services/finance` | OW,GM,AC | any(accounting) | laundry_services | ✔ | ✔ | · | · | · | · | · | ✔ |
| 72 | `/dashboard/laundry-services` | OW,GM | any(laundryServices.dashboard.view) | laundry_services | ✔ | ✔ | · | · | · | · | · | · |
| 73 | `/dashboard/laundry-services/inventory` | OW,GM,LA,AC | any(inventory_report) | laundry_services | ✔ | ✔ | · | **+** | **+** | ✔ | · | ✔ |
| 74 | `/dashboard/laundry-services/orders` | OW,GM | any(laundryServices.orders.view) | laundry_services | ✔ | ✔ | · | · | · | · | · | · |
| 75 | `/dashboard/laundry-services/reports` | OW,GM,AC | any(reports) | laundry_services | ✔ | ✔ | · | · | · | · | · | ✔ |
| 76 | `/dashboard/laundry-services/services` | OW,GM | any(laundryServices.services.view) | laundry_services | ✔ | ✔ | · | · | · | · | · | · |
| 77 | `/dashboard/laundry-services/settings` | OW,GM | any(business_units_manage) | laundry_services | ✔ | **−** | · | · | · | · | · | · |
| 78 | `/dashboard/laundry-services/staff` | OW,GM | any(staff) | laundry_services | ✔ | ✔ | · | · | · | · | · | · |
| 79 | `/dashboard/lost-found` | OW,GM,FD,HK,SE | any(lost_found_report) | — | ✔ | ✔ | ✔ | ✔ | · | · | ✔ | · |
| 80 | `/dashboard/maintenance` | OW,GM,FD,HK,SE | any(maintenance_report) | — | ✔ | ✔ | ✔ | ✔ | · | · | ✔ | · |
| 81 | `/dashboard/owner/analytics` | OW | derived: platform.portfolio | — | ✔ | · | · | · | · | · | · | · |
| 82 | `/dashboard/owner/forecast` | OW | derived: platform.portfolio | — | ✔ | · | · | · | · | · | · | · |
| 83 | `/dashboard/owner` | OW | derived: platform.portfolio | — | ✔ | · | · | · | · | · | · | · |
| 84 | `/dashboard/owner/inventory` | OW | derived: platform.portfolio | — | ✔ | · | · | · | · | · | · | · |
| 85 | `/dashboard/owner/properties` | OW | derived: platform.portfolio | — | ✔ | · | · | · | · | · | · | · |
| 86 | `/dashboard/owner/revenue` | OW | derived: platform.portfolio | — | ✔ | · | · | · | · | · | · | · |
| 87 | `/dashboard/owner/staff` | OW | derived: platform.portfolio | — | ✔ | · | · | · | · | · | · | · |
| 88 | `/dashboard/payments` | OW,GM,FD,AC | any(payments) | — | ✔ | ✔ | ✔ | · | · | · | · | ✔ |
| 89 | `/dashboard/permissions` | OW | derived: platform.ownerAdministration | — | ✔ | · | · | · | · | · | · | · |
| 90 | `/dashboard/pool-recreation/activities` | OW,GM | any(poolRecreation.activities.view) | pool_recreation | ✔ | ✔ | · | · | · | · | · | · |
| 91 | `/dashboard/pool-recreation/activity-categories` | OW,GM | any(poolRecreation.activities.view) | pool_recreation | ✔ | ✔ | · | · | · | · | · | · |
| 92 | `/dashboard/pool-recreation/areas` | OW,GM | any(poolRecreation.areas.view) | pool_recreation | ✔ | ✔ | · | · | · | · | · | · |
| 93 | `/dashboard/pool-recreation/bookings` | OW,GM | any(poolRecreation.bookings.view) | pool_recreation | ✔ | ✔ | · | · | · | · | · | · |
| 94 | `/dashboard/pool-recreation/finance` | OW,GM,AC | any(accounting) | pool_recreation | ✔ | ✔ | · | · | · | · | · | ✔ |
| 95 | `/dashboard/pool-recreation` | OW,GM | any(poolRecreation.dashboard.view) | pool_recreation | ✔ | ✔ | · | · | · | · | · | · |
| 96 | `/dashboard/pool-recreation/instructors` | OW,GM | any(poolRecreation.instructors.view) | pool_recreation | ✔ | ✔ | · | · | · | · | · | · |
| 97 | `/dashboard/pool-recreation/inventory` | OW,GM,AC | any(inventory_report) | pool_recreation | ✔ | ✔ | · | **+** | **+** | **+** | · | ✔ |
| 98 | `/dashboard/pool-recreation/rentals` | OW,GM | any(poolRecreation.rentals.view) | pool_recreation | ✔ | ✔ | · | · | · | · | · | · |
| 99 | `/dashboard/pool-recreation/reports` | OW,GM,AC | any(reports) | pool_recreation | ✔ | ✔ | · | · | · | · | · | ✔ |
| 100 | `/dashboard/pool-recreation/settings` | OW,GM | any(business_units_manage) | pool_recreation | ✔ | **−** | · | · | · | · | · | · |
| 101 | `/dashboard/pool-recreation/staff` | OW,GM | any(staff) | pool_recreation | ✔ | ✔ | · | · | · | · | · | · |
| 102 | `/dashboard/properties` | OW,GM | any(properties) | — | ✔ | ✔ | · | · | · | · | · | · |
| 103 | `/dashboard/reports` | OW,GM,AC | any(reports) | — | ✔ | ✔ | · | · | · | · | · | ✔ |
| 104 | `/dashboard/reservations` | OW,GM,FD | any(accommodation.reservations.view) | accommodation | ✔ | ✔ | ✔ | · | · | · | · | **+** |
| 105 | `/dashboard/restaurant/dining-areas` | OW,GM | any(restaurant.diningAreas.view) | restaurant | ✔ | ✔ | · | · | · | · | · | · |
| 106 | `/dashboard/restaurant/finance` | OW,GM,AC | any(accounting) | restaurant | ✔ | ✔ | · | · | · | · | · | ✔ |
| 107 | `/dashboard/restaurant` | OW,GM | any(restaurant.dashboard.view) | restaurant | ✔ | ✔ | · | · | · | · | · | · |
| 108 | `/dashboard/restaurant/inventory` | OW,GM,KI,AC | any(inventory_report) | restaurant | ✔ | ✔ | · | **+** | ✔ | **+** | · | ✔ |
| 109 | `/dashboard/restaurant/menu-categories` | OW,GM | any(restaurant.menu.view) | restaurant | ✔ | ✔ | · | · | · | · | · | · |
| 110 | `/dashboard/restaurant/menu` | OW,GM | any(restaurant.menu.view) | restaurant | ✔ | ✔ | · | · | · | · | · | · |
| 111 | `/dashboard/restaurant/promotions` | OW,GM | any(restaurant.promotions.view) | restaurant | ✔ | ✔ | · | · | · | · | · | · |
| 112 | `/dashboard/restaurant/recipes` | OW,GM,KI | any(restaurant.recipes.view, bar.drinks.view, coffeeShop.menu.view) | restaurant / bar / coffee_shop | ✔ | ✔ | · | · | ✔ | · | · | · |
| 113 | `/dashboard/restaurant/reports` | OW,GM,AC | any(reports) | restaurant | ✔ | ✔ | · | · | · | · | · | ✔ |
| 114 | `/dashboard/restaurant/reservations` | OW,GM,FD | any(restaurant.reservations.view) | restaurant | ✔ | ✔ | ✔ | · | · | · | · | · |
| 115 | `/dashboard/restaurant/settings` | OW,GM | any(business_units_manage) | restaurant | ✔ | **−** | · | · | · | · | · | · |
| 116 | `/dashboard/restaurant/staff` | OW,GM | any(staff) | restaurant | ✔ | ✔ | · | · | · | · | · | · |
| 117 | `/dashboard/restaurant/tables` | OW,GM | any(restaurant.tables.view) | restaurant | ✔ | ✔ | **+** | · | **+** | · | · | · |
| 118 | `/dashboard/rooms` | OW,GM,FD,HK | any(properties, reservations, accommodation.reservations.view, housekeeping, housekeeping_assign) | accommodation | ✔ | ✔ | ✔ | ✔ | · | · | · | **+** |
| 119 | `/dashboard/security` | OW,GM,SE | any(security) | — | ✔ | ✔ | · | · | · | · | ✔ | · |
| 120 | `/dashboard/settings` | OW,GM | any(settings, staff) | — | ✔ | ✔ | · | · | · | · | · | · |
| 121 | `/dashboard/spa/appointments` | OW,GM | any(spa.appointments.view) | spa | ✔ | ✔ | · | · | · | · | · | · |
| 122 | `/dashboard/spa/finance` | OW,GM,AC | any(accounting) | spa | ✔ | ✔ | · | · | · | · | · | ✔ |
| 123 | `/dashboard/spa` | OW,GM | any(spa.dashboard.view) | spa | ✔ | ✔ | · | · | · | · | · | · |
| 124 | `/dashboard/spa/inventory` | OW,GM,AC | any(inventory_report) | spa | ✔ | ✔ | · | **+** | **+** | **+** | · | ✔ |
| 125 | `/dashboard/spa/packages` | OW,GM | any(spa.packages.view) | spa | ✔ | ✔ | · | · | · | · | · | · |
| 126 | `/dashboard/spa/reports` | OW,GM,AC | any(reports) | spa | ✔ | ✔ | · | · | · | · | · | ✔ |
| 127 | `/dashboard/spa/retail-sales` | OW,GM | any(spa.retail.view) | spa | ✔ | ✔ | · | · | · | · | · | · |
| 128 | `/dashboard/spa/settings` | OW,GM | any(business_units_manage) | spa | ✔ | **−** | · | · | · | · | · | · |
| 129 | `/dashboard/spa/staff` | OW,GM | any(staff) | spa | ✔ | ✔ | · | · | · | · | · | · |
| 130 | `/dashboard/spa/therapists` | OW,GM | any(spa.therapists.view) | spa | ✔ | ✔ | · | · | · | · | · | · |
| 131 | `/dashboard/spa/treatment-categories` | OW,GM | any(spa.treatments.view) | spa | ✔ | ✔ | · | · | · | · | · | · |
| 132 | `/dashboard/spa/treatment-rooms` | OW,GM | any(spa.treatmentRooms.view) | spa | ✔ | ✔ | · | · | · | · | · | · |
| 133 | `/dashboard/spa/treatments` | OW,GM | any(spa.treatments.view) | spa | ✔ | ✔ | · | · | · | · | · | · |
| 134 | `/dashboard/staff-leave` | OW,GM | any(staff) | — | ✔ | ✔ | · | · | · | · | · | · |
| 135 | `/dashboard/staff` | OW,GM | any(staff) | — | ✔ | ✔ | · | · | · | · | · | · |
| 136 | `/dashboard/subscription` | OW | any(settings, business_units_manage) | — | ✔ | · | · | · | · | · | · | · |
| 137 | `/dashboard/suppliers` | OW,GM,AC | any(suppliers) | — | ✔ | ✔ | · | · | · | · | · | ✔ |
| 138 | `/dashboard/transportation/bookings` | OW,GM | any(transportation.bookings.view) | transportation | ✔ | ✔ | · | · | · | · | · | · |
| 139 | `/dashboard/transportation/drivers` | OW,GM | any(transportation.drivers.view) | transportation | ✔ | ✔ | · | · | · | · | · | · |
| 140 | `/dashboard/transportation/finance` | OW,GM,AC | any(accounting) | transportation | ✔ | ✔ | · | · | · | · | · | ✔ |
| 141 | `/dashboard/transportation` | OW,GM | any(transportation.dashboard.view) | transportation | ✔ | ✔ | · | · | · | · | · | · |
| 142 | `/dashboard/transportation/inventory` | OW,GM,AC | any(inventory_report) | transportation | ✔ | ✔ | · | **+** | **+** | **+** | · | ✔ |
| 143 | `/dashboard/transportation/locations` | OW,GM | any(transportation.locations.view) | transportation | ✔ | ✔ | · | · | · | · | · | · |
| 144 | `/dashboard/transportation/reports` | OW,GM,AC | any(reports) | transportation | ✔ | ✔ | · | · | · | · | · | ✔ |
| 145 | `/dashboard/transportation/service-categories` | OW,GM | any(transportation.services.view) | transportation | ✔ | ✔ | · | · | · | · | · | · |
| 146 | `/dashboard/transportation/services` | OW,GM | any(transportation.services.view) | transportation | ✔ | ✔ | · | · | · | · | · | · |
| 147 | `/dashboard/transportation/settings` | OW,GM | any(business_units_manage) | transportation | ✔ | **−** | · | · | · | · | · | · |
| 148 | `/dashboard/transportation/staff` | OW,GM | any(staff) | transportation | ✔ | ✔ | · | · | · | · | · | · |
| 149 | `/dashboard/transportation/vehicles` | OW,GM | any(transportation.vehicles.view) | transportation | ✔ | ✔ | · | · | · | · | · | · |

**Summary of per-role changes (new-tenant defaults, every unit active):** Owner: none. GM: −9 unit Settings pages (needs `business_units_manage`, which GM never held). Front Desk: +Invoices, +Restaurant Tables; −Accommodation Inventory (no `inventory_report`). Housekeeping: +9 unit Inventory pages, +Concierge. Kitchen: +9 unit Inventory pages, +Restaurant Tables. Laundry: +9 unit Inventory pages. Security: none. Accountant: +Analytics, +Guests, +Reservations (read-only), +Rooms. Every "+" is authority the backend already granted; every "−" is a page whose primary API the backend already refused. Nav visibility changes follow the same rule (§6).

---

**WP-8A2 IMPLEMENTED LOCALLY — READY FOR ARCHITECTURE AND ACCEPTANCE REVIEW**
