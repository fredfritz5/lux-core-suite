import { MediaCategory } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { deleteCloudinaryAsset } from "./uploadStorage.js";

export async function createMediaAsset(
  tenantId: string,
  input: { category: MediaCategory; linkedToId?: string; url: string; publicId: string; altText?: string },
) {
  return withTenant(tenantId, (tx) => tx.mediaAsset.create({ data: { tenantId, ...input } }));
}

export async function listMediaAssets(
  tenantId: string,
  filters: { category?: MediaCategory; linkedToId?: string },
) {
  return withTenant(tenantId, (tx) =>
    tx.mediaAsset.findMany({
      where: { category: filters.category, linkedToId: filters.linkedToId },
      orderBy: { createdAt: "desc" },
    }),
  );
}

// Batch form of listMediaAssets for pages rendering N items with N
// potential linked photos each (e.g. a restaurant menu) — one query
// instead of N. Most recent asset per linkedToId wins (orderBy createdAt
// desc, first match kept).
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
export async function deleteMediaAsset(tenantId: string, id: string) {
  return withTenant(tenantId, async (tx) => {
    const asset = await tx.mediaAsset.findUnique({ where: { id } });
    if (!asset) throw new MediaAssetNotFoundError();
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
