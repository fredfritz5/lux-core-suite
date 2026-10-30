import { adoptNewOrderCharge, resolveChargeableStay } from "../roomCharges/roomChargeService.js";
import { getRequestContext } from "../../shared/audit/requestContext.js";
import { assertVoidRefundsNotGated } from "../approvals/approvalGate.js";
import { recordRefundNoteIfReceipted } from "../receipts/receiptService.js";
import { KitchenOrderStatus, Prisma, type KitchenOrderType } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { publishEvent } from "../../shared/events/outbox.js";
import { claimOrderRequestKey } from "../../shared/idempotency/orderRequestKey.js";
import { assertValidKitchenOrderTransition, InvalidKitchenOrderTransitionError } from "./kitchenOrderStateMachine.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { recordGenericPayment, initiateGatewayPayment } from "../payments/paymentService.js";
import { registerOrderSettlementHandler } from "../payments/orderSettlementRegistry.js";
import { getConfig } from "../businessUnits/businessUnitService.js";
import { resolveItemNameAndPrice } from "../pricing/polymorphicItem.js";
import { recordMovement } from "../inventory/inventoryService.js";
import { findOrCreateGuest } from "../guests/guestService.js";

export class InvalidMenuItemOptionsError extends Error {}

export class InvalidComboSelectionError extends Error {}

// Phase 2 (Restaurant Business Unit Program) — same shape as
// RoomPropertyMismatchError, for a combo whose Combo.propertyId doesn't
// match the order's own property.
export class ComboPropertyMismatchError extends Error {
  constructor(comboId: string, propertyId: string) {
    super(`Combo ${comboId} does not belong to property ${propertyId}`);
  }
}

// Phase D1.2 — same shape as reservationService.ts's RoomPropertyMismatchError:
// a client-supplied propertyId/roomId pair that don't agree with each
// other is an input error (400), distinct from PropertyMismatchError's
// object-level "this record belongs to a different property than the one
// you're currently operating in" (404) — the two aren't the same failure
// and shouldn't share a status code.
export class RoomPropertyMismatchError extends Error {
  constructor(roomId: string, propertyId: string) {
    super(`Room ${roomId} does not belong to property ${propertyId}`);
  }
}

// Phase D2 (Restaurant/Kitchen unification) — same shape as
// RoomPropertyMismatchError, for the new restaurantTableId field.
export class TablePropertyMismatchError extends Error {
  constructor(tableId: string, propertyId: string) {
    super(`Table ${tableId} does not belong to property ${propertyId}`);
  }
}

// Restaurant Business Unit Program, Phase 12 — the table reservation
// being seated must actually be for the table this order is being placed
// at, and must still be CONFIRMED (not already seated/cancelled/no-show
// elsewhere) — otherwise this order and that reservation's own record
// would silently disagree about which table/party this is.
export class TableReservationMismatchError extends Error {
  constructor(reservationId: string) {
    super(`Reservation ${reservationId} is not a confirmed reservation for this table.`);
  }
}

export class OrderNotPayableError extends Error {
  constructor() {
    super("Only a walk-in/dine-in order that has been delivered can be paid this way. A room-linked order is settled through the room folio at checkout instead.");
  }
}

export async function listMenuItems(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.menuItem.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: {
        category: { select: { id: true, name: true } },
        station: { select: { id: true, name: true } },
        optionGroups: { include: { options: { orderBy: { createdAt: "asc" } } }, orderBy: { createdAt: "asc" } },
      },
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
    }),
  );
}

export async function setMenuItemAvailability(tenantId: string, menuItemId: string, available: boolean, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const menuItem = await tx.menuItem.findUniqueOrThrow({ where: { id: menuItemId }, select: { propertyId: true } });
    assertPropertyContextMatch(menuItem.propertyId, contextPropertyId);
    return tx.menuItem.update({ where: { id: menuItemId }, data: { available } });
  });
}

export async function createMenuItemOptionGroup(
  tenantId: string,
  input: { menuItemId: string; name: string; minSelect: number; maxSelect: number },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    // Phase 1(b): the target menu item must belong to the authorized branch (it used to be accepted unchecked).
    const item = await tx.menuItem.findUniqueOrThrow({ where: { id: input.menuItemId }, select: { propertyId: true } });
    assertPropertyContextMatch(item.propertyId, contextPropertyId);
    return tx.menuItemOptionGroup.create({ data: { tenantId, ...input }, include: { options: true } });
  });
}

export async function deleteMenuItemOptionGroup(tenantId: string, groupId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const group = await tx.menuItemOptionGroup.findUniqueOrThrow({ where: { id: groupId }, include: { menuItem: { select: { propertyId: true } } } });
    assertPropertyContextMatch(group.menuItem.propertyId, contextPropertyId);
    await tx.menuItemOption.deleteMany({ where: { groupId } });
    return tx.menuItemOptionGroup.delete({ where: { id: groupId } });
  });
}

export async function createMenuItemOption(
  tenantId: string,
  input: { groupId: string; name: string; priceDelta: number },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const group = await tx.menuItemOptionGroup.findUniqueOrThrow({ where: { id: input.groupId }, include: { menuItem: { select: { propertyId: true } } } });
    assertPropertyContextMatch(group.menuItem.propertyId, contextPropertyId);
    return tx.menuItemOption.create({ data: { tenantId, ...input } });
  });
}

export async function deleteMenuItemOption(tenantId: string, optionId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const option = await tx.menuItemOption.findUniqueOrThrow({
      where: { id: optionId },
      include: { group: { include: { menuItem: { select: { propertyId: true } } } } },
    });
    assertPropertyContextMatch(option.group.menuItem.propertyId, contextPropertyId);
    return tx.menuItemOption.delete({ where: { id: optionId } });
  });
}

