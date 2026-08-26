import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listBarOrders,
  createBarOrder,
  startPreparing,
  markServed,
  cancelBarOrder,
  payBarOrder,
  TableOrSeatPropertyMismatchError,
  OrderNotOpenForPaymentError,
} from "./barOrderService.js";
import { InvalidBarOrderTransitionError } from "./barOrderStateMachine.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/bar/orders",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.orders.view"),
  asyncHandler(async (req, res) => {
    const orders = await listBarOrders(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(orders);
  }),
);

const createBarOrderSchema = z.object({
  tableId: z.string().min(1).optional(),
  seatId: z.string().min(1).optional(),
  guestName: z.string().optional(),
  notes: z.string().optional(),
  items: z.array(z.object({ drinkId: z.string().min(1), quantity: z.coerce.number().int().positive() })).min(1),
});

router.post(
  "/bar/orders",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.orders.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createBarOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const order = await createBarOrder(req.auth!.tenantId, propertyId, { ...parsed.data, staffId: req.auth!.userId });
      res.status(201).json(order);
    } catch (error) {
      if (error instanceof TableOrSeatPropertyMismatchError) {
        res.status(400).json({ error: "That table, seat, or drink does not belong to the current property." });
        return;
      }
      throw error;
    }
  }),
);

function transitionRoute(path: string, action: (tenantId: string, orderId: string, contextPropertyId?: string) => Promise<unknown>) {
  router.patch(
    path,
    requireAuth,
    attachPropertyContext,
    requirePermission("bar.orders.manage"),
    asyncHandler(async (req, res) => {
      try {
        const order = await action(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
        res.json(order);
      } catch (error) {
        if (error instanceof InvalidBarOrderTransitionError) {
          res.status(409).json({ error: error.message });
          return;
        }
        if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
          res.status(404).json({ error: "Bar order not found" });
          return;
        }
        throw error;
      }
    }),
  );
}

transitionRoute("/bar/orders/:id/preparing", startPreparing);
transitionRoute("/bar/orders/:id/served", markServed);
transitionRoute("/bar/orders/:id/cancel", cancelBarOrder);

const payBarOrderSchema = z.object({ method: z.enum(["CASH", "CARD"]) });

router.patch(
  "/bar/orders/:id/pay",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.orders.manage"),
  asyncHandler(async (req, res) => {
    const parsed = payBarOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await payBarOrder(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (error instanceof OrderNotOpenForPaymentError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Bar order not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
