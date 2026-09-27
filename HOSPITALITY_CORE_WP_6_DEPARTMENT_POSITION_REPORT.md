# Hospitality Core — WP-6: Department + Position Organizational Foundation Report

**Branch:** `epic-1-business-platform`
**HEAD at start of WP-6:** `3c90fe853c459f64e616f500546b0cd682e43329` (verified — the git checkpoint's own final commit; working tree was clean)
**Scope:** implement Department and Position as first-class organizational data, distinct from system-authorization Role, per Phase 2 §5–§8/§13 and Phase 3's MP-1/WP-6 definitions.

---

## 1. Baseline

Verified directly, not assumed: branch `epic-1-business-platform`, HEAD `3c90fe8...`, `git status --short` empty, `prisma migrate status` reported 114 migrations all applied, database schema up to date. Matched the brief's expected baseline exactly.

## 2. Canonical design interpretation

Read Phase 2 §5–§9/§13 and Phase 3's WP-6/MP-1 rows directly. Key load-bearing facts extracted:

- **Phase 2 §5:** "Department vs Business Unit are not synonymous." A Department may live inside one BU (Kitchen inside Restaurant) or be a shared, cross-BU, property-level function (Finance, HR, Security). `Staff.primaryBusinessUnitId` is a free string against the BU code-registry, not a Department concept.
- **Phase 2 §6/§7 (D3, D5 — locked decisions):** Position ≠ Role; a staff member may hold multiple positions/responsibilities; the target shape is `Staff → Position Assignment(s) [Primary/Additional/Acting]`, `User → Role Assignment(s)` (WP-8, not now).
- **Phase 2 §13.3:** "Position does NOT automatically equal Role — creating/assigning a Position must not automatically grant arbitrary system authority."
- **Phase 2 §13.4:** Target `StaffAssignment`/history model — "transfers close the old assignment and create a new one," never overwritten.
- **Phase 3 §54 (MP-1):** the canonical model names are exactly `Department`, `Position`, `PositionAssignment` (additive, no backfill required — "`Staff.jobTitle` remains valid indefinitely as a display fallback until a tenant actually assigns Positions").
- **Phase 3 §56 (WP-6 row):** blast radius is explicitly "New service layer" for backend + **"New admin UI (later WP)"** for frontend — the authoritative source classifies frontend UI as a *later* package, not part of WP-6 itself. This resolves the WP-6 brief's own softer §27 wording ("should expose enough UI") in favor of the more specific, authoritative Phase 3 table, per the brief's own instruction that the canonical documents/repository are the implementation authority.

## 3. Legacy staff/role analysis

Traced every current representation before touching schema: `Staff.jobTitle` (free text), `Staff.primaryBusinessUnitId` (free string against the BU registry), `Staff.primaryPropertyId`/`managerId` (single-valued, mutable, no history), `User.role` (single string matching `Role.key`), `StaffSkill`/`StaffCertification`/`StaffAvailability`/`WorkAssignment` (already real, tenant-isolated tables from Phase 3's shared workforce foundation — untouched by WP-6). **Confirmed: nothing in the current schema conflates job position with system role** — `Staff.jobTitle` and `User.role` are already two separate fields on two separate models; the gap is that `jobTitle` is free text with no relational structure, not that it's wired to authorization. This meant WP-6 had no dangerous existing conflation to untangle, only a genuine absence to fill.

## 4. Department model

`Department` (new): `tenantId`, `propertyId` (nullable — `null` means tenant-wide/shared, per Phase 2 §5's explicit shared-department requirement), `businessUnitId` (nullable free string, matching `BusinessUnitInstallation`'s existing convention — no `BusinessUnit` table exists to have an FK to), `name`, `code`, `description`, `isActive`, `sortOrder`, `headStaffId` (nullable FK to `Staff`, to avoid the circular-creation problem the brief itself named), timestamps.

## 5. Position model

`Position` (new): `tenantId`, `propertyId` (nullable, same shared-vs-specific duality as Department), `departmentId` (nullable FK to Department), `defaultBusinessUnitId` (nullable free string), `reportsToPositionId` (nullable self-referential FK — Phase 2 §13.3's "Reports To: Front Office Supervisor," a template relationship between Positions, never a specific person), `name`, `code`, `description`, `isActive`, `sortOrder`, timestamps.

## 6. Assignment model

`PositionAssignment` (new): `tenantId`, `staffId`, `positionId`, `assignmentType` (`PRIMARY`/`ADDITIONAL`/`ACTING` enum — Phase 2 §7/D5's multi-position requirement and §8/D8's acting-assignment requirement), `propertyId`/`businessUnitId` (nullable, override the Position's own defaults for this specific assignment), `effectiveFrom`, `effectiveTo` (nullable — `null` = currently active), timestamps. History is preserved by never overwriting: assigning a new `PRIMARY` position closes any existing open `PRIMARY` row for that Staff member (in the same transaction) before inserting the new one; `ADDITIONAL`/`ACTING` rows never auto-close each other or the current `PRIMARY`, which is the entire mechanism behind D5's multi-position support.

**Deliberate design decision, documented explicitly:** Department membership is *not* a separate direct Staff↔Department table. It is read transitively through `PositionAssignment → Position.departmentId`. Phase 2 §13.3's own Position example always carries a Department ("Front Desk Agent, Department: Front Office"), and Phase 3's MP-1 lists exactly three models (`Department`, `Position`, `PositionAssignment`) — not a fourth `StaffDepartmentAssignment`. Adding a second, independent Staff↔Department link would create two sources of truth for the same fact with no canonical instruction to do so. A tenant that needs to record "this employee is in Security" before a formal position exists can create a minimal placeholder Position under that Department — noted as a real, narrow limitation in §26 (Deferred observations), not silently ignored.

## 7. Scope semantics

- **Tenant:** every row carries `tenantId`, enforced by RLS (§8).
- **Property:** `propertyId: null` = organization-wide/shared (a real, intended shape per Phase 2 §5 — Finance/HR/Security serving every property), non-null = scoped to exactly that property. A restricted (branch-limited) actor may only ever create/move a Department or Position to their own property, never to `null` (tenant-wide) and never to another property — enforced by `DepartmentBranchAccessDeniedError`/`PositionBranchAccessDeniedError`, the same shape WP-3's `MediaBranchAccessDeniedError` and `staffService.ts`'s `BranchReassignmentDeniedError` already established. Reading, however, deliberately includes both the actor's own property's rows *and* every shared (`null`) row — a restricted actor must be able to see and use shared departments, not just their own.
- **Business Unit:** `businessUnitId`/`defaultBusinessUnitId` are nullable free strings against the existing BU code-registry (`registry.ts`), matching `BusinessUnitInstallation`'s own precedent exactly — no `BusinessUnit` table was created, since none exists anywhere else in this schema to be consistent with.

## 8. Tenant/RLS design

All three new tables (`departments`, `positions`, `position_assignments`) have `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` + a `tenant_isolation` policy comparing `tenantId` to `current_setting('app.current_tenant_id', true)`, plus the standard `GRANT SELECT, INSERT, UPDATE, DELETE ... TO app_user` — the identical pattern every RLS migration since Phase 1.1 uses. Property isolation is deliberately **not** a second RLS policy; it is application-layer (`attachPropertyContext`/`assertPropertyContextMatch`), matching how every other property-scoped table in this schema already works (Room, Staff, ReservationCharge, MediaAsset, ...). Verified live against the real database (§19).

## 9. Property/BU semantics

Covered in §7. The distinction the brief asked to be made explicit — "definition scope" (can this Department/Position exist tenant-wide) vs "assignment scope" (can this actor manage/assign it) — is exactly what `actorUnrestricted` vs the read-time `OR: [{propertyId: contextPropertyId}, {propertyId: null}]` filter implements: a shared definition is always *readable*, but only an unrestricted actor may *create or move something to* shared scope.

## 10. Backfill strategy

**None was performed, deliberately, per Phase 3's own explicit instruction** ("no backfill required... `Staff.jobTitle` remains valid indefinitely as a display fallback"). No existing `Staff.jobTitle`, `Staff.primaryBusinessUnitId`, or `User.role` value was auto-converted into a Department/Position row. This was a conscious decision, not an oversight: the brief's own §25 explicitly forbids guessing ambiguous mappings (e.g. `ACCOUNTING` role → "Accountant" position), and inventorying the existing dev database confirmed no reliable, deterministic mapping exists between free-text `jobTitle` values and any canonical Position name — every tenant's own Departments/Positions must be created explicitly, going forward, through the new API.

## 11. Migration

`20260927204024_wp6_department_position` — additive only. Generated via `prisma migrate dev --create-only` against the now-clean working tree (post-git-checkpoint), then hand-trimmed: the raw generator output also included ~15 tables' worth of unrelated pre-existing constraint/index-name drift (`DropForeignKey`/`RenameForeignKey`/`RenameIndex` noise, the same class of drift every migration in this program since Phase 1.1 has had to filter out) — only the `CREATE TYPE`/`CREATE TABLE`/`CREATE INDEX`/`ADD CONSTRAINT` statements for the three new tables were kept, plus the RLS/grant block written by hand to match the established pattern. No `DROP`, no data loss, no destructive statement. Applied via `prisma migrate deploy` against the local dev database (not `migrate dev`/`reset`), confirmed clean.

## 12. Backend APIs

New module `src/modules/organization/` (`departmentService.ts`, `positionService.ts`, `positionAssignmentService.ts`, `organizationRoutes.ts`), mounted in `server.ts` alongside `staffRoutes`:

| Method | Path | Purpose |
|---|---|---|
| GET | `/departments` | List (scope-filtered) |
| POST | `/departments` | Create |
| PATCH | `/departments/:id` | Update / deactivate |
| GET | `/positions` | List (scope-filtered, optional department/BU filter) |
| POST | `/positions` | Create |
| PATCH | `/positions/:id` | Update / deactivate |
| GET | `/staff/:staffId/positions` | Current assignments (`?history=true` for full history) |
| POST | `/staff/:staffId/positions` | Assign a position |
| PATCH | `/staff/:staffId/positions/:assignmentId/end` | End an assignment |

Every route: `requireAuth` → `attachPropertyContext` → `requirePermission("staff")` → handler, matching `staffRoutes.ts`'s exact existing convention. Errors map to `400`/`403`/`404`/`409` following the same pattern every prior WP established — no new HTTP-error convention invented.

## 13. Permissions

**No new permission keys were added.** Every Department/Position/Assignment route reuses the existing `"staff"` resource — the same permission that already gates all Staff CRUD — per the brief's explicit instruction to use the nearest existing HR-management permission rather than inventing new keys. `RESOURCES` in `permissionCatalog.ts` was not modified.

## 14. Staff integration

**Deliberately minimal**, per the brief's own "smallest appropriate integration" instruction: `createStaff`/`updateStaff` were **not** modified — `Staff.jobTitle` remains exactly as it was, untouched, a valid free-text fallback. Department/Position assignment is a fully separate, additive action via the new `/staff/:staffId/positions` endpoints, not bundled into staff creation/editing. This keeps WP-6 additive and non-breaking by construction: every existing Staff-creation/editing code path (frontend forms, tests, WP-1/WP-4's own flows) is completely unaware WP-6 exists.

## 15. Frontend integration

**None — deliberately deferred**, per §2's Phase 3 authority finding ("New admin UI (later WP)"). No frontend files were touched. Frontend typecheck was re-confirmed clean (exit 0) to prove WP-6's backend-only changes introduced no accidental frontend breakage, but no new UI surface was built.

## 16. Position-vs-Role separation (the core invariant)

Verified two ways:
1. **Structurally** — `departmentService.ts`/`positionService.ts`/`positionAssignmentService.ts` contain zero references to `User`, `Role`, `RolePermission`, `hasPermission`, or any permission table (confirmed by direct code review — none of these three files imports anything from `modules/permissions/` or `modules/roles/`, and none writes to the `User` or `Role` tables).
2. **Behaviorally** — a dedicated regression test (`Case 33`) assigns a `Staff` member (with a real, pre-existing `User` account and role `FRONT_DESK`) to a Position literally named "Accountant," then re-reads `User.role` and asserts it is byte-for-byte unchanged (`"FRONT_DESK"`, never silently became `"ACCOUNTING"`).

## 17. Composability behavior

Verified directly (not assumed): a single `Staff` record holds three concurrent `PositionAssignment` rows (`PRIMARY` + two `ADDITIONAL`) — the exact "Mary" example from Phase 2 §7 — with exactly one `Staff` row and no duplicate accounts created. A second, separate test confirms a `Staff` member with **no linked `User` at all** (`userId: null`) can hold a `PositionAssignment` exactly as fully as one with a login — Phase D3.1's "Staff is the workforce entity, User is optional" principle, unmodified and reused.

## 18. Tests

`backend/src/__tests__/security/wp6DepartmentPosition.test.ts` — 26 tests, real-database integration style (no mocks): Department (create/list/update/deactivate/duplicate-prevention/shared-visibility/cross-property-denied/cross-tenant-denied — 8 tests), Position (create/list/update/deactivate/duplicate-prevention/cross-tenant-denied/cross-property-denied/department-property-mismatch — 6 tests), Staff assignment (assign/incompatible-tenant-property-denied/inactive-position-denied/PRIMARY-replace-preserves-history/multi-position-composability/no-assignments-still-works/end-assignment-idempotency-guard — 7 tests), Composability (2 tests), Position/Department-does-not-grant-authority (2 tests), WP-1/WP-4 regression (1 test), RLS cross-tenant proof (1 test).

`testTenant.ts`'s shared fixture was extended for FK-safe cleanup of the three new tables (clearing `reportsToPositionId`/`headStaffId` self/cross-references before delete, matching the exact careful ordering every prior WP's own extension to this fixture already established).

## 19. RLS verification

Real PostgreSQL proof (not mocked): a `Department`/`Position` row created under one tenant's `withTenant` context returns `null` when queried by id under a *different* tenant's `withTenant` context — genuine cross-session RLS enforcement, the same methodology every prior WP's cross-tenant test uses. Confirmed live via direct SQL as well: `SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname IN ('departments','positions','position_assignments')` → all three `t`/`t`.

## 20. Existing regression results

Full suite (`src/__tests__/security/`), 155 tests (129 pre-existing + 26 new):
- **Run 1:** 9 files, **155/155 passed**, ~26s.
- **Run 2:** 9 files, **155/155 passed**, ~17s.

Both runs performed with the local backend dev server **stopped** — see §21 for why, and confirm this was an environmental fix, not a weakening of any test.

## 21. DB runtime verification

Migration applied cleanly (`prisma migrate deploy`); RLS/grants/indexes/FKs verified live (§19); no destructive statement.

**A real, reproducible test-infrastructure bug was found and fixed during this verification, fully diagnosed rather than worked around:** the first two full-suite runs each failed exactly once, always inside `destroyTestTenant`, with `Foreign key constraint violated: notifications_tenantId_fkey`. Root-caused precisely: (1) the pre-existing `Notification` model (from earlier, already-committed gap-closure work) was never added to `testTenant.ts`'s cleanup — fixed by adding `tx.notification.deleteMany`; (2) even after that fix, one failure remained, traced to the **separately-running backend dev server process** (`tsx src/server.ts`, PID confirmed via its exact command line, left running from earlier in this session) — it shares the same local Redis/Postgres and its own notification event-subscriber was asynchronously inserting `Notification` rows for test-created tenants, racing the test suite's own cleanup from an entirely different process. This is an environmental overlap between a live dev server and the test suite sharing infrastructure, **not a defect in WP-5 or WP-6's own code** — confirmed by the isolated WP-5 file passing 23/23 cleanly every time, and by the combined suite passing 155/155 twice consecutively once that specific dev-server PID was stopped. The dev server was restarted afterward. A defensive final cleanup sweep (`notification.deleteMany` immediately before `tenant.delete`) was also added to `testTenant.ts` to narrow this class of race for any future similar case, though the real fix was identifying and removing the concurrent external consumer. 11 stray test tenants left over from the failed diagnostic runs (never from a passing run) were identified and cleaned up using the real `destroyTestTenant` function itself — confirmed zero residue afterward (`SELECT count(*) FROM tenants WHERE slug LIKE 'phase11-test-tenant%'` → 0).

## 22. Typecheck/build/Prisma results

- **Backend:** `npx tsc -p . --noEmit` — exit 0. `npx tsc -p .` (full build) — exit 0. `npx prisma validate` — schema valid.
- **Frontend:** `npx tsc --noEmit` — exit 0 (no frontend changes were made; this confirms no accidental breakage). Frontend build not re-run since no frontend files changed — the WP-5 gate's own frontend build result stands unchanged.
- **Migration status:** 115 migrations, all applied, database schema up to date.

## 23. Performance/indexes

`departments`: `tenantId`, `(tenantId, propertyId)`. `positions`: `tenantId`, `(tenantId, propertyId)`, `departmentId`. `position_assignments`: `tenantId`, `(staffId, effectiveTo)` (the exact index the "current assignments for this staff member" query needs), `positionId`. Derived directly from the actual query paths `positionAssignmentService.ts`/`departmentService.ts`/`positionService.ts` use, not speculative. No caching was added (none needed at this scale, and the brief explicitly cautions against premature caching).

## 24. Files changed

New:
- `backend/prisma/migrations/20260927204024_wp6_department_position/migration.sql`
- `backend/src/modules/organization/departmentService.ts`
- `backend/src/modules/organization/positionService.ts`
- `backend/src/modules/organization/positionAssignmentService.ts`
- `backend/src/modules/organization/organizationRoutes.ts`
- `backend/src/__tests__/security/wp6DepartmentPosition.test.ts`

Modified:
- `backend/prisma/schema.prisma` (three new models, one new enum, back-relations on `Tenant`/`Property`/`Staff`)
- `backend/src/server.ts` (mount `organizationRoutes`)
- `backend/src/__tests__/security/testTenant.ts` (cleanup extended for the three new tables + the pre-existing `Notification` gap found in §21)

## 25. Deferred WP-8 concerns

Nothing from WP-8's actual scope was built: no `UserRoleAssignment`, no `RoleScope`, no multi-role-per-user structure, no scoped-permission-union logic, no SoD/maker-checker. `User.role` remains the single, unmodified authorization mechanism throughout. WP-6 prepares the organizational half of the target model (§16/§17's proof that Position/Department carry zero authorization weight) without absorbing any of WP-8's own authorization-layer work, exactly as instructed.

## 26. Deferred observations

- **No standalone Staff↔Department link** — a Department cannot be recorded for a Staff member independent of some Position (see §6's design rationale). A tenant needing to track "this employee is in Security" before a formal position exists must create a minimal placeholder Position. Flagged as a real, narrow limitation, not silently absorbed.
- **No admin UI** — per §2/§15, deferred to a later WP per Phase 3's own explicit classification.
- **No approval/access-template suggestion flow** (Phase 2 §13.7's "Position 'Restaurant Cashier' may suggest Restaurant Cashier access") — explicitly named by Phase 2 as not implemented in any prior phase either; WP-6 does not add it, consistent with staying inside WP-6's own scope boundary.
- **No automatic expiry for `ACTING` assignments** — Phase 2 §8 itself states this is "not implemented in this checkpoint or any prior phase"; WP-6 supports the data shape (an `ACTING` row with `effectiveTo` settable) but no background job enforces expiry.
- **Test-infrastructure gap found and fixed**: the `Notification` model's absence from `testTenant.ts`'s cleanup (§21) — now fixed for every future WP's tests, not just WP-6's own.

## 27. Final invariant assessment

Position and Department are real, first-class, tenant/property/BU-scoped relational data — never a second authorization system. Every code path that creates or mutates a Department/Position/Assignment was checked and confirmed to never read or write `User.role` or any permission table; two dedicated regression tests prove this behaviorally, not just by code inspection. A Staff member may hold multiple concurrent positions with a single User account (or none at all), matching Phase 2's own non-negotiable composability requirement (D5) precisely. Legacy `Staff.jobTitle`/`User.role` remain fully functional and untouched — nothing was force-migrated, and every existing Staff/auth workflow (creation, editing, `grantSystemAccess`, login, termination) was re-verified working unchanged with Department/Position data present. **WP-6 is COMPLETE.**
