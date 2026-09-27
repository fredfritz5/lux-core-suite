import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { withTenant } from "../../shared/db/tenantContext.js";
import {
  assertMediaCreateAuthorized,
  createMediaAsset,
  deleteMediaAsset,
  listMediaAssets,
  MediaBranchAccessDeniedError,
  MediaAssetNotFoundError,
} from "../../modules/media/mediaService.js";
import { PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { createTestTenant, destroyTestTenant, type TestTenant } from "./testTenant.js";

// WP-3 (media route property/branch isolation) — real-database tests,
// same discipline as Phase 1.1/WP-1/WP-2: no mocked Prisma client, real
// RLS-scoped tenants, cleaned up afterward. These call the exact
// functions mediaRoutes.ts calls in production. ROOM is used as the
// representative property-scoped category (the richest, most-used one);
// GALLERY as the representative tenant-wide category — the underlying
// mechanism (mediaPropertyScope.ts) is the same generic resolver for
// every other category, not a per-category special case, so this is not
// a Restaurant-vs-Bar-style narrow proof, it's proof of the one shared
// mechanism.
describe("WP-3 — media route property/branch isolation", () => {
  let tenant: TestTenant; // 2 properties
  let roomA: string;
  let roomB: string;

  async function createRoom(propertyId: string) {
    return withTenant(tenant.tenantId, async (tx) => {
      const roomType = await tx.roomType.create({
        data: { tenantId: tenant.tenantId, propertyId, name: "Standard", basePrice: 100 },
      });
      const room = await tx.room.create({
        data: { tenantId: tenant.tenantId, propertyId, roomTypeId: roomType.id, label: "101" },
      });
      return room.id;
    });
  }

  beforeAll(async () => {
    tenant = await createTestTenant(2);
    roomA = await createRoom(tenant.propertyIds[0]);
    roomB = await createRoom(tenant.propertyIds[1]);
  });

  afterAll(async () => {
    await withTenant(tenant.tenantId, async (tx) => {
      await tx.mediaAsset.deleteMany({ where: { tenantId: tenant.tenantId } });
      await tx.room.deleteMany({ where: { tenantId: tenant.tenantId } });
      await tx.roomType.deleteMany({ where: { tenantId: tenant.tenantId } });
    });
    await destroyTestTenant(tenant.tenantId);
  });

  describe("create authorization", () => {
    it("Case 5 — Property A actor can create ROOM media for Property A's own room", async () => {
      await expect(
        assertMediaCreateAuthorized(tenant.tenantId, "ROOM", roomA, tenant.propertyIds[0], false),
      ).resolves.not.toThrow();
    });

    it("Case 6 — Property A actor cannot create ROOM media for Property B's room", async () => {
      await expect(
        assertMediaCreateAuthorized(tenant.tenantId, "ROOM", roomB, tenant.propertyIds[0], false),
      ).rejects.toBeInstanceOf(PropertyMismatchError);
    });

    it("adversarial — a nonexistent linkedToId fails closed rather than being treated as tenant-wide", async () => {
      await expect(
        assertMediaCreateAuthorized(tenant.tenantId, "ROOM", "not-a-real-room-id", tenant.propertyIds[0], false),
      ).rejects.toBeInstanceOf(MediaBranchAccessDeniedError);
    });

    it("a property-scoped category with no linkedToId at all fails closed for a restricted actor", async () => {
      await expect(
        assertMediaCreateAuthorized(tenant.tenantId, "ROOM", undefined, tenant.propertyIds[0], false),
      ).rejects.toBeInstanceOf(MediaBranchAccessDeniedError);
    });

    it("Case 17 — an unrestricted actor (Owner) can create ROOM media for either property", async () => {
      await expect(assertMediaCreateAuthorized(tenant.tenantId, "ROOM", roomA, undefined, true)).resolves.not.toThrow();
      await expect(assertMediaCreateAuthorized(tenant.tenantId, "ROOM", roomB, undefined, true)).resolves.not.toThrow();
    });

    it("Case 20 — tenant-wide category (GALLERY) can only be created by an unrestricted actor", async () => {
      await expect(
        assertMediaCreateAuthorized(tenant.tenantId, "GALLERY", undefined, tenant.propertyIds[0], false),
      ).rejects.toBeInstanceOf(MediaBranchAccessDeniedError);
      await expect(assertMediaCreateAuthorized(tenant.tenantId, "GALLERY", undefined, undefined, true)).resolves.not.toThrow();
    });

    it("Case 14 (adversarial) — cross-tenant linkedToId cannot be used to authorize creation", async () => {
      const otherTenant = await createTestTenant(1);
      // roomA belongs to `tenant`, not `otherTenant` — resolving it under
      // otherTenant's own tenantId must find nothing.
      await expect(
        assertMediaCreateAuthorized(otherTenant.tenantId, "ROOM", roomA, otherTenant.propertyIds[0], false),
      ).rejects.toBeInstanceOf(MediaBranchAccessDeniedError);
      await destroyTestTenant(otherTenant.tenantId);
    }, 15_000); // two full tenant creates/destroys (role+permission seeding) — the default 5s budget is tight under load, same as Phase 1.1's own cross-tenant tests
  });

  describe("list / read authorization", () => {
    let assetRoomA: string;
    let assetRoomB: string;
    let assetGallery: string;

    beforeAll(async () => {
      assetRoomA = (await createMediaAsset(tenant.tenantId, { category: "ROOM", linkedToId: roomA, url: "https://example.test/a.jpg", publicId: "a" })).id;
      assetRoomB = (await createMediaAsset(tenant.tenantId, { category: "ROOM", linkedToId: roomB, url: "https://example.test/b.jpg", publicId: "b" })).id;
      assetGallery = (await createMediaAsset(tenant.tenantId, { category: "GALLERY", url: "https://example.test/g.jpg", publicId: "g" })).id;
    });

    it("Case 1 — Property A actor can list Property A's ROOM media (by linkedToId)", async () => {
      const results = await listMediaAssets(tenant.tenantId, { category: "ROOM", linkedToId: roomA }, tenant.propertyIds[0], false);
      expect(results.map((r) => r.id)).toContain(assetRoomA);
    });

    it("Case 2/4 (the pre-fix exploit shape) — Property A actor with Property B's known media linkedToId gets nothing back", async () => {
      // Pre-fix: mediaRoutes.ts had no attachPropertyContext at all, so
      // this exact call would have returned assetRoomB unfiltered.
      // Post-fix: empty.
      const results = await listMediaAssets(tenant.tenantId, { category: "ROOM", linkedToId: roomB }, tenant.propertyIds[0], false);
      expect(results.map((r) => r.id)).not.toContain(assetRoomB);
      expect(results).toHaveLength(0);
    });

    it("bare category browse (no linkedToId) is restricted to the caller's own property's rooms", async () => {
      const results = await listMediaAssets(tenant.tenantId, { category: "ROOM" }, tenant.propertyIds[0], false);
      const ids = results.map((r) => r.id);
      expect(ids).toContain(assetRoomA);
      expect(ids).not.toContain(assetRoomB);
    });

    it("Case 20 — tenant-wide category (GALLERY) remains visible regardless of branch restriction", async () => {
      const results = await listMediaAssets(tenant.tenantId, { category: "GALLERY" }, tenant.propertyIds[0], false);
      expect(results.map((r) => r.id)).toContain(assetGallery);
    });

    it("Case 17/18 — an unrestricted actor (Owner/GM) sees everything, unfiltered, unchanged from prior behavior", async () => {
      const results = await listMediaAssets(tenant.tenantId, { category: "ROOM" }, undefined, true);
      const ids = results.map((r) => r.id);
      expect(ids).toContain(assetRoomA);
      expect(ids).toContain(assetRoomB);
    });

    it("a bare, categoryless, filterless list is denied for a restricted actor (cannot safely mix tenant-wide and property-scoped rows)", async () => {
      const results = await listMediaAssets(tenant.tenantId, {}, tenant.propertyIds[0], false);
      expect(results).toHaveLength(0);
    });

    it("Case 13 (adversarial) — an unresolved linkedToId returns nothing rather than falling back to tenant-wide", async () => {
      const results = await listMediaAssets(tenant.tenantId, { category: "ROOM", linkedToId: "not-a-real-room-id" }, tenant.propertyIds[0], false);
      expect(results).toHaveLength(0);
    });
  });

  describe("delete authorization and side-effect ordering", () => {
    it("Case 10 — Property A actor can delete Property A's own ROOM media", async () => {
      const asset = await createMediaAsset(tenant.tenantId, { category: "ROOM", linkedToId: roomA, url: "https://example.test/d1.jpg", publicId: "d1" });
      const deleted = await deleteMediaAsset(tenant.tenantId, asset.id, tenant.propertyIds[0], false);
      expect(deleted.id).toBe(asset.id);
      const stillThere = await withTenant(tenant.tenantId, (tx) => tx.mediaAsset.findUnique({ where: { id: asset.id } }));
      expect(stillThere).toBeNull();
    });

    it("Case 11/20 (the pre-fix exploit shape, proven end-to-end) — Property A actor cannot delete Property B's media by real ID", async () => {
      const asset = await createMediaAsset(tenant.tenantId, { category: "ROOM", linkedToId: roomB, url: "https://example.test/d2.jpg", publicId: "d2" });
      await expect(deleteMediaAsset(tenant.tenantId, asset.id, tenant.propertyIds[0], false)).rejects.toBeInstanceOf(PropertyMismatchError);

      // Proves nothing happened: no DB delete, and (§21) no Cloudinary
      // call either — the function throws before reaching either. The
      // row still existing is the same "clean typed rejection, not a
      // side effect" proof WP-2 used for the payment gateway.
      const stillThere = await withTenant(tenant.tenantId, (tx) => tx.mediaAsset.findUnique({ where: { id: asset.id } }));
      expect(stillThere).not.toBeNull();
      expect(stillThere?.publicId).toBe("d2");
    });

    it("Case 20 — only an unrestricted actor may delete tenant-wide (GALLERY) media", async () => {
      const asset = await createMediaAsset(tenant.tenantId, { category: "GALLERY", url: "https://example.test/d3.jpg", publicId: "d3" });
      await expect(deleteMediaAsset(tenant.tenantId, asset.id, tenant.propertyIds[0], false)).rejects.toBeInstanceOf(MediaBranchAccessDeniedError);
      const deleted = await deleteMediaAsset(tenant.tenantId, asset.id, undefined, true);
      expect(deleted.id).toBe(asset.id);
    });

    it("nonexistent media id is a clean not-found, not a crash", async () => {
      await expect(deleteMediaAsset(tenant.tenantId, "not-a-real-media-id", tenant.propertyIds[0], false)).rejects.toBeInstanceOf(
        MediaAssetNotFoundError,
      );
    });

    it("Case 13 (adversarial) — deleting media whose linked entity no longer exists fails closed for a restricted actor", async () => {
      // Simulates an orphaned row (the room it illustrated was deleted)
      // by pointing linkedToId at an id that was never real.
      const asset = await createMediaAsset(tenant.tenantId, {
        category: "ROOM",
        linkedToId: "a-room-that-was-deleted",
        url: "https://example.test/d4.jpg",
        publicId: "d4",
      });
      await expect(deleteMediaAsset(tenant.tenantId, asset.id, tenant.propertyIds[0], false)).rejects.toBeInstanceOf(
        MediaBranchAccessDeniedError,
      );
      // An unrestricted actor can still clean up the orphan.
      const deleted = await deleteMediaAsset(tenant.tenantId, asset.id, undefined, true);
      expect(deleted.id).toBe(asset.id);
    });
  });

  describe("cross-tenant isolation (unchanged, re-verified)", () => {
    it("Case 14 — a media id belonging to another tenant cannot be read or deleted", async () => {
      const otherTenant = await createTestTenant(1);
      const otherAsset = await withTenant(otherTenant.tenantId, (tx) =>
        tx.mediaAsset.create({ data: { tenantId: otherTenant.tenantId, category: "GALLERY", url: "https://example.test/x.jpg", publicId: "x" } }),
      );

      // Real RLS proof, same style as Phase 1.1's own C1 tests: run the
      // exact query as `tenant`'s own session against the other
      // tenant's real row id.
      const crossTenantRead = await withTenant(tenant.tenantId, (tx) => tx.mediaAsset.findFirst({ where: { id: otherAsset.id } }));
      expect(crossTenantRead).toBeNull();

      await expect(deleteMediaAsset(tenant.tenantId, otherAsset.id, undefined, true)).rejects.toBeInstanceOf(MediaAssetNotFoundError);

      await destroyTestTenant(otherTenant.tenantId);
    }, 15_000);
  });
});
