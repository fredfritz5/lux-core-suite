import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import {
  createKitchenOrder,
  createMenuItem,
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
  assignKitchenOrder,
  InvalidMenuItemOptionsError,
  RoomPropertyMismatchError,
} from "./kitchenService.js";
import { InvalidKitchenOrderTransitionError } from "./kitchenOrderStateMachine.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, PropertyMismatchError } from "../../shared/http/propertyContext.js";

// attachPropertyContext is added per-route below (requireAuth,
// attachPropertyContext, ...), never via a bare router.use() — this
// router is mounted with no path prefix (app.use(kitchenRoutes) in
// server.ts) alongside many others, so a path-unscoped .use() here would
// run for every request that reaches this router, including ones meant
// for unrelated routers mounted later (public routes included) — see
// scopedGate.ts's header comment for the exact same landmine already
// documented and avoided elsewhere in this codebase.
const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/menu-items",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    res.json(await listMenuItems(req.auth!.tenantId, req.propertyContext?.propertyId));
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
  attachPropertyContext,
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

router.patch(
  "/menu-items/:id/availability",
  requireAuth,
  attachPropertyContext,
  requirePermission("kitchen_manage"),
  asyncHandler(async (req, res) => {
    const parsed = z.object({ available: z.boolean() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const menuItem = await setMenuItemAvailability(req.auth!.tenantId, req.params.id, parsed.data.available, req.propertyContext?.propertyId);
      res.json(menuItem);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Menu item not found" });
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
  attachPropertyContext,
  requirePermission("kitchen_menu"),
  asyncHandler(async (req, res) => {
    try {
      await deleteMenuItemOptionGroup(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Option group not found" });
        return;
      }
      throw error;
    }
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
  attachPropertyContext,
  requirePermission("kitchen_menu"),
  asyncHandler(async (req, res) => {
    try {
      await deleteMenuItemOption(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Option not found" });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/kitchen-orders",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    res.json(await listKitchenOrders(req.auth!.tenantId, req.propertyContext?.propertyId));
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
  attachPropertyContext,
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
      if (error instanceof RoomPropertyMismatchError) {
        res.status(400).json({ error: error.message });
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
    requirePermission("kitchen_manage"),
    asyncHandler(async (req, res) => {
      try {
        const order = await transition(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
        res.json(order);
      } catch (error) {
        if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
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

const assignKitchenOrderSchema = z.object({ assignedToUserId: z.string().min(1).nullable() });

router.patch(
  "/kitchen-orders/:id/assign",
  requireAuth,
  attachPropertyContext,
  requirePermission("kitchen_manage"),
  asyncHandler(async (req, res) => {
    const parsed = assignKitchenOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await assignKitchenOrder(req.auth!.tenantId, req.params.id, parsed.data.assignedToUserId, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Order not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