// openOnly (Phase 5): the polling screens only need orders still in play. Without it the list grew with every order ever taken and was
// re-sent on every poll; the unfiltered list is now also capped (newest 1000) so no screen can pull an unbounded table.
export async function listKitchenOrders(tenantId: string, propertyId?: string, takenByStaffId?: string, openOnly = false) {
  return withTenant(tenantId, (tx) =>
    tx.kitchenOrder.findMany({
      // takenByStaffId: Phase 1(b) — a login that may only see its own orders (the Waiter) is limited to the orders it took.
      where: { ...(propertyId ? { propertyId } : {}), ...(takenByStaffId ? { takenByStaffId } : {}), ...(openOnly ? { status: { in: ["PENDING", "PREPARING", "READY", "DELIVERED"] } } : {}) },
      take: 1000,
      include: {
        room: true,
        restaurantTable: { select: { id: true, name: true } },
        guest: { select: { id: true, name: true, phone: true } },
        tableReservation: { select: { id: true, startsAt: true, partySize: true } },
        items: {
          include: {
            menuItem: true,
            options: true,
            combo: { select: { id: true, name: true } },
            comboSelections: true,
            ingredientConsumptions: { where: { reversedAt: null } },
          },
        },
        takenByStaff: { select: { id: true, fullName: true } },
        assignedToStaff: { select: { id: true, fullName: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
  );
}

interface CreateKitchenOrderItemInput {
  // Exactly one of menuItemId/comboId — validated in createKitchenOrder,
  // not the type system (mirrors the schema's own comment on
  // KitchenOrderItem for why this can't be enforced more strongly here).
  menuItemId?: string;
  comboId?: string;
  quantity: number;
  optionIds?: string[];
  variantId?: string;
  // Required only when the combo has at least one choice group (e.g.
  // "Soda OR Juice") — one entry per choiceGroupId, naming which
  // alternative was picked. A combo with only fixed components needs none.
  comboSelections?: { choiceGroupId: string; itemId: string }[];
}

interface CreateKitchenOrderInput {
  propertyId: string;
  // P4-01 - optional client-generated idempotency key (see createKitchenOrder).
  clientRequestId?: string;
  roomId?: string;
  restaurantTableId?: string;
  // Only meaningful when neither roomId nor restaurantTableId is set —
  // those two cases are always ROOM_SERVICE/DINE_IN respectively (see
  // createKitchenOrder), never ambiguous. Defaults to COUNTER, matching
  // the walk-in-consumed-on-site behavior this exact input shape already
  // had before orderType existed as an explicit field.
  orderType?: "TAKEAWAY" | "COUNTER";
  guestName: string;
  // Restaurant Business Unit Program, Phase 12 — optional. When given,
  // resolves (or creates) a Guest via the same findOrCreateGuest helper
  // Accommodation's own booking flow uses, so a repeat customer is
  // recognized across visits instead of every order being an anonymous
  // guestName string. Omitted entirely (the default) keeps a pure
  // walk-in exactly as it behaved before this field existed.
  guestPhone?: string;
  // Seating a party that already had a CONFIRMED table reservation —
  // validated against restaurantTableId below, and auto-transitions that
  // reservation to SEATED once this order is created.
  tableReservationId?: string;
  // Phase 6 gap-closure (2026-08-31) — see barOrderService.ts's matching
  // field comment: lets a caller that already knows the exact
  // reservation (the guest portal) say so directly instead of falling
  // back to "whichever reservation currently has this room checked in,"
  // which mis-attributes the order when a room briefly has two
  // CHECKED_IN reservations at once.
  reservationId?: string;
  notes?: string;
  takenByStaffId?: string;
  items: CreateKitchenOrderItemInput[];
}

// Resolves one combo order-line into a KitchenOrderItem create payload:
// validates the combo belongs to this property, resolves every fixed
// component plus one selection per choice group, and snapshots each
// resolved item's/variant's current name (KitchenOrderItemComboSelection
// rows) — the same "snapshot at order time, never a live join later"
// convention every other price/name field in this codebase already
// follows.
async function buildComboLine(
  tx: Prisma.TransactionClient,
  tenantId: string,
  orderPropertyId: string,
  item: CreateKitchenOrderItemInput,
) {
  const combo = await tx.combo.findUniqueOrThrow({
    where: { id: item.comboId! },
    include: { components: true },
  });
  if (combo.propertyId !== orderPropertyId) {
    throw new ComboPropertyMismatchError(item.comboId!, orderPropertyId);
  }

  const fixed = combo.components.filter((c) => !c.choiceGroupId);
  const choiceGroupIds = [...new Set(combo.components.filter((c) => c.choiceGroupId).map((c) => c.choiceGroupId!))];

  const resolvedComponents = [...fixed];
  for (const groupId of choiceGroupIds) {
    const alternatives = combo.components.filter((c) => c.choiceGroupId === groupId);
    const selection = (item.comboSelections ?? []).find((s) => s.choiceGroupId === groupId);
    if (!selection) {
      throw new InvalidComboSelectionError(`"${combo.name}" requires a selection for one of its choice groups.`);
    }
    const chosen = alternatives.find((a) => a.itemId === selection.itemId);
    if (!chosen) {
      throw new InvalidComboSelectionError(`"${selection.itemId}" is not a valid choice for "${combo.name}".`);
    }
    resolvedComponents.push(chosen);
  }

  const comboSelections = await Promise.all(
    resolvedComponents.map(async (c) => {
      const { name } = await resolveItemNameAndPrice(tx, c.itemType, c.itemId);
      const variant = c.variantId ? await tx.itemVariant.findUnique({ where: { id: c.variantId }, select: { name: true } }) : null;
      return {
        tenantId,
        itemType: c.itemType,
        itemId: c.itemId,
        itemName: name,
        variantId: c.variantId,
        variantName: variant?.name,
        quantity: c.quantity,
      };
    }),
  );

  return {
    tenantId,
    comboId: combo.id,
    comboName: combo.name,
    quantity: item.quantity,
    unitPrice: combo.price,
    comboSelections: { create: comboSelections },
  };
}

// Restaurant Business Unit Program, Phase 11 (inventory/recipe
// integration) — deducts every RecipeIngredient defined for a plain
// menu-item line (never a combo line — see RecipeIngredient's schema
// comment for why that's deferred), writing through inventoryService's
// own recordMovement choke point inside this same order-creation
// transaction so a failed order write can never leave stock silently
// deducted. An item with no recipe defined is a total no-op — this is
// purely opt-in, so every tenant that never sets up recipes sees zero
// behavior change. Each deduction is also snapshotted as a
// KitchenOrderItemConsumption row so cancelOrder/voidKitchenOrder can
// reverse exactly what was taken, even if the recipe itself changes
// later.
async function consumeRecipeIngredientsForOrderItems(
  tx: Prisma.TransactionClient,
  tenantId: string,
  propertyId: string,
  orderId: string,
  items: { id: string; menuItemId: string | null; quantity: number }[],
) {
  for (const item of items) {
    if (!item.menuItemId) continue;
    const recipe = await tx.recipeIngredient.findMany({ where: { tenantId, itemType: "menu_item", itemId: item.menuItemId } });
    for (const line of recipe) {
      const quantityConsumed = Number(line.quantityPerUnit) * item.quantity;
      const updated = await recordMovement(
        tx,
        tenantId,
        line.inventoryItemId,
        "CONSUMED",
        -quantityConsumed,
        { department: "KITCHEN", note: "Recipe consumption: Kitchen Order" },
        propertyId,
      );
      await tx.kitchenOrderItemConsumption.create({
        data: {
          tenantId,
          kitchenOrderId: orderId,
          kitchenOrderItemId: item.id,
          inventoryItemId: line.inventoryItemId,
          inventoryItemName: updated.name,
          unit: updated.unit,
          quantity: quantityConsumed,
        },
      });
    }
  }
}

// Credits back every un-reversed KitchenOrderItemConsumption row for this
// order — called from cancelOrder/voidKitchenOrder, both of which reverse
// an order AFTER stock may already have been deducted at creation time.
// Uses ADJUSTED (not RECEIVED) since this is a correction — stock was
// never actually physically returned, the order simply never consumed it
// after all — the same semantic ADJUSTED already carries for a manual
// stock-count correction.
async function reverseRecipeConsumptionForOrder(tx: Prisma.TransactionClient, tenantId: string, orderId: string, propertyId: string, reason: string) {
  const consumptions = await tx.kitchenOrderItemConsumption.findMany({ where: { tenantId, kitchenOrderId: orderId, reversedAt: null } });
  for (const c of consumptions) {
    await recordMovement(tx, tenantId, c.inventoryItemId, "ADJUSTED", Number(c.quantity), { note: reason }, propertyId);
    await tx.kitchenOrderItemConsumption.update({ where: { id: c.id }, data: { reversedAt: new Date() } });
  }
}

// Snapshots the base (or variant, or combo) price and every selected
// option's name/priceDelta at order time, validating each item's
// selections against its own option groups (a required group must have
// a selection; a group can't receive more selections than its
// maxSelect) — this can't be caught by the DB schema alone, so it's
// enforced here before any row is written. Shared by createKitchenOrder
// (the order's first line items) and addItemsToKitchenOrder (a "tab" —
// more items added to an order that's already open) so the exact same
// validation/snapshot rules apply whether an item is on the order from
// the start or added later.
async function resolveOrderItemsData(
  tx: Prisma.TransactionClient,
  tenantId: string,
  propertyId: string,
  orderType: KitchenOrderType,
  items: CreateKitchenOrderItemInput[],
) {
  return Promise.all(
    items.map(async (item) => {
      if (Boolean(item.menuItemId) === Boolean(item.comboId)) {
        throw new InvalidMenuItemOptionsError("Each order line must be exactly one menu item or one combo, not both or neither.");
      }

      if (item.comboId) {
        return buildComboLine(tx, tenantId, propertyId, item);
      }

      const menuItem = await tx.menuItem.findUniqueOrThrow({
        where: { id: item.menuItemId! },
        include: { optionGroups: { include: { options: true } }, station: true },
      });

      let unitPrice = menuItem.price;
      // Restaurant Business Unit Program — a channel price level (e.g.
      // takeaway costs more than dine-in) applies only when no variant
      // was selected on this line — a variant is a deliberate guest
      // choice (Small/Medium/Large) that already fully overrides the
      // base price, so it wins outright over a channel-based one rather
      // than the two trying to compose. See MenuItemPriceOverride's own
      // schema comment.
      if (!item.variantId) {
        const priceOverride = await tx.menuItemPriceOverride.findUnique({
          where: { menuItemId_orderType: { menuItemId: item.menuItemId!, orderType } },
        });
        if (priceOverride) {
          unitPrice = priceOverride.price;
        }
      }
      let variantName: string | undefined;
      if (item.variantId) {
        const variant = await tx.itemVariant.findUniqueOrThrow({ where: { id: item.variantId } });
        if (variant.itemType !== "menu_item" || variant.itemId !== item.menuItemId) {
          throw new InvalidMenuItemOptionsError(`That variant doesn't belong to "${menuItem.name}".`);
        }
        unitPrice = variant.priceOverride;
        variantName = variant.name;
      }

      const selectedIds = new Set(item.optionIds ?? []);
      const selectedOptions: { name: string; priceDelta: number }[] = [];

      for (const group of menuItem.optionGroups) {
        const picked = group.options.filter((o) => selectedIds.has(o.id));
        if (picked.length < group.minSelect) {
          throw new InvalidMenuItemOptionsError(
            `"${menuItem.name}" requires at least ${group.minSelect} selection(s) from "${group.name}".`,
          );
        }
        if (picked.length > group.maxSelect) {
          throw new InvalidMenuItemOptionsError(
            `"${menuItem.name}" allows at most ${group.maxSelect} selection(s) from "${group.name}".`,
          );
        }
        selectedOptions.push(...picked.map((o) => ({ name: o.name, priceDelta: Number(o.priceDelta) })));
      }

      // Any selected id that didn't belong to one of this item's own
      // groups (a stale id, or one copy-pasted from a different menu
      // item) is silently ignored above rather than erroring — it never
      // gets billed since it's never added to selectedOptions.

      return {
        tenantId,
        menuItemId: item.menuItemId,
        variantId: item.variantId,
        variantName,
        stationId: menuItem.stationId,
        stationName: menuItem.station?.name,
        quantity: item.quantity,
        unitPrice,
        options: { create: selectedOptions.map((o) => ({ tenantId, ...o })) },
      };
    }),
  );
}

// P4-01 - with a clientRequestId, taking an order is idempotent: the same key always yields the SAME order, however many times
// the request is repeated (double tap, retry after a lost response, two tabs). The first call creates it; every later call,
// including one racing the first, returns it unchanged. Without a key the behaviour is exactly what it was.
const ORDER_INCLUDE = { items: { include: { menuItem: true, options: true, combo: true, comboSelections: true } } } as const;

export async function createKitchenOrder(tenantId: string, input: CreateKitchenOrderInput) {
  const key = input.clientRequestId?.trim() || undefined;
  if (key) {
    const existing = await withTenant(tenantId, (tx) => tx.kitchenOrder.findFirst({ where: { clientRequestId: key }, include: ORDER_INCLUDE }));
    if (existing) return existing;
  }
  try {
    return await createKitchenOrderOnce(tenantId, { ...input, clientRequestId: key });
  } catch (error) {
    if (key && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const winner = await withTenant(tenantId, (tx) => tx.kitchenOrder.findFirst({ where: { clientRequestId: key }, include: ORDER_INCLUDE }));
      if (winner) return winner;
    }
    throw error;
  }
}

async function createKitchenOrderOnce(tenantId: string, input: CreateKitchenOrderInput) {
  return withTenant(tenantId, async (tx) => {
    if (input.roomId) {
      const room = await tx.room.findUniqueOrThrow({ where: { id: input.roomId }, select: { propertyId: true } });
      if (room.propertyId !== input.propertyId) {
        throw new RoomPropertyMismatchError(input.roomId, input.propertyId);
      }
    }
    if (input.restaurantTableId) {
      const table = await tx.restaurantTable.findUniqueOrThrow({ where: { id: input.restaurantTableId }, select: { propertyId: true } });
      if (table.propertyId !== input.propertyId) {
        throw new TablePropertyMismatchError(input.restaurantTableId, input.propertyId);
      }
    }

    if (input.tableReservationId) {
      const tableReservation = await tx.restaurantTableReservation.findUniqueOrThrow({ where: { id: input.tableReservationId } });
      if (tableReservation.tableId !== input.restaurantTableId || tableReservation.status !== "CONFIRMED") {
        throw new TableReservationMismatchError(input.tableReservationId);
      }
    }

    const guest = input.guestPhone ? await findOrCreateGuest(tx, tenantId, { name: input.guestName, phone: input.guestPhone }) : null;

    // Attribute the charge to whichever stay is actually occupying this
    // room right now, so a checkout folio can find it directly later — no
    // reservationId at all if the room isn't currently checked in (a
    // lobby/restaurant walk-in order with no room, for instance). A
    // caller that already knows the exact reservation (reservationId
    // explicitly given — see the field's own comment) skips this
    // ambiguous lookup entirely.
    const currentStay = input.reservationId
      ? await resolveChargeableStay(tx, { tenantId, propertyId: input.propertyId, reservationId: input.reservationId, roomId: input.roomId })
      : input.roomId
        ? await tx.reservation.findFirst({
            where: { roomId: input.roomId, status: "CHECKED_IN" },
            orderBy: { checkIn: "desc" },
          })
        : null;

    // Explicit, not inferred (Phase 0 audit finding #1) — roomId/
    // restaurantTableId presence still decides ROOM_SERVICE/DINE_IN
    // unambiguously (a room-linked order can never simultaneously be a
    // dine-in table order), so only the neither-set case needs the
    // caller's own say-so. Computed before resolving items — a channel
    // price override (MenuItemPriceOverride) needs to know which
    // orderType this order actually is.
    const orderType = input.roomId ? "ROOM_SERVICE" : input.restaurantTableId ? "DINE_IN" : (input.orderType ?? "COUNTER");

    const itemsData = await resolveOrderItemsData(tx, tenantId, input.propertyId, orderType, input.items);

    const order = await tx.kitchenOrder.create({
      data: {
        tenantId,
        propertyId: input.propertyId,
        roomId: input.roomId,
        restaurantTableId: input.restaurantTableId,
        reservationId: currentStay?.id,
        guestName: input.guestName,
        guestId: guest?.id,
        tableReservationId: input.tableReservationId,
        orderType,
        notes: input.notes,
        takenByStaffId: input.takenByStaffId,
        clientRequestId: input.clientRequestId,
        items: { create: itemsData },
      },
      include: { items: { include: { menuItem: true, options: true, combo: true, comboSelections: true } } },
    });

    if (currentStay) {
      await adoptNewOrderCharge(tx, { tenantId, sourceType: "kitchen_order", sourceId: order.id, stay: { id: currentStay.id, roomId: currentStay.roomId, propertyId: input.propertyId }, actorUserId: getRequestContext()?.staff?.userId ?? null });
    }

    // A table just seated for this order is occupied now — closes the
    // "flip to OCCUPIED with no connection to an actual order" gap found
    // in the Phase 2 Restaurant audit.
    if (input.restaurantTableId) {
      await tx.restaurantTable.update({ where: { id: input.restaurantTableId }, data: { status: "OCCUPIED" } });
    }

    if (input.tableReservationId) {
      await tx.restaurantTableReservation.update({ where: { id: input.tableReservationId }, data: { status: "SEATED" } });
    }

    await consumeRecipeIngredientsForOrderItems(
      tx,
      tenantId,
      input.propertyId,
      order.id,
      order.items.map((i) => ({ id: i.id, menuItemId: i.menuItemId, quantity: i.quantity })),
    );

    return order;
  });
}

export class OrderNotOpenError extends Error {
  constructor() {
    super("Only an order that hasn't been paid, voided, or cancelled can have items added.");
  }
}

// Restaurant Business Unit Program — a "tab": a guest ordering a second
// round doesn't need a whole new separate order, they can add to the
// one already open. Reuses resolveOrderItemsData for the exact same
// validation/snapshot rules createKitchenOrder's own first-round items
// get, and consumeRecipeIngredientsForOrderItems for the new lines only
// (the original lines already consumed their stock at their own
// creation time — re-running it for them would double-deduct). Adding
// to an already-READY/DELIVERED order sends the whole ticket back to
// PENDING: this codebase tracks status per order, not per line, so
// there's no way to say "these items are ready, these new ones aren't"
// — the kitchen needs to see SOMETHING needs attention again.
export async function addItemsToKitchenOrder(
  tenantId: string,
  orderId: string,
  items: CreateKitchenOrderItemInput[],
  contextPropertyId?: string,
  // P5 3.1 - optional idempotency key: the same key never appends the same items twice (see shared/idempotency/orderRequestKey).
  clientRequestId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.kitchenOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    const key = clientRequestId?.trim();
    if (key) {
      const claim = await claimOrderRequestKey(tx, { tenantId, propertyId: order.propertyId, scope: "kitchen_order_items", orderId, key, payload: items });
      if (claim === "REPLAY") return tx.kitchenOrder.findUniqueOrThrow({ where: { id: orderId }, include: ORDER_INCLUDE });
    }
    if (order.status === "PAID" || order.status === "VOIDED" || order.status === "CANCELLED") {
      throw new OrderNotOpenError();
    }

    const existingItemIds = new Set((await tx.kitchenOrderItem.findMany({ where: { kitchenOrderId: orderId }, select: { id: true } })).map((i) => i.id));

    const itemsData = await resolveOrderItemsData(tx, tenantId, order.propertyId, order.orderType, items);
    const wasServed = order.status === "READY" || order.status === "DELIVERED";

    const updated = await tx.kitchenOrder.update({
      where: { id: orderId },
      data: {
        items: { create: itemsData },
        status: wasServed ? "PENDING" : order.status,
      },
      include: { items: { include: { menuItem: true, options: true, combo: true, comboSelections: true } } },
    });

    const newItems = updated.items.filter((i) => !existingItemIds.has(i.id));
    await consumeRecipeIngredientsForOrderItems(
      tx,
      tenantId,
      order.propertyId,
      order.id,
      newItems.map((i) => ({ id: i.id, menuItemId: i.menuItemId, quantity: i.quantity })),
    );

    return updated;
  });
}

async function transitionKitchenOrder(tenantId: string, orderId: string, to: KitchenOrderStatus, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.kitchenOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    assertValidKitchenOrderTransition(order.status, to);
    // P4-02 - compare-and-set: the change applies only if the order is STILL in the status we validated. Two kitchen workers
    // pressing the same button (or a stale screen) can no longer both "win"; the loser gets the same invalid-transition answer.
    const changed = await tx.kitchenOrder.updateMany({ where: { id: orderId, status: order.status }, data: { status: to } });
    if (changed.count !== 1) {
      const now = await tx.kitchenOrder.findUniqueOrThrow({ where: { id: orderId }, select: { status: true } });
      assertValidKitchenOrderTransition(now.status, to);
      throw new InvalidKitchenOrderTransitionError(now.status, to);
    }
    const updated = await tx.kitchenOrder.findUniqueOrThrow({ where: { id: orderId } });

    if (to === "READY") {
      const room = order.roomId ? await tx.room.findUnique({ where: { id: order.roomId } }) : null;
      await publishEvent(tx, tenantId, "kitchen_order.ready", {
        kitchenOrderId: orderId,
        guestName: order.guestName,
        roomLabel: room?.label ?? null,
        propertyId: order.propertyId,
        takenByStaffId: order.takenByStaffId ?? null,
      });
    }

    return updated;
  });
}

export const startPreparing = (tenantId: string, orderId: string, contextPropertyId?: string) =>
  transitionKitchenOrder(tenantId, orderId, "PREPARING", contextPropertyId);

export const markReady = (tenantId: string, orderId: string, contextPropertyId?: string) =>
  transitionKitchenOrder(tenantId, orderId, "READY", contextPropertyId);

export const markDelivered = (tenantId: string, orderId: string, contextPropertyId?: string) =>
  transitionKitchenOrder(tenantId, orderId, "DELIVERED", contextPropertyId);

// Not built on the generic transitionKitchenOrder helper (unlike start/
// ready/delivered) since cancelling also has to reverse any recipe-driven
// stock consumption from createKitchenOrder — the same reason
// voidKitchenOrder below already has its own bespoke implementation
// rather than using the generic helper.
export async function cancelOrder(tenantId: string, orderId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.kitchenOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    assertValidKitchenOrderTransition(order.status, "CANCELLED");
    const updated = await tx.kitchenOrder.update({ where: { id: orderId }, data: { status: "CANCELLED" } });
    await reverseRecipeConsumptionForOrder(tx, tenantId, orderId, order.propertyId, `Reversed: Kitchen Order ${orderId} cancelled`);
    return updated;
  });
}

