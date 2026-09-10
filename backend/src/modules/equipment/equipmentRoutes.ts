import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";
import { listEquipment, createEquipment, updateEquipment, deleteEquipment, logMaintenance } from "./equipmentService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/equipment",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_report"),
  asyncHandler(async (req, res) => {
    const businessUnitId = typeof req.query.businessUnitId === "string" ? req.query.businessUnitId : undefined;
    res.json(await listEquipment(req.auth!.tenantId, { propertyId: req.propertyContext?.propertyId, businessUnitId }));
  }),
);

const createSchema = z.object({
  businessUnitId: z.string().optional(),
  name: z.string().min(1),
  category: z.string().optional(),
  serialNumber: z.string().optional(),
  purchaseDate: z.coerce.date().optional(),
  purchaseCost: z.coerce.number().nonnegative().optional(),
  notes: z.string().optional(),
  warrantyExpiresAt: z.coerce.date().optional(),
  maintenanceIntervalDays: z.coerce.number().int().positive().optional(),
});

router.post(
  "/equipment",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_manage"),
  asyncHandler(async (req, res) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const equipment = await createEquipment(req.auth!.tenantId, { propertyId, ...parsed.data });
    res.status(201).json(equipment);
  }),
);

const updateSchema = z.object({
  name: z.string().min(1).optional(),
  category: z.string().optional(),
  serialNumber: z.string().optional(),
  purchaseDate: z.coerce.date().optional(),
  purchaseCost: z.coerce.number().nonnegative().optional(),
  status: z.enum(["OPERATIONAL", "UNDER_MAINTENANCE", "OUT_OF_SERVICE", "RETIRED"]).optional(),
  notes: z.string().optional(),
  warrantyExpiresAt: z.coerce.date().optional(),
  maintenanceIntervalDays: z.coerce.number().int().positive().optional(),
  nextMaintenanceDueAt: z.coerce.date().optional(),
});

router.patch(
  "/equipment/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      res.json(await updateEquipment(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId));
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Equipment not found" });
        return;
      }
      throw error;
    }
  }),
);

const logMaintenanceSchema = z.object({ notes: z.string().optional() });

router.post(
  "/equipment/:id/log-maintenance",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_manage"),
  asyncHandler(async (req, res) => {
    const parsed = logMaintenanceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const performedByStaffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const equipment = await logMaintenance(req.auth!.tenantId, req.params.id, { ...parsed.data, performedByStaffId }, req.propertyContext?.propertyId);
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
  "/equipment/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_manage"),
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
