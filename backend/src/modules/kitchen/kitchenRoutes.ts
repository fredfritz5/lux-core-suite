import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import {
  createKitchenOrder,
  createMenuItem,
  listKitchenOrders,
  listMenuItems,
  setMenuItemAvailability,
  startPreparing,
  markReady,
  markDelivered,
  cancelOrder,
} from "./kitchenService.js";
import { InvalidKitchenOrderTransitionError } from "./kitchenOrderStateMachine.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth, requireRole } from "../auth/authMiddleware.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/menu-items",
  requireAuth,
  asyncHandler(async (req, res) => {
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined;
    res.json(await listMenuItems(req.auth!.tenantId, propertyId));
  }),
);

const createMenuItemSchema = z.object({
  propertyId: z.string(),
  name: z.string().min(1),
  price: z.coerce.number().positive(),
  category: z.enum(["FOOD", "BEVERAGE", "OTHER"]).default("FOOD"),
});

router.post(
  "/menu-items",
  requireAuth,
  requireRole("OWNER", "GM"),
  asyncHandler(async (req, res) => {
    const parsed = createMenuItemSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const menuItem = await createMenuItem(req.auth!.tenantId, parsed.data);
    res.status(201).json(menuItem);
  }),
);

router.patch(
  "/menu-items/:id/availability",
  requireAuth,
  requireRole("OWNER", "GM", "KITCHEN"),
  asyncHandler(async (req, res) => {
    const parsed = z.object({ available: z.boolean() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const menuItem = await setMenuItemAvailability(req.auth!.tenantId, req.params.id, parsed.data.available);
    res.json(menuItem);
  }),
);

router.get(
  "/kitchen-orders",
  requireAuth,
  asyncHandler(async (req, res) => {
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined;
    res.json(await listKitchenOrders(req.auth!.tenantId, propertyId));
  }),
);

const createKitchenOrderSchema = z.object({
  propertyId: z.string(),
  roomId: z.string().optional(),
  guestName: z.string().min(1),
  notes: z.string().optional(),
  items: z.array(z.object({ menuItemId: z.string(), quantity: z.coerce.number().int().positive() })).min(1),
});

router.post(
  "/kitchen-orders",
  requireAuth,
  requireRole("OWNER", "GM", "FRONT_DESK", "KITCHEN"),
  asyncHandler(async (req, res) => {
    const parsed = createKitchenOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const order = await createKitchenOrder(req.auth!.tenantId, parsed.data);
    res.status(201).json(order);
  }),
);

function registerTransitionRoute(path: string, transition: (tenantId: string, id: string) => Promise<unknown>) {
  router.patch(
    path,
    requireAuth,
    requireRole("OWNER", "GM", "KITCHEN"),
    asyncHandler(async (req, res) => {
      try {
        const order = await transition(req.auth!.tenantId, req.params.id);
        res.json(order);
      } catch (error) {
        if (isNotFoundError(error)) {
          res.status(404).json({ error: "Order not found" });
          return;
        }
        if (error instanceof InvalidKitchenOrderTransitionError) {
          res.status(409).json({ error: error.message });
          return;
        }
        throw error;
      }
    }),
  );
}

registerTransitionRoute("/kitchen-orders/:id/start-preparing", startPreparing);
registerTransitionRoute("/kitchen-orders/:id/mark-ready", markReady);
registerTransitionRoute("/kitchen-orders/:id/mark-delivered", markDelivered);
registerTransitionRoute("/kitchen-orders/:id/cancel", cancelOrder);

export default router;
