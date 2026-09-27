import { Router } from "express";
import { z } from "zod";
import { MediaCategory } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, getUserBranchScope, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { upload, uploadBufferToCloudinary } from "./uploadStorage.js";
import {
  assertMediaCreateAuthorized,
  createMediaAsset,
  deleteMediaAsset,
  listMediaAssets,
  MediaAssetNotFoundError,
  MediaBranchAccessDeniedError,
} from "./mediaService.js";

const router = Router();

const uploadBodySchema = z.object({
  category: z.nativeEnum(MediaCategory),
  linkedToId: z.string().optional(),
  altText: z.string().optional(),
});

// WP-3 (2026) — closes the media portion of R9. attachPropertyContext
// added to all three routes below, same proven Phase 1.1 mechanism every
// other branch-scoped module uses — no second authorization framework
// invented for media specifically. MediaAsset itself has no propertyId
// column (see mediaPropertyScope.ts for why and how ownership is still
// derived), so the object-level checks live in mediaService.ts, run
// against the loaded/resolved server-side data, never a client-supplied
// property id.

// Property/room/facility photography is a management action, same
// permission level as creating the room/facility it illustrates —
// OWNER/GM, matching Property and Facilities elsewhere.
router.post(
  "/media/upload",
  requireAuth,
  attachPropertyContext,
  requirePermission("media"),
  upload.single("file"),
  asyncHandler(async (req, res) => {
    const parsed = uploadBodySchema.safeParse(req.body);
    if (!req.file) {
      res.status(400).json({ error: "No file uploaded" });
      return;
    }
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const scope = await getUserBranchScope(req.auth!);
    try {
      // Authorization first — before Cloudinary ever sees the file. A
      // denial here must have zero external side effect, the same
      // ordering WP-2 proved for payment refunds.
      await assertMediaCreateAuthorized(
        req.auth!.tenantId,
        parsed.data.category,
        parsed.data.linkedToId,
        req.propertyContext?.propertyId,
        scope.kind === "UNRESTRICTED",
      );
      const { url, publicId } = await uploadBufferToCloudinary(
        req.file.buffer,
        req.auth!.tenantId,
        parsed.data.category,
      );
      const asset = await createMediaAsset(req.auth!.tenantId, { ...parsed.data, url, publicId });
      res.status(201).json(asset);
    } catch (error) {
      if (error instanceof MediaBranchAccessDeniedError) {
        res.status(403).json({ error: "You don't have access to upload media for that branch." });
        return;
      }
      if (error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "The linked item was not found." });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/media",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    const category = typeof req.query.category === "string" ? (req.query.category as MediaCategory) : undefined;
    const linkedToId = typeof req.query.linkedToId === "string" ? req.query.linkedToId : undefined;
    const scope = await getUserBranchScope(req.auth!);
    const assets = await listMediaAssets(
      req.auth!.tenantId,
      { category, linkedToId },
      req.propertyContext?.propertyId,
      scope.kind === "UNRESTRICTED",
    );
    res.json(assets);
  }),
);

router.delete(
  "/media/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("media"),
  asyncHandler(async (req, res) => {
    const scope = await getUserBranchScope(req.auth!);
    try {
      await deleteMediaAsset(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId, scope.kind === "UNRESTRICTED");
      res.status(204).send();
    } catch (error) {
      if (error instanceof MediaBranchAccessDeniedError) {
        res.status(403).json({ error: "You don't have access to delete media for that branch." });
        return;
      }
      if (error instanceof MediaAssetNotFoundError || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Media asset not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
