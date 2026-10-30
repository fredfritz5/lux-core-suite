import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import {
  createKitchenOrder,
  addItemsToKitchenOrder,
  OrderNotOpenError,
  splitKitchenOrder,
  OrderNotSplittableError,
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
  payKitchenOrder,
  applyKitchenOrderDiscount,
  voidKitchenOrder,
  voidOrderItem,
  OrderItemAlreadyVoidedError,
  holdOrder,
  resumeOrder,
  OrderNotHoldableError,
  OrderNotOnHoldError,
  mergeOrders,
  OrderNotMergeableError,
  getOrderBalance,
  assignKitchenOrder,
  transferKitchenOrderTable,
  reassignKitchenOrderServer,
  InvalidMenuItemOptionsError,
  RoomPropertyMismatchError,
  TablePropertyMismatchError,
  ComboPropertyMismatchError,
  InvalidComboSelectionError,
  TableReservationMismatchError,
  OrderNotPayableError,
  OrderAlreadySettledError,
  OrderNotVoidableError,
  OrderNotTransferableError,
  InvalidPaymentAmountError,
  DiscountExceedsSubtotalError,
  DiscountAfterPaymentError,
  MpesaPhoneRequiredError,
  applyPromotionCode,
  PromotionNotFoundError,
  PromotionNotYetValidError,
  PromotionExpiredError,
  PromotionMinimumNotMetError,
  PromotionUsageLimitReachedError,
  PromotionPropertyMismatchError,
} from "./kitchenService.js";
import { env } from "../../config/env.js";
import { RequestKeyReusedError } from "../../shared/idempotency/orderRequestKey.js";
import { InvalidKitchenOrderTransitionError } from "./kitchenOrderStateMachine.js";
import {
  listKitchenStations,
  createKitchenStation,
  updateKitchenStation,
  deleteKitchenStation,
  getKitchenStationQueue,
  assignKitchenStationStaff,
  StationStaffPropertyMismatchError,
} from "./kitchenStationService.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission, requireAnyPermission, requestHasPermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";
import { requireDeliveryAccess, requireOrderAccess, requireStationAccess } from "./orderAccess.js";
import type { Resource } from "../permissions/permissionCatalog.js";

// Phase 1(b) (SEC-05 / DEC-13) — kitchen READS were authenticated-only: any login with a branch, including
// housekeeping, laundry or security, could list orders (guest names, rooms, balances). Reads now need at least one
// kitchen/restaurant order key. Every key listed here was already held by the roles that legitimately read.
const KITCHEN_READ: Resource[] = [
  "kitchen_orders",
  "kitchen_manage",
  "kitchen_menu",
  "restaurant.orders.take",
  "restaurant.orders.settle",
  "kitchen.orders.progress",
  "restaurant.tables.view",
];
// Stations and their queues are kitchen information: order takers / hosts have no business there.
const KITCHEN_STATION_READ: Resource[] = ["kitchen_orders", "kitchen_manage", "kitchen_menu", "kitchen.orders.progress"];
// Who may SEE every order of the branch: the kitchen (queue), cashiers (bills) and supervisors. A login that holds only the
// narrow order-taking key (the Waiter) sees only the orders it took: other employees' guests, rooms and totals are not its business.
const SEE_ALL_ORDERS: Resource[] = ["kitchen_orders", "kitchen_manage", "kitchen_menu", "kitchen.orders.progress", "restaurant.orders.settle"];
// Supervisory authority over ANY order (everything else is own-order / own-station).
const ANY_ORDER: Resource[] = ["kitchen_manage"];
// Hold/resume of ANY order was always allowed to kitchen_orders holders: keep that, so only the narrow waiter key is own-order-limited.
const HOLD_ANY_ORDER: Resource[] = ["kitchen_manage", "kitchen_orders"];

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

// Restaurant Business Unit Program, Phase 5 (kitchen station routing).
router.get(
  "/kitchen-stations",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission(...KITCHEN_STATION_READ),
  asyncHandler(async (req, res) => {
    res.json(await listKitchenStations(req.auth!.tenantId, req.propertyContext?.propertyId));
  }),
);

const createKitchenStationSchema = z.object({ name: z.string().min(1), displayOrder: z.coerce.number().int().optional() });