export class OrderNotHoldableError extends Error {
  constructor() {
    super("Only a newly-taken order (not yet sent to the kitchen) can be put on hold.");
  }
}

export class OrderNotOnHoldError extends Error {
  constructor() {
    super("This order isn't on hold.");
  }
}

// EPIC 1 gap-closure — parks a ticket a waiter has started building but
// isn't ready to send to the kitchen yet (e.g. the guest is still
// deciding). Deliberately narrow: only reachable from PENDING, the state
// an order is in immediately after createKitchenOrder and before
// startPreparing has been called — an order the kitchen has already
// started on can't be "held" without confusing whoever's cooking it.
// isOnHold is a layered flag, not a status transition (see schema.prisma),
// so status itself never changes here.
export async function holdOrder(tenantId: string, orderId: string, reason: string | undefined, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.kitchenOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (order.status !== "PENDING" || order.isOnHold) {
      throw new OrderNotHoldableError();
    }
    return tx.kitchenOrder.update({ where: { id: orderId }, data: { isOnHold: true, holdReason: reason, heldAt: new Date() } });
  });
}

export async function resumeOrder(tenantId: string, orderId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.kitchenOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (!order.isOnHold) {
      throw new OrderNotOnHoldError();
    }
    return tx.kitchenOrder.update({ where: { id: orderId }, data: { isOnHold: false, holdReason: null } });
  });
}

