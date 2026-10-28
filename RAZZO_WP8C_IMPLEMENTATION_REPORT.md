# Razzo WP-8C — Implementation Report
## Scoped multi-role assignment, business-unit authorization, own-work foundation, role templates, workspace foundation

**Status: WP-8C ACCEPTANCE COMPLETE (local) — backend and frontend gates green; browser acceptance 14/14 on an isolated stack (see §13). Nothing pushed, merged, deployed or migrated outside the disposable test database.**

> Sections 1–12 are the original implementation report. **§13 is the final integration and acceptance addendum and supersedes §8.2, §8.3, §8.4 and §9 where they differ** (refund/import integration, staff UI, browser verification and release sequence were completed afterwards).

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

---

## 13. Final integration and acceptance addendum (2026-10-28)

### 13.1 New commits (on top of `6c1d323`)
| Commit | Content |
|---|---|
| `fabcfb9` | Scoped assignments honoured by **refund** and **import** authorization (record-unit aware); additive **own-room** routes; `wp8cIntegration` suite (10 tests) |
| `f4f611d` | Staff **Roles & access** UI: owner staff sheet + manager unit-staff dialog; API client; pure helpers and tests |
| `5e6556e` | Fix found by browser acceptance (multi-branch restricted login landing); e2e acceptance scripts |
| (docs) | this report and the status document |

### 13.2 Refund and import authorization (completed)
**Rule:** both now call the scoped resolver at **the record's own branch**, with the **record's business unit**:
- Refund: `assertRefundAuthorized(tenant, role, paymentBusinessUnit, { userId, paymentPropertyId })` — authority = primary role where it applies at the payment's branch **or** an assignment held at that branch, judged per (role grants key ∧ branch ∧ unit). Without the scope argument the legacy primary-only check is unchanged (kept for direct callers/tests). The route passes the scope.
- Import: `hasWorkbookPermissions(actor, workbook, branch)` — branch = the job's bound property when re-checking an existing job, else the request's validated branch.
- **New record-unit rule (restrictive):** when the operation acts on a record of one business unit, a role or assignment *limited to a unit* may only act on that unit's records **even through a shared key** (`payments.refund`, a workbook key). A restaurant-limited refunder cannot refund a bar payment. Unlimited roles are unaffected.
- **Retained primary-only behaviour (deliberate):** the *organization-wide* import rules ("Departments/Positions/Staff") use `getUserBranchScope().kind === "UNRESTRICTED"`; that is true only for bypass primary roles, so **no assignment can ever grant organization-wide import authority**. Executing a refund still requires a linked Staff record (attribution).
- **Tightening to note:** a *primary* role that is itself business-unit-limited is now also confined to its unit on refund/import (no such roles exist in production: the role UI creates organization-scoped roles only).
- Tests: assignment authorizes only at its branch; unit-limited assignment refuses another unit; roles without refund authority stay refused; GM primary authority unchanged and still branch-bound; revocation takes effect at once; import judged at the target branch / job branch; unit-limited assignment does not open another unit's workbook.

### 13.3 Staff assignment interface (extends existing screens; no second module)
- `components/management/StaffRoleAssignments.tsx`, shown (a) in the **Owner staff sheet** (replacing the "role changes aren't available" note) and (b) in a **"Roles & access" dialog on every per-unit staff table** (`BusinessUnitStaffPanel`), which is where General/Branch Managers manage staff (the Owner staff route is portfolio-only).
- Shows: primary role; active extra roles with branch and unit scope; **assignment history** (revoked rows with date and reason); add form (role, branch, optional unit limited to units active at that branch, reason); two-step remove; change primary role.
- Rules reflected in the UI, enforced by the server: no form for yourself / a person without a login / terminated staff; bypass roles never offered; an already-held role at the same branch not offered again; unit choices limited to units active at the branch; the server's ceiling refusal is shown verbatim.
- Position is not Role: the screen never reads job titles or Positions. **Role templates were deliberately not given a picker**, so a PARTIAL template can never be presented as granting keys it does not contain (its `pendingKeys` are listed by the API; applying one still only creates an inert role).
- Verified in a browser at 1280 px and 375 px (dialog width 293 px at 375).

