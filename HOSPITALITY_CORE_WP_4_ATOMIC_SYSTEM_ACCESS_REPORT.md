# Hospitality Core — WP-4: Atomic Staff System-Access Provisioning Report

**Branch:** `epic-1-business-platform`
**HEAD at start of WP-4:** `03c3cf8251f64f89b5530c0a5cce369013e42c39` (unchanged by WP-4 — no commits made; all work remains in the working tree, consistent with WP-1/WP-2/WP-3)
**Scope:** close the remaining confirmed portion of Phase 1 finding R8 — `grantSystemAccess` must never leave a login-capable `User` with no linked `Staff` record.

---

## 1. Baseline

Starting working-tree state matched exactly what WP-3's own report already documented: the same set of pre-existing, unrelated uncommitted files (WP-1's `Session` model, RazzoPay integration, `ReservationCharge`, `RoomType.includesLaundry`, and other in-flight module changes), none of it touched. `git status --short` was captured before any edit; WP-4's own diff is limited to `staffService.ts` and one new test file.

## 2. R8 atomicity re-verification

Re-read directly against the pre-fix code (not trusted from the report text) rather than assumed. The pre-fix `grantSystemAccess` performed exactly the three non-atomic steps Phase 3 described:

1. `withTenant(tenantId, tx => tx.staff.findUniqueOrThrow(...))` — its own, separate transaction.
2. `prisma.user.create(...)` — the raw, ambient `prisma` client, **no transaction at all**.
3. `withTenant(tenantId, tx => tx.staff.update(...))` — a second, separate transaction, linking `Staff.userId`.

Steps 2 and 3 shared no transaction boundary. A failure between them (a dropped connection, a crashed process, a concurrent second call to `grantSystemAccess` for the same Staff row) would leave step 2's `User` row permanently committed with no corresponding `Staff.userId` link — a valid, login-capable, orphaned identity. This was proven for real (not simulated/mocked) via genuine concurrent execution — see §9.

## 3. Existing provisioning flow

`POST /staff/:id/grant-access` (`staffRoutes.ts`) → `grantSystemAccess(tenantId, staffId, {email, password, role}, contextPropertyId)`. The route's error handling (`StaffAlreadyHasAccountError` → 409, `RoleNotFoundError`/`RoleNotAssignableError` → 400, `EmailAlreadyInUseError` → 409, not-found/`PropertyMismatchError` → 404) was already correct and untouched by WP-4 — the exact same error classes are thrown from the same logical points, just now within one transaction instead of three separate calls.

## 4. Root cause

The function was written as three sequential steps because User has no RLS policy and was historically created through the ambient `prisma` client (a pattern several other pre-transaction-era call sites in this codebase share), while Staff access went through `withTenant`'s own short-lived transaction each time — nobody had combined them into one transaction boundary. The fix required no new mechanism: `withTenant` already supports an `existingTx` parameter (established by `installUnit`/`registerTenant`'s own precedent) specifically for composing multiple RLS'd writes into one caller-supplied transaction.

## 5. Transaction design

`grantSystemAccess` now opens exactly one `prisma.$transaction(async (tx) => { ... })`. Inside it:

1. `withTenant(tenantId, tx => tx.staff.findUniqueOrThrow(...), tx)` — loads Staff, reusing the outer transaction (not opening a second one).
2. `assertPropertyContextMatch` + `if (staff.userId) throw StaffAlreadyHasAccountError()` — unchanged logic, now inside the transaction.
3. `tx.user.create(...)` — directly against the transaction client (User has no RLS, same pattern `registerTenant` already uses for the Owner's own User row).
4. `withTenant(tenantId, tx => tx.staff.updateMany({ where: { id: staffId, tenantId, userId: null }, data: { userId: user.id } }), tx)` — a **conditional** update (see §9 for why `updateMany` with `userId: null` in the WHERE, not a plain `update`).
5. If the conditional update's `count` is 0, throw `StaffAlreadyHasAccountError()` — which, because everything is inside one `$transaction`, rolls back the `User` row created in step 3 as well.

Role validation (`getRole` + the `bypassesPermissionChecks` check) stays outside the transaction, exactly where it already was — it's a pure read with no side effect, so holding a transaction open for it has no atomicity benefit, and rejecting bad input before ever opening a transaction avoids an unnecessary DB round trip on the most common failure case (per the brief's §9 instruction that safe pre-persistence validation should happen before creating the User — which it already did).

