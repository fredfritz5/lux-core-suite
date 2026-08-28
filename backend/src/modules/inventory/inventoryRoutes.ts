import { Router } from "express";
import { z } from "zod";
import { InventoryCategory, InventoryDepartment } from "@prisma/client";
import {
  listInventoryItems,
  createInventoryItem,
  listInventoryMovements,
  listInventoryMovementsForBusinessUnit,
  receiveStock,
  recordConsumption,
  recordWastage,
  adjustStock,
} from "./inventoryService.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { Prisma } from "@prisma/client";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/inventory-items",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_report"),
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const category = typeof req.query.category === "string" ? (req.query.category as InventoryCategory) : undefined;
    const businessUnitId = typeof req.query.businessUnitId === "string" ? req.query.businessUnitId : undefined;
    const items = await listInventoryItems(tenantId, { propertyId: req.propertyContext?.propertyId, category, businessUnitId });
    res.json(items);
  }),
);

// EPIC 1 gap-closure — the Stock Movements view: every increase/decrease
// across a Business Unit's own stock, newest first. Mounted before the
// :id/movements route below so "movements" as a literal segment isn't
// swallowed by the :id param.
router.get(
  "/inventory-items/movements",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_report"),
  asyncHandler(async (req, res) => {
    const businessUnitId = typeof req.query.businessUnitId === "string" ? req.query.businessUnitId : undefined;
    if (!businessUnitId) {
      res.status(400).json({ error: "businessUnitId is required" });
      return;
    }
    const movements = await listInventoryMovementsForBusinessUnit(req.auth!.tenantId, {
      businessUnitId,
      propertyId: req.propertyContext?.propertyId,
    });
    res.json(movements);
  }),
);

const createSchema = z.object({
  propertyId: z.string(),
  name: z.string().min(1),
  category: z.nativeEnum(InventoryCategory).optional(),
  unit: z.string().min(1),
  parLevel: z.coerce.number().nonnegative().optional(),
  reorderQuantity: z.coerce.number().nonnegative().optional(),
  supplierId: z.string().optional(),
  businessUnitId: z.string().optional(),
});

// Creating an item (and setting its par level) is a stocking decision —
// inventory_manage, not the low-bar inventory_report every department
// gets for logging day-to-day usage.
router.post(
  "/inventory-items",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_manage"),
  asyncHandler(async (req, res) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const item = await createInventoryItem(req.auth!.tenantId, parsed.data);
    res.status(201).json(item);
  }),
);

router.get(
  "/inventory-items/:id/movements",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_report"),
  asyncHandler(async (req, res) => {
    try {
      const movements = await listInventoryMovements(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.json(movements);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Inventory item not found" });
        return;
      }
      throw error;
    }
  }),
);

const quantitySchema = z.object({ quantity: z.coerce.number().positive(), note: z.string().optional() });

// Receiving a supplier delivery is a management action — it's the
// counterpart to Suppliers' own mark-received step.
router.post(
  "/inventory-items/:id/receive",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_manage"),
  asyncHandler(async (req, res) => {
    const parsed = quantitySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const item = await receiveStock(
        req.auth!.tenantId,
        req.params.id,
        { ...parsed.data, recordedByUserId: req.auth!.userId },
        req.propertyContext?.propertyId,
      );
      res.json(item);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Inventory item not found" });
        return;
      }
      throw error;
    }
  }),
);

// Logging what a department used is the routine, low-bar action every
// operational role with inventory_report already does day to day.
router.post(
  "/inventory-items/:id/consume",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_report"),
  asyncHandler(async (req, res) => {
    const parsed = quantitySchema.extend({ department: z.nativeEnum(InventoryDepartment).optional() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const item = await recordConsumption(
        req.auth!.tenantId,
        req.params.id,
        { ...parsed.data, recordedByUserId: req.auth!.userId },
        req.propertyContext?.propertyId,
      );
      res.json(item);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Inventory item not found" });
        return;
      }
      throw error;
    }
  }),
);

router.post(
  "/inventory-items/:id/waste",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_report"),
  asyncHandler(async (req, res) => {
    const parsed = quantitySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const item = await recordWastage(
        req.auth!.tenantId,
        req.params.id,
        { ...parsed.data, recordedByUserId: req.auth!.userId },
        req.propertyContext?.propertyId,
      );
      res.json(item);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Inventory item not found" });
        return;
      }
      throw error;
    }
  }),
);

// Correcting a count is a management action, not routine logging.
router.post(
  "/inventory-items/:id/adjust",
  requireAuth,
  attachPropertyContext,
  requirePermission("inventory_manage"),
  asyncHandler(async (req, res) => {
    const parsed = z.object({ delta: z.coerce.number(), note: z.string().optional() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const item = await adjustStock(
        req.auth!.tenantId,
        req.params.id,
        { ...parsed.data, recordedByUserId: req.auth!.userId },
        req.propertyContext?.propertyId,
      );
      res.json(item);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Inventory item not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
