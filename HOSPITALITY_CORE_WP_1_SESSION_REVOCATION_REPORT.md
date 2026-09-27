# Hospitality Core
# WP-1 — Session/Token Revocation + Employment Access Enforcement

Mode: controlled implementation + security testing. First implementation package after Phase 3.

## 1. Baseline

- **Repository root:** `c:/Users/Administrator/Documents/Razzo Risiti Hospitality - EPIC1/web`
- **Branch:** `epic-1-business-platform`
- **HEAD (start and end of this work):** `03c3cf8251f64f89b5530c0a5cce369013e42c39` — unchanged; nothing committed.
- **git status at start:** 77 changed paths — the same pre-existing uncommitted RazzoPay/reservation-charges work (64 files) plus the three prior canonical reports plus the Phase 3 report, all untouched by this work.
- **Migration status at start:** local Postgres (`razzo-hospitality-core-postgres-1`) was not running in this environment (Docker Desktop itself was stopped — confirmed via `docker ps` returning nothing and `npx prisma migrate status` failing with `P1001`). Docker Desktop was started (a normal, non-destructive local dev action, reconnecting to the existing named volume `backend_postgres_data` — no data was reset or recreated) and the database became reachable; 113 migrations found, schema up to date, confirming Phase 1.1's RLS migration remains applied.

## 2. R3 Re-Verification