### 13.4 Housekeeping / own-work compatibility strategy (no customer grant changed)
| Question | Decision |
|---|---|
| Do existing housekeepers lose anything? | **No.** The default `HOUSEKEEPING` grants are unchanged (asserted exactly in a test) and the broad `/rooms/:id/*` transitions still work on any room (asserted). |
| How do attendants "eventually" see only their rooms? | **Additive** routes: `GET /rooms/mine` (room facts only: id, label, floor, status, branch — asserted: no reservation, guest, folio or payment fields) and `PATCH /rooms/:id/my/start-cleaning` / `my/submit-for-inspection`. Ownership is resolved from the session; another attendant's or an unassigned room is a 404. **No self-inspection route exists** (pass/fail inspection, out-of-service, reassignment remain supervisory). |
| Supervisors | Unchanged: `housekeeping_assign` + the existing board. |
| Technicians / generic tasks | `my/start`, `my/complete` (maintenance) and `my-status` (work assignments) — forward-only. |
| Making "own rooms only" the *default* | **Not done.** It would remove any-room access from every existing housekeeper. It must ship as a separate, reviewed change: (1) a new key (e.g. `housekeeping.rooms.work`, own-only) added to the catalogue; (2) a `ROOM_ATTENDANT` template using it applied by the Owner; (3) an **opt-in** "apply recommended templates" action (decision D-P04) — never an automatic migration of existing roles; (4) only then consider narrowing the built-in role for *new* tenants. |

### 13.5 Browser verification (isolated stack, fictional organizations, no production)
Tooling: no Playwright MCP was available. I installed **`playwright-core` in a scratch folder outside the repository** and drove the installed Google Chrome (`channel: "chrome"`); no project dependency changed and no browser was downloaded. Stack: backend `:4012` on the disposable test DB (workers off, integrations disabled, random JWT secret), frontend `:8093`; two fictional organizations seeded (a two-branch hotel group; a standalone Restaurant). Scripts: `e2e/wp8c/` (README included).

| # | Check | Result |
|---|---|---|
| 1 | Owner signs in | ✅ lands `/dashboard/owner` |
| 2 | Manager (GM) views a staff member's roles | ✅ |
| 3 | Manager assigns a second role (Cashier at Main Hotel) | ✅ |
| 4 | Employee's effective workspace updates, same session | ✅ Payments 403 → 200 |
| 5 | Restaurant-only user does not see Accommodation | ✅ lands `/dashboard/restaurant`; no Front Desk/Reservations/Housekeeping navigation; Front Desk refused |
| 6 | Two-role user (waiter @Main + reception @Annex) navigates both | ✅ per-branch API and UI (Front Desk opens at the Annex; Restaurant route is 403 there; reservations 403 at Main) |
| 7 | Cannot read another property's records | ✅ 403 on the other branch |
| 8 | Cannot use another unit's restricted operations | ✅ Restaurant waiter → Bar 403, UI refuses |
| 9 | Revoking removes access without a fresh login | ✅ 200 → 403 on the next request; UI refuses |
| 10 | Unauthorized assignment requests refused | ✅ no `staff` permission 403, self-grant 403, Owner role 400, other branch 403 |
| 11 | Mobile 375 px | ✅ no horizontal overflow; navigation menu opens (15 links); Roles & access dialog fits |

Result: **14 checks, 14 passed.** Screenshots in `.runtime/e2e/shots/` (outside the repo).

**Defect found by the browser run (and fixed):** after sign-in, a *restricted* login with more than one branch (primary + assignment) was sent to the "No workspace is available" page, because `routeAfterAuth` assumed restricted users have exactly one branch. Now `chooseRestrictedBranch` opens the first listed (primary) branch, honouring a stored choice only if still listed (3 unit tests). The backend suites could not have caught this.

**Observation (pre-existing, not changed):** the legacy kitchen routes (`/kitchen-orders…`) gate on `kitchen_orders` but attach no branch context, so they answer by the primary role regardless of the `x-property-id` header. This is the already-recorded DEC-13 item and belongs to the Restaurant phase; the browser checks therefore used the branch-aware `/restaurant/tables`.

### 13.6 Database compatibility (verified on isolated PostgreSQL)
| Scenario | Result |
|---|---|
| **New code, migration NOT applied** (simulated by renaming the table on the disposable DB, then restoring) | **HTTP 500 on authenticated requests** — confirmed. The migration **must** be applied before the new backend starts. |
| New code, migration applied | 200; the 7 test assignment rows intact after the toggle |
| **Old code (`22cdda3`) on the migrated schema** (rollback of the code only) | **123 tests pass** (wp8a1, c2, p1a suites) — the table is ignored; no old code path touches it |
| Migration itself | additive; applied to the 125-migration test cluster → 126; no existing row touched; no backfill; RLS+FORCE+policy; partial unique index and CHECK enforced by the database (tested) |

