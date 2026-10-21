# Hospitality Core — Phase P1: Shared Platform and Management Workspaces — Implementation Report

**Scope:** the Owner (P1-A), General Manager (P1-B) and Branch / Property Manager (P1-C) management workspaces, per the P1 brief. Paths are relative to the git root `web/`. Nothing was pushed or deployed. No database migration was created or applied. The Codex worktree was not modified.

---

## 1. Starting Git state

| Fact | Verified value |
|---|---|
| Branch | `epic-1-business-platform` |
| HEAD at start | `850cc07` "feat(accountability): WP-8B audit log and payment receiver attribution" (verified fresh) |
| Tracked changes at start | none |
| Untracked at start (left untouched, not committed) | the `HOSPITALITY_CORE_*` audit/blueprint `.md` files, `backend/.payment-health-check.ts`, `backend/.payment-webhook-check.ts`, `backend/src/__tests__/acceptance/` |
| Codex worktree | `../codex-hospitality-worktree`, branch `codex/owner-branch-permissions-billing`, HEAD `e5fc727` (WIP checkpoint). Only a line-ending-only change to `web/src/routeTree.gen.ts` uncommitted there. |
| Codex paused? | A `codex` process was still running on the machine, but no file in that worktree had been written for ~40 minutes before this work began and its WIP was committed (`e5fc727`, 11:45). Treated as paused; nothing in that worktree was read for integration other than commit `38c3113`, and nothing was written there. |
| Databases (`npm run db:identify`) | dev `hospitality_core_dev` :5437 (development); shadow :5438 (disposable-shadow); test `hospitality_core_test` :5439 (disposable-test); all independent. |
| Test DB | Found at 118/119 (the tmpfs test cluster had been recreated). Re-prepared with the approved wrapper `npm run db:test:prepare` (disposable test DB only) → 119/119. |

## 2. Landing-fix integration result

**Integrated: `38c3113` cherry-picked as `38cb321`** (`git cherry-pick -x`, no conflicts).

Checks performed before integrating:
- `git show 38c3113`: exactly two files — `web/src/lib/capabilities/landing.ts` (+2 lines: skip `/dashboard/owner*` landing candidates when a branch is explicitly selected) and `web/tests/capabilities/landing.test.ts` (+5 lines, one test). Nothing else.
- Not already present: `git merge-base --is-ancestor 38c3113 HEAD` → false; `landing.ts` unchanged on main between `d132658` (merge base) and `850cc07`.
- No dependency on the unfinished billing / BU-scope work: its parent is `d132658` (already on main); it touches neither `schema.prisma`, migrations, subscriptions, payments nor permissions; it uses only `AccessContext.propertySelected`, which already exists on main. The integration assessment (CX-05) recommended exactly this cherry-pick.
- After the pick: frontend typecheck clean, `bun test tests` 86 pass.
- **Not integrated:** `e5fc727` (WIP) and `0838321` (plan doc). No broad merge.

Note: P1-B later changes where an Owner lands after selecting a branch (`/dashboard/manage` instead of `/dashboard` or `/dashboard/restaurant`). The cherry-picked behaviour (never land in the portfolio once a branch is selected) is preserved; its test expectations were updated to the new destination and extended to an empty branch.

## 3. Existing functionality reused

- **Authorization chain unchanged:** `requireAuth → attachPropertyContext → requireBusinessUnit → requirePermission / requireRole → withTenant (RLS)`. No authorization rule was loosened; no default grant, legacy implication or role semantic was changed.
- **WP-8A2 capability layer** (`useCapabilities`, route registry, landing, nav, `ACTIONS`): every new page, link and section is gated through it; no second permission system.
- **WP-8B audit log** (`recordAuditEvent`, append-only `audit_logs`): new events added to the code catalogue only (the `action`/`resourceType` columns are text — no migration).
- **WP-8A1 grant ceiling + tenant authorization lock:** reused unchanged for access grants; the new role delete takes the same lock.
- Existing endpoints reused by the workspaces: `/properties*`, `/staff*`, `/staff-shifts*` (clock-in/out, attendance), `/leave-requests*`, `/work-assignments`, `/my-business-units`, `/business-units/:id/install`, `/subscriptions/me`, `/notifications`, `/audit-logs`, `/maintenance-tasks`, `/security-logs`, `/guest-requests`, `/inventory-items`, `/reports/dashboard`, `/reservations/operational-summary` (guest-free), unit dashboards (`/restaurant|bar|coffee-shop|gym/dashboard`), `/permissions/catalog*`, `/role-permissions`, `/roles`.
- Existing shadcn/ui components and `OpsShell` / `Panel` / `StatCard` / `EmptyState` / `ErrorState`.

