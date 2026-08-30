import { Router } from "express";
import { z } from "zod";
import { Prisma, PoolAreaAmenity, PoolAreaType } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { listAreas, createArea, updateArea, deleteArea, PoolAreaHasContentError, getDashboardStats } from "./poolAreaService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

// --- Dashboard ---

router.get(
  "/pool-recreation/dashboard",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.dashboard.view"),
  asyncHandler(async (req, res) => {
    const stats = await getDashboardStats(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(stats);
  }),
);

// --- Pool Areas ---

router.get(
  "/pool-recreation/areas",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.areas.view"),
  asyncHandler(async (req, res) => {
    const areas = await listAreas(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(areas);
  }),
);

const createAreaSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  capacity: z.coerce.number().int().positive().optional(),
  displayOrder: z.coerce.number().int().optional(),
  poolType: z.nativeEnum(PoolAreaType).optional(),
  amenities: z.array(z.nativeEnum(PoolAreaAmenity)).optional(),
});

router.post(
  "/pool-recreation/areas",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.areas.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createAreaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const area = await createArea(req.auth!.tenantId, propertyId, parsed.data);
    res.status(201).json(area);
  }),
);

const updateAreaSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  capacity: z.coerce.number().int().positive().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
  poolType: z.nativeEnum(PoolAreaType).optional(),
  amenities: z.array(z.nativeEnum(PoolAreaAmenity)).optional(),
});

router.patch(
  "/pool-recreation/areas/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.areas.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateAreaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const area = await updateArea(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(area);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Pool area not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/pool-recreation/areas/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.areas.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteArea(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (error instanceof PoolAreaHasContentError) {
        res.status(409).json({ error: "Remove or move this pool's activities, cabanas, loungers, and equipment first." });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Pool area not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
