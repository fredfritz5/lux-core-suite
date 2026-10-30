import express, { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission, requireAnyPermission } from "../permissions/permissionMiddleware.js";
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
  holdBarOrder,
  resumeBarOrder,
  voidBarOrderItem,
  mergeBarOrders,
  transferBarOrderTable,
  TableOrSeatPropertyMismatchError,
  InvalidDrinkVariantError,
  InvalidBarModifierError,
  InvalidBarComboSelectionError,
  BarComboPropertyMismatchError,
  RoomPropertyMismatchError,
  OrderNotOpenForPaymentError,
  OrderNotOpenError,
  OrderNotVoidableError,
  OrderNotSplittableError,
  OrderAlreadySettledError,
  InvalidPaymentAmountError,
  MpesaPhoneRequiredError,
  DiscountExceedsSubtotalError,
  DiscountAfterPaymentError,
  OrderNotHoldableError,
  OrderNotOnHoldError,
  OrderItemAlreadyVoidedError,
  OrderNotMergeableError,
  OrderNotTransferableError,
} from "./barOrderService.js";
import { InvalidBarOrderTransitionError } from "./barOrderStateMachine.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";
import { requestHasPermission } from "../permissions/permissionMiddleware.js";
import { RequestKeyReusedError } from "../../shared/idempotency/orderRequestKey.js";
import { requireBarOrderAccess, requireServedAccess } from "./barOrderAccess.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/bar/orders",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission("bar.orders.view", "bar.orders.takeOwn", "bar.orders.progress", "bar.orders.settle"),
  asyncHandler(async (req, res) => {
    // Who may SEE every order of the branch: viewers, cashiers and the historical broad order-taker. A login holding only the narrow
    // bar.orders.takeOwn (the Bar Waiter) sees only the orders it took; the bartender's queue is /bar/display (no guest or money).
    let seeAll = false;
    for (const key of ["bar.orders.view", "bar.orders.settle", "bar.orders.take"] as const) if (await requestHasPermission(req, key)) seeAll = true;
    if (seeAll) {
      res.json(await listBarOrders(req.auth!.tenantId, req.propertyContext?.propertyId, undefined, req.query.open === "1"));
      return;
    }
    const staffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
    res.json(staffId ? await listBarOrders(req.auth!.tenantId, req.propertyContext?.propertyId, staffId, req.query.open === "1") : []);
  }),
);

const barOrderItemLineSchema = z.object({
  drinkId: z.string().min(1).optional(),
  comboId: z.string().min(1).optional(),
  variantId: z.string().optional(),
  modifierIds: z.array(z.string().min(1)).optional(),
  comboSelections: z.array(z.object({ choiceGroupId: z.string().min(1), itemId: z.string().min(1) })).optional(),
  quantity: z.coerce.number().int().positive(),
});

const createBarOrderSchema = z.object({
  tableId: z.string().min(1).optional(),
  seatId: z.string().min(1).optional(),
  roomId: z.string().min(1).optional(),
  guestName: z.string().optional(),
  guestPhone: z.string().min(1).optional(),
  notes: z.string().optional(),
  // Phase 5 - idempotency key from the Order Pad: the same key always returns the same order.
  clientRequestId: z.string().min(8).max(100).optional(),
  items: z.array(barOrderItemLineSchema).min(1),
});

