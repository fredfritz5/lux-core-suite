import { Router } from "express";
import { z } from "zod";
import { InventoryCategory, InventoryDepartment } from "@prisma/client";
import {
  listInventoryItems,
  createInventoryItem,
  listInventoryMovements,
  receiveStock,
  recordConsumption,
  recordWastage,
  adjustStock,
} from "./inventoryService.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";

const router = Router();

router.get(
  "/inventory-items",
  requireAuth,
  requirePermission("inventory_report"),
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined;
    const category = typeof req.query.category === "string" ? (req.query.category as InventoryCategory) : undefined;
    const items = await listInventoryItems(tenantId, { propertyId, category });
    res.json(items);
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
});

// Creating an item (and setting its par level) is a stocking decision —
// inventory_manage, not the low-bar inventory_report every department
// gets for logging day-to-day usage.
router.post(
  "/inventory-items",
  requireAuth,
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
  requirePermission("inventory_report"),
  asyncHandler(async (req, res) => {
    const movements = await listInventoryMovements(req.auth!.tenantId, req.params.id);
    res.json(movements);
  }),
);

const quantitySchema = z.object({ quantity: z.coerce.number().positive(), note: z.string().optional() });

// Receiving a supplier delivery is a management action — it's the
// counterpart to Suppliers' own mark-received step.
router.post(
  "/inventory-items/:id/receive",
  requireAuth,
  requirePermission("inventory_manage"),
  asyncHandler(async (req, res) => {
    const parsed = quantitySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const item = await receiveStock(req.auth!.tenantId, req.params.id, { ...parsed.data, recordedByUserId: req.auth!.userId });
    res.json(item);
  }),
);

// Logging what a department used is the routine, low-bar action every
// operational role with inventory_report already does day to day.
router.post(
  "/inventory-items/:id/consume",
  requireAuth,
  requirePermission("inventory_report"),
  asyncHandler(async (req, res) => {
    const parsed = quantitySchema.extend({ department: z.nativeEnum(InventoryDepartment).optional() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const item = await recordConsumption(req.auth!.tenantId, req.params.id, { ...parsed.data, recordedByUserId: req.auth!.userId });
    res.json(item);
  }),
);

router.post(
  "/inventory-items/:id/waste",
  requireAuth,
  requirePermission("inventory_report"),
  asyncHandler(async (req, res) => {
    const parsed = quantitySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const item = await recordWastage(req.auth!.tenantId, req.params.id, { ...parsed.data, recordedByUserId: req.auth!.userId });
    res.json(item);
  }),
);

// Correcting a count is a management action, not routine logging.
router.post(
  "/inventory-items/:id/adjust",
  requireAuth,
  requirePermission("inventory_manage"),
  asyncHandler(async (req, res) => {
    const parsed = z.object({ delta: z.coerce.number(), note: z.string().optional() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const item = await adjustStock(req.auth!.tenantId, req.params.id, { ...parsed.data, recordedByUserId: req.auth!.userId });
    res.json(item);
  }),
);

export default router;