export class OrderNotMergeableError extends Error {
  constructor() {
    super("Only two open orders (not paid, voided, or cancelled) at the same property can be merged.");
  }
}

// EPIC 1 gap-closure — folds sourceOrderId's line items into
// targetOrderId (e.g. two tables' parties decide to pay together), then
// closes the source out as CANCELLED with zero items of its own —
// mergedIntoOrderId is purely an audit trail pointing at where they went.
// Reassigning KitchenOrderItem rows directly (rather than re-creating
// them) preserves every line's own price snapshot, options, combo
// selections, and ingredient-consumption records untouched — the merge
// changes only which order a line belongs to, nothing about what was
// actually ordered or its stock impact.
export async function mergeOrders(tenantId: string, sourceOrderId: string, targetOrderId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const [source, target] = await Promise.all([
      tx.kitchenOrder.findUniqueOrThrow({ where: { id: sourceOrderId } }),
      tx.kitchenOrder.findUniqueOrThrow({ where: { id: targetOrderId } }),
    ]);
    assertPropertyContextMatch(source.propertyId, contextPropertyId);
    assertPropertyContextMatch(target.propertyId, contextPropertyId);
    const closedStatuses: KitchenOrderStatus[] = ["PAID", "VOIDED", "CANCELLED"];
    if (source.id === target.id || source.propertyId !== target.propertyId || closedStatuses.includes(source.status) || closedStatuses.includes(target.status)) {
      throw new OrderNotMergeableError();
    }

    await tx.kitchenOrderItem.updateMany({ where: { kitchenOrderId: sourceOrderId }, data: { kitchenOrderId: targetOrderId } });
    await tx.kitchenOrderItemConsumption.updateMany({ where: { kitchenOrderId: sourceOrderId }, data: { kitchenOrderId: targetOrderId } });
    await tx.kitchenOrder.update({ where: { id: sourceOrderId }, data: { status: "CANCELLED", mergedIntoOrderId: targetOrderId } });

    return tx.kitchenOrder.findUniqueOrThrow({
      where: { id: targetOrderId },
      include: { items: { include: { menuItem: true, options: true, combo: true, comboSelections: true } } },
    });
  });
}