router.post(
  "/bar/orders",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.orders.takeOwn"),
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
      if (
        error instanceof TableOrSeatPropertyMismatchError ||
        error instanceof InvalidDrinkVariantError ||
        error instanceof InvalidBarModifierError ||
        error instanceof InvalidBarComboSelectionError ||
        error instanceof BarComboPropertyMismatchError ||
        error instanceof RoomPropertyMismatchError
      ) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

// Tabs — more items on an order that's already open, instead of a whole
// new separate order for a second round.
const addBarOrderItemsSchema = z.object({ items: z.array(barOrderItemLineSchema).min(1), clientRequestId: z.string().min(8).max(100).optional() });

router.post(
  "/bar/orders/:id/items",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.orders.takeOwn"),
  requireBarOrderAccess(["bar.orders.take"]),
  asyncHandler(async (req, res) => {
    const parsed = addBarOrderItemsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await addItemsToBarOrder(req.auth!.tenantId, req.params.id, parsed.data.items, req.propertyContext?.propertyId, parsed.data.clientRequestId);
      res.json(order);
    } catch (error) {
      if (
        error instanceof TableOrSeatPropertyMismatchError ||
        error instanceof InvalidDrinkVariantError ||
        error instanceof InvalidBarModifierError ||
        error instanceof InvalidBarComboSelectionError ||
        error instanceof BarComboPropertyMismatchError ||
        error instanceof RoomPropertyMismatchError
      ) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (error instanceof RequestKeyReusedError) {
        res.status(409).json({ error: error.message, code: "REQUEST_KEY_REUSED" });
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

function transitionRoute(path: string, action: (tenantId: string, orderId: string, contextPropertyId?: string) => Promise<unknown>, gate: express.RequestHandler[]) {
  router.patch(
    path,
    requireAuth,
    attachPropertyContext,
    ...gate,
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

// Preparing: the bartender key (any order). Served: the bartender, or the waiter who took the order. Cancel: the historical broad
// order-taker, or the waiter who took the order.
transitionRoute("/bar/orders/:id/preparing", startPreparing, [requirePermission("bar.orders.progress")]);
transitionRoute("/bar/orders/:id/served", markServed, [requireAnyPermission("bar.orders.progress", "bar.orders.takeOwn"), requireServedAccess(["bar.orders.take"])]);
transitionRoute("/bar/orders/:id/cancel", cancelBarOrder, [requirePermission("bar.orders.takeOwn"), requireBarOrderAccess(["bar.orders.take"])]);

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
  requireAnyPermission("bar.orders.manage", "bar.pos.discount"),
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
  // Phase 5 - idempotency key from the cashier screen: a repeat of the same key never collects twice.
  clientRequestId: z.string().min(8).max(100).optional(),
});

router.patch(
  "/bar/orders/:id/pay",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.orders.settle"),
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
  requireAnyPermission("bar.orders.manage", "bar.pos.void"),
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
  requirePermission("bar.orders.settle"),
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

const holdBarOrderSchema = z.object({ reason: z.string().optional() });

router.patch(
  "/bar/orders/:id/hold",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.orders.takeOwn"),
  requireBarOrderAccess(["bar.orders.take"]),
  asyncHandler(async (req, res) => {
    const parsed = holdBarOrderSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await holdBarOrder(req.auth!.tenantId, req.params.id, parsed.data.reason, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (error instanceof OrderNotHoldableError) {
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

router.patch(
  "/bar/orders/:id/resume",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.orders.takeOwn"),
  requireBarOrderAccess(["bar.orders.take"]),
  asyncHandler(async (req, res) => {
    try {
      const order = await resumeBarOrder(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (error instanceof OrderNotOnHoldError) {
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

const voidBarOrderItemSchema = z.object({ reason: z.string().optional() });

router.patch(
  "/bar/orders/:id/items/:itemId/void",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission("bar.orders.manage", "bar.pos.void"),
  asyncHandler(async (req, res) => {
    const parsed = voidBarOrderItemSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const voidedByStaffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const item = await voidBarOrderItem(req.auth!.tenantId, req.params.id, req.params.itemId, { ...parsed.data, voidedByStaffId }, req.propertyContext?.propertyId);
      res.json(item);
    } catch (error) {
      if (error instanceof OrderItemAlreadyVoidedError || error instanceof DiscountAfterPaymentError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Bar order or line not found" });
        return;
      }
      throw error;
    }
  }),
);

const mergeBarOrdersSchema = z.object({ targetOrderId: z.string().min(1) });

router.patch(
  "/bar/orders/:id/merge",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.orders.manage"),
  asyncHandler(async (req, res) => {
    const parsed = mergeBarOrdersSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await mergeBarOrders(req.auth!.tenantId, req.params.id, parsed.data.targetOrderId, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (error instanceof OrderNotMergeableError) {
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

const transferBarOrderTableSchema = z.object({ tableId: z.string().min(1) });

router.patch(
  "/bar/orders/:id/transfer-table",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.orders.manage"),
  asyncHandler(async (req, res) => {
    const parsed = transferBarOrderTableSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await transferBarOrderTable(req.auth!.tenantId, req.params.id, parsed.data.tableId, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (error instanceof OrderNotTransferableError || error instanceof TableOrSeatPropertyMismatchError) {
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
