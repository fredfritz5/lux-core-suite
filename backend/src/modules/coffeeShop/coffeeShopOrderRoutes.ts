import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission, requireAnyPermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { env } from "../../config/env.js";
import {
  listCoffeeShopOrders,
  createCoffeeShopOrder,
  addItemsToCoffeeShopOrder,
  startPreparing,
  markServed,
  cancelCoffeeShopOrder,
  payCoffeeShopOrder,
  applyCoffeeShopOrderDiscount,
  voidCoffeeShopOrder,
  splitCoffeeShopOrder,
  getCoffeeShopOrderBalancePublic,
  holdCoffeeShopOrder,
  resumeCoffeeShopOrder,
  voidCoffeeShopOrderItem,
  mergeCoffeeShopOrders,
  transferCoffeeShopOrderCounter,
  CounterOrSeatingAreaPropertyMismatchError,
  InvalidModifierSelectionError,
  InvalidMenuItemVariantError,
  InvalidComboSelectionError,
  ComboPropertyMismatchError,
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
} from "./coffeeShopOrderService.js";
import { InvalidCoffeeShopOrderTransitionError } from "./coffeeShopOrderStateMachine.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/coffee-shop/orders",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.orders.view"),
  asyncHandler(async (req, res) => {
    const orders = await listCoffeeShopOrders(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(orders);
  }),
);

const coffeeShopOrderItemLineSchema = z.object({
  menuItemId: z.string().min(1).optional(),
  comboId: z.string().min(1).optional(),
  variantId: z.string().optional(),
  quantity: z.coerce.number().int().positive(),
  modifierIds: z.array(z.string().min(1)).optional(),
  comboSelections: z.array(z.object({ choiceGroupId: z.string().min(1), itemId: z.string().min(1) })).optional(),
});

const createCoffeeShopOrderSchema = z.object({
  counterId: z.string().min(1).optional(),
  seatingAreaId: z.string().min(1).optional(),
  roomId: z.string().min(1).optional(),
  guestName: z.string().optional(),
  guestPhone: z.string().min(1).optional(),
  notes: z.string().optional(),
  items: z.array(coffeeShopOrderItemLineSchema).min(1),
});

