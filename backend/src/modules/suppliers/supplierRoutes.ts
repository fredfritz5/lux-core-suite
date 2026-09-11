import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import {
  createPurchaseOrder,
  createSupplier,
  listPurchaseOrders,
  listSuppliers,
  listSupplierItems,
  upsertSupplierItem,
  deleteSupplierItem,
  backfillSupplierItems,
  receivePurchaseOrderLine,
  returnPurchaseOrderLine,
  PurchaseOrderLineOverReceiveError,
  PurchaseOrderLineOverReturnError,
  markOrdered,
  markReceived,
  markPaid,
} from "./supplierService.js";
import { InvalidPurchaseOrderTransitionError } from "./purchaseOrderStateMachine.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

// EPIC1 Phase 10 gap-closure — suppliers.@@unique([tenantId, name]) is the
// actual prevention; this turns the raw P2002 into a message a staff
// member can act on instead of a generic 500.
function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

router.get(
  "/suppliers",
  requireAuth,
  requirePermission("suppliers"),
  asyncHandler(async (req, res) => {
    const businessUnitId = typeof req.query.businessUnitId === "string" ? req.query.businessUnitId : undefined;
    res.json(await listSuppliers(req.auth!.tenantId, businessUnitId));
  }),
);

const createSupplierSchema = z.object({
  name: z.string().min(1),
  phone: z.string().optional(),
  email: z.string().email().optional(),
  category: z.enum(["FOOD", "LINEN", "MAINTENANCE", "OTHER"]).default("OTHER"),
  businessUnitId: z.string().optional(),
});

router.post(
  "/suppliers",
  requireAuth,
  requirePermission("suppliers"),
  asyncHandler(async (req, res) => {
    const parsed = createSupplierSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const supplier = await createSupplier(req.auth!.tenantId, parsed.data);
      res.status(201).json(supplier);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        res.status(409).json({ error: `A supplier named "${parsed.data.name}" already exists.` });
        return;
      }
      throw error;
    }
  }),
);

// --- SupplierItem: which suppliers carry a given InventoryItem ---

router.get(
  "/supplier-items",
  requireAuth,
  requirePermission("suppliers"),
  asyncHandler(async (req, res) => {
    const supplierId = typeof req.query.supplierId === "string" ? req.query.supplierId : undefined;
    const inventoryItemId = typeof req.query.inventoryItemId === "string" ? req.query.inventoryItemId : undefined;
    res.json(await listSupplierItems(req.auth!.tenantId, { supplierId, inventoryItemId }));
  }),
);

const supplierItemSchema = z.object({
  supplierId: z.string().min(1),
  inventoryItemId: z.string().min(1),
  supplierSku: z.string().optional(),
  unitCost: z.coerce.number().nonnegative().optional(),
  leadTimeDays: z.coerce.number().int().nonnegative().optional(),
  isPreferred: z.boolean().optional(),
});

router.post(
  "/supplier-items",
  requireAuth,
  requirePermission("suppliers"),
  asyncHandler(async (req, res) => {
    const parsed = supplierItemSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    res.status(201).json(await upsertSupplierItem(req.auth!.tenantId, parsed.data));
  }),
);

router.delete(
  "/supplier-items/:id",
  requireAuth,
  requirePermission("suppliers"),
  asyncHandler(async (req, res) => {
    try {
      await deleteSupplierItem(req.auth!.tenantId, req.params.id);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error)) {
        res.status(404).json({ error: "Supplier item not found" });
        return;
      }
      throw error;
    }
  }),
);

router.post(
  "/supplier-items/backfill",
  requireAuth,
  requirePermission("suppliers"),
  asyncHandler(async (req, res) => {
    const businessUnitId = typeof req.query.businessUnitId === "string" ? req.query.businessUnitId : undefined;
    res.json(await backfillSupplierItems(req.auth!.tenantId, businessUnitId));
  }),
);