Before writing any code, the current repository was re-read directly (not assumed from Phase 3's own prior text):

- `authMiddleware.ts`'s `requireAuth` was confirmed to be pure `jwt.verify` — no database lookup of any kind, no session/token table anywhere in the 114-model schema.
- `authRoutes.ts`'s login handler was confirmed to check only password validity and `Tenant.suspendedAt` — never `Staff.employmentStatus` or `User.employmentStatus`.
- `staffService.ts`'s `updateStaffStatus` was confirmed to only write `Staff.employmentStatus` — no session/token side effect of any kind.

**R3 was reproduced and confirmed still present exactly as Phase 3 described**, with no material code drift since that analysis. Both of Phase 3's two distinct failure modes were present: (1) an already-issued JWT remained valid until its natural 8h expiry regardless of any subsequent account change, and (2) a terminated employee could re-authenticate with a correct password, since login never checked employment status at all.

## 3. Existing Auth Architecture (before this work)

Four genuinely separate authentication domains, confirmed by direct inspection, each with its own cookie name and JWT `type`/shape:

- **Tenant Staff/User** (`hc_session`, `authMiddleware.ts`/`authRoutes.ts`) — the one this work modifies.
- **Guest** (`hc_guest_session`, `guestAuth/guestAuthMiddleware.ts`, `type: "guest"` claim, 30-day expiry) — untouched.
- **Platform Super Admin** (`hc_super_session`, `superAdmin/superAdminMiddleware.ts`, `type: "super_admin"` claim, backed by the separate, non-tenant-scoped `SuperAdminUser` model) — untouched.
- **AI_SERVICE** — not a separate domain at all: a normal tenant `User` row with `role: "AI_SERVICE"`, authenticated through the exact same `/auth/login` → `hc_session`/Bearer-header path as any other staff account, distinguished only by having no linked `Staff` record in practice.

All four were confirmed, by direct code inspection, to be independently implemented — no shared middleware, no shared token-verification function — so a change scoped to `authMiddleware.ts`/`authRoutes.ts` cannot mechanically affect the other three. This was re-confirmed after implementation by `git status`, which shows zero changes to `modules/guestAuth/` or `modules/superAdmin/`.

## 4. Implemented Architecture

```
User
  ↓
Staff/User login (POST /auth/login)
  ↓ authenticate() — authService.ts
  ↓   1. password check (unchanged)
  ↓   2. Tenant.suspendedAt check (unchanged)
  ↓   3. NEW: linked Staff.employmentStatus === TERMINATED → deny
  ↓   4. NEW: create a Session row (tenantId, userId, expiresAt = now+8h)
  ↓
JWT signed with { sub, tenantId, role, sid: session.id }
  ↓
protected request → requireAuth (authMiddleware.ts)
  ↓   1. jwt.verify (unchanged — cryptographic validity)
  ↓   2. NEW: token has no `sid`? → reject (legacy-token rule, §7)
  ↓   3. NEW: validateSession() — Session exists, not revoked, not
  ↓          expired, owning User's linked Staff not TERMINATED
  ↓
request allowed
```

The conceptual shape Phase 3's WP-1 spec suggested was implemented essentially as proposed, with one addition beyond the spec's own minimum: `validateSession` re-checks `Staff.employmentStatus` on every request (not only at login and not only at the termination-time revocation point) as defense in depth — if a session ever survived a termination whose revocation step somehow failed, this second, independent gate still closes the gap, at the cost of one extra joined field in a query the session lookup already has to make.

**Deliberately not built**, per the brief's own explicit scope limits: refresh-token rotation, MFA, device/session analytics, a general Terminal/IT-administration surface, and any RBAC/multi-role/Department/Position work.

## 5. Schema / Migration Changes

New, additive-only `Session` model (`schema.prisma`):

```prisma
model Session {
  id            String    @id @default(cuid())
  tenantId      String
  userId        String
  createdAt     DateTime  @default(now())
  expiresAt     DateTime
  revokedAt     DateTime?
  revokedReason String?

  tenant Tenant @relation(fields: [tenantId], references: [id])
  user   User   @relation(fields: [userId], references: [id])

  @@index([tenantId])
  @@index([userId])
  @@map("sessions")
}
```

Migration `20260924150558_wp1_session_revocation` — **hand-written**, not taken verbatim from `prisma migrate dev`'s own output: running it generated the intended `sessions` table alongside unrelated pre-existing schema drift (FK/index renames across ~25 tables belonging to the other in-progress uncommitted RazzoPay/reservation-charges work). Exactly as in the Phase 1.1 RLS migration, the generated file was discarded and a clean, additive-only migration was hand-written containing only: `CREATE TABLE sessions`, its two indexes, its two foreign keys, and — following the established repository convention — `ENABLE`/`FORCE ROW LEVEL SECURITY`, the `tenant_isolation` policy, and the `app_user` grant. Applied via `prisma db execute` + `prisma migrate resolve --applied` (same method as Phase 1.1), then verified live:

| Check | Result |
|---|---|
| `relrowsecurity` / `relforcerowsecurity` on `sessions` | both `t` |
| `app_user` grants on `sessions` | SELECT, INSERT, UPDATE, DELETE |
| `prisma migrate status` | 114 migrations, up to date |

No existing table, column, or migration was altered. `User`/`Tenant` each gained one new back-relation field (`sessions Session[]`) — additive, no data migration required.

## 6. Login-Time Employment Enforcement

Implemented in `authService.ts`'s `authenticate()`. Only a linked `Staff` record with `employmentStatus === "TERMINATED"` blocks login; `ON_LEAVE` and no-linked-Staff both still succeed. Failure returns the **exact same** `InvalidCredentialsError` (→ 401 "Invalid email or password") as a wrong password — a login failure never reveals that a specific account exists and is terminated.

**Deliberate judgment call, documented per the brief's own instruction not to guess ambiguous cases:** `EmploymentStatus` has three values — `ACTIVE`, `ON_LEAVE`, `TERMINATED`. Only `TERMINATED` is unambiguously terminal. `ON_LEAVE` was left able to log in: nothing in the existing domain semantics (Phase 2's own blueprint, the Phase 1 audit, or any code comment) establishes that an employee on leave should lose system access outright, and denying it without that evidence risks breaking legitimate access on a guess. This is recorded as an explicit, narrow open question for product/HR-policy review, not silently decided.

## 7. Request-Time Revocation

Implemented in `authMiddleware.ts`'s `requireAuth`, calling `authService.ts`'s `validateSession()`. Centralized at the shared authentication boundary — no route file was touched, so this applies uniformly everywhere `requireAuth` is already used, with zero risk of a route being missed.

**Legacy-token compatibility rule (a deliberate decision, not a default):** any JWT with no `sid` claim — i.e., every token issued before this change — is rejected outright, forcing exactly one re-login for whoever holds one. This was chosen over the alternative (treating a `sid`-less token as implicitly trusted/unrevocable) because that alternative would leave a real, silent gap for up to 8 hours after deployment: anyone already logged in at deploy time would keep working on an unrevocable token, which is precisely the class of gap this work exists to close. The cost — a one-time forced re-login for whoever is logged in at the moment this ships — was judged acceptable and is recorded here explicitly rather than left as an implicit side effect.

