import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listCabanas,
  createCabana,
  updateCabana,
  deleteCabana,
  listLoungers,
  createLounger,
  updateLounger,
  deleteLounger,
  listEquipment,
  createEquipment,
  updateEquipment,
  deleteEquipment,
  ParentPropertyMismatchError,
} from "./poolRentalService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

// --- Cabanas ---

router.get(
  "/pool-recreation/cabanas",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.rentals.view"),
  asyncHandler(async (req, res) => {
    const poolId = typeof req.query.poolId === "string" ? req.query.poolId : undefined;
    res.json(await listCabanas(req.auth!.tenantId, poolId, req.propertyContext?.propertyId));
  }),
);

const createCabanaSchema = z.object({
  poolId: z.string().min(1),
  name: z.string().min(1),
  capacity: z.coerce.number().int().positive(),
  price: z.coerce.number().positive(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/pool-recreation/cabanas",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.rentals.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createCabanaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const cabana = await createCabana(req.auth!.tenantId, propertyId, parsed.data);
      res.status(201).json(cabana);
    } catch (error) {
      if (error instanceof ParentPropertyMismatchError) {
        res.status(400).json({ error: "That pool does not belong to the current property." });
        return;
      }
      throw error;
    }
  }),
);

const updateCabanaSchema = z.object({
  name: z.string().min(1).optional(),
  capacity: z.coerce.number().int().positive().optional(),
  price: z.coerce.number().positive().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/pool-recreation/cabanas/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.rentals.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateCabanaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      res.json(await updateCabana(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId));
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Cabana not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/pool-recreation/cabanas/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.rentals.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteCabana(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Cabana not found" });
        return;
      }
      throw error;
    }
  }),
);

// --- Loungers ---

router.get(
  "/pool-recreation/loungers",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.rentals.view"),
  asyncHandler(async (req, res) => {
    const poolId = typeof req.query.poolId === "string" ? req.query.poolId : undefined;
    res.json(await listLoungers(req.auth!.tenantId, poolId, req.propertyContext?.propertyId));
  }),
);

const createLoungerSchema = z.object({
  poolId: z.string().min(1),
  name: z.string().min(1),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/pool-recreation/loungers",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.rentals.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createLoungerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const lounger = await createLounger(req.auth!.tenantId, propertyId, parsed.data);
      res.status(201).json(lounger);
    } catch (error) {
      if (error instanceof ParentPropertyMismatchError) {
        res.status(400).json({ error: "That pool does not belong to the current property." });
        return;
      }
      throw error;
    }
  }),
);

const updateLoungerSchema = z.object({
  name: z.string().min(1).optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/pool-recreation/loungers/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.rentals.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateLoungerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      res.json(await updateLounger(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId));
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Lounger not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/pool-recreation/loungers/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.rentals.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteLounger(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Lounger not found" });
        return;
      }
      throw error;
    }
  }),
);

// --- Equipment ---

router.get(
  "/pool-recreation/equipment",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.rentals.view"),
  asyncHandler(async (req, res) => {
    const poolId = typeof req.query.poolId === "string" ? req.query.poolId : undefined;
    res.json(await listEquipment(req.auth!.tenantId, poolId, req.propertyContext?.propertyId));
  }),
);

const createEquipmentSchema = z.object({
  poolId: z.string().optional(),
  name: z.string().min(1),
  description: z.string().optional(),
  quantity: z.coerce.number().int().positive().optional(),
  rentalPrice: z.coerce.number().positive(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/pool-recreation/equipment",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.rentals.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createEquipmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const item = await createEquipment(req.auth!.tenantId, propertyId, parsed.data);
      res.status(201).json(item);
    } catch (error) {
      if (error instanceof ParentPropertyMismatchError) {
        res.status(400).json({ error: "That pool does not belong to the current property." });
        return;
      }
      throw error;
    }
  }),
);

const updateEquipmentSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  quantity: z.coerce.number().int().positive().optional(),
  rentalPrice: z.coerce.number().positive().optional(),
  poolId: z.string().nullable().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/pool-recreation/equipment/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.rentals.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateEquipmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      res.json(await updateEquipment(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId));
    } catch (error) {
      if (error instanceof ParentPropertyMismatchError) {
        res.status(400).json({ error: "That pool does not belong to the current property." });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Equipment not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/pool-recreation/equipment/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.rentals.manage"),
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

export default router;
