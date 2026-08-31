import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listAreas,
  createArea,
  updateArea,
  deleteArea,
  assignAreaStaff,
  StationStaffPropertyMismatchError,
  AreaHasSeatingError,
  listTables,
  createTable,
  updateTable,
  deleteTable,
  listSeats,
  createSeat,
  updateSeat,
  deleteSeat,
  getDashboardStats,
  ParentPropertyMismatchError,
} from "./barService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

// --- Dashboard ---

router.get(
  "/bar/dashboard",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.dashboard.view"),
  asyncHandler(async (req, res) => {
    const stats = await getDashboardStats(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(stats);
  }),
);

// --- Areas ---

router.get(
  "/bar/areas",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.areas.view"),
  asyncHandler(async (req, res) => {
    const areas = await listAreas(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(areas);
  }),
);

const createAreaSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/bar/areas",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.areas.manage"),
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
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/bar/areas/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.areas.manage"),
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
        res.status(404).json({ error: "Area not found" });
        return;
      }
      throw error;
    }
  }),
);

const assignAreaStaffSchema = z.object({ staffId: z.string().min(1).nullable() });

router.patch(
  "/bar/areas/:id/staff",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.areas.manage"),
  asyncHandler(async (req, res) => {
    const parsed = assignAreaStaffSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const area = await assignAreaStaff(req.auth!.tenantId, req.params.id, parsed.data.staffId, req.propertyContext?.propertyId);
      res.json(area);
    } catch (error) {
      if (error instanceof StationStaffPropertyMismatchError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Area or staff member not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/bar/areas/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.areas.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteArea(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (error instanceof AreaHasSeatingError) {
        res.status(409).json({ error: "Remove or move this area's tables and seats first." });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Area not found" });
        return;
      }
      throw error;
    }
  }),
);

// --- Tables ---

router.get(
  "/bar/tables",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.seating.view"),
  asyncHandler(async (req, res) => {
    const areaId = typeof req.query.areaId === "string" ? req.query.areaId : undefined;
    const tables = await listTables(req.auth!.tenantId, areaId, req.propertyContext?.propertyId);
    res.json(tables);
  }),
);

const createTableSchema = z.object({
  areaId: z.string().min(1),
  name: z.string().min(1),
  capacity: z.coerce.number().int().positive(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/bar/tables",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.seating.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createTableSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const table = await createTable(req.auth!.tenantId, propertyId, parsed.data);
      res.status(201).json(table);
    } catch (error) {
      if (error instanceof ParentPropertyMismatchError) {
        res.status(400).json({ error: "That area does not belong to the current property." });
        return;
      }
      throw error;
    }
  }),
);

const updateTableSchema = z.object({
  name: z.string().min(1).optional(),
  capacity: z.coerce.number().int().positive().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/bar/tables/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.seating.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateTableSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const table = await updateTable(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(table);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Table not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/bar/tables/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.seating.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteTable(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Table not found" });
        return;
      }
      throw error;
    }
  }),
);

// --- Seats ---

router.get(
  "/bar/seats",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.seating.view"),
  asyncHandler(async (req, res) => {
    const areaId = typeof req.query.areaId === "string" ? req.query.areaId : undefined;
    const seats = await listSeats(req.auth!.tenantId, areaId, req.propertyContext?.propertyId);
    res.json(seats);
  }),
);

const createSeatSchema = z.object({
  areaId: z.string().min(1),
  name: z.string().min(1),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/bar/seats",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.seating.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createSeatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const seat = await createSeat(req.auth!.tenantId, propertyId, parsed.data);
      res.status(201).json(seat);
    } catch (error) {
      if (error instanceof ParentPropertyMismatchError) {
        res.status(400).json({ error: "That area does not belong to the current property." });
        return;
      }
      throw error;
    }
  }),
);

const updateSeatSchema = z.object({
  name: z.string().min(1).optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/bar/seats/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.seating.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateSeatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const seat = await updateSeat(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(seat);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Seat not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/bar/seats/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.seating.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteSeat(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Seat not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