// Phase D2 (Restaurant/Kitchen unification) — settles a walk-in/dine-in
// order directly through the generalized Payment model, the same "Master
// POS" pattern barOrderService.payBarOrder established. Deliberately
// restricted to DELIVERED, no-reservation orders: a room-linked order is
// always settled through the room folio at checkout instead, never here —
// paying it this way would double-charge the guest.
export class DiscountExceedsSubtotalError extends Error {
  constructor() {
    super("The discount can't be more than the order's subtotal.");
  }
}

export class DiscountAfterPaymentError extends Error {
  constructor() {
    super("A discount can only be applied before the first payment on this order.");
  }
}

export class InvalidPaymentAmountError extends Error {
  constructor() {
    super("The payment amount must be greater than zero.");
  }
}

export class OrderAlreadySettledError extends Error {
  constructor() {
    super("This order has already been paid in full.");
  }
}

export class OrderNotVoidableError extends Error {
  constructor() {
    super("Only a delivered or paid order can be voided.");
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100;

// The bill's totals, computed fresh from the order's own items/discount
// every time (never stored redundantly on the order itself, unlike
// discountAmount which IS stored since it's a manager decision, not a
// derived number) — subtotal, tax, and service charge all follow
// directly from items + discount + live settings, so recomputing is both
// cheap and guarantees they can never drift out of sync with the order's
// actual line items. totalPaid sums every COMPLETED (never REFUNDED)
// Payment recorded against this order, so a split/partial payment history
// is reflected correctly.
async function getKitchenOrderBalance(tx: Prisma.TransactionClient, tenantId: string, orderId: string) {
  const order = await tx.kitchenOrder.findUniqueOrThrow({
    where: { id: orderId },
    // menuItem's categoryId is only needed for a CATEGORY-scoped promo
    // code's own matching logic (applyPromotionCode below) — cheap
    // enough to always include rather than a second query just for that.
    include: { items: { include: { options: true, menuItem: { select: { categoryId: true } } } } },
  });

  // Bug found in the Phase 2 Restaurant audit: this used to sum
  // item.unitPrice alone, silently dropping every selected option's
  // priceDelta from the amount actually charged — a guest who added a
  // paid modifier and paid at the table was undercharged. Same
  // convention as folioService.getReservationFolio and
  // coffeeShopOrderService.payCoffeeShopOrder, both of which already
  // included option/modifier deltas correctly.
  // EPIC 1 gap-closure — a voided line contributes nothing, same as if it
  // were never ordered at all.
  const subtotal = order.items.reduce((sum, item) => {
    if (item.voidedAt) return sum;
    const optionsTotal = item.options.reduce((s, o) => s + Number(o.priceDelta), 0);
    return sum + (Number(item.unitPrice) + optionsTotal) * item.quantity;
  }, 0);

  const discountAmount = Number(order.discountAmount);

  // Tax/service-charge rates come from this tenant's Restaurant settings
  // (dashboard.restaurant.settings.tsx) — captured there since D2 but
  // never actually applied anywhere until now (Phase 0 audit finding #7).
  // Read tenant-wide (no propertyId), matching exactly how
  // businessUnitRoutes.ts's GET/PATCH /business-units/:id/config itself
  // reads and writes this settings bag today — that route has no
  // property scoping at all, so looking it up per-property here would
  // just never find what the settings page actually saved.
  const settings = (await getConfig(tenantId, "restaurant")) ?? {};
  const taxRatePercent = Number(settings.taxRatePercent) || 0;
  const serviceChargePercent = Number(settings.serviceChargePercent) || 0;
  const taxableBase = subtotal - discountAmount;
  const taxAmount = round2(taxableBase * (taxRatePercent / 100));
  const serviceChargeAmount = round2(taxableBase * (serviceChargePercent / 100));
  const totalDue = round2(taxableBase + taxAmount + serviceChargeAmount);

  const payments = await tx.payment.findMany({
    where: { referenceType: "kitchen_order", referenceId: orderId, status: "COMPLETED" },
  });
  const totalPaid = round2(payments.reduce((sum, p) => sum + Number(p.amount), 0));

  return { order, subtotal: round2(subtotal), discountAmount, taxAmount, serviceChargeAmount, totalDue, totalPaid, balance: round2(totalDue - totalPaid) };
}

// P4-04 - the live totals of many orders in ONE transaction (the cashier's bill list). Calling getOrderBalance once per order opened
// a transaction per order on every poll and could exceed the 5 s transaction limit on a busy branch.
export async function getOrderBalances(tenantId: string, orderIds: string[], contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const out = new Map<string, { totalDue: number; totalPaid: number; balance: number }>();
    for (const id of orderIds) {
      const r = await getKitchenOrderBalance(tx, tenantId, id);
      assertPropertyContextMatch(r.order.propertyId, contextPropertyId);
      out.set(id, { totalDue: r.totalDue, totalPaid: round2(r.totalDue - r.balance), balance: r.balance });
    }
    return out;
  });
}

export async function getOrderBalance(tenantId: string, orderId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const result = await getKitchenOrderBalance(tx, tenantId, orderId);
    assertPropertyContextMatch(result.order.propertyId, contextPropertyId);
    const { order, ...balance } = result;
    return balance;
  });
}

// Restaurant Business Unit Program, Phase 3 (POS lifecycle) — a discount
// is a manager decision applied once to the whole bill, not something
// re-appliable on every individual payment (the pricing-engine pass
// originally took discountAmount as a payKitchenOrder parameter, which
// would have let staff apply it repeatedly across a split payment's
// several calls — moved here, order-level, before that shipped further).
// Deliberately restricted to before the first payment: reconciling a
// discount applied mid-way through a split payment (does it retroactively
// change what was already collected?) is real complexity with no clear
// single right answer — out of scope for this pass, so it's simply
// disallowed once any COMPLETED payment already exists.
export async function applyKitchenOrderDiscount(
  tenantId: string,
  orderId: string,
  input: { discountAmount: number; discountReason?: string; discountedByStaffId?: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const { order, subtotal, totalPaid } = await getKitchenOrderBalance(tx, tenantId, orderId);
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (totalPaid > 0) {
      throw new DiscountAfterPaymentError();
    }
    const discountAmount = round2(input.discountAmount);
    if (discountAmount > subtotal) {
      throw new DiscountExceedsSubtotalError();
    }
    return tx.kitchenOrder.update({
      where: { id: orderId },
      data: {
        discountAmount,
        discountReason: input.discountReason,
        discountedByStaffId: input.discountedByStaffId,
        discountedAt: new Date(),
      },
    });
  });
}

