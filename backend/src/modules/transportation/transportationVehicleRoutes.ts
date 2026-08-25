import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listVehicles,
  createVehicle,
  updateVehicle,
  deleteVehicle,
  changeVehicleStatus,
  InvalidVehicleStatusTransitionError,
  getDashboardStats,
} from "./transportationVehicleService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

// --- Dashboard ---

router.get(
  "/transportation/dashboard",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.dashboard.view"),
  asyncHandler(async (req, res) => {
    const stats = await getDashboardStats(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(stats);
  }),
);

// --- Vehicles ---

router.get(
  "/transportation/vehicles",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.vehicles.view"),
  asyncHandler(async (req, res) => {
    const vehicles = await listVehicles(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(vehicles);
  }),
);

const createVehicleSchema = z.object({
  plateNumber: z.string().min(1),
  make: z.string().min(1),
  model: z.string().min(1),
  year: z.coerce.number().int().positive().optional(),
  capacity: z.coerce.number().int().positive(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/transportation/vehicles",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.vehicles.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createVehicleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const vehicle = await createVehicle(req.auth!.tenantId, propertyId, parsed.data);
    res.status(201).json(vehicle);
  }),
);

const updateVehicleSchema = z.object({
  plateNumber: z.string().min(1).optional(),
  make: z.string().min(1).optional(),
  model: z.string().min(1).optional(),
  year: z.coerce.number().int().positive().optional(),
  capacity: z.coerce.number().int().positive().optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.patch(
  "/transportation/vehicles/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.vehicles.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateVehicleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const vehicle = await updateVehicle(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(vehicle);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Vehicle not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/transportation/vehicles/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.vehicles.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteVehicle(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Vehicle not found" });
        return;
      }
      throw error;
    }
  }),
);

const setStatusSchema = z.object({
  status: z.enum(["AVAILABLE", "ASSIGNED", "IN_TRIP", "MAINTENANCE", "OUT_OF_SERVICE"]),
});

router.patch(
  "/transportation/vehicles/:id/status",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.vehicles.manage"),
  asyncHandler(async (req, res) => {
    const parsed = setStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const vehicle = await changeVehicleStatus(req.auth!.tenantId, req.params.id, parsed.data.status, req.propertyContext?.propertyId);
      res.json(vehicle);
    } catch (error) {
      if (error instanceof InvalidVehicleStatusTransitionError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Vehicle not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
