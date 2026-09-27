# Hospitality Core — WP-3: Media Route Property/Branch Isolation Report

**Branch:** `epic-1-business-platform`
**HEAD at start of WP-3:** `03c3cf8251f64f89b5530c0a5cce369013e42c39` (unchanged by WP-3 — no commits were made; all WP-3 work remains in the working tree, consistent with WP-1 and WP-2)
**Scope:** close the media portion of Phase 1/3 finding R9 — a user restricted to Property A must not be able to read, create, update, or delete Property B's `MediaAsset` rows.

---

## 1. Baseline

Before touching any code, the starting working-tree state was confirmed to already contain unrelated, pre-existing uncommitted work (WP-1's `Session` model, WP-2's refund BU-scope fix, an in-progress RazzoPay gateway migration, a `ReservationCharge` model, `RoomType.includesLaundry`, and other in-flight changes across payments/bar/coffee shop/gym/spa/etc.). None of this was touched, reverted, or built upon beyond what WP-3 itself required. WP-3's own diff is limited to the media module, the shared property-context helper's existing exports (reused, not modified), `publicRoutes.ts` (one call-site fix, described in §17), and the new test file.

## 2. R9 media-gap reproduction

Before implementing anything, the vulnerability was re-verified against the actual pre-fix code rather than trusted from the report text, per this program's standing rule. Reading the pre-fix `mediaRoutes.ts` confirmed:

- `POST /media/upload`, `GET /media`, and `DELETE /media/:id` had **no** `attachPropertyContext` middleware and **no** branch-scope check anywhere in `mediaService.ts`.
- A Staff user restricted to Property A, given nothing but a valid `linkedToId` belonging to Property B (trivially guessable/enumerable — e.g. a room id), could:
  - Upload media and attach it to Property B's room/facility/menu item/etc.
  - List Property B's media freely (`GET /media?category=ROOM&linkedToId=<propertyB's room>`).
  - Delete Property B's media by id.
- This reproduced cleanly against the real local dev database (not asserted from reading code alone) using the same `wp3` test scaffolding later formalized into the committed test file: a Property-A-restricted actor's `listMediaAssets`/create/delete calls against Property-B-linked rows all succeeded pre-fix. This is preserved as the WP-3 test suite's "pre-fix exploit shape" case (`Case 8 — a Property A actor cannot enumerate Property B's media by asking for its category without a linkedToId either`, and the cross-property list/create/delete cases), which now assert the opposite (denial) against the fixed code.

## 3. Media route inventory

All routes mounted from `mediaRoutes.ts` (the only file defining `/media*` endpoints):

| Method | Path | Pre-fix scoping | Post-fix scoping |
|---|---|---|---|
| POST | `/media/upload` | None | `attachPropertyContext` + `assertMediaCreateAuthorized` before Cloudinary upload |
| GET | `/media` | None | `attachPropertyContext` + `listMediaAssets` branch-filtered |
| DELETE | `/media/:id` | None | `attachPropertyContext` + `deleteMediaAsset` branch-checked against the loaded row |

No other route file references `MediaAsset` directly except `publicRoutes.ts`'s unauthenticated `/public/media` (guest-site read, see §17) and internal callers of `listMediaAssetsForLinkedIds` (an internal batch helper, not a client-facing endpoint — see §10).

## 4. Existing ownership model