## 8. Termination Integration

`staffService.ts`'s `updateStaffStatus`, on a transition to `TERMINATED`, calls `authService.ts`'s `revokeAllSessionsForUser(tx, ...)` **inside the same `withTenant` transaction** as the `employmentStatus` write itself — the two either both succeed or both fail together; there is no window where `Staff.employmentStatus = TERMINATED` can be committed while a session remains active. Confirmed by test (Case 20): terminating a staff member with two simultaneously active sessions revokes both, not just one.

## 9. Logout Behavior

`authRoutes.ts`'s `/auth/logout` now decodes the presented token (best-effort — a missing, expired, or otherwise invalid token is tolerated, exactly as before this change) and, if a `sid` claim is present, revokes that specific `Session` row (`revokedReason: "logout"`) before clearing the cookie. Logout still always returns 204 and always clears the cookie, matching the prior contract exactly; the only change is that the underlying token is now also dead server-side, not just removed from the browser.

## 10. Reactivation Behavior

`updateStaffStatus` transitioning `TERMINATED → ACTIVE` deliberately does **not** touch any `Session` row. Revoked sessions stay revoked permanently; a reactivated employee must log in again, which creates a brand-new `Session`. Verified by test (Case 6/7): the pre-termination session id remains invalid after reactivation, and a fresh login afterward succeeds and produces a genuinely new, independently-valid session id.

## 11. Legacy-Token Compatibility Rule

Stated fully in §7. Summary: **reject, don't grandfather.** Documented as a deliberate choice with its cost (one forced re-login per already-logged-in user at deploy time) stated plainly rather than glossed over.

## 12. Auth-Domain Isolation

Confirmed both by design and by `git status`: only `authMiddleware.ts`, `authRoutes.ts`, `staffService.ts`, `schema.prisma`, and the new `authService.ts` were touched. `modules/guestAuth/*` and `modules/superAdmin/*` — separate cookies, separate JWT `type` claims, separate middleware functions entirely — have zero diff. AI_SERVICE was not given any special-case code; it simply falls into the same "no linked Staff record → employment check doesn't apply" path every other Staff-less `User` does, verified directly by test (Case 13/16).

## 13. Tenant/RLS Behavior

`Session` carries `tenantId` directly and has the standard `tenant_isolation` RLS policy (§5), applied the same way as every tenant-owned table since Phase 1.1 — no exception was carved out. Every lookup goes through `withTenant`, using the `tenantId` already trusted from the JWT's own signed claim (the same trust boundary `User.role` already relies on for the life of a request, per that field's own pre-existing code comment). Verified by test (Case 17): a session created under Tenant A cannot be validated under Tenant B's tenant context, even while it remains genuinely valid under Tenant A's.

## 14. Tests Added

`backend/src/__tests__/security/wp1SessionRevocation.test.ts` — 21 new tests, real database, no mocks, same style as the Phase 1.1 suite. `testTenant.ts` was extended (not replaced): `destroyTestTenant` now also cleans up `Session` rows before deleting `Staff`/`User`/`Tenant`, and a `setEmploymentStatus` test helper was added, correctly routed through `withTenant` (an early draft of this helper used the raw `prisma` client directly, which — because `staff` has `FORCE ROW LEVEL SECURITY` — silently matched zero rows instead of erroring; caught and fixed before this report, see §20).

Coverage against the brief's required-test list (§27): all 20 numbered cases are covered, either directly or via a case explicitly reusing the same assertion (e.g. Case 13 and the "adversarial: reuse pre-termination token" case are the same underlying check). Adversarial cases (§28) covered: nonexistent/tampered session id, session-belongs-to-another-user, cross-tenant session use, forged/wrong-secret-signed token, and the legacy-token-without-`sid` case specifically (tested directly against `requireAuth` itself using lightweight fake `Request`/`Response` objects — no HTTP server required, consistent with the rest of this codebase's test style).

## 15. Tests Executed / Results

```
npx vitest run
 ✓ c1InventoryBatchIsolation.test.ts   (2 tests)
 ✓ c1TenantIsolation.test.ts           (6 tests)
 ✓ c2BranchAuthorization.test.ts      (15 tests)
 ✓ wp1SessionRevocation.test.ts       (21 tests)

 Test Files  4 passed (4)
      Tests  44 passed (44)
```

