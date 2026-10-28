# Razzo WP-8C — Authorization Architecture

Authoritative for: scoped multi-role assignment, branch and business-unit scope, revocation, own-work, templates, and how the web app and a future mobile app consume effective access. It extends — and does not replace — `HOSPITALITY_CORE_PHASE_2_ROLE_AND_OPERATIONS_BLUEPRINT.md` §4/§7/§41 and the WP-8A1/8A2/8B designs.

## 1. The invariants (unchanged) and how WP-8C honours them

| Invariant | Where it shows up |
|---|---|
| Staff ≠ User | An extra role is attached to the **login** (`user_role_assignments.userId`), reached from a Staff record only through `staff.userId`. A Staff without a login cannot hold one (`StaffHasNoAccountError`). |
| Position ≠ Role | No authorization code reads `Staff.jobTitle`, `Position` or `PositionAssignment`. Assigning a Position grants nothing. |
| Responsibility ≠ Permission | `Staff.responsibilities` is informational. |
| Task ≠ Responsibility | Own-work is decided by the **task's assignee** (`assignedToStaffId`, `WorkAssignment.staffId`), never by a role or title. |
| Workspace ≠ Role | A workspace is *derived* (see §8) from effective capabilities at a branch + active units. There is no workspace table and no role-to-workspace map. |

## 2. Model

```
User.role                      primary role (legacy, dual-read — unchanged, never rewritten)
user_role_assignments          ADDITIONAL roles
   tenantId, userId, roleKey
   propertyId   NOT NULL       the ONE branch where this role applies
   businessUnitId  NULL|text   optional narrowing to one unit's keys
   status ACTIVE|REVOKED, source, reason
   grantedBy/At, revokedBy/At/Reason   (rows are never deleted — history)
```

DB guarantees: RLS (`tenantId = current_setting('app.current_tenant_id')`, FORCE), a **partial unique index** (one ACTIVE row per user+role+branch+unit — no duplicate effective grants), a CHECK that `status = REVOKED ⇔ revokedAt IS NOT NULL`.

Why a branch is mandatory: "an extra role that silently applies everywhere" is the failure mode this package exists to prevent. A multi-branch manager is one assignment per branch. (Org-wide extra assignments can be added later as an explicit, separately-audited kind; they are intentionally not offered now.)

Why `User.role` is not migrated into the table: dual-read means **zero** existing grants change, no backfill can mis-map a scope, existing sessions are unaffected, and rollback is `DROP TABLE`. The effective-access view synthesizes the primary role as a `PRIMARY` assignment when it is reported.

## 3. The one authorization rule

For a request at branch `P` (the validated `req.propertyContext.propertyId`) and a key `K`:

```
allow(K, P)  ⇔  bypass(primary role)
             ∨  ( primaryCovers(P) ∧ primaryRole grants K ∧ K fits primaryRole.scope )
             ∨  ∃ assignment a:  a.propertyId = P
                                  ∧ role(a) grants K  ∧  K fits role(a).scope
                                  ∧ K fits a.businessUnit
```

Each assignment is judged as an **indivisible triple**. Keys are never pooled across assignments first. Consequence (tested): *cashier at branch A + receptionist at branch B* cannot cash at B or receive at A. With no branch context, only the primary role can answer yes (an assignment has no meaning without a branch); fail-closed for assignment-only holders on routes that never attach a branch.

Implementation: `permissions/accessSnapshot.ts` (one memoized load per request: primary scope + ACTIVE assignments), `permissions/accessControl.ts` (`hasPermissionInContext`, `resourcesInContext`, `describeMyAccess`), `permissions/permissionMiddleware.ts` (`requirePermission`, `requireAnyPermission`, `requestHasPermission`).

### Unit scope
- Dotted keys map to a unit by prefix (`bar.*` → `bar`, `coffeeShop.*` → `coffee_shop`, …).
- WP-8C adds `UNIT_SPECIFIC_SHARED_KEYS`: `kitchen_orders/kitchen_manage/kitchen_menu → restaurant`.
- Every other undotted key (`payments`, `staff`, `reports`, `inventory_*`, `maintenance_*`, `reservations`, `housekeeping`, …) is a **deliberately shared service**: a unit-narrowed role/assignment that holds it keeps it. Cross-unit reach is therefore always an explicit grant, visible in the role's key list and in the audit trail. *Known limitation:* a shared key such as `payments` is not itself narrowed by unit.
- Business-unit **installation/entitlement** (`requireBusinessUnit`) is orthogonal and still enforced per route.

## 4. Branch selection and the confused-deputy guard

`attachPropertyContext` now allows a restricted login to operate in **its primary branch and each assignment branch, and nowhere else**; with no assignments the rule is identical to before. After validating the client's choice it records the **active branch** for the request. `getUserBranchScope` then returns that branch as `ownPropertyId`, so every branch-confined route that consults it (staff lists, audit, media, organization, imports…) sees the *same* branch the permission decision used. A permission earned through an assignment at B therefore cannot be spent against branch A's data by those routes.

`/properties` lists exactly the branches the login may operate in. Offering a branch never authorizes it.

## 5. Revocation and freshness

| Event | Effect |
|---|---|
| Assignment revoked | Next request: assignments are **not cached across requests** (one indexed read per request, memoized within it). Other assignments and the primary role are untouched. |
| Primary role changed | `requireAuth` now takes the role from the **User row** (already loaded for session validation, no extra query); the JWT `role` is a hint only. Effective on the next request; no re-login. |
| Role's key set edited | Existing 30 s per-role grant cache with in-process invalidation (unchanged). |
| Session revoked / staff terminated / tenant suspended | Unchanged (WP-1). |
| Multi-instance deployments | Assignment and role changes read live; only the 30 s role-grant cache can lag across instances (unchanged property). |

