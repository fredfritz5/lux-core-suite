import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listCoffeeShopOrders,
  createCoffeeShopOrder,
  startPreparing,
  markServed,
  cancelCoffeeShopOrder,
  payCoffeeShopOrder,
  CounterOrSeatingAreaPropertyMismatchError,
  InvalidModifierSelectionError,
  OrderNotOpenForPaymentError,
} from "./coffeeShopOrderService.js";
import { InvalidCoffeeShopOrderTransitionError } from "./coffeeShopOrderStateMachine.js";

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

const createCoffeeShopOrderSchema = z.object({
  counterId: z.string().min(1).optional(),
  seatingAreaId: z.string().min(1).optional(),
  guestName: z.string().optional(),
  notes: z.string().optional(),
  items: z
    .array(
      z.object({
        menuItemId: z.string().min(1),
        quantity: z.coerce.number().int().positive(),
        modifierIds: z.array(z.string().min(1)).optional(),
      }),
    )
    .min(1),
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
      const order = await createCoffeeShopOrder(req.auth!.tenantId, propertyId, { ...parsed.data, staffId: req.auth!.userId });
      res.status(201).json(order);
    } catch (error) {
      if (error instanceof CounterOrSeatingAreaPropertyMismatchError) {
        res.status(400).json({ error: "That counter, seating area, or menu item does not belong to the current property." });
        return;
      }
      if (error instanceof InvalidModifierSelectionError) {
        res.status(400).json({ error: error.message });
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

const payCoffeeShopOrderSchema = z.object({ method: z.enum(["CASH", "CARD"]) });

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
      const order = await payCoffeeShopOrder(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (error instanceof OrderNotOpenForPaymentError) {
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
