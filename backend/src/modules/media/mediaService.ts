import { MediaCategory } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { deleteCloudinaryAsset } from "./uploadStorage.js";
import { isTenantWideCategory, resolveLinkedPropertyId, listLinkedIdsForProperty } from "./mediaPropertyScope.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

// WP-3 (media route property/branch isolation) — thrown whenever a
// caller's own branch scope can't be proven to cover the target/intended
// media. Always a 403 at the route layer (see mediaRoutes.ts), never a
// 404 — unlike PropertyMismatchError elsewhere in this codebase (which
// hides whether a *specific* record exists), there's nothing to hide
// here: the caller already knows which category/branch they tried to
// act in, this is a straightforward "not for your branch" denial.
export class MediaBranchAccessDeniedError extends Error {}

// WP-3 — split out from createMediaAsset so the route can call this
// BEFORE uploading to Cloudinary (a real external side effect), not
// after. Authorization must be provably decided before any external
// mutation, the same ordering principle WP-2 established for refunds —
// there's no reason a file upload should be held to a lower standard
// than a payment refund just because Cloudinary storage isn't money.
export async function assertMediaCreateAuthorized(
  tenantId: string,
  category: MediaCategory,
  linkedToId: string | undefined,
  contextPropertyId: string | undefined,
  actorUnrestricted: boolean,
): Promise<void> {
  return withTenant(tenantId, async (tx) => {
    if (isTenantWideCategory(category)) {
      // Tenant-wide media (org gallery, public homepage hero, ...) is
      // deliberately not something a branch-restricted user can create —
      // see mediaPropertyScope.ts's own comment on why "propertyId
      // effectively absent" must never quietly mean "visible/writable
      // everywhere." Only an unrestricted actor (Owner-equivalent) may.
      if (!actorUnrestricted) throw new MediaBranchAccessDeniedError();
      return;
    }
    const linkedPropertyId = await resolveLinkedPropertyId(tx, tenantId, category, linkedToId);
    if (linkedPropertyId === undefined) {
      // No linkedToId given, or it doesn't resolve to a real row this
      // tenant owns — nothing to prove ownership against. Same
      // fail-closed default as the tenant-wide branch above, not a
      // silent "assume it's fine."
      if (!actorUnrestricted) throw new MediaBranchAccessDeniedError();
      return;
    }
    assertPropertyContextMatch(linkedPropertyId, contextPropertyId);
  });
}

// Assumes authorization was already checked (assertMediaCreateAuthorized,
// above) — this is purely the DB insert, called only after that check AND
// after the Cloudinary upload it gates have both already happened.
export async function createMediaAsset(
  tenantId: string,
  input: { category: MediaCategory; linkedToId?: string; url: string; publicId: string; altText?: string },
) {
  return withTenant(tenantId, (tx) => tx.mediaAsset.create({ data: { tenantId, ...input } }));
}

export async function listMediaAssets(
  tenantId: string,
  filters: { category?: MediaCategory; linkedToId?: string },
  contextPropertyId: string | undefined,
  actorUnrestricted: boolean,
) {
  return withTenant(tenantId, async (tx) => {
    // No category at all (bare "list everything") is only safe for an
    // unrestricted actor with no explicit property filter selected — a
    // restricted actor asking for literally every media row in the
    // tenant, mixed tenant-wide and property-scoped categories together,
    // has no safe way to be filtered per-row without knowing each row's
    // own category first. Fail closed rather than build that.
    if (!filters.category) {
      if (!actorUnrestricted && contextPropertyId) return [];
      return tx.mediaAsset.findMany({ where: { linkedToId: filters.linkedToId }, orderBy: { createdAt: "desc" } });
    }

    if (isTenantWideCategory(filters.category)) {
      return tx.mediaAsset.findMany({
        where: { category: filters.category, linkedToId: filters.linkedToId },
        orderBy: { createdAt: "desc" },
      });
    }

    if (filters.linkedToId) {
      const linkedPropertyId = await resolveLinkedPropertyId(tx, tenantId, filters.category, filters.linkedToId);
      if (linkedPropertyId === undefined) return []; // unresolved — nothing provably visible
      if (contextPropertyId && linkedPropertyId !== contextPropertyId) return [];
      return tx.mediaAsset.findMany({
        where: { category: filters.category, linkedToId: filters.linkedToId },
        orderBy: { createdAt: "desc" },
      });
    }

    // Bare category browse, no specific linkedToId — restrict to the
    // caller's own property's linked entities when one is in play;
    // an unrestricted actor with no explicit filter keeps today's
    // tenant-wide behavior unchanged.
    if (!contextPropertyId) {
      return tx.mediaAsset.findMany({ where: { category: filters.category }, orderBy: { createdAt: "desc" } });
    }
    const allowedIds = await listLinkedIdsForProperty(tx, tenantId, filters.category, contextPropertyId);
    if (allowedIds.length === 0) return [];
    return tx.mediaAsset.findMany({
      where: { category: filters.category, linkedToId: { in: allowedIds } },
      orderBy: { createdAt: "desc" },
    });
  });
}