### 13.7 Production release sequence (prepared, **not executed**)
Preconditions: owner approval; the stacked-branch decision (this branch sits on `feature/accommodation-simplification`, which is itself unmerged — release them together or rebase this onto whatever is live); artifacts from the pinned CI run as for `90b58e6`.
1. **Freeze & verify** the exact commit; build artifacts from CI (the server cannot build).
2. **Rehearse** on a restored production backup: apply the new migration as `postgres` (same method as the 90b58e6 cutover), then start the new backend against that copy; confirm `/my-permissions`, a login, and one staff screen.
3. **Production backup** (`pg_dump`, verified restorable); record the migration-history count.
4. **Apply the migration first** through the committed-only migration wrapper as `postgres`, with the same default-privileges preparation used before. It takes milliseconds (one new empty table). Verify `SELECT count(*) FROM user_role_assignments` = 0 and that `app_user` has table privileges.
5. **Then switch the application** (backend first, then web), keeping the previous `dist-prev-*` / `build-prev-*` folders. Smoke: login, `/my-access`, and read-only checks (or one assignment on a staff record created for the purpose and removed after).
6. **Rollback:** application rollback is independent of the schema — restore the previous `dist`/`build` (verified compatible, §13.6). Only if the schema must also go: stop the new code, export the rows (`COPY … TO`) because dropping discards extra-role history, then `DROP TABLE user_role_assignments; DROP TYPE "RoleAssignmentStatus";`. Users simply revert to their primary role.
7. **Forbidden shortcuts:** starting the new backend before the migration; changing any role grant as part of the release.

### 13.8 Final test totals
| Gate | Result |
|---|---|
| Backend full suite (single worker, nothing else running) | **40 files passed, 1 skipped; 731 tests passed, 10 skipped (import benchmarks), 0 failed** |
| Frontend `bun test tests` | **244 pass / 0 fail (27 files)** |
| Frontend / backend typecheck | both clean (backend and frontend); backend has no lint script; new frontend files lint-clean |
| Frontend production build | passes (client, SSR, Nitro) |
| Browser acceptance (isolated stack) | 14/14 |
| Rollback compatibility (old code on migrated schema) | 123/123 |

### 13.9 Remaining authorization limitations
1. Shared undotted keys (`payments`, `staff`, `reports`, `inventory_*`…) are **not unit-narrowed in the abstract**; they are narrowed only where an operation names a record's unit (refund, import). Other shared-key routes remain explicit cross-unit grants.
2. Routes that never attach a branch context (legacy kitchen routes, the housekeeping transition routes) judge only the primary role — fail-closed for assignment-only holders, and they do not yet follow the `x-property-id` header.
3. No UI for applying role templates (intentional); own-room-by-default and waiter/cashier own-record limits await the Phase 1(b)/2 key splits and the cashier-session model.
4. Org-wide extra assignments are not offered (branch is mandatory); a multi-branch manager needs one assignment per branch.
5. Assignments of a terminated person stay ACTIVE but unusable until someone revokes them.
6. D-P08 (guest portal needs Accommodation) untouched.
7. Playwright is not a repository dependency; the acceptance scripts need `playwright-core` installed separately.

### 13.10 Next package (original roadmap)
**Phase 1(b) — action-level key splits and the own-work key family**, then **Phase 2 shared operational services** (approval engine, cashier sessions, receipts), per `HOSPITALITY_CORE_FULL_PRODUCT_DEVELOPMENT_ROADMAP.md`. Concretely: split `kitchen_manage` (progress / settle / adjust) and the unit `*.orders.manage` keys (settle vs void/discount); add the Matrix's pending own-work keys (`housekeeping.rooms.work`, `restaurant.orders.take`, `maintenance.tasks.work`, `spa.appointments.work`, …) with legacy implications so existing tenants keep access; make the legacy kitchen/housekeeping routes branch-aware (DEC-13). Decisions needed first: D-P04 (apply-recommended-templates opt-in), DEC-03 (cashier per outlet vs shared), D-A05 (approval thresholds). The Waiter POS / Kitchen Display / Cashier interfaces (Phase 4) follow those.