router.post(
  "/kitchen-stations",
  requireAuth,
  attachPropertyContext,
  requirePermission("kitchen_menu"),
  asyncHandler(async (req, res) => {
    const parsed = createKitchenStationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    res.status(201).json(await createKitchenStation(req.auth!.tenantId, propertyId, parsed.data));
  }),
);

const updateKitchenStationSchema = z.object({ name: z.string().min(1).optional(), isActive: z.boolean().optional(), displayOrder: z.coerce.number().int().optional() });

router.patch(
  "/kitchen-stations/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("kitchen_menu"),
  asyncHandler(async (req, res) => {
    const parsed = updateKitchenStationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      res.json(await updateKitchenStation(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId));
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Station not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/kitchen-stations/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("kitchen_menu"),
  asyncHandler(async (req, res) => {
    try {
      await deleteKitchenStation(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Station not found" });
        return;
      }
      throw error;
    }
  }),
);

const assignStationStaffSchema = z.object({ staffId: z.string().min(1).nullable() });

router.patch(
  "/kitchen-stations/:id/staff",
  requireAuth,
  attachPropertyContext,
  requirePermission("kitchen_menu"),
  asyncHandler(async (req, res) => {
    const parsed = assignStationStaffSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const station = await assignKitchenStationStaff(req.auth!.tenantId, req.params.id, parsed.data.staffId, req.propertyContext?.propertyId);
      res.json(station);
    } catch (error) {
      if (error instanceof StationStaffPropertyMismatchError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Station or staff member not found" });
        return;
      }
      throw error;
    }
  }),
);

// Restaurant Business Unit Program gap-closure — station data (see
// KitchenOrderItem.stationId's own schema comment) was already real but
// nothing ever read it back grouped by station; this is the kitchen
// display a cook at one station actually uses.
router.get(
  "/kitchen-stations/:id/queue",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission(...KITCHEN_STATION_READ),
  asyncHandler(async (req, res) => {
    try {
      res.json(await getKitchenStationQueue(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId));
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Station not found" });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/menu-items",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission(...KITCHEN_READ),
  asyncHandler(async (req, res) => {
    res.json(await listMenuItems(req.auth!.tenantId, req.propertyContext?.propertyId));
  }),
);

// Phase D2 (Restaurant/Kitchen unification) — menu item *creation* now
// happens exclusively through /restaurant/menu-items (restaurantMenuRoutes.ts),
// which requires a real categoryId; there is no longer a separate,
// category-enum "quick add" here. Availability toggling and option-group
// management stay — both are genuinely used from the order-taking view.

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
  attachPropertyContext,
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
    try {
      const group = await createMenuItemOptionGroup(req.auth!.tenantId, parsed.data, req.propertyContext?.propertyId);
      res.status(201).json(group);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Menu item not found" });
        return;
      }
      throw error;
    }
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
  attachPropertyContext,
  requirePermission("kitchen_menu"),
  asyncHandler(async (req, res) => {
    const parsed = createOptionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const option = await createMenuItemOption(req.auth!.tenantId, parsed.data, req.propertyContext?.propertyId);
      res.status(201).json(option);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Option group not found" });
        return;
      }
      throw error;
    }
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
  requireAnyPermission(...KITCHEN_READ),
  asyncHandler(async (req, res) => {
    let seeAll = false;
    for (const key of SEE_ALL_ORDERS) if (await requestHasPermission(req, key)) seeAll = true;
    if (seeAll) {
      res.json(await listKitchenOrders(req.auth!.tenantId, req.propertyContext?.propertyId, undefined, req.query.open === "1"));
      return;
    }
    const staffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
    res.json(staffId ? await listKitchenOrders(req.auth!.tenantId, req.propertyContext?.propertyId, staffId, req.query.open === "1") : []);
  }),
);

// Exactly one of menuItemId/comboId — validated in
// kitchenService.resolveOrderItemsData, not here (zod's own "exactly one
// of" isn't worth the schema complexity for two fields already
// re-checked service-side). Shared by both createKitchenOrderSchema (an
// order's first round) and addKitchenOrderItemsSchema (a later round on
// the same tab) — the exact same line shape either way.
const kitchenOrderItemLineSchema = z.object({
  menuItemId: z.string().optional(),
  comboId: z.string().optional(),
  variantId: z.string().optional(),
  quantity: z.coerce.number().int().positive(),
  optionIds: z.array(z.string()).optional(),
  comboSelections: z.array(z.object({ choiceGroupId: z.string(), itemId: z.string() })).optional(),
});

const createKitchenOrderSchema = z.object({
  propertyId: z.string(),
  roomId: z.string().optional(),
  restaurantTableId: z.string().optional(),
  // Only meaningful when neither roomId nor restaurantTableId is set —
  // see kitchenService.createKitchenOrder's own comment.
  orderType: z.enum(["TAKEAWAY", "COUNTER"]).optional(),
  guestName: z.string().min(1),
  guestPhone: z.string().min(1).optional(),
  tableReservationId: z.string().min(1).optional(),
  // P4-01 - idempotency key from the Order Pad; the same key always returns the same order.
  clientRequestId: z.string().min(8).max(100).optional(),
  notes: z.string().optional(),
  items: z.array(kitchenOrderItemLineSchema).min(1),
});

router.post(
  "/kitchen-orders",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.orders.take"),
  asyncHandler(async (req, res) => {
    const parsed = createKitchenOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      // Pattern A staff attribution (Phase D3.1) — the acting staff member
      // is resolved from the logged-in User, not trusted from the client,
      // same as barOrderRoutes.ts's own createBarOrder call.
      const takenByStaffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const order = await createKitchenOrder(req.auth!.tenantId, { ...parsed.data, takenByStaffId });
      res.status(201).json(order);
    } catch (error) {
      if (error instanceof InvalidMenuItemOptionsError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (
        error instanceof RoomPropertyMismatchError ||
        error instanceof TablePropertyMismatchError ||
        error instanceof ComboPropertyMismatchError ||
        error instanceof InvalidComboSelectionError ||
        error instanceof TableReservationMismatchError
      ) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

// Restaurant Business Unit Program — a "tab": more items on an order
// that's already open, instead of a whole new separate order for a
// second round. See kitchenService.addItemsToKitchenOrder's own comment
// for why an already-READY/DELIVERED order goes back to PENDING.
const addKitchenOrderItemsSchema = z.object({ items: z.array(kitchenOrderItemLineSchema).min(1), clientRequestId: z.string().min(8).max(100).optional() });

router.post(
  "/kitchen-orders/:id/items",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission("kitchen_manage", "restaurant.orders.take"),
  requireOrderAccess(ANY_ORDER),
  asyncHandler(async (req, res) => {
    const parsed = addKitchenOrderItemsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await addItemsToKitchenOrder(req.auth!.tenantId, req.params.id, parsed.data.items, req.propertyContext?.propertyId, parsed.data.clientRequestId);
      res.json(order);
    } catch (error) {
      if (error instanceof InvalidMenuItemOptionsError) {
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
        res.status(404).json({ error: "Order not found" });
        return;
      }
      throw error;
    }
  }),
);

function registerTransitionRoute(
  path: string,
  transition: (tenantId: string, id: string, contextPropertyId?: string) => Promise<unknown>,
  kind: "progress" | "delivered" | "cancel",
) {
  const gate =
    kind === "progress"
      ? [requirePermission("kitchen.orders.progress"), requireStationAccess(ANY_ORDER)]
      : kind === "delivered"
        ? [requireAnyPermission("kitchen.orders.progress", "restaurant.orders.take"), requireDeliveryAccess(ANY_ORDER, "kitchen.orders.progress")]
        : [requireAnyPermission("kitchen_manage", "restaurant.orders.take"), requireOrderAccess(ANY_ORDER)];
  router.patch(
    path,
    requireAuth,
    attachPropertyContext,
    ...gate,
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

const splitKitchenOrderSchema = z.object({ itemIds: z.array(z.string().min(1)).min(1) });

router.patch(
  "/kitchen-orders/:id/split",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.orders.settle"),
  asyncHandler(async (req, res) => {
    const parsed = splitKitchenOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const result = await splitKitchenOrder(req.auth!.tenantId, req.params.id, parsed.data.itemIds, req.propertyContext?.propertyId);
      res.json(result);
    } catch (error) {
      if (error instanceof OrderNotSplittableError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Order not found" });
        return;
      }
      throw error;
    }
  }),
);

registerTransitionRoute("/kitchen-orders/:id/start-preparing", startPreparing, "progress");
registerTransitionRoute("/kitchen-orders/:id/mark-ready", markReady, "progress");
registerTransitionRoute("/kitchen-orders/:id/mark-delivered", markDelivered, "delivered");
registerTransitionRoute("/kitchen-orders/:id/cancel", cancelOrder, "cancel");

router.get(
  "/kitchen-orders/:id/balance",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission(...KITCHEN_READ),
  requireOrderAccess(SEE_ALL_ORDERS),
  asyncHandler(async (req, res) => {
    try {
      res.json(await getOrderBalance(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId));
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Order not found" });
        return;
      }
      throw error;
    }
  }),
);

// Restaurant Business Unit Program, Phase 3 (POS lifecycle) — applied
// once to the whole bill (order-level), never re-appliable per split
// payment — see applyKitchenOrderDiscount's own comment.
const applyDiscountSchema = z.object({ discountAmount: z.coerce.number().nonnegative(), discountReason: z.string().optional() });

router.patch(
  "/kitchen-orders/:id/discount",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission("kitchen_manage", "restaurant.pos.discount"),
  asyncHandler(async (req, res) => {
    const parsed = applyDiscountSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const discountedByStaffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const order = await applyKitchenOrderDiscount(req.auth!.tenantId, req.params.id, { ...parsed.data, discountedByStaffId }, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (error instanceof DiscountExceedsSubtotalError || error instanceof DiscountAfterPaymentError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Order not found" });
        return;
      }
      throw error;
    }
  }),
);

const applyPromoCodeSchema = z.object({ code: z.string().min(1) });

router.patch(
  "/kitchen-orders/:id/apply-promo",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission("kitchen_manage", "restaurant.pos.discount"),
  asyncHandler(async (req, res) => {
    const parsed = applyPromoCodeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await applyPromotionCode(req.auth!.tenantId, req.params.id, parsed.data.code, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (
        error instanceof DiscountAfterPaymentError ||
        error instanceof PromotionNotFoundError ||
        error instanceof PromotionNotYetValidError ||
        error instanceof PromotionExpiredError ||
        error instanceof PromotionMinimumNotMetError ||
        error instanceof PromotionUsageLimitReachedError ||
        error instanceof PromotionPropertyMismatchError
      ) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Order not found" });
        return;
      }
      throw error;
    }
  }),
);

// Phase D2 (Restaurant/Kitchen unification) — settles a walk-in/dine-in
// order (no reservation involved) directly, the same "Master POS" pattern
// bar/orders/:id/pay already established. Phase 3 (POS lifecycle) — amount
// is now optional (omitted = pay the full remaining balance) so the same
// route also supports split/partial payment.
const payKitchenOrderSchema = z.object({
  method: z.enum(["CASH", "CARD", "MPESA"]),
  amount: z.coerce.number().positive().optional(),
  // Required only for MPESA — validated in kitchenService.payKitchenOrder
  // (MpesaPhoneRequiredError), not here, matching how the other
  // method-conditional fields on this schema already work.
  phoneNumber: z.string().regex(/^254\d{9}$/, "Phone number must be in format 2547XXXXXXXX").optional(),
  // P4-04 - idempotency key from the cashier screen: a repeat of the same key never collects twice.
  clientRequestId: z.string().min(8).max(100).optional(),
});

router.patch(
  "/kitchen-orders/:id/pay",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.orders.settle"),
  asyncHandler(async (req, res) => {
    const parsed = payKitchenOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await payKitchenOrder(
        req.auth!.tenantId,
        req.params.id,
        { ...parsed.data, callbackBaseUrl: env.mpesa.callbackBaseUrl },
        req.propertyContext?.propertyId,
      );
      res.json(order);
    } catch (error) {
      if (
        error instanceof OrderNotPayableError ||
        error instanceof OrderAlreadySettledError ||
        error instanceof InvalidPaymentAmountError ||
        error instanceof MpesaPhoneRequiredError
      ) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Order not found" });
        return;
      }
      throw error;
    }
  }),
);

// Restaurant Business Unit Program, Phase 3 (POS lifecycle) — a reversal
// distinct from cancel; see voidKitchenOrder's own comment.
const voidKitchenOrderSchema = z.object({ reason: z.string().optional() });

router.patch(
  "/kitchen-orders/:id/void",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission("kitchen_manage", "restaurant.pos.void"),
  asyncHandler(async (req, res) => {
    const parsed = voidKitchenOrderSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const voidedByStaffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const order = await voidKitchenOrder(req.auth!.tenantId, req.params.id, { ...parsed.data, voidedByStaffId }, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (error instanceof OrderNotVoidableError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Order not found" });
        return;
      }
      throw error;
    }
  }),
);

const voidOrderItemSchema = z.object({ reason: z.string().optional() });

router.patch(
  "/kitchen-orders/:id/items/:itemId/void",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission("kitchen_manage", "restaurant.pos.void"),
  asyncHandler(async (req, res) => {
    const parsed = voidOrderItemSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const voidedByStaffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const item = await voidOrderItem(req.auth!.tenantId, req.params.id, req.params.itemId, { ...parsed.data, voidedByStaffId }, req.propertyContext?.propertyId);
      res.json(item);
    } catch (error) {
      if (error instanceof OrderItemAlreadyVoidedError || error instanceof DiscountAfterPaymentError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Order or line not found" });
        return;
      }
      throw error;
    }
  }),
);

const holdOrderSchema = z.object({ reason: z.string().optional() });

router.patch(
  "/kitchen-orders/:id/hold",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.orders.take"),
  requireOrderAccess(HOLD_ANY_ORDER),
  asyncHandler(async (req, res) => {
    const parsed = holdOrderSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await holdOrder(req.auth!.tenantId, req.params.id, parsed.data.reason, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (error instanceof OrderNotHoldableError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Order not found" });
        return;
      }
      throw error;
    }
  }),
);

router.patch(
  "/kitchen-orders/:id/resume",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.orders.take"),
  requireOrderAccess(HOLD_ANY_ORDER),
  asyncHandler(async (req, res) => {
    try {
      const order = await resumeOrder(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (error instanceof OrderNotOnHoldError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Order not found" });
        return;
      }
      throw error;
    }
  }),
);

const mergeOrdersSchema = z.object({ targetOrderId: z.string().min(1) });

router.patch(
  "/kitchen-orders/:id/merge",
  requireAuth,
  attachPropertyContext,
  requirePermission("kitchen_manage"),
  asyncHandler(async (req, res) => {
    const parsed = mergeOrdersSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await mergeOrders(req.auth!.tenantId, req.params.id, parsed.data.targetOrderId, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (error instanceof OrderNotMergeableError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Order not found" });
        return;
      }
      throw error;
    }
  }),
);

const assignKitchenOrderSchema = z.object({ assignedToStaffId: z.string().min(1).nullable() });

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
      const order = await assignKitchenOrder(req.auth!.tenantId, req.params.id, parsed.data.assignedToStaffId, req.propertyContext?.propertyId);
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

// Restaurant Business Unit Program, Phase 4 (table operations).
const transferTableSchema = z.object({ restaurantTableId: z.string().min(1) });

router.patch(
  "/kitchen-orders/:id/transfer-table",
  requireAuth,
  attachPropertyContext,
  requirePermission("kitchen_manage"),
  asyncHandler(async (req, res) => {
    const parsed = transferTableSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await transferKitchenOrderTable(req.auth!.tenantId, req.params.id, parsed.data.restaurantTableId, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (error instanceof OrderNotTransferableError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (error instanceof TablePropertyMismatchError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Order or table not found" });
        return;
      }
      throw error;
    }
  }),
);

const reassignServerSchema = z.object({ takenByStaffId: z.string().min(1).nullable() });

router.patch(
  "/kitchen-orders/:id/reassign-server",
  requireAuth,
  attachPropertyContext,
  requirePermission("kitchen_manage"),
  asyncHandler(async (req, res) => {
    const parsed = reassignServerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await reassignKitchenOrderServer(req.auth!.tenantId, req.params.id, parsed.data.takenByStaffId, req.propertyContext?.propertyId);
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