## 6. RLS/withTenant behavior

The fix does not bypass tenant isolation to get atomicity. Every RLS'd table access still goes through `withTenant`, now passed the transaction's own `tx` as `existingTx` (the exact mechanism `withTenant`'s own code comment documents: `set_config('app.current_tenant_id', ...)` re-run against the existing transaction client, since the setting is transaction-local and there's no true nested `$transaction` support in Prisma). `tx.user.create` is called directly against the transaction client without `withTenant`, matching User's existing no-RLS status — this is not a new exception, it mirrors `registerTenant`'s own established pattern for the identical situation (creating a User inside a larger atomic operation).

## 7. Success path

Proven directly (WP-4 test Cases 1–4): an eligible Staff record with no existing `userId` → `grantSystemAccess` → exactly one `User` row created, correct `tenantId`, `Staff.userId` linked to that User's id, and the new User can immediately `authenticate()` successfully.

## 8. Rollback/failure path

Proven for every documented failure shape (Cases 5–8b): nonexistent Staff, already-provisioned Staff, duplicate email, invalid role, and the excluded OWNER role all reject with the correct, unchanged error type, and in every case no `User` row exists afterward and `Staff.userId` remains untouched.

## 9. Duplicate/concurrency behavior — the central proof

Rather than mocking Prisma or corrupting the database to force "failure after User creation" (the brief explicitly forbids the latter), the test suite forces it for real: two `grantSystemAccess` calls are fired concurrently (`Promise.allSettled`) against the **same** Staff row with two different emails. Both transactions genuinely race to read `Staff.userId` as `null` and each creates its own real `User` row inside its own transaction. The conditional `updateMany` (`WHERE id = staffId AND userId IS NULL`) is what decides the outcome deterministically: Postgres re-reads the row's current committed state at `UPDATE` time after acquiring its row lock, so whichever transaction's link attempt runs second finds the row no longer matches its `WHERE` clause, gets `count: 0`, throws `StaffAlreadyHasAccountError`, and its own already-created `User` rolls back with the rest of its transaction — proven directly by querying for the loser's email afterward and finding nothing. Exactly one `User` survives; `Staff.userId` unambiguously points at the winner. This also directly demonstrates duplicate/repeated provisioning (sequential case, §14) cannot create a second User — the DB-enforced conditional update makes this true regardless of timing, not just under low load.

## 10. WP-1 interaction

Case 16: a Staff/User provisioned through the new atomic `grantSystemAccess` logs in via `authenticate()`, receives a valid session, `validateSession` confirms it, `updateStaffStatus(..., "TERMINATED", ...)` is called, and `validateSession` immediately returns `false` afterward — proving the newly provisioned account participates fully and correctly in WP-1's session-revocation mechanism, with no special-casing needed.

## 11. Phase 1.1 branch/tenant interaction

Cross-tenant (Case 12) and cross-property (Case 13) provisioning attempts were both re-verified, not assumed unchanged: a Staff record belonging to a different tenant is simply not found under the caller's tenant RLS context (rejects, no User created); a Staff record in a different property than the actor's own branch context is denied via the existing `assertPropertyContextMatch`/`PropertyMismatchError` path (unchanged), and same-property provisioning for a branch-restricted actor still succeeds (Case 13b).

## 12. Tests added

