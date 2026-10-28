# Razzo WP-8C — Baseline Reconciliation (Checkpoint A)

Date: 2026-10-28 · Mode: inspection only (this document precedes any WP-8C code).
Method: read the current source, migrations and tests in the chosen baseline; the older audit documents were used only to know what to look for.

## 1. Verified starting point

| Fact | Verified value |
|---|---|
| Baseline commit | `22cdda3` "Accommodation: agreed price on staff bookings…" on branch `feature/accommodation-simplification` |
| Why this baseline | It is the newest approved line: it contains the deployed release `90b58e6` (ancestor, verified with `git merge-base --is-ancestor`), plus 10 later commits (Accommodation simplification). It also contains the role architecture work (WP-8A1 `902fcab`, WP-8A2 `c5bbdb8`, WP-8B `850cc07`, P1-A/B/C `93b75e2`/`3f2de39`/`abdf099`). |
| Simplification merged? | **No.** `22cdda3` is reachable only from `feature/accommodation-simplification` and the CI artifact branch `ci/release-artifact-22cdda3`. `epic-1-business-platform` (primary checkout `web/`, `024fcb7`) does **not** contain it. Production runs `90b58e6`. |
| Other worktrees (left untouched) | `web/` (`epic-1-business-platform`, has unrelated uncommitted edits), `accommodation-completion-worktree`, `codex-hospitality-worktree`, `release-staging-worktree`, `accommodation-simplification-worktree` |
| Work branch | New worktree `wp8c-roles-worktree`, branch `feature/wp8c-scoped-roles`, created from `22cdda3`. Nothing merged, nothing pushed. |
| Database used | The disposable test cluster only (`hospitality_core_test`, port 5439, classified `disposable-test` by the db-safety wrapper). Development DB and production untouched. |

## 2. Authorization as it actually is at `22cdda3`

The backend is **Express** (not Fastify), Prisma + PostgreSQL with row-level security through the non-superuser `app_user`.

