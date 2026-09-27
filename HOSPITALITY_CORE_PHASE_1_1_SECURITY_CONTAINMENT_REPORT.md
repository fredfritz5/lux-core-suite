# Hospitality Core
# Phase 1.1 — Critical Security Containment Report

Date: 2026-09-23
Repository: `github.com/fredfritz5/lux-core-suite`, branch `epic-1-business-platform`
Baseline commit at start of this phase: `03c3cf8251f64f89b5530c0a5cce369013e42c39`
Scope: C1 (tenant isolation gap on 5 workforce/inventory tables) and C2 (branch privilege escalation via staff branch assignment), as identified in `HOSPITALITY_CORE_ROLE_DRIVEN_CURRENT_STATE_AUDIT.md`, sections 51/56.

## 1. Executive Summary

Both C1 and C2 are **FIXED** and verified against the real local development database and the real application source — not mocks. Live database inspection at the start of this phase (via `docker exec` into `razzo-hospitality-core-postgres-1`) confirmed the audit's C1 finding exactly: `work_assignments`, `staff_skills`, `staff_certifications`, `staff_availability`, and `inventory_batches` had `relrowsecurity = false` and **zero** `app_user` grants, while the already-correct `staff` table had both. A new additive migration enables and forces RLS with the tenant_isolation policy on all five tables and grants `app_user` the standard CRUD privileges, following the exact pattern of the most recent prior RLS-gap migration (`20260911060000_epic1_phase_d_rls_grant_gaps`). Query-level defense-in-depth (explicit `tenantId` in every affected `where` clause) was added alongside the database fix, not instead of it.

C2 had two independently exploitable defects, both closed:
- `getUserBranchScope` treated "no branch assignment" (no linked Staff row, or a Staff row with `primaryPropertyId: null`) as equivalent to explicit organization-wide authority. This is now a fail-closed three-state model (`UNRESTRICTED` / `OWN_BRANCH` / `NO_ACCESS`), with a single-property auto-resolve carve-out so no currently-working single-property tenant regresses.
- `staffService.updateStaff` and `createStaff` validated only the *existing* record's branch, never the *requested* branch. Both now reject any branch-limited actor's attempt to set `primaryPropertyId` to anything other than their own branch — which also closes self-escalation, since a restricted actor's own branch is always the only value they're allowed to write.

23 new automated tests were added (`backend/src/__tests__/security/`), run twice for stability, all passing, against the real dev database, with full cleanup verified (0 leftover rows). Backend and frontend TypeScript typechecks and `prisma validate` all pass. No production system, deployment, or unrelated pre-existing uncommitted work was touched.

## 2. Repository Baseline

