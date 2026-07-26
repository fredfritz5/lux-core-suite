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