Run three times for stability (the first run surfaced the two test-helper bugs described in §20, both fixed before the second run); the second and third runs were both clean, 44/44, with zero leftover test data confirmed live (`SELECT count(*) FROM tenants WHERE slug LIKE 'phase11-test-tenant%'` → 0; `SELECT count(*) FROM sessions` → 0 outside active test runs).

## 16. Phase 1.1 Regression Results

All 23 pre-existing Phase 1.1 tests (C1 tenant isolation ×8, C2 branch authorization ×15) pass unchanged, in every one of the three runs above. **No Phase 1.1 test was modified, skipped, or weakened to make WP-1 pass.**

## 17. Database Runtime Verification

**EXECUTED** (unlike Phase 3, which could not reach the database in its environment). Docker Desktop was started this session specifically to make this possible; the existing named volume (`backend_postgres_data`) was reconnected to, not recreated. Verified live: migration applied cleanly (`prisma migrate status` → up to date, 114 migrations); `sessions` table exists with the expected two indexes and two foreign keys; RLS enabled and forced; `app_user` grants correct (§5); cross-tenant session isolation behaves correctly under real RLS, not just application logic (§13, Case 17, run against the real database, not a mock).

## 18. Build / Typecheck / Prisma Results

| Check | Result |
|---|---|
| `npx prisma validate` | PASS |
| Backend `tsc --noEmit` | PASS, 0 errors |
| Backend full build (`tsc` full emit) | PASS, exit code 0 |
| Frontend typecheck | **Not run** — the login/logout JSON response shape (`{user:{id,email,role}}` on success; unchanged) was confirmed unchanged by direct inspection of `web/web/src/lib/api/auth.ts`, and no frontend code was found to depend on specific auth error-message text (only status codes), so no shared contract changed. Recorded as a deliberate skip, not an oversight. |

## 19. Files Changed

- `backend/prisma/schema.prisma` — new `Session` model, two new back-relation fields.
- `backend/prisma/migrations/20260924150558_wp1_session_revocation/migration.sql` — new, hand-written, additive.
- `backend/src/modules/auth/authService.ts` — **new**: `authenticate`, `validateSession`, `revokeSession`, `revokeAllSessionsForUser`, `InvalidCredentialsError`, `TenantSuspendedError`.
- `backend/src/modules/auth/authMiddleware.ts` — `requireAuth` now checks session validity, not only JWT signature.
- `backend/src/modules/auth/authRoutes.ts` — login/logout now call into `authService.ts`; login issues a `sid`-bearing token; logout revokes server-side.
- `backend/src/modules/staff/staffService.ts` — `updateStaffStatus` revokes sessions atomically on `TERMINATED`.
- `backend/src/__tests__/security/testTenant.ts` — `destroyTestTenant` now also cleans up `Session` rows.
- `backend/src/__tests__/security/wp1SessionRevocation.test.ts` — **new**, 21 tests.

Nothing else was touched. `git status` confirms every other pre-existing uncommitted file (64 unrelated RazzoPay/reservation-charges files, the three prior canonical reports, the Phase 3 report) is untouched.

## 20. Deferred Observations

