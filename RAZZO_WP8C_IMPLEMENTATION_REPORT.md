# Razzo WP-8C — Implementation Report
## Scoped multi-role assignment, business-unit authorization, own-work foundation, role templates, workspace foundation

**Status: IMPLEMENTED LOCALLY — backend and frontend gates green; browser (Playwright) verification NOT performed (see §9). Nothing pushed, merged, deployed or migrated outside the disposable test database.**

Companion documents: `RAZZO_WP8C_BASELINE_RECONCILIATION.md`, `RAZZO_WP8C_AUTHORIZATION_ARCHITECTURE.md`, `RAZZO_ROLE_WORKSPACE_IMPLEMENTATION_STATUS.md`.

## 1. Verified starting commit
`22cdda3` (`feature/accommodation-simplification`, contains deployed `90b58e6`). Work branch `feature/wp8c-scoped-roles`, worktree `wp8c-roles-worktree` (all other worktrees and the primary checkout's unrelated uncommitted edits were left untouched).

## 2. Existing functionality reused (not rebuilt)
The `requireAuth → attachPropertyContext → requireBusinessUnit → requirePermission` chain, RLS/`withTenant`, the 148-key catalogue and legacy implications, the WP-8A1 grant ceiling and tenant authorization lock, WP-8B audit (`recordAuditEvent`, closed action catalogue), WP-1 session revocation, the P1 role manager and management workspaces, the WP-8A2 capability registry/landing, `WorkAssignment`, `MaintenanceTask`, `resolveStaffIdForUser`. The BU role-scope enforcement added on 2026-10-21 (`resourceFitsRoleScope`) was found already correct for dotted keys and was reused and extended rather than re-implemented.

## 3. Code and database changes

**Database (additive, one migration):** `20261027120000_wp8c_user_role_assignments` — enum `RoleAssignmentStatus`; table `user_role_assignments` (RLS + FORCE + `tenant_isolation` policy, `GRANT … TO app_user`); indexes on `(tenantId,userId,status)` and `(tenantId,propertyId,status)`; **partial unique index** on ACTIVE `(userId, roleKey, propertyId, COALESCE(businessUnitId,''))`; CHECK `(status='REVOKED') = (revokedAt IS NOT NULL)`; 3 FKs. No existing table, column, row or migration was altered; **no backfill** (`User.role` remains the primary role — dual-read).

**Backend (new):** `permissions/accessSnapshot.ts`, `permissions/accessControl.ts`, `permissions/authorityCeiling.ts`, `staff/roleAssignmentService.ts`, `staff/roleAssignmentRoutes.ts`, `workAssignments/ownWork.ts`, `roles/roleTemplates.ts`, `roles/roleTemplateRoutes.ts`.
**Backend (changed):** `permissionMiddleware.ts` (scope-aware `requirePermission`/`requireAnyPermission`/`requestHasPermission`), `permissionService.ts` (exports, `UNIT_SPECIFIC_SHARED_KEYS`, `resourceFitsAssignmentUnit`), `propertyContext.ts` (primary + assignment branches, active-branch recording), `authService.ts`/`authMiddleware.ts` (role read from the User row), `staffService.ts` (ceiling judged at the actor's branch authority), `permissionRoutes.ts` (`/my-permissions` and `/permissions/catalog` branch-aware), `propertyRoutes.ts` (branch list), `roleService.ts` (in-use check), 6 route modules (12 direct permission call sites moved to the request-scoped check), `maintenanceRoutes.ts` / `workAssignmentRoutes.ts` (own-work routes), `auditLog.ts` (5 new audit actions), `server.ts` (mounts).
**Frontend:** `model.ts` (`branchId`, `activeRoles`), `session.ts` (per-branch query key), `use-capabilities.ts`, new `workspaces.ts` + `useWorkspaces`.

## 4. Authorization and scope behavior (summary — full rules in the architecture document)
- A login has its primary role plus any number of **branch-scoped** assignments, optionally narrowed to one business unit.
- Authority is computed per assignment as role-grants ∧ branch ∧ unit — never pooled (confused-deputy guard, tested).
- A restricted login may enter only its primary branch and assignment branches; branch-confined legacy routes follow the validated active branch.
- Revocation and role change apply to the next request of an already-signed-in session; other assignments survive.
- Grant ceiling is evaluated at the target branch from the actor's own authority there (uncached, under the tenant lock); no self-grant; Owner/bypass logins are not assignable; demoting someone more powerful than you is refused; deleting a role still held by an active assignment is refused.
- Own-work: the acting Staff is resolved from the session; "not yours" = 404; forward-only transitions.

## 5. Migration details and release process
Verified by applying to the disposable test cluster (`hospitality_core_test`, 125 → 126 migrations) through the db-safety wrapper with `--target test`. Future release: backup → run `prisma migrate deploy` as `postgres` → deploy code. **Order matters:** the new code reads the table on every authenticated request, so the migration must be applied *before* the code starts (code-before-migration would 500 every request). Rollback: roll back the code first, then `DROP TABLE user_role_assignments; DROP TYPE "RoleAssignmentStatus";`.

## 6. Test results (real PostgreSQL, real RLS through `app_user`, real middleware chain, no mocks)

| Suite | Result |
|---|---|
| `wp8cScopedMultiRole.test.ts` (new) | 23 tests pass |
| `wp8cOwnWorkAndTemplates.test.ts` (new) | 13 tests pass |
| All 21 pre-existing security suites (WP-1…WP-8B, P1-A/B/C, c1/c2, payments hotfix) | pass (416 tests when run as a group, before the final two small fixes; re-verified in the full run below) |
| Backend full suite (final code, single worker, nothing else running) | **39 files passed, 1 skipped; 721 tests passed, 10 skipped (the import benchmarks), 0 failed** |
| Backend typecheck (`tsc --noEmit`) | clean |
| Backend lint | **no lint script exists in `backend/package.json`** (not run) |
| Frontend typecheck | clean |
| Frontend tests (`bun test tests`) | 236 pass / 0 fail (25 files) incl. new `wp8c-workspaces.test.ts` (7 tests) |
| Frontend lint | new files auto-formatted and clean; non-formatting rules clean on every changed file. Older touched files still show pre-existing prettier/CRLF noise from the Windows checkout (`autocrlf`), not changed here. |
| `git diff --check` | clean |
| Frontend production build (`bun run build`) | passes (client, SSR, Nitro) |

**Requested test matrix (§14) → coverage:** 1 one role ✅ · 2 two roles same BU ✅ (john) · 3 roles in two BUs ✅ (sam/BU narrowing) · 4 different roles across branches ✅ (jane/peter/lena) · 5 org-wide manager ✅ (Owner, GM-class via primary) · 6 other organization ✅ · 7 waiter vs Bar manager ✅ · 8 waiter vs cashier-only ✅ · 9 managing own permissions ✅ (self-grant refused) · 10 grant ceiling ✅ (incl. demotion) · 11 revoked while signed in ✅ · 12 uninstalled BU ✅ (kate @P2) · 13 **suspended** BU ⚠ covered by the existing `requireBusinessUnit` tests; not re-asserted for an assignment holder · 14 revoked session ✅ · 15 own-task vs another's ✅ · 16 Owner/GM ✅ (existing suites + new) · 17 legacy roles ✅ (existing suites unchanged and green) · 18 standalone Restaurant ✅ · 19 property switching ✅ · 20 navigation vs backend ✅ (`/my-permissions` agrees with the gates; frontend snapshot per branch).

## 7. Security regressions prevented (each has a failing-before/passing-after test)
Pooled-key escalation across branches; a stale JWT role surviving a role change; an assignment holder reading another branch's data through branch-confined routes; self-grant; grants beyond the actor's authority at that branch; demotion of a more powerful colleague; deletion of a role still in force; duplicate effective grants (DB-enforced); inconsistent revocation rows (DB-enforced); client-supplied staff ids deciding ownership; cross-branch/other-person work being distinguishable from non-existent work.

## 8. Known limitations
1. **Shared undotted keys are not unit-narrowed** (e.g. `payments`, `staff`, `reports`): cross-unit reach through them is an explicit, audited grant.
2. `paymentService`'s refund check and the import jobs' authorization still resolve the **primary role only**: fail-closed for assignment-only holders (they cannot refund via an assignment until those services receive the request's branch).
3. Routes that never attach a branch evaluate only the primary role (assignment holders get 403 there rather than silent access).
4. **No UI** yet for assigning roles, applying templates, or switching workspaces — endpoints and the derived list exist; the existing role manager and staff screens are unchanged.
5. Own-room for housekeepers, waiter own-orders and cashier outlet/session limits are **not enabled** (product decision / missing models) — see the architecture document §7. No approximation was introduced.
6. Template keys named by the Matrix but absent from the catalogue (e.g. `restaurant.orders.take`, `payments.receive`, `*.work`) are listed as **pending**; those templates are PARTIAL.
7. Org-wide extra assignments are intentionally not offered (branch is mandatory).
8. Assignments of a terminated staff member stay ACTIVE in the table but unusable (sessions are blocked); a reinstatement review should revoke them explicitly.
9. The full backend suite is sensitive to load (5 s Prisma fixture-transaction limit); at default parallelism, or while other heavy processes run, wp1/wp5/payHotfix/wp8a1/wp8b files intermittently fail at setup and pass alone — pre-existing, not caused by WP-8C (same files pass individually and in the single-worker run).
10. D-P08 (guest portal requires Accommodation) is untouched by design.

## 9. Browser acceptance (Playwright) — NOT performed
Playwright is **not installed** in this repository (no package, no browser binaries) and the Playwright/Chrome MCP servers were unavailable in this session; installing a package and downloading browsers into the shared `node_modules` was outside this package's mandate. Nothing in the UI changed visually (no new screen), so the risk is concentrated in two behaviours that need a human or a Playwright run on the isolated stack (backend `4002` + frontend `8083`, fictional users only):
1. Sign in as a user with a primary branch and an assignment at a second branch → the branch switcher lists both, primary first; switching changes the visible navigation; an unauthorized route shows the access-denied state.
2. Revoke the assignment from another session → the signed-in user's next navigation loses the second branch; at 375 px width the navigation still opens.
Frontend unit tests (`wp8c-workspaces`) cover the logic behind both; the HTTP behaviour is covered by the backend suite.

## 10. Local commits (branch `feature/wp8c-scoped-roles`)
`883acab` assignment model, branch-aware authorization, DB-current role · `3b09333` own-work + templates · `e7f1230` frontend snapshot/workspaces · `00c454b` branch ordering/format · `fd44c2f` demotion ceiling + in-use roles · (documentation commit follows).

## 11. Release readiness
Not release-ready until: (a) the §9 browser pass, (b) a product decision on the §8 items 2 and 5, (c) migration rehearsal on a restored production backup per the 90b58e6 procedure, (d) merge-order decision with `feature/accommodation-simplification` (this branch is stacked on it). No production step was taken.

## 12. Verdict
The shared authorization foundation is complete and tested at the API level; the web capability layer consumes it. **No dedicated role interface exists yet** (by design). Do not proceed automatically to the Restaurant or other interface packages; review first.
