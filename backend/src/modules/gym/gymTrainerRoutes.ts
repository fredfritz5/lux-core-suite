import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { listTrainers, createTrainer, updateTrainer, deleteTrainer, linkTrainerToStaff, StaffPropertyMismatchError } from "./gymTrainerService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/gym/trainers",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.trainers.view"),
  asyncHandler(async (req, res) => {
    const trainers = await listTrainers(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(trainers);
  }),
);

const createTrainerSchema = z.object({
  name: z.string().min(1),
  bio: z.string().optional(),
  specialties: z.array(z.string()).optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/gym/trainers",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.trainers.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createTrainerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const trainer = await createTrainer(req.auth!.tenantId, propertyId, parsed.data);
    res.status(201).json(trainer);
  }),
);

const updateTrainerSchema = z.object({
  name: z.string().min(1).optional(),
  bio: z.string().optional(),
  specialties: z.array(z.string()).optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/gym/trainers/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.trainers.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateTrainerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const trainer = await updateTrainer(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(trainer);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Trainer not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/gym/trainers/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.trainers.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteTrainer(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Trainer not found" });
        return;
      }
      throw error;
    }
  }),
);

const linkStaffSchema = z.object({ staffId: z.string().min(1).nullable() });

router.patch(
  "/gym/trainers/:id/staff",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.trainers.manage"),
  asyncHandler(async (req, res) => {
    const parsed = linkStaffSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const trainer = await linkTrainerToStaff(req.auth!.tenantId, req.params.id, parsed.data.staffId, req.propertyContext?.propertyId);
      res.json(trainer);
    } catch (error) {
      if (error instanceof StaffPropertyMismatchError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Trainer or staff member not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