- **`ON_LEAVE` login policy** (§6) — left permitted, recorded as an explicit open product/HR-policy question, not decided by guessing.
- **Password reset does not exist for Staff/User today** — confirmed by direct inspection (`grantSystemAccess` is the only place a `passwordHash` is ever written for a tenant User; no reset/change-password route exists for this auth domain at all, unlike Guest auth which does have one). §16's "should password reset revoke prior sessions" is therefore **not applicable** to this codebase yet — recorded as a requirement for whenever staff password reset is actually built, not something WP-1 needed to implement.
- **Tenant suspension does not itself revoke already-active sessions** (§17 of the brief) — confirmed, unchanged by this work: `Tenant.suspendedAt` still only blocks new logins (both the pre-existing check in `authenticate()` and, now, the same session-validity path would still let an already-issued, non-`sid`-less-legacy session continue working after a tenant is suspended, since `validateSession` does not check `Tenant.suspendedAt`). This was a deliberate scope decision, per the brief's own instruction ("only fix it in WP-1 if doing so naturally falls through the same central session/account-validity enforcement without scope explosion") — it does not naturally fall through the Staff-employment-status check this work added, since tenant suspension is a platform/Super-Admin-level concept, not a Staff-employment one, and extending `validateSession` to also join `Tenant.suspendedAt` on every request was judged a distinct, separately-reviewable change rather than bundled in here silently. **Recorded as a candidate for a small, focused follow-up package**, not fixed in WP-1.
- **Two test-helper bugs were found and fixed during this work, not shipped**: (1) an early draft of `setEmploymentStatus` used the raw `prisma` client instead of `withTenant`, which — because `staff` has `FORCE ROW LEVEL SECURITY` — silently updated zero rows instead of erroring, initially masking a passing-looking but incorrect test; (2) two ad-hoc test-cleanup blocks tried to delete a tenant before its `role`/`role_permissions` rows, violating a foreign key. Both were caught by the test run itself (§15) and fixed before this report; two orphaned test tenants left behind by the first, buggy run were identified by their fixture-specific slug pattern and cleaned up directly against the local dev database (confirmed not production, confirmed matching only this test fixture's own naming convention).
- **Session has no IP/device/user-agent metadata**, per the brief's own explicit instruction not to build that in WP-1.

## 21. Security Invariant Conclusion

Every statement in the brief's completion gate (§37) is true:

- Terminated staff cannot log in (§6, tested).
- An existing session becomes unusable immediately after termination — not at next expiry (§8, tested).
- Reactivation does not resurrect old sessions; a fresh login after reactivation works (§10, tested).
- Logout invalidates the current server-side session (§9, tested).
- Enforcement is centralized server-side, in `requireAuth`, not scattered across routes.
- Guest, Super Admin, and AI/service auth all remain functional and untouched (§3, §12, confirmed by `git status` and by the AI_SERVICE-specific test).
- Owner and User-without-Staff access remain functional, matching Phase 1.1's own invariants (§9's confirmed-fixed C2 behavior is unaffected — this work adds an authentication-layer check, not a branch-scope one).
- Branch and tenant isolation do not regress — all 23 Phase 1.1 tests pass unchanged (§16); the new `Session` table follows the identical RLS discipline (§13, §5).

**R3 is closed.** WP-1 is **COMPLETE**.

## 22. Final Response (per brief §38)

1. Report path: `HOSPITALITY_CORE_WP_1_SESSION_REVOCATION_REPORT.md`
2. Branch: `epic-1-business-platform`
3. HEAD: `03c3cf8251f64f89b5530c0a5cce369013e42c39` (unchanged)
4. Starting working-tree state: 77 pre-existing changed paths, all preserved
5. R3 pre-fix reproduction: confirmed present, exact mechanism re-verified (§2)
6. Root cause: stateless JWT with no server-side revocability + no employment check at login
7. Architecture implemented: additive `Session` model + `authService.ts` + `requireAuth`/login/logout wiring + atomic termination revocation (§4)
8. Migration: `20260924150558_wp1_session_revocation` (hand-written, additive, RLS-protected)
9. Legacy-token compatibility: reject tokens with no `sid` claim outright (§7, §11)
10. Login after termination: denied (tested)
11. Existing session after termination: invalidated immediately (tested)
12. Reactivation: does not resurrect old sessions; new login works (tested)
13. Logout/reuse: session revoked on logout, cannot be reused (tested)
14. Tenant isolation: confirmed via RLS + test (§13)
15. Branch isolation: unaffected, all Phase 1.1 tests pass (§16)
16. Guest auth: unaffected, zero diff to its module
17. Super Admin auth: unaffected, zero diff to its module
18. Owner/User-without-Staff: unaffected, consistent with Phase 1.1 (tested)
19. Service/AI auth: unaffected, tested explicitly
20. New tests added: 21, all passing
21. Phase 1.1 regression: 23/23 passing
22. Prisma validation: PASS
23. Backend typecheck: PASS
24. Frontend typecheck: not run (no shared contract changed, §18)
25. Build: PASS
26. DB runtime verification: EXECUTED (§17)
27. Files changed: 8 (§19)
28. Deferred findings: `ON_LEAVE` login policy, tenant-suspension existing-session revocation, no staff password-reset flow exists yet (§20)
29. Production: untouched
30. Deployment: none
31. Commit/push: none
32. WP-2+: not started
33. **WP-1 is COMPLETE.**
