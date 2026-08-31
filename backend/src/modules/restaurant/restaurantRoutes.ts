import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { Prisma, RestaurantAreaLocation, RestaurantAreaView, RestaurantDiningAreaAmenity } from "@prisma/client";
import {
  listDiningAreas,
  createDiningArea,
  updateDiningArea,
  deleteDiningArea,
  assignDiningAreaStaff,
  StationStaffPropertyMismatchError,
  DiningAreaHasTablesError,
  listTables,
  createTable,
  updateTable,
  setTableStatus,
  deleteTable,
  getDashboardStats,
  ParentPropertyMismatchError,
} from "./restaurantService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

// --- Dashboard ---

router.get(
  "/restaurant/dashboard",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.dashboard.view"),
  asyncHandler(async (req, res) => {
    const stats = await getDashboardStats(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(stats);
  }),
);

// --- Dining Areas ---

router.get(
  "/restaurant/dining-areas",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.diningAreas.view"),
  asyncHandler(async (req, res) => {
    const areas = await listDiningAreas(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(areas);
  }),
);

const createDiningAreaSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  displayOrder: z.coerce.number().int().optional(),
  location: z.nativeEnum(RestaurantAreaLocation).optional(),
  view: z.nativeEnum(RestaurantAreaView).optional(),
  amenities: z.array(z.nativeEnum(RestaurantDiningAreaAmenity)).optional(),
});

router.post(
  "/restaurant/dining-areas",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.diningAreas.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createDiningAreaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    const area = await createDiningArea(req.auth!.tenantId, propertyId, parsed.data);
    res.status(201).json(area);
  }),
);

const updateDiningAreaSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
  location: z.nativeEnum(RestaurantAreaLocation).optional(),
  view: z.nativeEnum(RestaurantAreaView).optional(),
  amenities: z.array(z.nativeEnum(RestaurantDiningAreaAmenity)).optional(),
});

router.patch(
  "/restaurant/dining-areas/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.diningAreas.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateDiningAreaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const area = await updateDiningArea(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(area);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Dining area not found" });
        return;
      }
      throw error;
    }
  }),
);

const assignDiningAreaStaffSchema = z.object({ staffId: z.string().min(1).nullable() });

router.patch(
  "/restaurant/dining-areas/:id/staff",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.diningAreas.manage"),
  asyncHandler(async (req, res) => {
    const parsed = assignDiningAreaStaffSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const area = await assignDiningAreaStaff(req.auth!.tenantId, req.params.id, parsed.data.staffId, req.propertyContext?.propertyId);
      res.json(area);
    } catch (error) {
      if (error instanceof StationStaffPropertyMismatchError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Dining area or staff member not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/restaurant/dining-areas/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.diningAreas.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteDiningArea(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (error instanceof DiningAreaHasTablesError) {
        res.status(409).json({ error: "Remove or move this area's tables first." });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Dining area not found" });
        return;
      }
      throw error;
    }
  }),
);

// --- Tables ---

router.get(
  "/restaurant/tables",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.tables.view"),
  asyncHandler(async (req, res) => {
    const diningAreaId = typeof req.query.diningAreaId === "string" ? req.query.diningAreaId : undefined;
    const tables = await listTables(req.auth!.tenantId, diningAreaId, req.propertyContext?.propertyId);
    res.json(tables);
  }),
);

const createTableSchema = z.object({
  diningAreaId: z.string().min(1),
  name: z.string().min(1),
  capacity: z.coerce.number().int().positive(),
  minCapacity: z.coerce.number().int().positive().optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/restaurant/tables",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.tables.manage"),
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
        res.status(400).json({ error: "That dining area does not belong to the current property." });
        return;
      }
      throw error;
    }
  }),
);

const updateTableSchema = z.object({
  name: z.string().min(1).optional(),
  capacity: z.coerce.number().int().positive().optional(),
  minCapacity: z.coerce.number().int().positive().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/restaurant/tables/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.tables.manage"),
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

const setTableStatusSchema = z.object({
  status: z.enum(["AVAILABLE", "OCCUPIED", "RESERVED", "CLEANING", "OUT_OF_SERVICE"]),
});

router.patch(
  "/restaurant/tables/:id/status",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.tables.manage"),
  asyncHandler(async (req, res) => {
    const parsed = setTableStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const table = await setTableStatus(req.auth!.tenantId, req.params.id, parsed.data.status, req.propertyContext?.propertyId);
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
  "/restaurant/tables/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.tables.manage"),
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

export default router;
