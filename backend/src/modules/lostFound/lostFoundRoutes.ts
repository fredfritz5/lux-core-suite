import { Router } from "express";
import { z } from "zod";
import { LostFoundCategory, LostFoundStatus } from "@prisma/client";
import {
  listLostFoundItems,
  createLostFoundItem,
  claimLostFoundItem,
  disposeLostFoundItem,
} from "./lostFoundService.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";

const router = Router();

router.get(
  "/lost-found-items",
  requireAuth,
  requirePermission("lost_found_report"),
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined;
    const status = typeof req.query.status === "string" ? (req.query.status as LostFoundStatus) : undefined;
    const items = await listLostFoundItems(tenantId, { propertyId, status });
    res.json(items);
  }),
);

const createSchema = z.object({
  propertyId: z.string(),
  roomId: z.string().optional(),
  foundLocation: z.string().optional(),
  category: z.nativeEnum(LostFoundCategory).optional(),
  description: z.string().min(1),
});

// Logging a found item is the low-bar action — anyone with
// lost_found_report can do it; only lost_found_manage can record a claim
// or a disposal (see the routes below).
router.post(
  "/lost-found-items",
  requireAuth,
  requirePermission("lost_found_report"),
  asyncHandler(async (req, res) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const item = await createLostFoundItem(req.auth!.tenantId, {
      ...parsed.data,
      reportedByUserId: req.auth!.userId,
    });
    res.status(201).json(item);
  }),
);

router.patch(
  "/lost-found-items/:id/claim",
  requireAuth,
  requirePermission("lost_found_manage"),
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({ claimedByName: z.string().min(1), claimedByContact: z.string().optional() })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const item = await claimLostFoundItem(req.auth!.tenantId, req.params.id, {
      ...parsed.data,
      resolvedByUserId: req.auth!.userId,
    });
    res.json(item);
  }),
);

router.patch(
  "/lost-found-items/:id/dispose",
  requireAuth,
  requirePermission("lost_found_manage"),
  asyncHandler(async (req, res) => {
    const parsed = z.object({ resolutionNotes: z.string().optional() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const item = await disposeLostFoundItem(req.auth!.tenantId, req.params.id, {
      ...parsed.data,
      resolvedByUserId: req.auth!.userId,
    });
    res.json(item);
  }),
);

export default router;
