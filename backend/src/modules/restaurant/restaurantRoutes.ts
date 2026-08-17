import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import {
  listDiningAreas,
  createDiningArea,
  updateDiningArea,
  deleteDiningArea,
  DiningAreaHasTablesError,
  listTables,
  createTable,
  updateTable,
  setTableStatus,
  deleteTable,
  getDashboardStats,
} from "./restaurantService.js";

const router = Router();

// --- Dashboard ---

router.get(
  "/restaurant/dashboard",
  requireAuth,
  requirePermission("restaurant.dashboard.view"),
  asyncHandler(async (req, res) => {
    const stats = await getDashboardStats(req.auth!.tenantId);
    res.json(stats);
  }),
);

// --- Dining Areas ---

router.get(
  "/restaurant/dining-areas",
  requireAuth,
  requirePermission("restaurant.diningAreas.view"),
  asyncHandler(async (req, res) => {
    const areas = await listDiningAreas(req.auth!.tenantId);
    res.json(areas);
  }),
);

const createDiningAreaSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  displayOrder: z.coerce.number().int().optional(),
});

router.post(
  "/restaurant/dining-areas",
  requireAuth,
  requirePermission("restaurant.diningAreas.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createDiningAreaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const area = await createDiningArea(req.auth!.tenantId, parsed.data);
    res.status(201).json(area);
  }),
);

const updateDiningAreaSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  displayOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

router.patch(
  "/restaurant/dining-areas/:id",
  requireAuth,
  requirePermission("restaurant.diningAreas.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateDiningAreaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const area = await updateDiningArea(req.auth!.tenantId, req.params.id, parsed.data);
    res.json(area);
  }),
);

router.delete(
  "/restaurant/dining-areas/:id",
  requireAuth,
  requirePermission("restaurant.diningAreas.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteDiningArea(req.auth!.tenantId, req.params.id);
      res.status(204).end();
    } catch (error) {
      if (error instanceof DiningAreaHasTablesError) {
        res.status(409).json({ error: "Remove or move this area's tables first." });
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
  requirePermission("restaurant.tables.view"),
  asyncHandler(async (req, res) => {
    const diningAreaId = typeof req.query.diningAreaId === "string" ? req.query.diningAreaId : undefined;
    const tables = await listTables(req.auth!.tenantId, diningAreaId);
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
  requirePermission("restaurant.tables.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createTableSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const table = await createTable(req.auth!.tenantId, parsed.data);
    res.status(201).json(table);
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
  requirePermission("restaurant.tables.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateTableSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const table = await updateTable(req.auth!.tenantId, req.params.id, parsed.data);
    res.json(table);
  }),
);

const setTableStatusSchema = z.object({
  status: z.enum(["AVAILABLE", "OCCUPIED", "RESERVED", "CLEANING", "OUT_OF_SERVICE"]),
});

router.patch(
  "/restaurant/tables/:id/status",
  requireAuth,
  requirePermission("restaurant.tables.manage"),
  asyncHandler(async (req, res) => {
    const parsed = setTableStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const table = await setTableStatus(req.auth!.tenantId, req.params.id, parsed.data.status);
    res.json(table);
  }),
);

router.delete(
  "/restaurant/tables/:id",
  requireAuth,
  requirePermission("restaurant.tables.manage"),
  asyncHandler(async (req, res) => {
    await deleteTable(req.auth!.tenantId, req.params.id);
    res.status(204).end();
  }),
);

export default router;