// Batch form of listMediaAssets for pages rendering N items with N
// potential linked photos each (e.g. a restaurant menu) — one query
// instead of N. Most recent asset per linkedToId wins (orderBy createdAt
// desc, first match kept). Unchanged by WP-3: every linkedToId here is
// already known to the caller (they're the ones who fetched the list of
// rooms/menu items/etc. to begin with, through their own already-scoped
// route), so there's no new cross-property exposure to close — this is
// an internal batch-lookup helper, not a client-facing endpoint.
export async function listMediaAssetsForLinkedIds(
  tenantId: string,
  category: MediaCategory,
  linkedToIds: string[],
): Promise<Map<string, string>> {
  if (linkedToIds.length === 0) return new Map();
  const assets = await withTenant(tenantId, (tx) =>
    tx.mediaAsset.findMany({
      where: { category, linkedToId: { in: linkedToIds } },
      orderBy: { createdAt: "desc" },
      select: { linkedToId: true, url: true },
    }),
  );
  const map = new Map<string, string>();
  for (const asset of assets) {
    if (asset.linkedToId && !map.has(asset.linkedToId)) map.set(asset.linkedToId, asset.url);
  }
  return map;
}

export class MediaAssetNotFoundError extends Error {
  constructor() {
    super("Media asset not found");
  }
}

// Removes both the database record and the actual Cloudinary asset — an
// orphaned file nobody's record points to just wastes space (and quota)
// forever, since nothing else would ever clean it up.
//
// WP-3 — authorization now runs after the asset is loaded (so its real
// category/linkedToId are known) and strictly before both the database
// delete and the Cloudinary call, so a denied request has zero side
// effects of either kind.
export async function deleteMediaAsset(
  tenantId: string,
  id: string,
  contextPropertyId: string | undefined,
  actorUnrestricted: boolean,
) {
  return withTenant(tenantId, async (tx) => {
    const asset = await tx.mediaAsset.findFirst({ where: { id, tenantId } });
    if (!asset) throw new MediaAssetNotFoundError();

    if (isTenantWideCategory(asset.category)) {
      if (!actorUnrestricted) throw new MediaBranchAccessDeniedError();
    } else {
      const linkedPropertyId = await resolveLinkedPropertyId(tx, tenantId, asset.category, asset.linkedToId ?? undefined);
      if (linkedPropertyId === undefined) {
        // The linked entity is gone (e.g. the room/venue it illustrated
        // was deleted) — ownership can no longer be proven from it.
        // Fail closed the same way creation does.
        if (!actorUnrestricted) throw new MediaBranchAccessDeniedError();
      } else {
        assertPropertyContextMatch(linkedPropertyId, contextPropertyId);
      }
    }

    await tx.mediaAsset.delete({ where: { id } });

    if (asset.publicId) {
      await deleteCloudinaryAsset(asset.publicId).catch(() => {
        // Already gone, or a pre-Cloudinary row with no publicId at all —
        // the database row is what matters for correctness, and it's
        // already been removed above.
      });
    }
    return asset;
  });
}