| # | Question | Answer (with evidence) |
|---|---|---|
| 1 | Branch/commit | above |
| 2 | Simplification merged | no (above) |
| 3 | Branches with the role architecture | `epic-1-business-platform` and the simplification branch (a superset); `codex/*` branches carry earlier/parallel variants |
| 4 | Middleware chain | `requireAuth → attachPropertyContext → requireBusinessUnit → requirePermission(resource)` then `withTenant` (RLS). `modules/auth/authMiddleware.ts`, `shared/http/propertyContext.ts`, `modules/businessUnits/businessUnitMiddleware.ts`, `modules/permissions/permissionMiddleware.ts` |
| 5 | Role cardinality | **Exactly one**: `User.role` (a string = `Role.key`). There was no assignment table. |
| 6 | Permission resolution | `hasPermission(tenantId, role, resource)`: bypass flag → allow; else `RolePermission` rows for that role, expanded by `LEGACY_IMPLIED_RESOURCES`, cached 30 s per `tenant:role` (`permissionService.ts`). 148 resource keys (`permissionCatalog.ts`). |
| 7 | Property scope | `getUserBranchScope`: UNRESTRICTED (bypass) / OWN_BRANCH (`Staff.primaryPropertyId`, or the tenant's only branch) / NO_ACCESS. **One branch per login.** `attachPropertyContext` refuses any other branch. |
| 8 | Business-unit scope | **Partly enforced.** BU *installation/entitlement* is enforced per route (`requireBusinessUnit`). A `BUSINESS_UNIT`-scoped *role* is enforced for dotted keys only (`resourceFitsRoleScope`, added 2026-10-21 — the P1 report §19 addendum is correct; the earlier "unenforced" statements are superseded). Undotted unit-specific keys (`kitchen_orders/manage/menu`) were not classified. The existing test only checked classification, not runtime behaviour. |
| 9 | Positions/responsibilities | `Department`, `Position`, `PositionAssignment` (WP-6) are organizational data; `Staff.responsibilities` is a string array; **none carries authority** (verified: no authorization code reads them). |
| 10 | `/my-permissions` and navigation | `/my-permissions` returned the primary role's keys. The frontend does not use it: it builds its snapshot from `/permissions/catalog` (`me.effective`, primary role only) and decides routes/landing/nav from the registry (`web/src/lib/capabilities/*`). The snapshot was keyed per user, not per branch. |
| 11 | Role change / revocation behaviour | **Stale.** The JWT carried `role` and `requireAuth` trusted it for the token's life (the code comment said "role changes take effect on next login"). Sessions are revocable (WP-1) and terminated staff are blocked, but a role change had no effect on live sessions. No endpoint existed to change a role at all. |
| 12 | Several roles per staff member? | **No.** Single role, single branch. Tests used composite custom roles as the only workaround. |

## 3. What exists and works (preserved)

Tenant/organization isolation (RLS), the grant ceiling and tenant authorization lock (WP-8A1), the capability layer and landing (WP-8A2), the audit log (WP-8B), Owner/GM/Branch Manager workspaces and the role manager UI (P1), BU installation gates, WP-1 session revocation. **No Accommodation operating-model code is reintroduced.**

## 4. Incomplete or documented-but-not-reflected

| Item | State at baseline |
|---|---|
| Multi-role / multi-branch | Missing (this package) |
| BU scope for *roles* | Dotted keys only; no per-assignment unit narrowing |
| Own-work | `/work-assignments/mine` (read-only list) existed; no worker-side update path; every state change needed a manager key |
| Role templates | The Matrix's 38 templates existed only in a document |
| Branch list for the switcher | `/properties` returned exactly one branch for a restricted user |
| Landing for standalone units | Works (P1 §11 tests); landing is "first permitted workspace in a fixed list" |
| Documentation drift | Matrix (Oct 16) still says no UI creates custom roles (`RoleManager.tsx` now does) and that `Role.scope` is unenforced |

## 5. Planned but missing (explicitly NOT part of WP-8C)

Approval engine, cashier sessions, receipts, waiter/KDS/cashier/My-Rooms interfaces, the bundled `*.manage` key splits, a business date, charge-to-room contract, guest-portal decoupling (D-P08), Flutter. See `RAZZO_ROLE_WORKSPACE_IMPLEMENTATION_STATUS.md`.

## 6. Required code and database changes (decided from the above)

1. **One additive table** `user_role_assignments` (RLS, partial unique index on active rows, revocation CHECK). `User.role` stays the primary role (dual-read) — **no backfill, no rewrite of existing rows**.
2. A per-request access snapshot and a scope-aware permission function; replace the 12 direct `hasPermission(tenantId, role, …)` call sites that read the request's role.
3. `attachPropertyContext` accepts primary + assignment branches; branch-confined routes follow the validated active branch.
4. `requireAuth` reads the current role from the User row.
5. Assignment lifecycle endpoints with the existing grant-ceiling/audit discipline.
6. Own-work endpoints on existing relationships (`assignedToStaffId`, `WorkAssignment.staffId`).
7. Template catalogue recovered from the Matrix + an apply mechanism.
8. Frontend: branch-aware capability snapshot, derived workspace list.

## 7. Decisions needed from the product owner (recorded, not assumed)

| Decision | Status |
|---|---|
| D-P02 (scope model) | **Implemented as the safe subset**: assignment = (role, branch, optional unit). Organization-wide extra assignments are deliberately not offered — a multi-branch manager is expressed as one assignment per branch. Confirm this is the intended semantics. |
| Enforcing own-room for the default HOUSEKEEPING role | **Blocked on a product decision**: it would tighten behaviour for every existing housekeeper. Mechanism provided, not enabled. |
| D-P08 (guest portal independent of Accommodation) | Documented; untouched (separate package per the original roadmap). |