// Restaurant Business Unit Program — a promo code is a rule-driven
// alternative to applyKitchenOrderDiscount above, not a second discount
// mechanism: it computes one number (see Promotion's own schema comment
// for why scope only affects HOW that number is computed) and writes it
// through the exact same discountAmount/discountReason fields, subject
// to the exact same "only before the first payment" restriction. Applying
// a promo code after a manual discount (or vice versa) simply overwrites
// it — the same behavior re-applying a manual discount twice already had.
export class PromotionNotFoundError extends Error {
  constructor() {
    super("No active promotion found for that code.");
  }
}
export class PromotionNotYetValidError extends Error {
  constructor() {
    super("This promotion isn't active yet.");
  }
}
export class PromotionExpiredError extends Error {
  constructor() {
    super("This promotion has expired.");
  }
}
export class PromotionMinimumNotMetError extends Error {
  constructor(minOrderAmount: number) {
    super(`This promotion requires a minimum order of ${minOrderAmount}.`);
  }
}
export class PromotionUsageLimitReachedError extends Error {
  constructor() {
    super("This promotion has reached its usage limit.");
  }
}
export class PromotionPropertyMismatchError extends Error {
  constructor() {
    super("That promotion isn't available at this property.");
  }
}

export async function applyPromotionCode(tenantId: string, orderId: string, rawCode: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const { order, subtotal, totalPaid } = await getKitchenOrderBalance(tx, tenantId, orderId);
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (totalPaid > 0) {
      throw new DiscountAfterPaymentError();
    }

    const code = rawCode.trim().toUpperCase();
    const promotion = await tx.promotion.findUnique({ where: { tenantId_code: { tenantId, code } } });
    if (!promotion || !promotion.isActive || promotion.businessUnitId !== "restaurant") {
      throw new PromotionNotFoundError();
    }
    if (promotion.propertyId !== order.propertyId) {
      throw new PromotionPropertyMismatchError();
    }
    const now = new Date();
    if (promotion.startsAt && now < promotion.startsAt) {
      throw new PromotionNotYetValidError();
    }
    if (promotion.endsAt && now > promotion.endsAt) {
      throw new PromotionExpiredError();
    }
    if (promotion.minOrderAmount !== null && subtotal < Number(promotion.minOrderAmount)) {
      throw new PromotionMinimumNotMetError(Number(promotion.minOrderAmount));
    }
    if (promotion.usageLimit !== null && promotion.timesUsed >= promotion.usageLimit) {
      throw new PromotionUsageLimitReachedError();
    }
    // Per-guest cap only ever applies to an order that resolved a real
    // Guest (Phase 12's guestId) — an anonymous walk-in redemption is
    // never counted against it, same as it's never linked to a Guest at
    // all today.
    if (promotion.usageLimitPerGuest !== null && order.guestId) {
      const guestRedemptions = await tx.promotionRedemption.count({ where: { promotionId: promotion.id, guestId: order.guestId } });
      if (guestRedemptions >= promotion.usageLimitPerGuest) {
        throw new PromotionUsageLimitReachedError();
      }
    }

    let applicableBase = subtotal;
    if (promotion.scope !== "ORDER") {
      applicableBase = round2(
        order.items.reduce((sum, item) => {
          const matches =
            promotion.scope === "CATEGORY" ? item.menuItem?.categoryId === promotion.scopeItemId : item.menuItemId === promotion.scopeItemId;
          if (!matches) return sum;
          const optionsTotal = item.options.reduce((s, o) => s + Number(o.priceDelta), 0);
          return sum + (Number(item.unitPrice) + optionsTotal) * item.quantity;
        }, 0),
      );
    }

    const rawDiscount = promotion.discountType === "PERCENTAGE" ? applicableBase * (Number(promotion.value) / 100) : Number(promotion.value);
    // Never exceed the whole subtotal — same ceiling
    // applyKitchenOrderDiscount's own DiscountExceedsSubtotalError enforces
    // for a manual discount, just clamped instead of rejected outright
    // (a "500 off" code on a 300 order is a real, expected case — it just
    // means "free," not an input error).
    const discountAmount = round2(Math.min(rawDiscount, subtotal));

    const updated = await tx.kitchenOrder.update({
      where: { id: orderId },
      data: { discountAmount, discountReason: `Promo: ${promotion.code}`, discountedAt: now },
    });
    await tx.promotion.update({ where: { id: promotion.id }, data: { timesUsed: { increment: 1 } } });
    await tx.promotionRedemption.create({
      data: { tenantId, promotionId: promotion.id, referenceType: "kitchen_order", referenceId: orderId, guestId: order.guestId, discountAmount },
    });

    return { ...updated, promotionCode: promotion.code, discountAmount };
  });
}

// Shared by both the synchronous CASH/CARD path below and the async
// M-Pesa callback (paymentService.ts's handleMpesaCallback, via the
// orderSettlementRegistry — see that file's own comment for why this
// can't just be called directly from there). Idempotent and defensive:
// a no-op unless the order is still DELIVERED with a real zero-or-under
// balance, so calling it twice (or calling it for an order the caller
// didn't realize was already settled/voided) is always safe.
export async function settleKitchenOrderIfFullyPaid(tx: Prisma.TransactionClient, tenantId: string, orderId: string): Promise<void> {
  const { order, balance } = await getKitchenOrderBalance(tx, tenantId, orderId);
  if (order.status !== "DELIVERED" || balance > 0) return;
  await tx.kitchenOrder.update({ where: { id: orderId }, data: { status: "PAID" } });
  if (order.restaurantTableId) {
    await tx.restaurantTable.update({ where: { id: order.restaurantTableId }, data: { status: "CLEANING" } });
  }
}

registerOrderSettlementHandler("kitchen_order", settleKitchenOrderIfFullyPaid);

export class MpesaPhoneRequiredError extends Error {
  constructor() {
    super("A phone number is required to pay by M-Pesa.");
  }
}

