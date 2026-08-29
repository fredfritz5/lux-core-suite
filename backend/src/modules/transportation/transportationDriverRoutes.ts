import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { listDrivers, createDriver, updateDriver, deleteDriver, linkDriverToStaff, StaffPropertyMismatchError } from "./transportationDriverService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/transportation/drivers",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.drivers.view"),
  asyncHandler(async (req, res) => {
    const drivers = await listDrivers(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(drivers);
  }),
);

const createDriverSchema = z.object({
  name: z.string().min(1),
  phone: z.string().optional(),
  licenseNumber: z.string().optional(),
  licenseExpiry: z.string().optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/transportation/drivers",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.drivers.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createDriverSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const driver = await createDriver(req.auth!.tenantId, propertyId, parsed.data);
    res.status(201).json(driver);
  }),
);

const updateDriverSchema = z.object({
  name: z.string().min(1).optional(),
  phone: z.string().optional(),
  licenseNumber: z.string().optional(),
  licenseExpiry: z.string().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/transportation/drivers/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.drivers.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateDriverSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const driver = await updateDriver(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(driver);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Driver not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/transportation/drivers/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.drivers.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteDriver(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Driver not found" });
        return;
      }
      throw error;
    }
  }),
);

const linkStaffSchema = z.object({ staffId: z.string().min(1).nullable() });

router.patch(
  "/transportation/drivers/:id/staff",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.drivers.manage"),
  asyncHandler(async (req, res) => {
    const parsed = linkStaffSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const driver = await linkDriverToStaff(req.auth!.tenantId, req.params.id, parsed.data.staffId, req.propertyContext?.propertyId);
      res.json(driver);
    } catch (error) {
      if (error instanceof StaffPropertyMismatchError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Driver or staff member not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