## 6. Assignment lifecycle (endpoints)

| Endpoint | Gate | Rules |
|---|---|---|
| `POST /staff/:id/role-assignments` | `staff` at the branch | target has a login, not terminated, not self, not a bypass login; role exists and is assignable (never OWNER/AI_SERVICE); unit-limited role carries its unit; branch exists and equals the actor's branch context; **grant ceiling**; duplicate → 409; audit `staff.role.assigned`; refusals → `staff.role.assign_denied` |
| `POST /staff/:id/role-assignments/:aid/revoke` | `staff` | own extra role: always allowed; someone else's: ceiling applies (a low manager cannot strip a GM); branch outside context → 404; audit `staff.role.revoked` |
| `PUT /staff/:id/primary-role` | `staff` | same checks as grant; audit `staff.role.primary_changed` |
| `GET /staff/:id/access` | `staff` | primary role + active **and revoked** assignments (history) |
| `GET /my-access` | any login | per-branch roles and effective keys for the caller; the single source for the web nav and a mobile client |

All four mutating paths run in one transaction under `lockTenantAuthorization` (the WP-8A1 advisory lock), re-read the actor's authority uncached, and write their audit row in the same transaction.

**Grant ceiling (extended):** the target role's effective keys (narrowed by unit) must be a subset of what the actor can do **at that branch** — primary role where it applies plus the actor's own assignments there — read uncached through the transaction (`authorityCeiling.ts`). `grantSystemAccess` now uses the same function, so an actor who manages a branch through an assignment is judged on that authority (previously on the primary role alone).

## 7. Own-work

Three questions, never conflated: *department work* (explicit supervisor key), *my assigned work, view* (`/work-assignments/mine`), *my assigned work, update* (`workAssignments/ownWork.ts`).
- The acting Staff id is **always** resolved from the session user; a client-supplied staff id is never an input.
- "Not yours", "does not exist" and "at another branch" are the same 404.
- Workers advance forward only (`PENDING→IN_PROGRESS→COMPLETED`); cancel/reopen/assign remain supervisory.
- Delivered on existing relationships: `PATCH /work-assignments/:id/my-status`, `PATCH /maintenance-tasks/:id/my/start|complete` (gate `maintenance_report` + ownership).
- **Not enabled, with reason:** own-room for housekeepers (relationship exists: `Room.assignedToStaffId`, but the default HOUSEKEEPING role would lose today's any-room behaviour — a product decision); waiter own-orders and cashier outlet/session limits (need the `kitchen_manage` key split and the missing `CashierSession` model — roadmap Phase 1(b)/2(b)). No insecure approximation was introduced.

## 8. Role templates

36 tenant-applicable templates (+2 platform-tier, listed, not applicable) recovered verbatim from `HOSPITALITY_CORE_ROLE_AND_WORKSPACE_MATRIX.md` §5. A template declares the keys it *wants*; at read time they split into **existing** keys (granted) and **pending** keys (named by the Matrix, absent from the catalogue — listed, never substituted by a broader key). PARTIAL templates apply with existing keys only and say what is missing. `grantsFinancialAuthority` flags payment/refund/void/discount/settle keys. Applying (Owner only) creates an ordinary custom role (unit templates are `BUSINESS_UNIT`-scoped) and **grants nobody anything**; it never overwrites an existing role; audit `role.template.applied`. Tests prove every template's keys exist and fit their own unit scope.

## 9. Workspace derivation (web) and the mobile contract

`workspaces.ts: listWorkspaces(snapshot, units)` walks the existing landing order and returns every route the login may open **in this branch** (same evaluation as the route gate). The first entry is exactly the existing landing. The capability snapshot is per user **and branch** (`capabilityQueryKey(user, branch)`) and carries `branchId` and `activeRoles`. A workspace switcher, where one is added, is navigation only.

Mobile contract: call `GET /my-access` once (all branches, roles, keys); send `x-property-id` to select a branch; treat every answer as a hint — the server re-authorizes each request. Nothing in the client may re-implement the resolver.

## 10. Standalone business units

Nothing in the new code references Accommodation. A Restaurant-only organization: sign in → primary branch (auto-resolved if single) → `/probe`-style gate with `requireBusinessUnit("restaurant")` → tested; frontend landing for a restaurant waiter without Accommodation is tested. The guest-portal dependency on Accommodation (D-P08) is untouched and recorded.

## 11. Performance
One indexed `SELECT` per request for assignments (+ the existing staff/property lookups, now run in parallel inside the same memoized snapshot). Role grants stay cached. `/my-access` computes per-branch keys from cached grants. No per-navigation-item query exists; the frontend uses one snapshot.

## 12. Migration and release notes
Additive migration `20261027120000_wp8c_user_role_assignments` (table, enum, 2 indexes, 1 partial unique index, 3 FKs, RLS+FORCE+policy, `GRANT … TO app_user`). Applied only to the disposable test DB. For the future release: take a backup; run as `postgres` (the audit-log migration trap from the 90b58e6 cutover applies to *other* migrations — this one adds a plain table); `prisma migrate deploy`; no data step. Rollback: `DROP TABLE user_role_assignments; DROP TYPE "RoleAssignmentStatus";` (no other object depends on them; code that reads it must be rolled back first, or tolerate an empty table).