`backend/src/__tests__/security/wp4AtomicSystemAccess.test.ts` — 14 tests, real-database integration style (no mocks): success path (2), failure-before-User-creation (5: nonexistent Staff, already-provisioned, duplicate email, invalid role, excluded OWNER role), the concurrency/rollback proof (1, covering §11's Cases 9/10/11 together), tenant/property isolation (3: cross-tenant, cross-property denial, same-property success), repeated sequential requests (1), WP-1 interaction (1), and a historical-orphan scan of the test tenant itself (1, confirming WP-4's own writes never produce one — see §14 for the separate real-dev-DB scan).

## 13. Previous regression results

Full suite (`src/__tests__/security/`) run twice consecutively after the WP-4 change:

- **Run 1:** 7 files, **106/106 tests passed** (92 pre-existing + 14 new), 16.82s.
- **Run 2:** 7 files, **106/106 tests passed**, 14.83s.

All pre-existing WP-1 (21), WP-2 (28), WP-3 (20), C1 (8), C2 (15) tests remain green, unmodified. No regressions.

## 14. DB runtime verification

- Zero leftover test tenants after both runs (`SELECT count(*) FROM tenants WHERE slug LIKE 'phase11-test-tenant%'` → 0).
- Transaction rollback, no-orphan-User, and correct-Staff-link were all proven against the real local dev Postgres, not a mocked client (see §9).
- **Historical orphan scan of the real dev database** (read-only, per the brief's §17 instruction — not repaired or mutated): 4 pre-existing `User` rows with no linked `Staff` record were found, all role `OWNER`:
  - `owner@smoketest.dev` (tenant created 2026-09-11)
  - `skillyme25@gmail.com` (tenant created 2026-09-11)
  - `owner2@smoketest.dev` (tenant created 2026-09-17)
  - `fred2010525@gmail.com` (tenant `fredtenant0000000000001`, created 2026-09-27 during this session's local-environment debugging, via a temporary ad hoc script (`tmpCreateFredOwner.ts`, since deleted) used to create a local test login — **not** created through `grantSystemAccess` or any WP-4 code path)

  None of these were created by `grantSystemAccess` — `registerTenant`'s signup flow creates the Owner's `User` and `Staff` together in one transaction already, and none of these tenants' Owner accounts have a `Staff` row at all (not even an unlinked one), consistent with pre-D3.1 legacy accounts or, for the last one, an ad hoc script that never created a `Staff` row in the first place. **Reported here, not touched**, per the brief's explicit instruction.

## 15. Typecheck/build/Prisma results

- `npx prisma validate` — schema is valid.
- `npx tsc -p . --noEmit` — exit code 0, zero errors, run twice (once immediately after the code change, once as final confirmation after tests).

## 16. Files changed

Modified:
- `backend/src/modules/staff/staffService.ts` (`grantSystemAccess` rewritten for atomicity; every other export in the file untouched)

New:
- `backend/src/__tests__/security/wp4AtomicSystemAccess.test.ts`

No `schema.prisma` change — `git diff --stat prisma/schema.prisma` shows the identical 127-line pre-existing diff already documented in WP-3's report, unchanged by WP-4. No new migration.

## 17. Deferred observations

- The 4 historical orphan `User` rows described in §14 are a real, pre-existing finding outside WP-4's scope (the brief is explicit: WP-4 does not need to repair them). They represent no ongoing risk beyond what Phase 1.1's existing fail-closed `NO_ACCESS` branch-scope handling for a User-without-Staff already covers — flagged for a future decision on whether to repair or intentionally leave them, not for silent cleanup.
- `User.email` is globally unique across all tenants (not per-tenant), which is pre-existing, unrelated schema behavior noticed while reading the model for this work — not a WP-4 concern, noted for awareness only.

## 18. Correctness/security invariant conclusion

The invariant "User creation and Staff linkage either both succeed or neither persists" now holds for every `grantSystemAccess` call, proven under real concurrent execution (not simulated), with tenant isolation and branch/property scoping intact, WP-1's session-revocation behavior fully compatible with newly provisioned accounts, and zero new orphan accounts producible through this path. **WP-4 is COMPLETE.**
