import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { env } from "../../config/env.js";
import {
  listBarOrders,
  createBarOrder,
  addItemsToBarOrder,
  startPreparing,
  markServed,
  cancelBarOrder,
  payBarOrder,
  applyBarOrderDiscount,
  voidBarOrder,
  splitBarOrder,
  getBarOrderBalancePublic,
  TableOrSeatPropertyMismatchError,
  InvalidDrinkVariantError,
  OrderNotOpenForPaymentError,
  OrderNotOpenError,
  OrderNotVoidableError,
  OrderNotSplittableError,
  OrderAlreadySettledError,
  InvalidPaymentAmountError,
  MpesaPhoneRequiredError,
  DiscountExceedsSubtotalError,
  DiscountAfterPaymentError,
} from "./barOrderService.js";
import { InvalidBarOrderTransitionError } from "./barOrderStateMachine.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";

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

const barOrderItemLineSchema = z.object({
  drinkId: z.string().min(1),
  variantId: z.string().optional(),
  quantity: z.coerce.number().int().positive(),
});

const createBarOrderSchema = z.object({
  tableId: z.string().min(1).optional(),
  seatId: z.string().min(1).optional(),
  guestName: z.string().optional(),
  guestPhone: z.string().min(1).optional(),
  notes: z.string().optional(),
  items: z.array(barOrderItemLineSchema).min(1),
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
      const staffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const order = await createBarOrder(req.auth!.tenantId, propertyId, { ...parsed.data, staffId });
      res.status(201).json(order);
    } catch (error) {
      if (error instanceof TableOrSeatPropertyMismatchError || error instanceof InvalidDrinkVariantError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

// Tabs — more items on an order that's already open, instead of a whole
// new separate order for a second round.
const addBarOrderItemsSchema = z.object({ items: z.array(barOrderItemLineSchema).min(1) });

router.post(
  "/bar/orders/:id/items",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.orders.manage"),
  asyncHandler(async (req, res) => {
    const parsed = addBarOrderItemsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await addItemsToBarOrder(req.auth!.tenantId, req.params.id, parsed.data.items, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (error instanceof TableOrSeatPropertyMismatchError || error instanceof InvalidDrinkVariantError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (error instanceof OrderNotOpenError) {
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

router.get(
  "/bar/orders/:id/balance",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.orders.view"),
  asyncHandler(async (req, res) => {
    try {
      res.json(await getBarOrderBalancePublic(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId));
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Bar order not found" });
        return;
      }
      throw error;
    }
  }),
);

const applyDiscountSchema = z.object({ discountAmount: z.coerce.number().nonnegative(), discountReason: z.string().optional() });

router.patch(
  "/bar/orders/:id/discount",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.orders.manage"),
  asyncHandler(async (req, res) => {
    const parsed = applyDiscountSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const discountedByStaffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const order = await applyBarOrderDiscount(req.auth!.tenantId, req.params.id, { ...parsed.data, discountedByStaffId }, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (error instanceof DiscountExceedsSubtotalError || error instanceof DiscountAfterPaymentError) {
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

const payBarOrderSchema = z.object({
  method: z.enum(["CASH", "CARD", "MPESA"]),
  amount: z.coerce.number().positive().optional(),
  phoneNumber: z.string().regex(/^254\d{9}$/, "Phone number must be in format 2547XXXXXXXX").optional(),
});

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
      const order = await payBarOrder(
        req.auth!.tenantId,
        req.params.id,
        { ...parsed.data, callbackBaseUrl: env.mpesa.callbackBaseUrl },
        req.propertyContext?.propertyId,
      );
      res.json(order);
    } catch (error) {
      if (
        error instanceof OrderNotOpenForPaymentError ||
        error instanceof OrderAlreadySettledError ||
        error instanceof InvalidPaymentAmountError ||
        error instanceof MpesaPhoneRequiredError
      ) {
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

const voidBarOrderSchema = z.object({ reason: z.string().optional() });

router.patch(
  "/bar/orders/:id/void",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.orders.manage"),
  asyncHandler(async (req, res) => {
    const parsed = voidBarOrderSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const voidedByStaffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const order = await voidBarOrder(req.auth!.tenantId, req.params.id, { ...parsed.data, voidedByStaffId }, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (error instanceof OrderNotVoidableError) {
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

const splitBarOrderSchema = z.object({ itemIds: z.array(z.string().min(1)).min(1) });

router.patch(
  "/bar/orders/:id/split",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.orders.manage"),
  asyncHandler(async (req, res) => {
    const parsed = splitBarOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const result = await splitBarOrder(req.auth!.tenantId, req.params.id, parsed.data.itemIds, req.propertyContext?.propertyId);
      res.json(result);
    } catch (error) {
      if (error instanceof OrderNotSplittableError) {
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
