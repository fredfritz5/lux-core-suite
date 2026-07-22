import { MediaCategory } from "@prisma/client";
import fs from "node:fs/promises";
import path from "node:path";
import { withTenant } from "../../shared/db/tenantContext.js";
import { UPLOADS_ROOT } from "./uploadStorage.js";

export async function createMediaAsset(
  tenantId: string,
  input: { category: MediaCategory; linkedToId?: string; url: string; altText?: string },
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

// Removes both the database record and the actual file on disk — an
// orphaned file nobody's record points to just wastes space forever,
// since nothing else would ever clean it up.
export async function deleteMediaAsset(tenantId: string, id: string) {
  return withTenant(tenantId, async (tx) => {
    const asset = await tx.mediaAsset.findUnique({ where: { id } });
    if (!asset) throw new MediaAssetNotFoundError();
    await tx.mediaAsset.delete({ where: { id } });

    const filePath = path.join(UPLOADS_ROOT, asset.url.replace(/^\/uploads\//, ""));
    await fs.unlink(filePath).catch(() => {
      // Already gone, or never existed on this disk (e.g. after a Render
      // redeploy wiped it) — the database row is the thing that matters
      // for correctness, and it's already been removed above.
    });
    return asset;
  });
}