- **Is a git repo:** Yes — one repo at `web/` (this file's directory) containing `backend/` and `web/` as sibling folders, matching CLAUDE.md's 2026-07-17 restructuring decision.
- **Branch:** `epic-1-business-platform`
- **Commit at start:** `03c3cf8251f64f89b5530c0a5cce369013e42c39` ("Rebrand staff/owner dashboard from Razzo Risti to Razzo Stay") — unchanged throughout this phase; nothing was committed.
- **Pre-existing uncommitted work found and left untouched (64 files + 5 untracked paths):** an in-progress RazzoPay payment integration and related reservation-charges/laundry work spanning `backend/src/modules/{bar,coffeeShop,conferenceEvents,guestPortal,gym,kitchen,laundryServices,payments,poolRecreation,public,reservations,spa,transportation}/*`, `backend/src/server.ts`, `backend/src/config/env.ts`, `backend/.env.example`, `backend/docker-compose.yml`, `backend/prisma/schema.prisma` (pre-existing dirty, not touched by this phase), matching `web/src/lib/api/*` and `web/src/routes/dashboard.*`; untracked: `backend/prisma/migrations/20260915120000_*`, `20260915121000_*`, `20260918090000_*`, `20260918100000_*`, `backend/src/modules/payments/razzoPay*.ts`, `web/src/components/payments/`. None of these were modified, reverted, or committed by this phase. See section 20 for the exact diff of files this phase *did* touch.
- Local dev database reachable this session (unlike the original audit, which could not connect): PostgreSQL in Docker container `razzo-hospitality-core-postgres-1`, `hospitality_core` database, reached both via `DATABASE_URL` (app_user) for the app/test path and via `docker exec ... psql -U postgres` for live policy/grant inspection.

## 3. C1 Reproduction

Live query against `pg_class`/`pg_namespace` before any change:

| table | relrowsecurity | relforcerowsecurity |
|---|---|---|
| staff | t | t |
| work_assignments | f | f |
| staff_skills | f | f |
| staff_certifications | f | f |
| staff_availability | f | f |
| inventory_batches | f | f |

`information_schema.role_table_grants` for `app_user` on the five affected tables: **0 rows** — meaning, before this phase, any live query against them from the app (which connects as `app_user`) would fail with "permission denied," not silently leak data. This is an important nuance the source-only audit couldn't establish: **C1 was latent, not actively exploitable, only because of a second, unrelated oversight** (the same class of missing-grant bug `20260911060000` fixed for 7 other tables). The moment anyone granted `app_user` access to make these features actually work — an easy, likely oversight, as proven by it already happening once — the missing RLS would become immediately exploitable with no additional code change. This phase closes both gaps together, atomically, so the tables become functional and tenant-isolated at the same time, rather than functional-then-vulnerable.

Source-level reproduction matched the audit: `listStaffSkills`, `listStaffCertifications`, `listStaffAvailability` (`staffService.ts`), `listMyWorkAssignments`, `listWorkAssignments` (`workAssignmentService.ts`), and the FEFO batch draw-down / expired-batch sweep (`inventoryService.ts`) all queried these five tables with no explicit `tenantId` in their `where` clauses, relying entirely on RLS — RLS that did not exist.

## 4. C1 Root Cause

`20260831080000_epic1_phase3_workforce_foundation` (creates `work_assignments`/`staff_skills`/`staff_certifications`/`staff_availability`) and `20260831090000_epic1_phase4_inventory_depth` (creates `inventory_batches`) both `CREATE TABLE`d these five tables but never followed up with the standard `ENABLE/FORCE ROW LEVEL SECURITY` + `CREATE POLICY tenant_isolation` + `GRANT ... TO app_user` sequence every other tenant-owned table in this schema has. No migration between then and the start of this phase closed the gap for these five specifically (confirmed by grepping every migration file for these five table names — only their own creation migrations reference them).

## 5. C1 Fix

New migration `20260923090000_epic1_phase1_1_security_containment_rls` (raw SQL, no `schema.prisma` change — RLS/grants are not modeled in Prisma's schema language in this codebase, consistent with every prior RLS migration). For each of the five tables:

```sql
ALTER TABLE "<table>" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "<table>" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "<table>" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "<table>" TO app_user;
```

This is byte-for-byte the same policy shape as the existing `staff` table's policy (verified via `pg_policies` before writing the migration) and the same shape `20260911060000` used for its 7 tables — no new security architecture, no denormalization (all five tables already had a direct `tenantId` column).

**Migration safety:** additive only (no `DROP`, `TRUNCATE`, `ALTER ... DROP COLUMN`, no touched existing rows). Applied via `prisma migrate dev` to the local dev database only. `prisma migrate dev --create-only` also auto-generated a second, unrelated migration reflecting schema drift from the pre-existing uncommitted RazzoPay/reservation-charges work (FK/index renames across ~25 unrelated tables) — this was **not applied** (verified: it was only written to disk, migration history was inspected and confirmed unaffected) and was deleted immediately, since applying unrelated schema drift is explicitly out of this phase's scope and a real risk to work this phase must protect, not touch.

## 6. C1 Database / RLS Changes

Post-migration live verification:

| table | relrowsecurity | relforcerowsecurity | app_user grants |
|---|---|---|---|
| work_assignments | t | t | SELECT, INSERT, UPDATE, DELETE |
| staff_skills | t | t | SELECT, INSERT, UPDATE, DELETE |
| staff_certifications | t | t | SELECT, INSERT, UPDATE, DELETE |
| staff_availability | t | t | SELECT, INSERT, UPDATE, DELETE |
| inventory_batches | t | t | SELECT, INSERT, UPDATE, DELETE |

`prisma migrate status`: 113 migrations found, **database schema is up to date** (clean, no drift beyond the pre-existing dirty state already present before this phase).

## 7. C1 Query Hardening

Defense-in-depth: explicit `tenantId` added to every affected `where` clause (RLS is the real boundary; this narrows the exposed surface further and matches the brief's "don't rely on RLS alone" instruction).

- `backend/src/modules/staff/staffService.ts`: `listStaff`, `listStaffSkills`, `addStaffSkill`, `removeStaffSkill`, `listStaffCertifications`, `addStaffCertification`, `updateStaffCertificationStatus`, `removeStaffCertification`, `listStaffAvailability`, `addStaffAvailability`, `removeStaffAvailability`, and the shared `assertStaffPropertyContext` helper — every `findUniqueOrThrow`/`findMany` in this set now includes `tenantId`, and the three list functions (`listStaffSkills`/`listStaffCertifications`/`listStaffAvailability`) now also branch-check the parent Staff record via `assertStaffPropertyContext` before returning anything (previously **reads only** had no branch check at all — writes did, reads didn't; see section 4.12's "test SELECT too" instruction).
- `backend/src/modules/workAssignments/workAssignmentService.ts`: `listMyWorkAssignments`, `listWorkAssignments`, `updateWorkAssignmentStatus` — explicit `tenantId`; the lookup inside `updateWorkAssignmentStatus` changed from `findUniqueOrThrow({ where: { id } })` to `findFirstOrThrow({ where: { id, tenantId } })` since `id` alone isn't Prisma-unique-queryable when combined with a second field.
- `backend/src/modules/inventory/inventoryService.ts`: `drawDownBatchesFefo` and `sweepExpiredBatches` — explicit `tenantId` added to their `inventoryBatch` queries.
- Create/update/delete paths were already tenant-scoped for the write itself (via `withTenant` + the `tenantId` field on `data`); the gap was specifically in reads and in the pre-write existence/ownership lookups, now closed.

## 8. C1 Test Evidence

`backend/src/__tests__/security/c1TenantIsolation.test.ts` (work_assignments, staff_skills, staff_certifications, staff_availability) and `c1InventoryBatchIsolation.test.ts` (inventory_batches) — 8 tests total, against two real, freshly-created tenants (Tenant A / Tenant B) in the real dev database:

- Tenant A cannot read Tenant B's skill/certification/availability/work-assignment/batch **by real id**, both through the service layer and through a raw same-shaped Prisma query run under Tenant A's own `withTenant` session (proving the *database* is the boundary, not just an application `where` clause).
- Tenant A's DELETE/UPDATE attempts against a Tenant B record reject with `Prisma.PrismaClientKnownRequestError` (record not found under RLS) — not a silent no-op, not a leak of existence.
- Same-tenant reads/writes still succeed (the fix is additive, not a lockout) — explicitly tested for `staff_skills` and `work_assignments`.

All pass. See section 21 for the full run output summary.

## 9. C2 Reproduction

Live-read (not mocked) of `backend/src/shared/http/propertyContext.ts` and `roleCatalog.ts` confirmed the audit exactly:

```ts
// getUserBranchScope, before this phase:
if (role?.bypassesPermissionChecks) return { restricted: false, ownPropertyId: null };
const staff = await withTenant(...).findFirst({ where: { userId }, select: { primaryPropertyId: true } });
if (!staff?.primaryPropertyId) return { restricted: false, ownPropertyId: null }; // <-- C2
return { restricted: true, ownPropertyId: staff.primaryPropertyId };
```

`roleCatalog.ts` confirms `bypassesPermissionChecks: true` is set for exactly `OWNER` and `AI_SERVICE`; `GM` and every other role are `false`. This means the "no assignment → unrestricted" branch was never GM's *intended* authority under this codebase's own role catalog — it was purely this bug's side effect, which makes the fail-closed fix in section 11 a correction, not a new restriction invented by this phase.

`staffService.updateStaff`, before this phase:

```ts
export async function updateStaff(tenantId, id, input, contextPropertyId?) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.staff.findUniqueOrThrow({ where: { id }, select: { primaryPropertyId: true } });
    assertPropertyContextMatch(existing.primaryPropertyId, contextPropertyId); // checks OLD branch only
    return tx.staff.update({ where: { id }, data: input, include: staffInclude }); // NEW branch unchecked
  });
}
```

`createStaff` accepted any `primaryPropertyId` in its input with no relation to the caller's own branch authority at all.

## 10. C2 Root Cause

Two independent gaps that compound:

1. **`getUserBranchScope`'s null-as-wildcard branch.** "I don't know this user's branch" was implemented as "this user may act on every branch," instead of "this user may act on no branch until an admin assigns one." This is the textbook fail-open pattern the brief calls out by name.
2. **`updateStaff`/`createStaff`'s one-sided validation.** Both validated *whether the actor may touch this staff record at all* (via the existing branch) but never *whether the actor may grant the specific new scope being requested*. Combined with (1), any branch-limited staff-permission holder could set any staff record's `primaryPropertyId` to `null` and instantly gain (their own, and anyone else's) unrestricted branch access on the next request.

## 11. Previous Branch Authorization Semantics

- `UNRESTRICTED` (any branch, or none/tenant-wide): `role.bypassesPermissionChecks` **OR** no Staff row **OR** Staff row with `primaryPropertyId: null`.
- `RESTRICTED` (exactly one branch): Staff row with a real `primaryPropertyId`.

## 12. New Branch Authorization Semantics

Three states, `getUserBranchScope` returns `{ kind, restricted, ownPropertyId }`:

- **`UNRESTRICTED`** — `role.bypassesPermissionChecks` only (`OWNER`, `AI_SERVICE`). Unchanged; still the sole source of explicit organization-wide authority.
- **`OWN_BRANCH`** — a Staff row with a real `primaryPropertyId` (unchanged), **or** no usable assignment (no Staff row, or `primaryPropertyId: null`) **when the tenant has exactly one Property**. This single-property auto-resolve is not a wildcard — there is exactly one candidate branch, the same reasoning `resolveCreatePropertyId` (already in this file, for creates) uses. This is what keeps every existing single-property tenant's GM/staff experience unchanged after this fix; it was the majority case this codebase's own comments described ("GM was seeded with every operational resource and no primaryPropertyId is set by any existing flow").
- **`NO_ACCESS`** — no usable assignment **and** the tenant has 2+ properties. There is no safe branch to resolve to and no explicit organization-wide authority either, so `attachPropertyContext` now denies the request outright (403 "No branch is assigned to your account. Contact an administrator.") instead of falling through to tenant-wide. This is the deliberate, documented operational consequence of closing a real privilege-escalation path in a multi-property tenant: an affected user needs an admin to assign their branch before they can operate again. See section 15 for why this is the chosen fail-closed tradeoff rather than a new scope model.

`attachPropertyContext` (the enforcement point) now throws a new `NoBranchAssignedError` → 403 for `NO_ACCESS`, before any property resolution happens.

## 13. Owner / Explicit Bypass Behaviour

Unchanged and unaffected by this phase: `role.bypassesPermissionChecks` (`OWNER`, `AI_SERVICE`) is a Role-catalog flag, not derived from `Staff.primaryPropertyId` in any way, so Owner/AI_SERVICE authority was never routed through the bug this phase fixes. Verified by test (`Case H`, section 16): an `OWNER` user with **no** Staff row at all in a multi-property tenant is still `UNRESTRICTED`.

## 14. Staff Update Hardening

`updateStaff` and `createStaff` (`staffService.ts`) both now take an `actorUnrestricted: boolean` (derived from `getUserBranchScope(req.auth).kind === "UNRESTRICTED"` in `staffRoutes.ts`) alongside the existing `contextPropertyId`:

- `updateStaff`: unchanged old-branch check (`assertPropertyContextMatch`), **plus** — if the actor is not unrestricted and the request includes a `primaryPropertyId` that differs from the actor's own branch (`contextPropertyId`) — throws `BranchReassignmentDeniedError` (403). Because `attachPropertyContext` always forces a restricted actor's `contextPropertyId` to their own branch, this single check structurally covers moving *another* staff member out of scope, clearing a branch to `null`, **and** self-escalation (editing one's own Staff row), without needing separate self-detection logic.
- `createStaff`: if the actor is restricted, an explicit `primaryPropertyId` that isn't their own branch is denied the same way; if omitted, it's forced to the actor's own branch rather than left unset (closing the "create also accepts target assignment without resolved-scope enforcement" gap the audit flagged).
- Both are unaffected for unrestricted actors (Owner/AI_SERVICE), who retain full cross-branch staff management.

## 15. User-Without-Staff Behaviour

A `User` with no linked `Staff` row now falls through `getUserBranchScope` exactly like a Staff row with a null branch: `OWN_BRANCH` (single-property auto-resolve) or `NO_ACCESS` (2+ properties), never unrestricted. This is deliberately the same narrow, fail-closed choice as GM's semantics (section 12) rather than inventing any new scope/role model — consistent with the brief's explicit instruction not to build the future RBAC system in this phase. **Deferred for Phase 2/5 review:** a real onboarding/admin flow for assigning a branch to an affected multi-property User with no Staff scope; today such a user simply gets 403s on every branch-aware route until an Owner assigns them a Staff record with a `primaryPropertyId`, or explicitly promotes them.

## 16. C2 Test Evidence

`backend/src/__tests__/security/c2BranchAuthorization.test.ts` — 15 tests against real tenants/users/staff in the dev database, against the actual `getUserBranchScope`/`updateStaff`/`createStaff` source (no mocks):

| Case | Scenario | Expected | Result |
|---|---|---|---|
| H | OWNER, no Staff row, multi-property tenant | UNRESTRICTED | PASS |
| A/B | Staff with real `primaryPropertyId` | OWN_BRANCH, scoped to it | PASS |
| G | Staff with null branch, multi-property tenant | NO_ACCESS (was: risk-pass) | PASS |
| F | User, no Staff row, multi-property tenant | NO_ACCESS (was: risk-pass) | PASS |
| — | Staff with null branch, **single**-property tenant | OWN_BRANCH (auto-resolve) | PASS |
| — | User, no Staff row, **single**-property tenant | OWN_BRANCH (auto-resolve) | PASS |
| C | Branch-limited actor moves another staff member to a branch they don't administer | DENIED | PASS |
| E | Branch-limited actor clears another staff member's branch to null | DENIED | PASS |
| D/J | Branch-limited actor clears their **own** branch (self-escalation) | DENIED | PASS |
| A | Branch-limited actor updates a staff member **within** their own branch, no reassignment | ALLOWED | PASS |
| B | Branch-limited actor can't reach a staff member in a different branch at all | DENIED (existing-record check) | PASS |
| H | Unrestricted actor (Owner) moves a staff member across branches | ALLOWED | PASS |
| — | Branch-limited actor creates staff with no `primaryPropertyId` | forced to actor's own branch | PASS |
| — | Branch-limited actor creates staff explicitly in another branch | DENIED | PASS |
| — | Unrestricted actor creates staff with no branch (portfolio hire) | ALLOWED, stays null | PASS |

## 17. Adversarial Tests

Attempted and evidenced (see sections 8/16 for the specific assertions):

- Tenant A ID against Tenant B's record (all 5 C1 models) — DENIED (RLS + explicit tenantId).
- Branch A user requesting/reaching Branch B's staff record — DENIED (existing-record `assertPropertyContextMatch`, unchanged, re-verified).
- Branch reassignment (another user, to another branch) — DENIED.
- Branch reassignment to null (privilege-escalation shape) — DENIED, for both another user and self.
- Self reassignment / self-escalation — DENIED.
- Staff without User, User without Staff — both covered (Staff-without-User is the pre-existing normal "no login granted yet" case, unaffected; User-without-Staff is Case F, now NO_ACCESS in multi-property tenants).
- Null property / missing property — covered by `getUserBranchScope`'s NO_ACCESS path.
- **Not independently re-tested this phase** (inherited, unchanged D1/D2 logic, out of this phase's scope): conflicting property identifiers across query/body/header precedence in `readRequestedPropertyId`, malformed property id format handling. Both predate this phase and were not touched by either fix; flagged here rather than silently assumed safe.

## 18. Database Policy Verification

**DATABASE POLICY RUNTIME VERIFICATION: EXECUTED**, against the local dev database only (`razzo-hospitality-core-postgres-1` / `hospitality_core`), via direct `psql` inside the Docker container (not the read-only loopback probe the original audit attempted and which failed) — both before and after the migration. See sections 3 and 6 for the exact `pg_class`/`role_table_grants` results. Production was never connected to, queried, or touched.

## 19. Migration Safety

- Single additive migration, no destructive statements, no data touched, no existing table dropped/altered structurally.
- Applied only to the local dev database via `prisma migrate dev`.
- `prisma migrate status` confirms clean history (113 migrations, up to date) after the change.
- The auto-generated unrelated-drift migration (section 5) was deleted before ever being applied — confirmed via `prisma migrate status` showing no phantom/partial migration state afterward.
- Not deployed, not applied to production, no production credentials used.

## 20. Files Changed

**Phase 1.1 modifications:**
- `backend/prisma/migrations/20260923090000_epic1_phase1_1_security_containment_rls/migration.sql` (new)
- `backend/src/shared/http/propertyContext.ts` (C2 — `getUserBranchScope`, `attachPropertyContext`, new `NoBranchAssignedError`)
- `backend/src/modules/staff/staffService.ts` (C2 — `updateStaff`, `createStaff`, new `BranchReassignmentDeniedError`; C1 hardening — `listStaff`, skills/certifications/availability functions)
- `backend/src/modules/staff/staffRoutes.ts` (C2 — wires `actorUnrestricted`/error handling into POST/PATCH `/staff`; C1 — adds `attachPropertyContext` to the 3 previously-unguarded GET skills/certifications/availability list routes)
- `backend/src/modules/properties/propertyRoutes.ts` (C2 — `GET /properties` handles the new `NO_ACCESS` kind explicitly)
- `backend/src/modules/workAssignments/workAssignmentService.ts` (C1 hardening)
- `backend/src/modules/inventory/inventoryService.ts` (C1 hardening)
- `backend/package.json`, `backend/package-lock.json` (added `vitest` devDependency + `test` script — new test infrastructure required by this phase's own "add automated tests" requirement; no existing dependency versions changed)
- `backend/src/__tests__/security/testTenant.ts`, `c1TenantIsolation.test.ts`, `c1InventoryBatchIsolation.test.ts`, `c2BranchAuthorization.test.ts` (new)

**Explicitly not touched:** `backend/prisma/schema.prisma` (pre-existing dirty state left exactly as found — RLS is raw SQL only in this codebase's convention, never represented in the Prisma schema), and every file listed in section 2's pre-existing-work inventory.

## 21. Tests / Builds / Validation

| Check | Result |
|---|---|
| Backend TypeScript `--noEmit` | PASS (0 errors, including new test files) |
| Frontend TypeScript `--noEmit` | PASS (0 errors — no frontend files were changed) |
| `prisma validate` | PASS |
| `prisma migrate status` | PASS — up to date, 113 migrations |
| New security tests (`vitest run`) | **23/23 PASS**, run twice for stability, 0 leftover test rows confirmed after each run |
| ESLint | NOT RUN this phase (pre-existing ~17,848-failure backlog per the audit; out of this phase's scope per the brief; no new lint run performed to avoid conflating backlog with this phase's own files) |
| Backend build (`tsc` full emit) | **PASS** (exit code 0, full emit to a throwaway output directory) |

## 22. Security Invariants — PASS / FAIL Matrix

| # | Invariant | Status |
|---|---|---|
| 1 | Tenant A cannot read/write C1 records belonging to Tenant B | **PASS** |
| 2 | A branch-scoped ordinary user cannot access another branch by supplying its ID | **PASS** |
| 3 | Removing a branch assignment does not grant broader branch access | **PASS** |
| 4 | An ordinary User without Staff scope does not automatically gain all-property access | **PASS** (in multi-property tenants; single-property tenants auto-resolve to the one existing branch, not "all properties" — see section 12) |
| 5 | A branch-limited administrator cannot promote themselves into broader branch authority via Staff editing | **PASS** |
| 6 | A branch-limited administrator cannot move another staff member outside their own branch authority | **PASS** |
| 7 | Organization Owner retains legitimate organization-wide property administration | **PASS** |
| 8 | Platform Super Admin remains separate and functional | **UNCHANGED / NOT APPLICABLE** — this codebase's role catalog has no distinct Platform Super Admin identity from Organization Owner in the code paths this phase touched; not introduced or altered by this phase |
| 9 | Guest authentication remains separate | **UNCHANGED** — guest identity/auth is a fully separate code path, not touched by this phase |
| 10 | No unrelated business-unit operational functionality is intentionally redesigned by this phase | **PASS** — see section 20's explicit file list; no other module's business logic was changed |

## 23. Deferred HIGH Findings

Per the brief's scope boundary, none of the audit's R3–R18 HIGH findings were remediated in this phase (none were on a code path this phase had to touch to make C1/C2 effective — `attachPropertyContext`/`getUserBranchScope` are shared infrastructure R4/R5/R7/R8 also touch, but fixing *those* findings' own gaps is out of scope here). Deferred as-is: R3 (termination doesn't revoke active login), R4 (payment routes lack branch middleware), R5 (Role.scope/BU unused), R6 (refund cross-BU), R7 (guest detail cross-branch exposure), R8 (staff permission can create GM), R9 (notification/media/sub-record scope gaps), R10 (inconsistent financial calculations), R11 (check-in/out enforcement gaps), R12 (duplicate identity fields), R13 (referential integrity gaps), R14–R18 (test coverage, cache, audit, deployment-verification, framework-drift).

## 24. Remaining Unknowns

- Whether any **production** database has the same C1 gap — not checked (out of scope: no production access, none attempted, per the brief's explicit prohibition).
- Live HTTP-layer (Express route + JWT + real client) exercise of the new 403s (`BranchReassignmentDeniedError`, `NoBranchAssignedError`) was not performed — verified at the service-function level (same functions the routes call directly with the same arguments the routes pass), not via a running server + HTTP client, given this phase's time/scope budget.
- The single-property auto-resolve carve-out (section 12) has not been checked against every tenant currently in any deployed environment for whether it's actually single- or multi-property — this phase only establishes the mechanism and verifies it in isolation.

## 25. Production Migration Considerations

The migration is additive and uses the exact pattern already proven safe in production by `20260911060000` (same policy shape, same grant statement, applied to different tables). Before any production application: confirm via the same `pg_class`/`role_table_grants` query used in section 3 that production has the identical starting gap (RLS off, no grants) rather than assuming parity with dev, then apply during a low-traffic window — `FORCE ROW LEVEL SECURITY` taking effect mid-request-in-flight is the only theoretical disruption risk, mitigated by the fact these five tables currently have zero working `app_user` grants in dev (and, if production mirrors dev, are therefore already non-functional there, making this migration a net fix with no regression risk on that side).

## 26. Rollback Considerations

The migration is reversible with a corresponding down-migration (`REVOKE`, `DROP POLICY`, `DISABLE ROW LEVEL SECURITY`) if ever needed — not created in this phase since it wasn't requested and Prisma's migration model doesn't generate down-migrations automatically. The code changes (sections 12/14) are ordinary application logic and revert via normal git revert if ever needed; no data migration/backfill was performed that a code revert would leave inconsistent.

## 27. Evidence Index

- Live DB verification queries and results: sections 3, 6, 18 (run via `docker exec razzo-hospitality-core-postgres-1 psql -U postgres -d hospitality_core`).
- Migration file: `backend/prisma/migrations/20260923090000_epic1_phase1_1_security_containment_rls/migration.sql`.
- Source evidence: `backend/src/shared/http/propertyContext.ts`, `backend/src/modules/staff/staffService.ts`, `backend/src/modules/staff/staffRoutes.ts`, `backend/src/modules/properties/propertyRoutes.ts`, `backend/src/modules/workAssignments/workAssignmentService.ts`, `backend/src/modules/inventory/inventoryService.ts`, `backend/prisma/schema.prisma` (read-only reference for the 5 models' `tenantId` columns).
- Test evidence: `backend/src/__tests__/security/*.test.ts`, run via `npx vitest run` (executed twice; 23/23 PASS both times).
- Prior audit: `HOSPITALITY_CORE_ROLE_DRIVEN_CURRENT_STATE_AUDIT.md`, sections 51 (C1/C2 findings) and 56 (evidence index) — the starting point this phase re-verified rather than trusted blindly.

**Scope close:** Only C1 and C2 (and the query-hardening/test infrastructure genuinely required to fix and prove them) were changed. No role redesign, no operational renovation, no Phase 2 work was started. Nothing was committed, pushed, deployed, or applied to production.
