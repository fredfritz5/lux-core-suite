import { Router } from "express";
import { z } from "zod";
import { Prisma, GymAreaAmenity } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listFitnessAreas,
  createFitnessArea,
  updateFitnessArea,
  deleteFitnessArea,
  FitnessAreaHasEquipmentError,
} from "./gymFitnessAreaService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/gym/fitness-areas",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.fitnessAreas.view"),
  asyncHandler(async (req, res) => {
    const areas = await listFitnessAreas(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(areas);
  }),
);

const createFitnessAreaSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  capacity: z.coerce.number().int().positive().optional(),
  displayOrder: z.coerce.number().int().optional(),
  amenities: z.array(z.nativeEnum(GymAreaAmenity)).optional(),
});

router.post(
  "/gym/fitness-areas",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.fitnessAreas.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createFitnessAreaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const area = await createFitnessArea(req.auth!.tenantId, propertyId, parsed.data);
    res.status(201).json(area);
  }),
);

const updateFitnessAreaSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  capacity: z.coerce.number().int().positive().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
  amenities: z.array(z.nativeEnum(GymAreaAmenity)).optional(),
});

router.patch(
  "/gym/fitness-areas/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.fitnessAreas.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateFitnessAreaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const area = await updateFitnessArea(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(area);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Fitness area not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/gym/fitness-areas/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.fitnessAreas.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteFitnessArea(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (error instanceof FitnessAreaHasEquipmentError) {
        res.status(409).json({ error: "Move or remove this area's equipment first." });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Fitness area not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
