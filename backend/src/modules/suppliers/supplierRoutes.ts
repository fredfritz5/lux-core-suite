import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import {
  createPurchaseOrder,
  createSupplier,
  listPurchaseOrders,
  listSuppliers,
  markOrdered,
  markReceived,
  markPaid,
} from "./supplierService.js";
import { InvalidPurchaseOrderTransitionError } from "./purchaseOrderStateMachine.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, PropertyMismatchError } from "../../shared/http/propertyContext.js";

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

const createPurchaseOrderSchema = z.object({
  propertyId: z.string(),
  supplierId: z.string(),
  description: z.string().min(1),
  amount: z.coerce.number().positive(),
  // Restaurant Business Unit Program, Phase 11 — both optional; when both
  // are set, mark-received auto-credits this stock (see supplierService.ts).
  inventoryItemId: z.string().min(1).optional(),
  quantity: z.coerce.number().positive().optional(),
  businessUnitId: z.string().optional(),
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
    const order = await createPurchaseOrder(req.auth!.tenantId, parsed.data);
    res.status(201).json(order);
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