## 4. Owner workspace changes (P1-A, commit `93b75e2`)

| Area | Change |
|---|---|
| Portfolio overview `/dashboard/owner` | Rebuilt: organization name + plan/status; totals (active branches vs plan limit, active Business Units vs plan, staff and logins, collected 30 days / today); "Needs your attention" (subscription status, staff with no branch in a multi-branch org — critical if they hold a login, inactive branches, branches with no active unit, pending leave per branch, rooms OOS/OOO, pending gateway payments, overdue work, branch limit reached); branch directory with installed units per branch, collected today/30 days, occupancy **only where Accommodation is active** (else staff count), staff/logins/leave per branch, "Open branch"; collected by Business Unit with the basis note; notifications; recent audit. |
| Revenue `/dashboard/owner/revenue` | Now reads the server summary. **Defect fixed:** it previously summed only payments linked to a room reservation (`pay.reservation.propertyId`), silently omitting every Restaurant/Bar/Spa/… payment while the Portfolio counted them. |
| Portfolio data scope | `dashboard.owner.tsx` layout resets a stale branch selection to "All properties" before rendering, so portfolio queries never go out under a branch `x-property-id` header (the switcher already *displayed* "Portfolio overview"). |
| Staff `/dashboard/owner/staff` | Directory with search and filters (branch incl. "no branch", status, login); branch and unit columns; **onboarding** (create staff with branch + Business Unit, using existing `POST /staff`); edit incl. branch/unit reassignment and employment status (termination confirms session revocation); profile (facts, leave history, open/completed work); grant access (role required, custom roles offered, ceiling message shown); attendance today by branch; leave awaiting decision with approve/reject. |
| Roles `/dashboard/permissions` | New **Role manager**: every role with type, logins holding it, granted/effective counts; create custom role (name, permanent key, optional "copy from" an existing role's explicit grants); rename; delete (disabled while held; server 409 anyway). Business-Unit scope is **not offered**; roles created that way through the API are flagged "not enforced: applies to the whole branch". Existing explicit/implied grid unchanged below it. |
| Branches `/dashboard/properties` | Edit branch details (name, address, phone, email); server error messages shown (e.g. branch limit); plan usage line; clearer delete text. `updateProperty` now sends the target as explicit `?propertyId` so an Owner can edit branch B while A is selected (restricted users still forced to their own branch). |
| Subscription `/dashboard/subscription` | "Plan, limits and billing" panel: status, branches used vs `maxProperties`, units in plan vs `maxBusinessUnits`, trial/period end; states plainly that plan change and billing are not self-service. `PATCH /subscriptions/me/plan` is **not** called anywhere (asserted by a test). |
| Metric honesty | `/dashboard` and `/dashboard/analytics` ADR/RevPAR tiles relabelled "(unreconciled) — uses every unit's payments, not room revenue"; "Today's revenue" relabelled "Collected today (all units)". Forecast placeholder removed from Owner navigation (DEF-12); route stays registered. |
| Audit viewer | New category label "Branches & Business Units". |

## 5. GM workspace changes (P1-B, commit `3f2de39`)

New route **`/dashboard/manage` — Management overview** (registry: `reports` + `staff`, **not unit-gated**; landing priority right after the portfolio, before the Accommodation dashboard; nav entry "Management Overview").

- Active Business Units of the branch as chips; branch name.
- KPIs: collected today and 7 days (management summary), refunded 30 days, staff on duty vs scheduled/absent, leave awaiting decision.
- **Needs attention:** absent/late staff, urgent/high open maintenance, unassigned maintenance reports, unresolved security incidents, open guest requests, stock at/below par, overdue work assignments, pending gateway payments — each fetched only when the user holds the key the API checks (`maintenance_report`, `security`, `guest_requests_queue`, `inventory_report`, `staff`).
- **Business Units today:** one card per active unit with collected today/7 days, plus live counts only where the user holds that unit's dashboard key: Accommodation (occupancy, arrivals, departures, in-house — from the guest-free operational summary), Restaurant (orders, table reservations, menu availability), Bar/Coffee (orders), Gym (active members); links to the unit and its report. Unit dashboards' own "revenue today" fields are deliberately **not** shown (different basis).
- Staff supervision: today's shifts with status; leave approvals (server blocks self-approval).
- Reports list (only routes the user can open; Accommodation analytics only when Accommodation is active), notifications, recent audit (only with `audit.view`, server-scoped to the branch), access-scope note.
- Owner on "All properties" is asked to pick a branch.

GM authority is unchanged: the GM still cannot open Portfolio, Owner Staff, Revenue, Permissions, create/delete branches, change the plan or install units (tested).

## 6. Branch Manager workspace changes (P1-C)

**Finding — what "Branch Manager" is today:**
- **Not an implemented role** (the 9 system roles have no Branch Manager; GM is described as "runs one branch").
- **Achievable as a custom-role configuration** — now creatable in the UI (P1-A role manager, optionally copying GM's grants and trimming them).
- **Its property scope is real and server-enforced:** every non-bypass login is confined by `attachPropertyContext` to `Staff.primaryPropertyId` (reads and writes; query/body/header ignored or 403/404). Proven in `p1cBranchManagerScope.test.ts`.
- **Its Business-Unit scope is NOT enforced** (`Role.scope` / `businessUnitId` stored, ignored by `hasPermission`). Proven and documented by a test; the UI never offers it.
- **Multi-branch (area) managers are impossible** without scoped multi-role assignment (WP-8C). Blocked, not simulated.

New route **`/dashboard/property` — Property overview** (registry: any of `staff`, `reports`, `properties`; not unit-gated; nav "Property Overview" under Branch):
- Branch profile with edit (only with `properties`; server confines to own branch; audited).
- Business Units active here with links; branch settings link.
- Attendance today with real actions: clock in, clock out, mark absent (existing `staff` endpoints; another branch's shift → 404).
- Staff assigned to the branch (server-filtered).
- Open maintenance (with `maintenance_report`) and unresolved security log entries (with `security`).
- Sales by Business Unit (collected, with the basis note) when `reports` is held.
- Notifications, access-scope note, and an explicit "Not available in this workspace yet" list (multi-branch, unit-limited managers, Owner-only actions).

## 7. New frontend interfaces

- Routes: `web/src/routes/dashboard.manage.tsx`, `web/src/routes/dashboard.property.tsx` (route tree regenerated by the build).
- Shared components: `web/src/components/management/ManagementKit.tsx` (`useCanOpen`, `GuardedLink`, `ManagementSection` with loading/error/empty states, `CollectedBasisNote`, `RevenueByUnitTable`, `AttentionList`, `RecentNotificationsPanel`, `RecentAuditPanel`, `StaffRosterTable`, `AccessScopeNote`), `RoleManager.tsx`, `UnitOverview.tsx`.
- Libraries: `web/src/lib/business-unit-names.ts` (unit names, home and report routes), `web/src/lib/role-admin.ts`.
- API clients: `getManagementSummary` (reports.ts), `createRole` / `renameRole` / `deleteRole` (permissions.ts).
- Rebuilt: Owner portfolio, revenue, staff pages; extended permissions, branches, subscription pages.

## 8. New or modified backend endpoints

| Endpoint | Guard | Purpose |
|---|---|---|
| **NEW** `GET /reports/management-summary` | `requireAuth`, `attachPropertyContext`, `reports` | Completed payments by branch × Business Unit for today / 7 / 30 days (UTC), pending count, refunded totals, with the basis described in the payload. Justification for a new endpoint: the existing `/payments/totals-by-business-unit` cannot group by branch in one call and requires `payments` (collection authority); `/reports/dashboard` already gives `reports` holders all-unit collections, so no new authority is created. |
| **NEW** `PATCH /roles/:key` | `requireAuth`, `requireRole("OWNER")` | Rename a custom role (key immutable); 400 for system roles; audited `role.updated`. |
| **NEW** `DELETE /roles/:key` | `requireAuth`, `requireRole("OWNER")` | Delete an unused custom role and its grants under the tenant authorization lock; 409 while any login holds it; audited `role.deleted`. |
| MOD `GET /permissions/catalog/roles` | unchanged (Owner) | Adds `assignedUsers` per role. |
| MOD `POST /properties`, `PATCH /properties/:id` | unchanged | Audited (`property.created` / `property.updated`, only changed fields, contacts masked). PATCH 404 on unknown id instead of 500. |
| MOD `DELETE /properties/:id` | unchanged (Owner) | Refuses (409) while staff are assigned — previously the `Staff.primaryPropertyId` FK default **ON DELETE SET NULL** silently un-assigned them, locking their logins out in a multi-branch org. Other FK refusals → 409, not 500. Audited `property.deleted`. |
| MOD `POST /business-units/:id/install`, `PATCH /business-units/:id` | unchanged | Audited `business_unit.installed` / `business_unit.status_changed` in the same transaction; cache invalidated after commit. |
| MOD `PATCH /leave-requests/:id/decide` | unchanged | **DEF-13 fixed:** the requester cannot decide their own request (403), whatever the role. |

## 9. Database changes

**None.** No schema change, no migration, no Codex migration used. Dev database not touched beyond `db:identify` / `db:migrate:status` (read-only). The disposable test database was re-prepared with `npm run db:test:prepare` (approved wrapper) and used by the test suites only. No raw Prisma/psql/DROP/TRUNCATE.

## 10. Permission and property-scope enforcement

- Every new read/write goes through the existing chain; scope comes only from `attachPropertyContext` (tested: query, body and `x-property-id` all refused for another branch).
- Frontend gating is UX only and mirrors the server key of each section's API; every refusal shows the server's message.
- Owner-only operations remain `requireRole("OWNER")` (mirrored by `platform.ownerAdministration`).
- BU-scoped roles: not offered; existing ones flagged as unenforced. Enforcement remains a registered gap (GAP-R02, Phase 1(e) / WP-8C).

## 11. Business-unit independence verification

| Configuration | Evidence |
|---|---|
| Restaurant-only tenant | Backend: summary returns only `restaurant` (P1-A, P1-B suites); GM lands on `/dashboard/manage` (landing test); management and property routes allowed with no Accommodation (frontend tests). |
| Accommodation-only / hotel | Landing and route tests; Accommodation card only renders where the unit is active. |
| Multi-unit property | Unit cards are generated from `GET /my-business-units` for the selected branch. |
| Multi-property tenant | Portfolio per-branch units and money; GM/manager confinement tests across two branches. |
| Different units per branch | P1-A fixture: branch 0 Accommodation+Restaurant, branch 1 Restaurant; summary splits correctly. |
| Limited / custom roles | `LIGHT_MANAGER` (reports+staff) and `BRANCH_MANAGER` custom roles tested end to end. |
| Empty branch | Management/property overview allowed with no unit; "no Business Unit is active" states. |

## 12. Workflow acceptance matrix

Legend: ✔ backend-verified by a real-DB test · ◐ wired to existing tested endpoints, UI not browser-verified · — not applicable.

| Workflow | Data loads | Authorized action | Backend validates | Persists | Isolation | Audit | Status |
|---|---|---|---|---|---|---|---|
| Portfolio overview (Owner) | ✔ summary | — | ✔ | — | ✔ tenant | — | ◐ UI |
| Revenue on one basis | ✔ | — | ✔ | — | ✔ | — | ◐ UI |
| Create custom role (+copy) | ✔ | ✔ | ✔ Owner-only | ✔ | ✔ | ✔ role.created | ◐ UI |
| Rename / delete custom role | ✔ | ✔ | ✔ 400/403/404/409 | ✔ | ✔ cross-tenant 404 | ✔ | ◐ UI |
| Staff onboarding / reassignment | existing | existing | ✔ (WP-8A1) | ✔ | ✔ | ✔ staff.* | ◐ UI |
| Grant access (custom roles) | existing | existing | ✔ ceiling | ✔ | ✔ | ✔ | ◐ UI |
| Leave decision (Owner/GM) | ✔ | ✔ | ✔ self-decision 403, other branch 404 | ✔ | ✔ | not audited (gap) | ◐ UI |
| Branch create/edit/delete | ✔ | ✔ | ✔ limit, own-branch, staff-assigned 409 | ✔ | ✔ | ✔ property.* | ◐ UI |
| Business Unit activation | ✔ | ✔ | ✔ entitlement, key | ✔ | ✔ | ✔ business_unit.* | ◐ UI |
| GM management overview | ✔ every read confined | leave decisions | ✔ | ✔ | ✔ | audit read scoped ✔ | ◐ UI |
| Property overview attendance | ✔ | clock in/out/absent | ✔ other branch 404 | ✔ | ✔ | not audited (gap) | ◐ UI |
| Property details edit (manager) | ✔ | ✔ | ✔ own branch only | ✔ | ✔ | ✔ | ◐ UI |

## 13. Automated test results

| Command | After P1-A | After P1-B | After P1-C |
|---|---|---|---|
| Backend `npx tsc --noEmit` | clean | clean | clean |
| Backend `npm run build` | clean | clean | clean |
| Backend full suite `npx vitest run --no-file-parallelism` | **19 files passed, 2 skipped; 502 passed, 21 skipped, 0 failed** (331 s) | **20 files passed, 2 skipped; 508 passed, 21 skipped, 0 failed** | **21 files passed, 2 skipped; 513 passed, 21 skipped, 0 failed** (398 s) — see §13.1 |
| New backend suites | `p1aOwnerWorkspace` 17/17 | `p1bGeneralManagerWorkspace` 6/6 | `p1cBranchManagerScope` 5/5 |
| Frontend `npx tsc --noEmit -p .` | clean | clean | clean |
| Frontend `npx vite build` | clean | clean | clean |
| Frontend `bun test tests` | 92 pass, 0 fail | 93 pass, 0 fail | 98 pass, 0 fail |

Baseline before P1 (WP-8B report): backend 485 passed / 21 skipped; frontend 85 (86 after the landing fix). The 21 skipped are the 10 pre-existing skips plus the 11 `HC_ACCEPTANCE=1`-gated tests.

Coverage of brief §14: tenant isolation (cross-tenant ids, totals never mixed), property isolation (query/body/header, reads and writes), permission denial (Front Desk, GM on Owner actions, custom roles), custom-role behaviour (light manager, branch manager, grant ceiling), installed/uninstalled units, multi-property, standalone Restaurant tenants, staff workflows (create, assign, grant, attendance, leave), Owner vs GM boundaries.

### 13.1 Final regression after P1-C

- **First attempt invalidated by the environment, not by P1.** About halfway through, the shared disposable test database was re-prepared from the Codex worktree with Codex's own migration set (`20261016120000_subscription_billing_ledger` applied, WP-8B migration absent). Every suite after that point failed with "The table `public.audit_logs` does not exist" (WP-1, WP-4, WP-7; P1-A and WP-6 skipped in `beforeAll`). Suites that ran before the reset passed (WP-8A1 91, WP-8B 43, PAY hotfix 23, WP-5 23, imports). Evidence: `db:migrate:status -- --target test` showed "applied but NOT committed: 20261016120000_subscription_billing_ledger"; a new untracked `subscriptionBillingLedger.test.ts` appeared in the Codex worktree at 20:57. **Codex was therefore not paused during P1-C** (it was idle at the start of P1). Nothing in the main worktree was touched by it.
- Recovery: confirmed no process was running from the Codex worktree, re-prepared the disposable test DB with the approved wrapper (`npm run db:test:prepare` → 119/119, main's migrations), and re-ran.
- **Final run: 21 files passed, 2 skipped; 513 passed, 21 skipped, 0 failed (398 s).** 513 = 485 (WP-8B baseline) + 17 (P1-A) + 6 (P1-B) + 5 (P1-C).
- Backend source is byte-identical between the P1-B commit and P1-C (P1-C adds a test file only); the P1-B full run was also green.
- Dev database: `db:migrate:status -- --target dev` → 119/119, nothing pending (read-only check).
- Registered as ENV-01 in the gaps register: worktrees need separate test databases (or coordination) before parallel work.

## 14. Manual browser checklist (NOT performed — no browser tool in this environment)

Use the dev/acceptance environment only; check 375 px, tablet and desktop.

| # | Login | Steps | Expected |
|---|---|---|---|
| P1-01 | Owner, 2+ branches | Log in | Portfolio: org name, plan, totals; attention list; branch cards with units; no room widgets on a Restaurant-only branch |
| P1-02 | Owner | Open a branch from the portfolio, then browser-back to `/dashboard/owner` | Brief blank, then the portfolio again with organization-wide figures; switcher shows "Portfolio overview" |
| P1-03 | Owner | Revenue | Totals equal the sum of the per-branch table; basis note visible; refunds and pending shown separately |
| P1-04 | Owner | Staff → Add staff member (pick branch and unit) → Grant access with a custom role | Appears with branch; login works only at that branch |
| P1-05 | Owner | Staff → filter "No branch assigned" in a multi-branch org | Unassigned people listed; portfolio flags them |
| P1-06 | Owner | Staff Permissions → New custom role "Branch Manager", copy GM, untick some keys | Role listed as Custom, 0 logins; grid shows its keys |
| P1-07 | Owner | Try deleting a role held by someone | Delete disabled; via API 409 message |
| P1-08 | Owner | Rename a custom role; check Audit Log | "Custom role renamed" with from/to |
| P1-09 | Owner | Branches → edit a branch, add one beyond plan limit | Saved and audited; limit message from server |
| P1-10 | Owner | Delete a branch with staff assigned | Refused with "staff assigned" message; nothing removed |
| P1-11 | Owner | Subscription | Plan/limits panel; no plan-change control |
| P1-12 | GM (hotel) | Log in | Lands on Management overview; Accommodation card with occupancy/arrivals; Restaurant card |
| P1-13 | GM (Restaurant-only tenant) | Log in | Lands on Management overview; only Restaurant card; no Accommodation wording |
| P1-14 | GM | Approve own leave request | Error "You can't approve or reject your own leave request" |
| P1-15 | GM | Open `/dashboard/owner`, `/dashboard/permissions` by URL | Access-denied screen, no redirect loop |
| P1-16 | Custom Branch Manager (reports+staff+properties) | Log in; Property Overview; clock someone in; edit branch phone | Works for own branch; switcher shows only own branch |
| P1-17 | Same | Edit `x-property-id` / URL to another branch (devtools) | Server 403/404; nothing changes |
| P1-18 | Front Desk | Look for Management/Property overview | Not in nav; URL shows access denied |
| P1-19 | Dashboard (`/dashboard`) | View KPI tiles | ADR/RevPAR marked "(unreconciled)" |
| P1-20 | All | 375 px | Tables scroll horizontally inside panels; dialogs fit; focus rings visible |

## 15. Known limitations

1. **Revenue reconciliation not solved, only made honest:** "Collected" (completed payments, cash basis, UTC, dated at initiation) is the single management figure; ADR/RevPAR (DEF-04) and the stay-based Accommodation report (GAP-F10) remain unreconciled and are labelled as such. Unit dashboards' own revenue fields are not shown in management views.
2. **Business-Unit-scoped roles remain unenforced** (GAP-R02). The UI no longer offers them; API-created ones are flagged.
3. **No multi-branch manager** (GAP-R03, WP-8C).
4. Leave decisions and attendance changes are **not audited** (outside the WP-8B catalogue; recommended for the audit extension).
5. **Suspended/disabled Business Units cannot be re-activated from the UI**: `GET /my-business-units` lists only ACTIVE installations and `install` answers 409 for an existing row. No suspend control was added for that reason (would strand the unit).
6. Organization profile (tenant name/email) has no edit endpoint; shown read-only.
7. Staff self-service, role change / login revoke / password reset for staff (GAP-R04, GAP-W01) not in P1.
8. `GET /roles` (any staff) and `/notifications` unchanged; notification targeting still property-only (GAP-N01).
9. A Business-Unit installation that is tenant-wide (no property) and per-branch installations are both shown as "active here" exactly as `/my-business-units` reports them.
10. No browser verification (checklist §14).

## 16. Deferred product decisions

| Decision | Why it blocks | Register |
|---|---|---|
| D-P02 scope model / BU-scoped roles | Needed before a unit-limited manager can be safe | GAP-R02 |
| WP-8C scoped multi-role (area manager) | Multi-branch manager | GAP-R03 |
| DEC-16 / GAP-P01/P03 subscription billing | Paid plan changes; free `PATCH /subscriptions/me/plan` deliberately unused | — |
| Revenue basis unification (DEC-19 business date, GAP-F10) | One revenue number across reports | DEF-04 |
| Approval engine (GAP-F05) | Leave is the only approval surfaced; no maker-checker for money | — |
| D-P09 Tenant Administrator | Delegating Owner-only administration | — |

## 17. Local commit hashes

| Commit | Content |
|---|---|
| `38cb321` | Cherry-pick of Codex `38c3113` (landing fix only) |
| `93b75e2` | P1-A Owner workspace |
| `3f2de39` | P1-B General Manager workspace |
| the commit that adds this report (`git log -1 -- HOSPITALITY_CORE_P1_SHARED_MANAGEMENT_WORKSPACES_IMPLEMENTATION_REPORT.md`) | P1-C Branch / Property Manager workspace + this report |

## 18. Recommended next phase

**Phase 1(e) authority foundations (WP-8C + D-P02)**: enforce `Role.businessUnitId` and add scoped multi-role assignment, then re-enable unit-scoped roles in the role manager and add the multi-branch manager view on top of the P1 shared components. In parallel, the first business-unit vertical should be **Restaurant (Phase 4)** — it is the most common standalone unit, the P1 overview already shows its live counts, and it depends on closing SEC-05 (kitchen reads) first. Before any of this reaches production, PAY-02 (BLK-01) remains the release blocker.

## 19. Verification addendum — Business Unit role scope (2026-10-21)

The P1-C statements above that `Role.scope` / `businessUnitId` are ignored describe the earlier implementation state and are superseded by the current permission service. `hasPermission` and `getMyResources` now filter resources against a `BUSINESS_UNIT` role's `businessUnitId`; the Owner `PUT /role-permissions` endpoint rejects cross-unit grants before replacing stored permissions. A Restaurant-scoped role therefore cannot receive `spa.appointments.view`, even if Spa is installed at the same branch. Property isolation remains separately enforced by `attachPropertyContext`, while Business Unit installation gates remain enforced by the unit routers. The corrected real-Postgres P1-C regression test verifies these boundaries and the grant rejection. This addendum records the current code behavior; it does not weaken or alter authorization.

The prior P1-C fixture attempted to seed a Restaurant-scoped role with a Spa permission, causing `beforeAll` to fail correctly. Its teardown also awaited a server-close callback when no server had been started, leaving an unresolved Promise. The test now uses a valid Restaurant grant, asserts cross-unit grant rejection and preservation of the valid grant, and safely handles setup failure before server startup.
