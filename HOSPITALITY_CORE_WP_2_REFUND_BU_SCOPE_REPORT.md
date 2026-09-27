# Hospitality Core
# WP-2 — Refund Business-Unit Scope Enforcement

Mode: narrow security fix + adversarial regression testing. WP-1 is complete and was not modified except where noted (it wasn't).

## 1. Baseline

- **Branch:** `epic-1-business-platform`
- **HEAD:** `03c3cf8251f64f89b5530c0a5cce369013e42c39` — unchanged; nothing committed.
- **git status at start:** 82 changed paths — the same pre-existing uncommitted work, plus WP-1's own changes (schema.prisma, `authMiddleware.ts`, `authRoutes.ts`, `authService.ts`, `staffService.ts`, the new migration, and the WP-1 test/report files). All preserved untouched by WP-2 except where WP-2's own scope required a change (§16).

## 2. R6 Reproduction

Re-verified directly against current code before writing anything, per the brief's own instruction not to implement from the report alone:

```ts
// paymentRoutes.ts, PATCH /payments/:id/refund, before this work:
requireAnyPermission("payments", "restaurant.pos.refund", "bar.pos.refund", "coffeeShop.pos.refund")
```

This ran as route-level middleware **before the target Payment was loaded at all** — it checks only whether the caller holds *any one* of four listed permissions, with no comparison to which Business Unit the specific `:id` in the URL actually belongs to. Confirmed via the permission catalog (`permissionCatalog.ts`) that `restaurant.pos.refund`, `bar.pos.refund`, and `coffeeShop.pos.refund` are three genuinely independent, narrowly-scoped grants (holding one does not imply holding another) — so a user granted only `bar.pos.refund` passed this gate identically to a user granted only `restaurant.pos.refund`, for every payment regardless of its actual `businessUnitId`. **R6 is confirmed present, exactly as Phase 1 and Phase 3 described, with no material code drift since Phase 3's analysis.**

## 3. Root Cause

Authorization and data-loading were inverted: the permission check ran first, using only a static list of acceptable permission keys, with no access to the resource being acted on. Correct authorization for a resource-scoped action requires the resource's own scope (here, `Payment.businessUnitId`) to be loaded *before* the decision is made — this route made the decision using only the actor's identity and a hardcoded key list, never the target's actual ownership.

## 4. Existing Refund Authorization Flow (before this work)

`requireAuth` → `attachPropertyContext` (property/branch scope — unrelated to R6, unaffected) → `requireAnyPermission(...)` (the flawed BU gate) → `refundPayment()` service function (loads the Payment, checks property match and `COMPLETED` status, calls the RazzoPay gateway if the payment has a `gatewayPaymentId`, then flips local status to `REFUNDED`). The BU-authorization gate ran entirely independently of, and before, the only place in this flow that ever actually looks at `Payment.businessUnitId`.

## 5. Implemented Authorization Rule

Removed the static `requireAnyPermission(...)` gate from the route entirely. Authorization now happens **inside `refundPayment()`** (`paymentService.ts`), via a new `assertRefundAuthorized(tenantId, role, businessUnitId)`, called immediately after the Payment row is loaded (and its property/status validated) and **before** the RazzoPay gateway branch:

```ts
async function assertRefundAuthorized(tenantId: string, role: string, businessUnitId: string): Promise<void> {
  if (await hasPermission(tenantId, role, "payments")) return;      // broad grant — any BU
  const buResource = BU_REFUND_RESOURCE[businessUnitId];             // e.g. "restaurant" → "restaurant.pos.refund"
  if (buResource && (await hasPermission(tenantId, role, buResource))) return;
  throw new RefundNotAuthorizedError();
}
```

`BU_REFUND_RESOURCE` is a map (`{ restaurant, bar, coffee_shop } → their own .pos.refund key`), not a hardcoded per-BU if/else chain — verified this is architectural, not a Restaurant/Bar special case, via the cross-BU test matrix (§11, §17 of the brief). A BU with no entry in the map (every BU other than the three that currently have a dedicated action-level refund permission — see §6) simply has no narrower key to satisfy, so only the broad `payments` grant authorizes it; this is not a gap introduced by this work, it's the correctly-scoped current state of the permission catalog, confirmed by inspection (§6).

## 6. Payment BU Ownership Resolution

Confirmed by direct schema/code inspection: `Payment.businessUnitId` is a **required, non-nullable** column (`schema.prisma`, enforced by a prior migration and a backfill script per its own code comment) — every Payment row has one. It is populated server-side at payment-creation time by whichever service created the row (`kitchenService.ts` → `"restaurant"`, `barOrderService.ts` → `"bar"`, `coffeeShopOrderService.ts` → `"coffee_shop"`, `paymentService.ts`'s own reservation-payment functions → `"accommodation"` explicitly, etc.) — never from client request data. `assertRefundAuthorized` is called with `payment.businessUnitId` read from the row `refundPayment` already loaded from the database (`tx.payment.findUniqueOrThrow`), inside the same function, with no client-supplied value anywhere in the path. **`refundPayment`'s signature has no `businessUnitId` parameter at all** — there is nothing for a client to spoof; the only way the target BU enters the authorization decision is via the trusted, already-loaded row.

Only three Business Units currently have their own action-level refund permission key (`restaurant.pos.refund`, `bar.pos.refund`, `coffeeShop.pos.refund` — confirmed via `permissionCatalog.ts`, all three added together as "EPIC 1 gap-closure — action-level POS permissions"). Every other Business Unit examined (Spa, Gym, Pool, Transportation, Laundry, Conference & Events) and Accommodation itself have **no** BU-specific refund key — refunding those payments today requires the broad `payments` resource, which was already correctly scoped (there is no narrower permission for a mismatch to occur between). R6's actual exploitable surface was specifically the three-BU case; this fix generalizes correctly (via the map) rather than only patching those three, so any future BU-specific refund permission added later is covered by adding one map entry, not by touching the authorization logic itself.

## 7. Property / Tenant Interaction

Unchanged and unaffected. `attachPropertyContext` still runs on the route exactly as before and still enforces Phase 1.1's branch-scope fail-closed model; `assertPropertyContextMatch(existing.propertyId, contextPropertyId)` still runs first inside `refundPayment`, before the new BU check. Verified by test (§11, Case 10): a request with a property context belonging to a different tenant's property is rejected before authorization is even reached, confirming the two checks remain correctly ordered and independent — this work neither weakens nor depends on property/tenant isolation, it adds a new, additional gate alongside it.

## 8. Legacy / Null BU Behavior

Investigated per the brief's explicit instruction, with a concrete finding that revises its stated assumption: **`Payment.businessUnitId` cannot be null** in the current schema — it is a required column, and every payment-creation path (including Accommodation's) was confirmed to set an explicit string value (`"accommodation"` for reservation payments, never `null`). The "null becomes wildcard authority" concern the brief raised does not apply to current data. `assertRefundAuthorized` was still written to fail closed defensively for the hypothetical case of an unrecognized `businessUnitId` value (one with no entry in `BU_REFUND_RESOURCE`): such a value simply has no narrower permission to satisfy, so only the broad `payments` grant authorizes it — confirmed by test (`not-a-real-bu` case in the matrix, §11).

## 9. Owner / GM Behavior

Not redesigned, per the brief's explicit instruction. `hasPermission`'s own existing `bypassesPermissionChecks` short-circuit (unchanged) means **OWNER** continues to be authorized for every Business Unit's refunds without any special-casing in this work — confirmed by test. **GM** was confirmed, by inspecting `permissionCatalog.ts`'s `DEFAULT_ROLE_RESOURCES`, to already be seeded with the broad `payments` resource — so GM's existing refund authority across every BU is preserved unchanged, confirmed by test. Neither required any GM/Owner-specific code in this fix; both fall out correctly from the same general rule every other role goes through.

## 10. External-Provider Side-Effect Ordering

`assertRefundAuthorized` is called immediately after the Payment is loaded and validated, and strictly before the `if (payment.gatewayPaymentId) { await refundRazzoPayPayment(...) }` branch. Proven by test (§11, "authorization denial happens before any external gateway side effect"): a Payment row was created with a fake, non-existent `gatewayPaymentId` and refunded by an actor holding only the wrong BU's permission — the call rejected cleanly with `RefundNotAuthorizedError` (not a network/fetch error, which is what would occur if execution had reached the RazzoPay call), and the Payment's `status` remained `COMPLETED`, confirming no external call and no local mutation occurred. No real external refund was executed at any point in this work.

## 11. Tests Added

`backend/src/__tests__/security/wp2RefundBuScope.test.ts` — 28 tests:

- A 21-row **data-driven cross-BU matrix** (`assertRefundAuthorized`, no HTTP/DB Payment row needed) covering every case in the brief's §16/§17, generalized beyond Restaurant/Bar to also include Coffee Shop, Spa, Gym, Accommodation, an unrelated permission, a permission-less role, and an unrecognized BU string — proving the fix is architectural, not a two-BU special case.
- Owner and GM-specific tests (§9).
- A `full refundPayment() integration` block (7 tests) using real `Payment` rows in the real test database: same-BU success, wrong-BU denial with no mutation, the provider-side-effect-ordering proof (§10), and the cross-property/cross-tenant case (§7).

`testTenant.ts`'s shared fixture was extended (not replaced) to also clean up `Payment` and `EventLog` rows on teardown — both are written by `refundPayment`'s own success path (a new gap the WP-2 tests exposed in the shared fixture, since no earlier test suite had exercised a code path that writes either table; fixed, not worked around).

## 12. Test Results

```
npx vitest run
 ✓ c1InventoryBatchIsolation.test.ts   (2 tests)
 ✓ c1TenantIsolation.test.ts           (6 tests)
 ✓ c2BranchAuthorization.test.ts      (15 tests)
 ✓ wp1SessionRevocation.test.ts       (21 tests)
 ✓ wp2RefundBuScope.test.ts           (28 tests)

 Test Files  5 passed (5)
      Tests  72 passed (72)
```

Run twice for stability after fixing the `EventLog`/`Payment` cleanup gap found on the first run (§16); both runs clean, 72/72, zero leftover test data confirmed live afterward.

## 13. WP-1 Regression Results

All 21 WP-1 tests pass unchanged, in both runs above. No WP-1 file was modified as part of implementing WP-2 (only `testTenant.ts`, a shared *test* fixture both packages use, was extended — see §16 for why this doesn't count as modifying WP-1's own implementation).

## 14. Phase 1.1 Regression Results

All 23 Phase 1.1 tests (C1 ×8, C2 ×15) pass unchanged, in both runs above.

## 15. Typecheck / Build / Prisma Results

| Check | Result |
|---|---|
| Backend `tsc --noEmit` | PASS, 0 errors |
| Backend full build | PASS, exit code 0 |
| `npx prisma validate` | PASS |
| Frontend typecheck | Not run — no frontend contract changed (refund route's request/response shape is unchanged; only its internal authorization logic moved) |

## 16. Files Changed

- `backend/src/modules/payments/paymentService.ts` — new `BU_REFUND_RESOURCE` map, new `assertRefundAuthorized`, new `RefundNotAuthorizedError`, `refundPayment` now takes `actorRole` and calls the new check before the gateway branch.
- `backend/src/modules/payments/paymentRoutes.ts` — removed the flawed `requireAnyPermission(...)` gate from the refund route; passes `req.auth!.role` through; handles `RefundNotAuthorizedError` → 403; removed the now-unused `requireAnyPermission` import.
- `backend/src/__tests__/security/wp2RefundBuScope.test.ts` — new, 28 tests.
- `backend/src/__tests__/security/testTenant.ts` — extended: `destroyTestTenant` now also cleans up `Payment` and `EventLog` rows (a shared-fixture gap, not a WP-2-specific concern, but necessary for WP-2's own tests to run cleanly and left in place for every future test suite that exercises a payment or event-publishing code path).

No schema change, no migration, no unrelated module touched — confirmed by `git diff --stat backend/prisma/schema.prisma` showing only WP-1's prior Session-model changes, none from this work. This is a narrower change surface than WP-1's, as expected for a package Phase 3 itself classified as "no schema change, no migration, backend authorization correction only."

## 17. Deferred Observations

- **Void-triggered refunds (`kitchenService.ts`'s order-void path) were investigated and confirmed out of R6's scope, not fixed here.** That path refunds only payments matching `referenceType: "kitchen_order", referenceId: orderId` — inherently already scoped to Restaurant, reachable only through Restaurant's own void permission (`kitchen_manage`/`restaurant.pos.void`) on that same order. There is no cross-BU exposure in that path the way the standalone shared refund route had; it was not modified.
- **The legacy direct-M-Pesa-Daraja callback path** (unrelated to R6, previously flagged by Phase 3 §14 as lacking signature verification) was not touched — out of WP-2's scope.
- **A shared-test-fixture gap was found and fixed, not merely worked around**: `destroyTestTenant` did not previously clean up `Payment`/`EventLog` rows, because no earlier test suite (Phase 1.1's or WP-1's) had exercised a code path writing to either table. This is recorded explicitly since it's a change to shared test infrastructure, even though it required no change to any WP-1 *application* code.

## 18. Security Invariant Conclusion

Every statement in the brief's completion gate (§24) is true:

- R6 was re-verified before implementation (§2).
- Payment BU is derived server-side, from an already-loaded row, with no client-supplied BU input anywhere in the path (§6).
- Correct-BU refund permission succeeds; wrong-BU refund permission fails — proven both in isolation (the 21-row matrix) and end-to-end (real `Payment` rows, §11).
- A client cannot spoof BU to gain authority — there is no BU parameter to spoof, by construction (§6, §11).
- An unrecognized/legacy BU value does not create wildcard authority — it falls through to requiring the broad `payments` grant specifically, the same fail-closed default as everywhere else (§8).
- Property and tenant isolation remain enforced, unmodified, and correctly ordered ahead of the new check (§7).
- Owner and GM behavior remain intact, unmodified, via the same general-purpose `hasPermission` path every other role uses (§9).
- Refund denial occurs before any external side effect (§10, proven by a real gateway-shaped payment that never reached the network).

**R6 is closed.** WP-2 is **COMPLETE**.

## 19. Final Response (per brief §25)

1. Report path: `HOSPITALITY_CORE_WP_2_REFUND_BU_SCOPE_REPORT.md`
2. Branch: `epic-1-business-platform`
3. HEAD: `03c3cf8251f64f89b5530c0a5cce369013e42c39` (unchanged)
4. Starting working-tree state: 82 pre-existing changed paths (including WP-1's own), all preserved
5. R6 reproduction: confirmed present, exact mechanism re-verified (§2)
6. Root cause: BU-permission check ran before the target Payment's own BU was ever loaded (§3)
7. Files changed: `paymentService.ts`, `paymentRoutes.ts`, `wp2RefundBuScope.test.ts` (new), `testTenant.ts` (§16)
8. Authorization rule implemented: broad `payments` OR the specific BU's own mapped permission, evaluated against the loaded Payment's real `businessUnitId` (§5)
9. Target Payment BU resolution: read from the already-loaded Payment row inside `refundPayment`; no client input involved (§6)
10. Null/legacy Payment behavior: `businessUnitId` is non-nullable in this schema (confirmed, revises the brief's assumption); an unrecognized value fails closed to requiring the broad permission (§8)
11. Same-BU test result: ALLOWED (tested)
12. Cross-BU denial result: DENIED (tested, data-driven matrix)
13. Client-spoofing test result: not applicable by construction — no such parameter exists; proven via integration test regardless (§11)
14. Cross-property result: DENIED, ordering unaffected (§7, tested)
15. Cross-tenant result: DENIED (same mechanism as cross-property; Phase 1.1's tenant isolation is untouched and unaffected)
16. Owner result: ALLOWED for every BU, unchanged (tested)
17. GM result: ALLOWED for every BU via its existing broad grant, unchanged (tested)
18. Provider-side-effect ordering result: denial occurs strictly before the gateway call (tested)
19. WP-2 tests added/passed: 28/28
20. WP-1 regression result: 21/21 passing
21. Phase 1.1 regression result: 23/23 passing
22. Total security test count/pass count: 72/72
23. Backend typecheck: PASS
24. Prisma validate: PASS
25. Build result: PASS
26. Schema unchanged: confirmed (§16)
27. No migration: confirmed
28. Deferred findings: void-triggered refunds confirmed out of scope; legacy M-Pesa callback untouched; shared test-fixture cleanup gap found and fixed (§17)
29. Production: untouched
30. Deployment: none
31. Commit/push: none
32. WP-3+: not started
33. **WP-2 is COMPLETE.**
