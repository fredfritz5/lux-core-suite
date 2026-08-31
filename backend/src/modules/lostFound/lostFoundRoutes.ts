import { Router } from "express";
import { z } from "zod";
import { LostFoundCategory, LostFoundStatus, Prisma } from "@prisma/client";
import {
  listLostFoundItems,
  createLostFoundItem,
  claimLostFoundItem,
  disposeLostFoundItem,
} from "./lostFoundService.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/lost-found-items",
  requireAuth,
  attachPropertyContext,
  requirePermission("lost_found_report"),
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const status = typeof req.query.status === "string" ? (req.query.status as LostFoundStatus) : undefined;
    const items = await listLostFoundItems(tenantId, { propertyId: req.propertyContext?.propertyId, status });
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
  attachPropertyContext,
  requirePermission("lost_found_report"),
  asyncHandler(async (req, res) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    // Phase 2 (staff-linking pattern extension, 2026-08-31) — resolve the
    // logged-in user's own Staff record the same way leaveRoutes.ts
    // resolves approvedByStaffId, so this item's attribution is Staff-
    // based (matching the rest of the schema) rather than User-only.
    const reportedByStaffId = (await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId)) ?? undefined;
    const item = await createLostFoundItem(req.auth!.tenantId, {
      ...parsed.data,
      reportedByUserId: req.auth!.userId,
      reportedByStaffId,
    });
    res.status(201).json(item);
  }),
);

router.patch(
  "/lost-found-items/:id/claim",
  requireAuth,
  attachPropertyContext,
  requirePermission("lost_found_manage"),
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({ claimedByName: z.string().min(1), claimedByContact: z.string().optional() })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const resolvedByStaffId = (await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId)) ?? undefined;
      const item = await claimLostFoundItem(
        req.auth!.tenantId,
        req.params.id,
        { ...parsed.data, resolvedByUserId: req.auth!.userId, resolvedByStaffId },
        req.propertyContext?.propertyId,
      );
      res.json(item);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Lost & found item not found" });
        return;
      }
      throw error;
    }
  }),
);

router.patch(
  "/lost-found-items/:id/dispose",
  requireAuth,
  attachPropertyContext,
  requirePermission("lost_found_manage"),
  asyncHandler(async (req, res) => {
    const parsed = z.object({ resolutionNotes: z.string().optional() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const resolvedByStaffId = (await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId)) ?? undefined;
      const item = await disposeLostFoundItem(
        req.auth!.tenantId,
        req.params.id,
        { ...parsed.data, resolvedByUserId: req.auth!.userId, resolvedByStaffId },
        req.propertyContext?.propertyId,
      );
      res.json(item);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Lost & found item not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