router.get(
  "/purchase-orders",
  requireAuth,
  attachPropertyContext,
  requirePermission("suppliers"),
  asyncHandler(async (req, res) => {
    const businessUnitId = typeof req.query.businessUnitId === "string" ? req.query.businessUnitId : undefined;
    res.json(await listPurchaseOrders(req.auth!.tenantId, req.propertyContext?.propertyId, businessUnitId));
  }),
);

const purchaseOrderLineSchema = z.object({
  inventoryItemId: z.string().min(1),
  quantity: z.coerce.number().positive(),
  unitCost: z.coerce.number().nonnegative(),
});

// Phase D-inventory — `amount` is now optional: a multi-line PO
// computes it from `lines` (see supplierService.ts); the legacy
// single-item shape (amount required, lines omitted) is unchanged.
const createPurchaseOrderSchema = z
  .object({
    propertyId: z.string(),
    supplierId: z.string(),
    description: z.string().min(1),
    amount: z.coerce.number().positive().optional(),
    // Restaurant Business Unit Program, Phase 11 — both optional; when both
    // are set, mark-received auto-credits this stock (see supplierService.ts).
    inventoryItemId: z.string().min(1).optional(),
    quantity: z.coerce.number().positive().optional(),
    businessUnitId: z.string().optional(),
    lines: z.array(purchaseOrderLineSchema).optional(),
  })
  .refine((v) => (v.lines && v.lines.length > 0) || v.amount !== undefined, {
    message: "Either an amount or at least one line is required.",
  });

router.post(
  "/purchase-orders",
  requireAuth,
  attachPropertyContext,
  requirePermission("suppliers"),
  asyncHandler(async (req, res) => {
    const parsed = createPurchaseOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const requestedByStaffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
    const order = await createPurchaseOrder(req.auth!.tenantId, { ...parsed.data, requestedByStaffId });
    res.status(201).json(order);
  }),
);

const receiveLineSchema = z.object({ quantity: z.coerce.number().positive() });

router.post(
  "/purchase-order-lines/:id/receive",
  requireAuth,
  attachPropertyContext,
  requirePermission("suppliers"),
  asyncHandler(async (req, res) => {
    const parsed = receiveLineSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await receivePurchaseOrderLine(req.auth!.tenantId, req.params.id, parsed.data.quantity, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (error instanceof PurchaseOrderLineOverReceiveError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Purchase order line not found" });
        return;
      }
      throw error;
    }
  }),
);

const returnLineSchema = z.object({ quantity: z.coerce.number().positive(), note: z.string().optional() });

router.post(
  "/purchase-order-lines/:id/return",
  requireAuth,
  attachPropertyContext,
  requirePermission("suppliers"),
  asyncHandler(async (req, res) => {
    const parsed = returnLineSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const line = await returnPurchaseOrderLine(
        req.auth!.tenantId,
        req.params.id,
        parsed.data.quantity,
        parsed.data.note,
        req.propertyContext?.propertyId,
      );
      res.json(line);
    } catch (error) {
      if (error instanceof PurchaseOrderLineOverReturnError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Purchase order line not found" });
        return;
      }
      throw error;
    }
  }),
);

function registerTransitionRoute(path: string, transition: (tenantId: string, id: string, contextPropertyId?: string) => Promise<unknown>) {
  router.patch(
    path,
    requireAuth,
    attachPropertyContext,
    requirePermission("suppliers"),
    asyncHandler(async (req, res) => {
      try {
        const order = await transition(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
        res.json(order);
      } catch (error) {
        if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
          res.status(404).json({ error: "Purchase order not found" });
          return;
        }
        if (error instanceof InvalidPurchaseOrderTransitionError) {
          res.status(409).json({ error: error.message });
          return;
        }
        throw error;
      }
    }),
  );
}

registerTransitionRoute("/purchase-orders/:id/mark-ordered", markOrdered);
registerTransitionRoute("/purchase-orders/:id/mark-received", markReceived);
registerTransitionRoute("/purchase-orders/:id/mark-paid", markPaid);

export default router;