export async function payKitchenOrder(
  tenantId: string,
  orderId: string,
  // amount omitted means "pay whatever's left" — the common case and the
  // exact previous behavior, so every existing caller keeps working
  // unchanged. A caller passes amount explicitly to make a partial/split
  // payment (e.g. 2,000 cash toward a 5,000 bill, then 3,000 card next).
  // phoneNumber/callbackBaseUrl are only meaningful (and required) for
  // MPESA — validated below, not in the type, matching every other
  // method-conditional input shape already in this codebase. Note
  // callbackBaseUrl is otherwise unused since Razzo Pay (2026-09-15) —
  // kept only so existing route-layer callers that still pass it through
  // (see barOrderService.payBarOrder's identical input shape) don't need
  // an unrelated change here.
  input: { method: "CASH" | "CARD" | "MPESA"; amount?: number; phoneNumber?: string; callbackBaseUrl?: string; clientRequestId?: string },
  contextPropertyId?: string,
) {
  // P4-04 - idempotent collection. A repeat of a request that already created a payment (double tap, retry after a lost response,
  // two tabs) returns that payment's outcome and creates nothing new. The unique index on (tenant, key) is the guarantee; this
  // lookup is the fast path and the P2002 handlers below cover two requests racing each other.
  const key = input.clientRequestId?.trim() || undefined;
  const replay = async () => {
    const prior = await withTenant(tenantId, (tx) => tx.payment.findFirst({ where: { clientRequestId: key } }));
    if (!prior) return null;
    if (prior.referenceId !== orderId) throw new OrderNotPayableError();
    const view = await withTenant(tenantId, async (tx) => {
      const r = await getKitchenOrderBalance(tx, tenantId, orderId);
      assertPropertyContextMatch(r.order.propertyId, contextPropertyId);
      return r;
    });
    return { ...view.order, totalDue: view.totalDue, totalPaid: round2(view.totalDue - view.balance), balance: view.balance, paymentPending: prior.status === "PENDING", paymentId: prior.id, idempotentReplay: true };
  };
  if (key) {
    const again = await replay();
    if (again) return again;
  }
  // Validate + compute the amount to charge inside one short, read-only
  // transaction. Deliberately NOT wrapping the rest of this function —
  // the MPESA/CARD branch below makes a slow external HTTP call to Razzo
  // Pay (initiateGatewayPayment), and holding a Prisma interactive
  // transaction open for the duration of an external API call risks
  // hitting its 5s timeout and rolling back state that has nothing to do
  // with the slow call itself (same reasoning initiateMpesaPayment's own
  // header comment already gives for reservations).
  const { order, subtotal, discountAmount, taxAmount, serviceChargeAmount, totalDue, balance, amountToCharge } = await withTenant(
    tenantId,
    async (tx) => {
      const result = await getKitchenOrderBalance(tx, tenantId, orderId);
      assertPropertyContextMatch(result.order.propertyId, contextPropertyId);
      if (result.order.status !== "DELIVERED" || result.order.reservationId) {
        throw new OrderNotPayableError();
      }
      if (result.balance <= 0) {
        throw new OrderAlreadySettledError();
      }
      const requested = input.amount !== undefined ? round2(input.amount) : result.balance;
      if (requested <= 0) {
        throw new InvalidPaymentAmountError();
      }
      // Never accept more than what's actually owed — an overpayment/
      // change-due UX is a cash-drawer concern handled physically at the
      // register, not something this records as extra revenue.
      const amountToCharge = Math.min(requested, result.balance);
      return { ...result, amountToCharge };
    },
  );

  if (input.method === "MPESA" || input.method === "CARD") {
    if (input.method === "MPESA" && !input.phoneNumber) {
      throw new MpesaPhoneRequiredError();
    }
    // Stays DELIVERED, unpaid, until the gateway webhook arrives —
    // settleKitchenOrderIfFullyPaid runs there instead, via the
    // registry, exactly like the CASH branch below runs it inline.
    const payment = await initiateGatewayPayment({
      tenantId,
      propertyId: order.propertyId,
      businessUnitId: "restaurant",
      referenceType: "kitchen_order",
      referenceId: order.id,
      amount: amountToCharge,
      method: input.method,
      phoneNumber: input.phoneNumber,
      transactionDesc: `Kitchen Order ${order.id}`,
      subtotal,
      discountAmount,
      discountReason: order.discountReason ?? undefined,
      discountedByStaffId: order.discountedByStaffId ?? undefined,
      taxAmount,
      serviceChargeAmount,
      clientRequestId: key,
    }).catch(async (error: unknown) => {
      if (key && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const again = await replay();
        if (again) return again as never;
      }
      throw error;
    });
    if ((payment as { idempotentReplay?: boolean }).idempotentReplay) return payment as never;
    return {
      ...order,
      totalDue,
      totalPaid: round2(totalDue - balance),
      balance,
      paymentPending: true,
      checkoutUrl: payment.checkoutUrl ?? undefined,
      paymentId: payment.id,
    };
  }

  // P4-04 - the cash path is ONE transaction under a row lock on the order: the balance is re-read after the lock is held, so two
  // simultaneous collections cannot both see the same open balance and each take it (the earlier read above is only for the
  // gateway branch). A second cashier arriving a moment later finds the bill already settled and is refused, not double-charged.
  try {
    return await withTenant(tenantId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM kitchen_orders WHERE id = ${orderId} FOR UPDATE`;
      const fresh = await getKitchenOrderBalance(tx, tenantId, orderId);
      if (fresh.order.status !== "DELIVERED" || fresh.order.reservationId) throw new OrderNotPayableError();
      if (fresh.balance <= 0) throw new OrderAlreadySettledError();
      const requested = input.amount !== undefined ? round2(input.amount) : fresh.balance;
      if (requested <= 0) throw new InvalidPaymentAmountError();
      const amountNow = Math.min(requested, fresh.balance);
      // subtotal/discount/tax/serviceCharge snapshot the FULL bill's totals on every payment tied to this order, split or not -
      // not a proportional slice of them (so no proportional-split rounding).
      const recorded = await recordGenericPayment(
        tenantId,
        {
          propertyId: fresh.order.propertyId,
          businessUnitId: "restaurant",
          amount: amountNow,
          method: "CASH",
          referenceType: "kitchen_order",
          referenceId: fresh.order.id,
          subtotal: fresh.subtotal,
          discountAmount: fresh.discountAmount,
          discountReason: fresh.order.discountReason ?? undefined,
          discountedByStaffId: fresh.order.discountedByStaffId ?? undefined,
          taxAmount: fresh.taxAmount,
          serviceChargeAmount: fresh.serviceChargeAmount,
          clientRequestId: key,
        },
        tx,
      );
      await settleKitchenOrderIfFullyPaid(tx, tenantId, orderId);
      const updated = await tx.kitchenOrder.findUniqueOrThrow({ where: { id: orderId } });
      return { ...updated, totalDue: fresh.totalDue, totalPaid: round2(fresh.totalDue - fresh.balance + amountNow), balance: round2(fresh.balance - amountNow), paymentId: recorded.id };
    });
  } catch (error) {
    if (key && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const again = await replay();
      if (again) return again;
    }
    throw error;
  }
}

// Reverses a DELIVERED or PAID order after the fact — distinct from
// cancelOrder (CANCELLED), which only ever applies before any real cost
// (PENDING/PREPARING). Voiding a PAID order also refunds every COMPLETED
// payment recorded against it, so the reversal is real on both the order
// and the revenue side, not just a status flip.
export async function voidKitchenOrder(
  tenantId: string,
  orderId: string,
  input: { reason?: string; voidedByStaffId?: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.kitchenOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (order.status !== "DELIVERED" && order.status !== "PAID") {
      throw new OrderNotVoidableError();
    }

    if (order.status === "PAID") {
      const payments = await tx.payment.findMany({
        where: { referenceType: "kitchen_order", referenceId: orderId, status: "COMPLETED" },
      });
      // P2-02: a configured approval policy for these refunds stops the whole void before anything changes.
      await assertVoidRefundsNotGated(tx, tenantId, payments);
      for (const payment of payments) {
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: "REFUNDED", refundReason: input.reason ?? "Order voided", refundedByStaffId: input.voidedByStaffId, refundedAt: new Date() },
        });
        await publishEvent(tx, tenantId, "payment.refunded", { paymentId: payment.id, businessUnitId: payment.businessUnitId, amount: payment.amount.toString() });
        await recordRefundNoteIfReceipted(tx, tenantId, payment.id, null);
      }
    }

    const updated = await tx.kitchenOrder.update({
      where: { id: orderId },
      data: { status: "VOIDED", voidReason: input.reason, voidedByStaffId: input.voidedByStaffId, voidedAt: new Date() },
    });
    await reverseRecipeConsumptionForOrder(tx, tenantId, orderId, order.propertyId, `Reversed: Kitchen Order ${orderId} voided`);
    return updated;
  });
}

export class OrderItemAlreadyVoidedError extends Error {
  constructor() {
    super("This line is already voided.");
  }
}

// EPIC 1 gap-closure — voids ONE line on an order (a guest changes their
// mind about one item, a kitchen mistake), distinct from voiding the
// whole order. Restricted to before the order's first payment, same rule
// applyKitchenOrderDiscount already enforces — reconciling a per-line
// void against a partially-paid split bill has no obvious single right
// answer, so it's simply not attempted here.
export async function voidOrderItem(
  tenantId: string,
  orderId: string,
  itemId: string,
  input: { reason?: string; voidedByStaffId?: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const { order, totalPaid } = await getKitchenOrderBalance(tx, tenantId, orderId);
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (totalPaid > 0) {
      throw new DiscountAfterPaymentError();
    }
    const item = order.items.find((i) => i.id === itemId);
    if (!item) throw new OrderItemAlreadyVoidedError();
    if (item.voidedAt) throw new OrderItemAlreadyVoidedError();

    const updated = await tx.kitchenOrderItem.update({
      where: { id: itemId },
      data: { voidedAt: new Date(), voidedByStaffId: input.voidedByStaffId, voidReason: input.reason },
    });

    const consumptions = await tx.kitchenOrderItemConsumption.findMany({ where: { tenantId, kitchenOrderItemId: itemId, reversedAt: null } });
    for (const c of consumptions) {
      await recordMovement(tx, tenantId, c.inventoryItemId, "ADJUSTED", Number(c.quantity), { note: `Reversed: Kitchen Order line ${itemId} voided` }, order.propertyId);
      await tx.kitchenOrderItemConsumption.update({ where: { id: c.id }, data: { reversedAt: new Date() } });
    }

    return updated;
  });
}

// Phase D3 — optional work-allocation, same as
// guestServiceRequestService.ts's assignGuestServiceRequest.
// `assignedToStaffId: null` explicitly un-assigns it back to the queue.
// Phase D3.1 — retargeted from User to Staff.
export async function assignKitchenOrder(tenantId: string, orderId: string, assignedToStaffId: string | null, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.kitchenOrder.findUniqueOrThrow({ where: { id: orderId }, select: { propertyId: true } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    return tx.kitchenOrder.update({
      where: { id: orderId },
      data: { assignedToStaffId },
      include: { assignedToStaff: { select: { id: true, fullName: true } } },
    });
  });
}

export class OrderNotTransferableError extends Error {
  constructor() {
    super("Only an order that hasn't been paid, voided, or cancelled can be moved to a different table.");
  }
}

// Restaurant Business Unit Program, Phase 4 (table operations) — moves a
// dine-in order to a different table (a party asks to move, or the floor
// gets re-organized mid-service). Frees the old table (AVAILABLE — not
// CLEANING, since nothing was actually served/finished there) and marks
// the new one OCCUPIED, same convention createKitchenOrder already
// established. Restricted to orders still in play (not PAID/VOIDED/
// CANCELLED) — a settled order's table history shouldn't change after
// the fact.
export async function transferKitchenOrderTable(
  tenantId: string,
  orderId: string,
  newTableId: string,
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.kitchenOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (["PAID", "VOIDED", "CANCELLED"].includes(order.status)) {
      throw new OrderNotTransferableError();
    }

    const newTable = await tx.restaurantTable.findUniqueOrThrow({ where: { id: newTableId }, select: { propertyId: true } });
    if (newTable.propertyId !== order.propertyId) {
      throw new TablePropertyMismatchError(newTableId, order.propertyId);
    }

    const oldTableId = order.restaurantTableId;
    const updated = await tx.kitchenOrder.update({
      where: { id: orderId },
      data: { restaurantTableId: newTableId, orderType: "DINE_IN" },
    });

    if (oldTableId && oldTableId !== newTableId) {
      await tx.restaurantTable.update({ where: { id: oldTableId }, data: { status: "AVAILABLE" } });
    }
    await tx.restaurantTable.update({ where: { id: newTableId }, data: { status: "OCCUPIED" } });

    return updated;
  });
}

// Restaurant Business Unit Program, Phase 4 (table operations) — who
// "owns" the tab/ticket (a waiter handing off their section, a shift
// change mid-order). Distinct from assignedToStaffId (kitchen work
// allocation — who's cooking it) and set once at creation by
// takenByStaffId's own Pattern A resolution; this is the one place it can
// change afterward.
export async function reassignKitchenOrderServer(
  tenantId: string,
  orderId: string,
  takenByStaffId: string | null,
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.kitchenOrder.findUniqueOrThrow({ where: { id: orderId }, select: { propertyId: true } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    return tx.kitchenOrder.update({
      where: { id: orderId },
      data: { takenByStaffId },
      include: { takenByStaff: { select: { id: true, fullName: true } } },
    });
  });
}

export class OrderNotSplittableError extends Error {
  constructor(reason: string) {
    super(`This order can't be split: ${reason}`);
  }
}

// Restaurant Business Unit Program — splitting one order into separate
// checks (e.g. a table of four asking to pay individually), distinct
// from payKitchenOrder's own split/partial PAYMENT (several tenders
// settling the SAME single bill). Moves the chosen items onto a brand
// new KitchenOrder at the same table, rather than reducing quantities in
// place — every line's own snapshot fields (price, variant, options,
// station, recipe-consumption ledger) move with it untouched, so nothing
// about what was actually ordered/cooked/consumed gets rewritten by the
// split. Deliberately restricted to before any discount or payment: a
// discount was computed against the WHOLE original bill, and there's no
// single obviously-correct way to divide it across two new bills, so
// splitting simply isn't offered once one exists (same "no clear single
// right answer, not attempted this pass" call applyKitchenOrderDiscount's
// own comment already makes for a discount mid-split-payment).
export async function splitKitchenOrder(
  tenantId: string,
  orderId: string,
  itemIdsToSplitOff: string[],
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.kitchenOrder.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);

    if (order.status === "PAID" || order.status === "VOIDED" || order.status === "CANCELLED") {
      throw new OrderNotSplittableError("only an order that's still open can be split.");
    }
    if (order.reservationId) {
      throw new OrderNotSplittableError("a Room Service order is settled through the room folio, not split into separate checks.");
    }
    if (Number(order.discountAmount) > 0) {
      throw new OrderNotSplittableError("a discount has already been applied to the whole bill.");
    }

    const orderItemIds = new Set(order.items.map((i) => i.id));
    const selected = itemIdsToSplitOff.filter((id) => orderItemIds.has(id));
    if (selected.length === 0) {
      throw new OrderNotSplittableError("no valid items were selected to move to a new check.");
    }
    if (selected.length === order.items.length) {
      throw new OrderNotSplittableError("at least one item must stay on the original check.");
    }

    // The new check inherits the same table/type/status as the original
    // — the food itself isn't re-cooked or re-served by this, only which
    // bill it's charged to changes. No reservationId/guestId/
    // tableReservationId carried over: those describe the STAY/PARTY as
    // a whole, and a split check is now its own separate transaction.
    const newOrder = await tx.kitchenOrder.create({
      data: {
        tenantId,
        propertyId: order.propertyId,
        restaurantTableId: order.restaurantTableId,
        guestName: `${order.guestName} (split)`,
        orderType: order.orderType,
        status: order.status,
        takenByStaffId: order.takenByStaffId,
      },
    });

    await tx.kitchenOrderItem.updateMany({ where: { id: { in: selected } }, data: { kitchenOrderId: newOrder.id } });
    // The moved items' own recipe-consumption ledger rows must follow
    // them — otherwise cancelling/voiding whichever check ends up
    // holding these items would look for consumption rows still pointing
    // at the OTHER order and find none, silently failing to reverse
    // stock that this order's own items actually consumed.
    await tx.kitchenOrderItemConsumption.updateMany({
      where: { kitchenOrderItemId: { in: selected } },
      data: { kitchenOrderId: newOrder.id },
    });

    const [updatedOriginal, updatedNew] = await Promise.all([
      tx.kitchenOrder.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } }),
      tx.kitchenOrder.findUniqueOrThrow({ where: { id: newOrder.id }, include: { items: true } }),
    ]);

    return { original: updatedOriginal, split: updatedNew };
  });
}