router.post(
  "/coffee-shop/orders",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.orders.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createCoffeeShopOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const staffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const order = await createCoffeeShopOrder(req.auth!.tenantId, propertyId, { ...parsed.data, staffId });
      res.status(201).json(order);
    } catch (error) {
      if (
        error instanceof CounterOrSeatingAreaPropertyMismatchError ||
        error instanceof InvalidMenuItemVariantError ||
        error instanceof InvalidModifierSelectionError ||
        error instanceof InvalidComboSelectionError ||
        error instanceof ComboPropertyMismatchError ||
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
const addCoffeeShopOrderItemsSchema = z.object({ items: z.array(coffeeShopOrderItemLineSchema).min(1) });

router.post(
  "/coffee-shop/orders/:id/items",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.orders.manage"),
  asyncHandler(async (req, res) => {
    const parsed = addCoffeeShopOrderItemsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await addItemsToCoffeeShopOrder(req.auth!.tenantId, req.params.id, parsed.data.items, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (
        error instanceof CounterOrSeatingAreaPropertyMismatchError ||
        error instanceof InvalidMenuItemVariantError ||
        error instanceof InvalidModifierSelectionError ||
        error instanceof InvalidComboSelectionError ||
        error instanceof ComboPropertyMismatchError ||
        error instanceof RoomPropertyMismatchError
      ) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (error instanceof OrderNotOpenError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Coffee shop order not found" });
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
    requirePermission("coffeeShop.orders.manage"),
    asyncHandler(async (req, res) => {
      try {
        const order = await action(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
        res.json(order);
      } catch (error) {
        if (error instanceof InvalidCoffeeShopOrderTransitionError) {
          res.status(409).json({ error: error.message });
          return;
        }
        if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
          res.status(404).json({ error: "Coffee shop order not found" });
          return;
        }
        throw error;
      }
    }),
  );
}

transitionRoute("/coffee-shop/orders/:id/preparing", startPreparing);
transitionRoute("/coffee-shop/orders/:id/served", markServed);
transitionRoute("/coffee-shop/orders/:id/cancel", cancelCoffeeShopOrder);

router.get(
  "/coffee-shop/orders/:id/balance",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.orders.view"),
  asyncHandler(async (req, res) => {
    try {
      res.json(await getCoffeeShopOrderBalancePublic(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId));
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Coffee shop order not found" });
        return;
      }
      throw error;
    }
  }),
);

const applyDiscountSchema = z.object({ discountAmount: z.coerce.number().nonnegative(), discountReason: z.string().optional() });

router.patch(
  "/coffee-shop/orders/:id/discount",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission("coffeeShop.orders.manage", "coffeeShop.pos.discount"),
  asyncHandler(async (req, res) => {
    const parsed = applyDiscountSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const discountedByStaffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const order = await applyCoffeeShopOrderDiscount(
        req.auth!.tenantId,
        req.params.id,
        { ...parsed.data, discountedByStaffId },
        req.propertyContext?.propertyId,
      );
      res.json(order);
    } catch (error) {
      if (error instanceof DiscountExceedsSubtotalError || error instanceof DiscountAfterPaymentError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Coffee shop order not found" });
        return;
      }
      throw error;
    }
  }),
);

const payCoffeeShopOrderSchema = z.object({
  method: z.enum(["CASH", "CARD", "MPESA"]),
  amount: z.coerce.number().positive().optional(),
  phoneNumber: z.string().regex(/^254\d{9}$/, "Phone number must be in format 2547XXXXXXXX").optional(),
});

router.patch(
  "/coffee-shop/orders/:id/pay",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.orders.manage"),
  asyncHandler(async (req, res) => {
    const parsed = payCoffeeShopOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await payCoffeeShopOrder(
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
        res.status(404).json({ error: "Coffee shop order not found" });
        return;
      }
      throw error;
    }
  }),
);

const voidCoffeeShopOrderSchema = z.object({ reason: z.string().optional() });

router.patch(
  "/coffee-shop/orders/:id/void",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission("coffeeShop.orders.manage", "coffeeShop.pos.void"),
  asyncHandler(async (req, res) => {
    const parsed = voidCoffeeShopOrderSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const voidedByStaffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const order = await voidCoffeeShopOrder(req.auth!.tenantId, req.params.id, { ...parsed.data, voidedByStaffId }, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (error instanceof OrderNotVoidableError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Coffee shop order not found" });
        return;
      }
      throw error;
    }
  }),
);

const splitCoffeeShopOrderSchema = z.object({ itemIds: z.array(z.string().min(1)).min(1) });

router.patch(
  "/coffee-shop/orders/:id/split",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.orders.manage"),
  asyncHandler(async (req, res) => {
    const parsed = splitCoffeeShopOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const result = await splitCoffeeShopOrder(req.auth!.tenantId, req.params.id, parsed.data.itemIds, req.propertyContext?.propertyId);
      res.json(result);
    } catch (error) {
      if (error instanceof OrderNotSplittableError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Coffee shop order not found" });
        return;
      }
      throw error;
    }
  }),
);

const holdCoffeeShopOrderSchema = z.object({ reason: z.string().optional() });

router.patch(
  "/coffee-shop/orders/:id/hold",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.orders.view"),
  asyncHandler(async (req, res) => {
    const parsed = holdCoffeeShopOrderSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await holdCoffeeShopOrder(req.auth!.tenantId, req.params.id, parsed.data.reason, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (error instanceof OrderNotHoldableError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Coffee shop order not found" });
        return;
      }
      throw error;
    }
  }),
);

router.patch(
  "/coffee-shop/orders/:id/resume",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.orders.view"),
  asyncHandler(async (req, res) => {
    try {
      const order = await resumeCoffeeShopOrder(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (error instanceof OrderNotOnHoldError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Coffee shop order not found" });
        return;
      }
      throw error;
    }
  }),
);

const voidCoffeeShopOrderItemSchema = z.object({ reason: z.string().optional() });

router.patch(
  "/coffee-shop/orders/:id/items/:itemId/void",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission("coffeeShop.orders.manage", "coffeeShop.pos.void"),
  asyncHandler(async (req, res) => {
    const parsed = voidCoffeeShopOrderItemSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const voidedByStaffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const item = await voidCoffeeShopOrderItem(req.auth!.tenantId, req.params.id, req.params.itemId, { ...parsed.data, voidedByStaffId }, req.propertyContext?.propertyId);
      res.json(item);
    } catch (error) {
      if (error instanceof OrderItemAlreadyVoidedError || error instanceof DiscountAfterPaymentError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Coffee shop order or line not found" });
        return;
      }
      throw error;
    }
  }),
);

const mergeCoffeeShopOrdersSchema = z.object({ targetOrderId: z.string().min(1) });

router.patch(
  "/coffee-shop/orders/:id/merge",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.orders.manage"),
  asyncHandler(async (req, res) => {
    const parsed = mergeCoffeeShopOrdersSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await mergeCoffeeShopOrders(req.auth!.tenantId, req.params.id, parsed.data.targetOrderId, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (error instanceof OrderNotMergeableError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Coffee shop order not found" });
        return;
      }
      throw error;
    }
  }),
);

const transferCoffeeShopOrderCounterSchema = z.object({ counterId: z.string().min(1) });

router.patch(
  "/coffee-shop/orders/:id/transfer-counter",
  requireAuth,
  attachPropertyContext,
  requirePermission("coffeeShop.orders.manage"),
  asyncHandler(async (req, res) => {
    const parsed = transferCoffeeShopOrderCounterSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await transferCoffeeShopOrderCounter(req.auth!.tenantId, req.params.id, parsed.data.counterId, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (error instanceof OrderNotTransferableError || error instanceof CounterOrSeatingAreaPropertyMismatchError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Coffee shop order not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
