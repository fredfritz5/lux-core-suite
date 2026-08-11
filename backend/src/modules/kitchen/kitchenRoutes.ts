import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import {
  createKitchenOrder,
  createMenuItem,
  updateMenuItem,
  deleteMenuItem,
  createMenuItemOption,
  createMenuItemOptionGroup,
  deleteMenuItemOption,
  deleteMenuItemOptionGroup,
  listKitchenOrders,
  listMenuItems,
  setMenuItemAvailability,
  startPreparing,
  markReady,
  markDelivered,
  cancelOrder,
  InvalidMenuItemOptionsError,
  MenuItemHasOrdersError,
} from "./kitchenService.js";
import { InvalidKitchenOrderTransitionError } from "./kitchenOrderStateMachine.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";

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
  shortDescription: z.string().max(200).optional(),
  description: z.string().optional(),
  prepTimeMinutes: z.coerce.number().int().positive().optional(),
});

router.post(
  "/menu-items",
  requireAuth,
  requirePermission("kitchen_menu"),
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

const updateMenuItemSchema = createMenuItemSchema.partial();

router.patch(
  "/menu-items/:id",
  requireAuth,
  requirePermission("kitchen_menu"),
  asyncHandler(async (req, res) => {
    const parsed = updateMenuItemSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const menuItem = await updateMenuItem(req.auth!.tenantId, req.params.id, parsed.data);
    res.json(menuItem);
  }),
);

router.patch(
  "/menu-items/:id/availability",
  requireAuth,
  requirePermission("kitchen_manage"),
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

router.delete(
  "/menu-items/:id",
  requireAuth,
  requirePermission("kitchen_menu"),
  asyncHandler(async (req, res) => {
    try {
      await deleteMenuItem(req.auth!.tenantId, req.params.id);
      res.status(204).end();
    } catch (error) {
      if (error instanceof MenuItemHasOrdersError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

const createOptionGroupSchema = z.object({
  menuItemId: z.string(),
  name: z.string().min(1),
  minSelect: z.coerce.number().int().min(0).default(0),
  maxSelect: z.coerce.number().int().min(1).default(1),
});

router.post(
  "/menu-items/option-groups",
  requireAuth,
  requirePermission("kitchen_menu"),
  asyncHandler(async (req, res) => {
    const parsed = createOptionGroupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    if (parsed.data.maxSelect < parsed.data.minSelect) {
      res.status(400).json({ error: "maxSelect must be at least minSelect." });
      return;
    }
    const group = await createMenuItemOptionGroup(req.auth!.tenantId, parsed.data);
    res.status(201).json(group);
  }),
);

router.delete(
  "/menu-items/option-groups/:id",
  requireAuth,
  requirePermission("kitchen_menu"),
  asyncHandler(async (req, res) => {
    await deleteMenuItemOptionGroup(req.auth!.tenantId, req.params.id);
    res.status(204).end();
  }),
);

const createOptionSchema = z.object({
  groupId: z.string(),
  name: z.string().min(1),
  priceDelta: z.coerce.number().default(0),
});

router.post(
  "/menu-items/options",
  requireAuth,
  requirePermission("kitchen_menu"),
  asyncHandler(async (req, res) => {
    const parsed = createOptionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const option = await createMenuItemOption(req.auth!.tenantId, parsed.data);
    res.status(201).json(option);
  }),
);

router.delete(
  "/menu-items/options/:id",
  requireAuth,
  requirePermission("kitchen_menu"),
  asyncHandler(async (req, res) => {
    await deleteMenuItemOption(req.auth!.tenantId, req.params.id);
    res.status(204).end();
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
  items: z
    .array(
      z.object({
        menuItemId: z.string(),
        quantity: z.coerce.number().int().positive(),
        optionIds: z.array(z.string()).optional(),
      }),
    )
    .min(1),
});

router.post(
  "/kitchen-orders",
  requireAuth,
  requirePermission("kitchen_orders"),
  asyncHandler(async (req, res) => {
    const parsed = createKitchenOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await createKitchenOrder(req.auth!.tenantId, parsed.data);
      res.status(201).json(order);
    } catch (error) {
      if (error instanceof InvalidMenuItemOptionsError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

function registerTransitionRoute(path: string, transition: (tenantId: string, id: string) => Promise<unknown>) {
  router.patch(
    path,
    requireAuth,
    requirePermission("kitchen_manage"),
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
