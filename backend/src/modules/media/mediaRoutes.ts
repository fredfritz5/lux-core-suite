import { Router } from "express";
import { z } from "zod";
import { MediaCategory } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { upload, uploadBufferToCloudinary } from "./uploadStorage.js";
import { createMediaAsset, deleteMediaAsset, listMediaAssets, MediaAssetNotFoundError } from "./mediaService.js";

const router = Router();

const uploadBodySchema = z.object({
  category: z.nativeEnum(MediaCategory),
  linkedToId: z.string().optional(),
  altText: z.string().optional(),
});

// Property/room/facility photography is a management action, same
// permission level as creating the room/facility it illustrates —
// OWNER/GM, matching Property and Facilities elsewhere.
router.post(
  "/media/upload",
  requireAuth,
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
    const { url, publicId } = await uploadBufferToCloudinary(
      req.file.buffer,
      req.auth!.tenantId,
      parsed.data.category,
    );
    const asset = await createMediaAsset(req.auth!.tenantId, { ...parsed.data, url, publicId });
    res.status(201).json(asset);
  }),
);

router.get(
  "/media",
  requireAuth,
  asyncHandler(async (req, res) => {
    const category = typeof req.query.category === "string" ? (req.query.category as MediaCategory) : undefined;
    const linkedToId = typeof req.query.linkedToId === "string" ? req.query.linkedToId : undefined;
    const assets = await listMediaAssets(req.auth!.tenantId, { category, linkedToId });
    res.json(assets);
  }),
);

router.delete(
  "/media/:id",
  requireAuth,
  requirePermission("media"),
  asyncHandler(async (req, res) => {
    try {
      await deleteMediaAsset(req.auth!.tenantId, req.params.id);
      res.status(204).send();
    } catch (error) {
      if (error instanceof MediaAssetNotFoundError) {
        res.status(404).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

export default router;