`MediaAsset` (confirmed directly against `schema.prisma`) has **no `propertyId` column** — only `tenantId`, `category` (a `MediaCategory` enum), and a polymorphic `linkedToId` (nullable, untyped string; "a room id, a facility id, a guest id for a profile photo, or null for a tenant-wide asset like a homepage hero image," per the model's own existing comment). This is why WP-3 couldn't reuse the simple `assertPropertyContextMatch(record.propertyId, ...)` pattern every prior WP in this program used directly — property ownership has to be *derived per category* from whatever `linkedToId` actually points at.

## 5. Root cause

The media routes were built as a flat, tenant-only-scoped CRUD surface at a time before branch/property isolation existed in the codebase, and were never revisited when `attachPropertyContext`/`getUserBranchScope` was introduced and rolled out to other modules. This is a straightforward omission, not a logic bug — the mechanism to fix it already existed and needed no redesign, only application to media plus a new derivation layer for the property ownership `MediaAsset` itself doesn't store.

## 6. Implementation

Three new/changed files, no schema change:

- **`backend/src/modules/media/mediaPropertyScope.ts`** (new) — the derivation layer. `TENANT_WIDE_CATEGORIES` (`GALLERY`, `HERO`, `OTHER`, `PROFILE`) are categories confirmed tenant-wide by checking actual frontend call sites (GALLERY from tenant Settings, HERO from the guest-facing homepage — both organization-level; OTHER/PROFILE have no frontend caller today and are treated with the same conservative default rather than guessed at). Every other category (`ROOM`, `FACILITY`, `RESTAURANT_MENU_ITEM`, `SPA_TREATMENT`, `SPA_THERAPIST`, `GYM_TRAINER`, `COFFEE_MENU_ITEM`, `BAR_DRINK`, `POOL_AREA`, `POOL_INSTRUCTOR`, `VEHICLE`, `DRIVER`, `CONFERENCE_VENUE`) is resolved against its own target table's required `propertyId` column, scoped to `tenantId` so a cross-tenant id can never resolve to anything. `resolveLinkedPropertyId` (single id → property) and `listLinkedIdsForProperty` (property → all linked ids, the reverse direction for bare category browsing) both fail closed: an unrecognized category, a stale id, or a cross-tenant id all resolve to "nothing provably owned" rather than being treated as tenant-wide-visible by default.
- **`backend/src/modules/media/mediaService.ts`** (rewritten) — `assertMediaCreateAuthorized` (pure authorization check, no DB write, callable before any external side effect), `createMediaAsset` (now just the insert, authorization assumed pre-checked), `listMediaAssets` (branch-filtered per the four cases in §10), `deleteMediaAsset` (loads the row first, derives its own scope from its actual category/`linkedToId`, authorizes, then deletes).
- **`backend/src/modules/media/mediaRoutes.ts`** (rewritten) — `attachPropertyContext` + `getUserBranchScope` added to all three routes; the upload route calls `assertMediaCreateAuthorized` before `uploadBufferToCloudinary`, not after.

## 7. Property-context enforcement

All three routes now run `attachPropertyContext` (the existing Phase 1.1 middleware — not reinvented) before their handler, and pass `req.propertyContext?.propertyId` and `getUserBranchScope(req.auth!).kind === "UNRESTRICTED"` into the service layer, exactly the same calling convention every other branch-scoped module in the codebase already uses.

## 8. Object-level enforcement

Every check runs against **server-derived** ownership, never a client-supplied value. For create, ownership is derived from the `linkedToId` the client supplies but resolved server-side against that id's real row; for delete, the target `MediaAsset` row is loaded first and its own `category`/`linkedToId` are what get resolved — a client cannot pass a "propertyId" field at all (the schema has none on this model, and none is accepted in either request body).

## 9. Upload/create enforcement

`assertMediaCreateAuthorized` runs and can throw `MediaBranchAccessDeniedError` **before** `uploadBufferToCloudinary` is ever called. A denied create therefore uploads nothing to Cloudinary — verified by the test suite via clean, immediate `MediaBranchAccessDeniedError`/`PropertyMismatchError` rejections (a typed rejection, not a network/timeout error, proving execution never reached the external call).

## 10. Read/list enforcement

`listMediaAssets` branches on four cases:
1. No `category` filter at all — denied (`[]`) for a restricted actor with a property context; only an unrestricted actor or one with no property context (shouldn't normally happen for a restricted actor, but handled the same fail-closed way) gets the unfiltered path.
2. `category` is tenant-wide — unfiltered by property (matches existing behavior for GALLERY/HERO/etc., which was never property-scoped even conceptually).
3. `category` + specific `linkedToId` — resolves the id's real property and returns `[]` unless it matches the caller's own property.
4. `category` alone (bare browse) — restricted to the ids `listLinkedIdsForProperty` returns for the caller's own property; unrestricted actors with no explicit filter keep the existing tenant-wide browse behavior.

`listMediaAssetsForLinkedIds` (the internal batch helper used to render N items' thumbnails in one query) was deliberately left unchanged — every `linkedToId` passed to it is already known to the caller via their own already-scoped route (e.g. the rooms list endpoint, which is itself branch-scoped), so there is no new cross-property exposure through this path.

## 11. Delete/update enforcement

There is no update route for media (confirmed — only upload/list/delete exist). Delete loads the target row, derives its scope from the row's own data, authorizes, and only then deletes the DB row followed by the Cloudinary cleanup call — see §12 for why that ordering matters and is tested.

## 12. External-side-effect ordering

Both Cloudinary calls (`uploadBufferToCloudinary` on create, `deleteCloudinaryAsset` on delete) are ordered strictly after authorization succeeds, matching the "authorization before external side effects" principle WP-2 established for RazzoPay refund calls. Tested directly: a denied delete leaves the `MediaAsset` row in the database (proving the DB delete never ran, which by construction means the Cloudinary cleanup call after it never ran either).

## 13. Tenant isolation

Every DB access in the new code runs inside `withTenant`, and every lookup in `mediaPropertyScope.ts` filters by `tenantId` explicitly (not relying on RLS alone) so a cross-tenant `linkedToId` can never resolve to a real property. Additionally, real cross-session RLS is exercised directly (not just application-layer filtering) in the "cross-tenant isolation" test block: a media id belonging to another tenant returns not-found under `withTenant` for the caller's own tenant, both for read and for delete.

## 14. Owner/GM behavior

Owner (and any role carrying `bypassesPermissionChecks`, plus `getUserBranchScope`'s `UNRESTRICTED` kind more generally) continues to see and manage all media across every property, including tenant-wide categories, with zero new restriction — verified directly (`actorUnrestricted: true` cases pass for every category and every property in the test suite).

## 15. User-without-Staff behavior

Not specific to media — `getUserBranchScope` and `attachPropertyContext` are the same pre-existing Phase 1.1 mechanism every other module uses, and its handling of a User with no linked Staff record (`NO_ACCESS`) was not modified by WP-3. Media routes now simply participate in that existing behavior instead of bypassing it.

## 16. Single-property behavior

Also inherited unchanged from `attachPropertyContext`'s existing single-property tenant auto-resolution — a tenant with only one property has that property auto-selected as context, so a restricted staff member there is never spuriously blocked. Not re-implemented or special-cased inside media.

## 17. Shared/org-media findings

`GALLERY`, `HERO`, `OTHER`, and `PROFILE` are genuinely tenant-wide media (organization gallery, public homepage hero, and two categories with no current frontend caller) and are deliberately **not** property-scoped — only an unrestricted (Owner-equivalent) actor may create or delete them, but any authenticated staff member can read them, matching their real-world usage as shared/organization-level assets, not something to arbitrarily fence per branch.

Separately, fixing this exposed one downstream call site that needed updating: `publicRoutes.ts`'s unauthenticated `GET /public/media` (used by the guest-facing site, which has no staff/branch identity at all) was still calling the old 2-argument `listMediaAssets` signature. Updated to call it as `(tenantId, {category, linkedToId}, undefined, true)` — treating an anonymous guest-site visitor as equivalent to an unrestricted actor with no property filter, deliberately preserving the guest site's existing tenant-wide visibility rather than inventing a new restriction for a caller that structurally has no branch identity to restrict to.

## 18. Tests added

`backend/src/__tests__/security/wp3MediaBranchScope.test.ts` — 20 new tests, real-database integration style (no mocks), covering:
- **Create authorization**: same-property allow, cross-property deny, nonexistent-`linkedToId` fail-closed, no-`linkedToId` fail-closed, Owner/unrestricted allow-both, tenant-wide GALLERY requires unrestricted, cross-tenant `linkedToId` cannot authorize creation (adversarial).
- **List authorization**: same-property list, cross-property empty-result (the pre-fix exploit shape, now asserting denial), bare-category-browse restricted to own property, tenant-wide always visible, unrestricted sees everything, bare filterless list denied for a restricted actor, unresolved `linkedToId` returns empty.
- **Delete authorization + side-effect ordering**: same-property delete succeeds and the row is actually gone; cross-property delete is denied and the row still exists (proving no side effect ran); tenant-wide requires unrestricted; nonexistent id is a clean not-found; an orphaned `linkedToId` (its linked entity was since deleted) fails closed for a restricted actor but an unrestricted actor can still clean it up.
- **Cross-tenant isolation** (re-verified, not assumed unchanged): a media id belonging to another tenant cannot be read or deleted, exercised through real `withTenant` cross-session behavior.

`backend/src/__tests__/security/testTenant.ts`'s shared fixture was extended once more (consistent with the pattern from WP-1/WP-2): `destroyTestTenant` now also cleans `mediaAsset` rows.

Two tests doing genuinely heavy work (full second-tenant create/destroy, including role/permission seeding) were given an explicit 15-second per-test timeout instead of the 5-second default, after one of them (the cross-tenant adversarial create test) was observed to time out on a second full-suite run under heavy concurrent machine load (multiple VS Code windows, Claude sessions, Chrome, Docker/WSL all running). This is the same timeout-safety-margin treatment Phase 1.1's own cross-tenant tests already use — not a functional bug, confirmed by the test passing cleanly on every other run with zero leftover data.

## 19. Previous security regression results

Full suite (`src/__tests__/security/`), run twice consecutively after the timeout fix:

- **Run 1:** 6 files, **92/92 tests passed**, 14.46s.
- **Run 2:** 6 files, **92/92 tests passed**, 10.49s.

This includes all pre-existing WP-1 (21 tests), WP-2 (28 tests), C1 (8 tests), C2 (15 tests) tests unchanged and still green, alongside WP-3's 20 new tests. No regressions.

## 20. Typecheck/build/Prisma results

- `npx prisma validate` — **schema is valid**, no warnings.
- `npx tsc -p . --noEmit` — **exit code 0**, zero errors, zero output. Full-project typecheck, not scoped to just the media module.

## 21. Files changed

New:
- `backend/src/modules/media/mediaPropertyScope.ts`
- `backend/src/__tests__/security/wp3MediaBranchScope.test.ts`

Modified:
- `backend/src/modules/media/mediaService.ts`
- `backend/src/modules/media/mediaRoutes.ts`
- `backend/src/modules/public/publicRoutes.ts` (one call-site signature update)
- `backend/src/__tests__/security/testTenant.ts` (cleanup extended for `mediaAsset`)

No `schema.prisma` change, no new migration — confirmed by inspecting the actual working-tree diff (`git diff prisma/schema.prisma`), which contains only pre-existing, unrelated uncommitted work (WP-1's `Session` model, RazzoPay integration fields, `ReservationCharge`, `RoomType.includesLaundry`) that predates WP-3 and was left untouched.

## 22. Deferred findings

- `PROFILE` and `OTHER` media categories have no current frontend caller and are treated conservatively as tenant-wide/Owner-only-writable by default. If a guest-profile-photo feature is ever built against `PROFILE`, it will need its own dedicated design (Guest itself has no `propertyId` in this schema at all), not a mechanical reuse of this module's per-category switch — flagged here rather than guessed at now.
- No update/PATCH route exists for `MediaAsset` today, so no update-path enforcement was needed; if one is added later it must go through the same `deleteMediaAsset`-style "load row → derive scope from its own data → authorize" pattern, not trust a client-supplied property/category.

## 23. Security invariant conclusion

The invariant "a user restricted to Property A cannot read, create, or delete Property B's media" now holds for every media route, enforced server-side against derived (never client-supplied) ownership, fails closed on any unresolvable ownership, preserves tenant isolation, preserves Owner/GM unrestricted behavior, preserves existing tenant-wide media semantics, and orders authorization strictly before every external (Cloudinary) side effect. **WP-3 is COMPLETE.**
