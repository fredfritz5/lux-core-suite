import { Router } from "express";
import { z } from "zod";
import { Prisma, SpaRoomAmenity } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { listTreatmentRooms, createTreatmentRoom, updateTreatmentRoom, deleteTreatmentRoom, getDashboardStats } from "./spaService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

// --- Dashboard ---

router.get(
  "/spa/dashboard",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.dashboard.view"),
  asyncHandler(async (req, res) => {
    const stats = await getDashboardStats(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(stats);
  }),
);

// --- Treatment Rooms ---

router.get(
  "/spa/treatment-rooms",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.treatmentRooms.view"),
  asyncHandler(async (req, res) => {
    const rooms = await listTreatmentRooms(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(rooms);
  }),
);

const createTreatmentRoomSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  capacity: z.coerce.number().int().positive().optional(),
  displayOrder: z.coerce.number().int().optional(),
  amenities: z.array(z.nativeEnum(SpaRoomAmenity)).optional(),
});

router.post(
  "/spa/treatment-rooms",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.treatmentRooms.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createTreatmentRoomSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const room = await createTreatmentRoom(req.auth!.tenantId, propertyId, parsed.data);
    res.status(201).json(room);
  }),
);

const updateTreatmentRoomSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  capacity: z.coerce.number().int().positive().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
  amenities: z.array(z.nativeEnum(SpaRoomAmenity)).optional(),
});

router.patch(
  "/spa/treatment-rooms/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.treatmentRooms.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateTreatmentRoomSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const room = await updateTreatmentRoom(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(room);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Treatment room not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/spa/treatment-rooms/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("spa.treatmentRooms.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteTreatmentRoom(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Treatment room not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
