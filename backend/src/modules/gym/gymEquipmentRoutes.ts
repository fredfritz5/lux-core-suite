import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listEquipment,
  createEquipment,
  updateEquipment,
  deleteEquipment,
  linkToEquipmentRegister,
  backfillGymEquipmentLinks,
  ParentPropertyMismatchError,
} from "./gymEquipmentService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/gym/equipment",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.equipment.view"),
  asyncHandler(async (req, res) => {
    const fitnessAreaId = typeof req.query.fitnessAreaId === "string" ? req.query.fitnessAreaId : undefined;
    const equipment = await listEquipment(req.auth!.tenantId, fitnessAreaId, req.propertyContext?.propertyId);
    res.json(equipment);
  }),
);

const createEquipmentSchema = z.object({
  fitnessAreaId: z.string().min(1).optional(),
  name: z.string().min(1),
  description: z.string().optional(),
  quantity: z.coerce.number().int().positive().optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/gym/equipment",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.equipment.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createEquipmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const equipment = await createEquipment(req.auth!.tenantId, propertyId, parsed.data);
      res.status(201).json(equipment);
    } catch (error) {
      if (error instanceof ParentPropertyMismatchError) {
        res.status(400).json({ error: "That fitness area does not belong to the current property." });
        return;
      }
      throw error;
    }
  }),
);

const updateEquipmentSchema = z.object({
  fitnessAreaId: z.string().min(1).nullable().optional(),
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  quantity: z.coerce.number().int().positive().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/gym/equipment/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.equipment.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateEquipmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const equipment = await updateEquipment(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(equipment);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Equipment not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/gym/equipment/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.equipment.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteEquipment(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Equipment not found" });
        return;
      }
      throw error;
    }
  }),
);

router.post(
  "/gym/equipment/:id/link-to-register",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.equipment.manage"),
  asyncHandler(async (req, res) => {
    try {
      const equipment = await linkToEquipmentRegister(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.json(equipment);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Equipment not found" });
        return;
      }
      throw error;
    }
  }),
);

router.post(
  "/gym/equipment/backfill-links",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.equipment.manage"),
  asyncHandler(async (req, res) => {
    const linked = await backfillGymEquipmentLinks(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(linked);
  }),
);

export default router;
