import { adoptNewOrderCharge, resolveChargeableStay } from "../roomCharges/roomChargeService.js";
import { getRequestContext } from "../../shared/audit/requestContext.js";
import { assertVoidRefundsNotGated } from "../approvals/approvalGate.js";
import { recordRefundNoteIfReceipted } from "../receipts/receiptService.js";
import { BarOrderStatus, Prisma } from "@prisma/client";
import { claimOrderRequestKey } from "../../shared/idempotency/orderRequestKey.js";
import { publishEvent } from "../../shared/events/outbox.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { assertValidBarOrderTransition, InvalidBarOrderTransitionError } from "./barOrderStateMachine.js";
import { recordGenericPayment, initiateGatewayPayment } from "../payments/paymentService.js";
import { registerOrderSettlementHandler } from "../payments/orderSettlementRegistry.js";
import { recordMovement } from "../inventory/inventoryService.js";
import { findOrCreateGuest } from "../guests/guestService.js";
import { resolveItemNameAndPrice } from "../pricing/polymorphicItem.js";
import { getConfig } from "../businessUnits/businessUnitService.js";

// Bar & Lounge operational-completeness pass — brings Bar's order model
// up to the exact same POS-lifecycle depth Restaurant's KitchenOrder
// already has (split/partial payment, void+auto-refund, order-level
// discount, recipe-driven inventory consumption, variants, tabs, split
// checks, M-Pesa). Deliberately mirrors kitchenService.ts's shape
// function-for-function rather than inventing a different structure —
// this file remains the Master POS pattern-setter its original header
// comment named it as, now proven a second time.

export class TableOrSeatPropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`The selected table or seat does not belong to property ${propertyId}`);
  }
}

export class OrderNotOpenForPaymentError extends Error {
  constructor() {
    super("Only a SERVED order can be paid.");
  }
}

export class InvalidDrinkVariantError extends Error {
  constructor(name: string) {
    super(`That variant doesn't belong to "${name}".`);
  }
}

export function listBarOrders(tenantId: string, propertyId?: string, takenByStaffId?: string, openOnly = false) {
  return withTenant(tenantId, (tx) =>
    tx.barOrder.findMany({
      // takenByStaffId: a login that may only see its own orders (the Bar Waiter) is limited to the orders it took.
      // openOnly: the polling screens only need orders still in play; the unfiltered list is capped (newest 1000).
      where: { ...(propertyId ? { propertyId } : {}), ...(takenByStaffId ? { staffId: takenByStaffId } : {}), ...(openOnly ? { status: { in: ["OPEN", "PREPARING", "SERVED"] } } : {}) },
      take: 1000,
      include: {
        table: { select: { id: true, name: true } },
        seat: { select: { id: true, name: true } },
        room: { select: { id: true, label: true } },
        guest: { select: { id: true, name: true, phone: true } },
        staff: { select: { id: true, fullName: true } },
        items: {
          include: {
            drink: { select: { id: true, name: true } },
            combo: { select: { id: true, name: true } },
            modifiers: true,
            comboSelections: true,
            consumptions: { where: { reversedAt: null } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
  );
}

// EPIC 1 gap-closure — exactly one of drinkId/comboId per line, same
// convention as CreateKitchenOrderItemInput. modifierIds selects from
// whichever BarModifierGroup(s) are linked to this drink via
// BarDrinkModifierGroup; comboSelections picks alternatives for a
// combo's choice groups (see buildBarComboLine).
interface BarOrderItemInput {
  drinkId?: string;
  comboId?: string;
  variantId?: string;
  modifierIds?: string[];
  comboSelections?: { choiceGroupId: string; itemId: string }[];
  quantity: number;
}

export class InvalidBarModifierError extends Error {}
export class InvalidBarComboSelectionError extends Error {}
export class BarComboPropertyMismatchError extends Error {
  constructor(comboId: string, propertyId: string) {
    super(`Combo ${comboId} does not belong to property ${propertyId}`);
  }
}

// Mirrors kitchenService.buildComboLine exactly — see that function's
// own comment for the choice-group resolution logic.
async function buildBarComboLine(tx: Prisma.TransactionClient, tenantId: string, orderPropertyId: string, item: BarOrderItemInput) {
  const combo = await tx.combo.findUniqueOrThrow({ where: { id: item.comboId! }, include: { components: true } });
  if (combo.propertyId !== orderPropertyId) throw new BarComboPropertyMismatchError(item.comboId!, orderPropertyId);

  const fixed = combo.components.filter((c) => !c.choiceGroupId);
  const choiceGroupIds = [...new Set(combo.components.filter((c) => c.choiceGroupId).map((c) => c.choiceGroupId!))];

  const resolvedComponents = [...fixed];
  for (const groupId of choiceGroupIds) {
    const alternatives = combo.components.filter((c) => c.choiceGroupId === groupId);
    const selection = (item.comboSelections ?? []).find((s) => s.choiceGroupId === groupId);
    if (!selection) throw new InvalidBarComboSelectionError(`"${combo.name}" requires a selection for one of its choice groups.`);
    const chosen = alternatives.find((a) => a.itemId === selection.itemId);
    if (!chosen) throw new InvalidBarComboSelectionError(`"${selection.itemId}" is not a valid choice for "${combo.name}".`);
    resolvedComponents.push(chosen);
  }

  const comboSelections = await Promise.all(
    resolvedComponents.map(async (c) => {
      const { name } = await resolveItemNameAndPrice(tx, c.itemType, c.itemId);
      const variant = c.variantId ? await tx.itemVariant.findUnique({ where: { id: c.variantId }, select: { name: true } }) : null;
      return { tenantId, itemType: c.itemType, itemId: c.itemId, itemName: name, variantId: c.variantId, variantName: variant?.name, quantity: c.quantity };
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

// Recipe-driven pour consumption (RecipeIngredient itemType "bar_drink")
// — the exact same choke point and audit-ledger pattern
// consumeRecipeIngredientsForOrderItems already established for Kitchen,
// copied here rather than shared across modules to keep each Business
// Unit's own order lifecycle independently readable (same call the
// Restaurant/Kitchen and now Bar modules both make deliberately, per
// this codebase's own "per-BU order model, not one generic table"
// convention). Combo lines (drinkId null) are skipped, same as Kitchen.
async function consumeRecipeIngredientsForBarOrderItems(
  tx: Prisma.TransactionClient,
  tenantId: string,
  propertyId: string,
  barOrderId: string,
  items: { id: string; drinkId: string | null; quantity: number }[],
) {
  for (const item of items) {
    if (!item.drinkId) continue;
    const recipe = await tx.recipeIngredient.findMany({ where: { tenantId, itemType: "bar_drink", itemId: item.drinkId } });
    for (const line of recipe) {
      const quantityConsumed = Number(line.quantityPerUnit) * item.quantity;
      const updated = await recordMovement(
        tx,
        tenantId,
        line.inventoryItemId,
        "CONSUMED",
        -quantityConsumed,
        { department: "BAR", note: "Recipe consumption: Bar Order" },
        propertyId,
      );
      await tx.barOrderItemConsumption.create({
        data: {
          tenantId,
          barOrderId,
          barOrderItemId: item.id,
          inventoryItemId: line.inventoryItemId,
          inventoryItemName: updated.name,
          unit: updated.unit,
          quantity: quantityConsumed,
        },
      });
    }
  }
}

async function reverseRecipeConsumptionForBarOrder(tx: Prisma.TransactionClient, tenantId: string, barOrderId: string, propertyId: string, reason: string) {
  const consumptions = await tx.barOrderItemConsumption.findMany({ where: { tenantId, barOrderId, reversedAt: null } });
  for (const c of consumptions) {
    await recordMovement(tx, tenantId, c.inventoryItemId, "ADJUSTED", Number(c.quantity), { note: reason }, propertyId);
    await tx.barOrderItemConsumption.update({ where: { id: c.id }, data: { reversedAt: new Date() } });
  }
}

async function resolveBarOrderItemsData(tx: Prisma.TransactionClient, tenantId: string, propertyId: string, items: BarOrderItemInput[]) {
  return Promise.all(
    items.map(async (item) => {
      if (Boolean(item.drinkId) === Boolean(item.comboId)) {
        throw new InvalidBarModifierError("Each order line must be exactly one drink or one combo, not both or neither.");
      }
      if (item.comboId) {
        return buildBarComboLine(tx, tenantId, propertyId, item);
      }

      const drink = await tx.barDrink.findUniqueOrThrow({ where: { id: item.drinkId! } });
      if (drink.propertyId !== propertyId) throw new TableOrSeatPropertyMismatchError(propertyId);

      let unitPrice = drink.price;
      let variantName: string | undefined;
      if (item.variantId) {
        const variant = await tx.itemVariant.findUniqueOrThrow({ where: { id: item.variantId } });
        if (variant.itemType !== "bar_drink" || variant.itemId !== item.drinkId) {
          throw new InvalidDrinkVariantError(drink.name);
        }
        unitPrice = variant.priceOverride;
        variantName = variant.name;
      }

      // EPIC 1 gap-closure — validate selected modifiers against this
      // drink's own linked groups' minSelect/maxSelect, same discipline
      // resolveCoffeeShopOrderItemsData already established, then
      // snapshot name/priceDelta so a later modifier edit never rewrites
      // what a past order actually charged.
      const links = await tx.barDrinkModifierGroup.findMany({
        where: { drinkId: item.drinkId! },
        include: { modifierGroup: { include: { modifiers: true } } },
      });
      const selectedIds = new Set(item.modifierIds ?? []);
      const modifierCreates: { tenantId: string; name: string; priceDelta: Prisma.Decimal }[] = [];
      for (const link of links) {
        const group = link.modifierGroup;
        const selectedInGroup = group.modifiers.filter((m) => selectedIds.has(m.id));
        if (selectedInGroup.length < group.minSelect || selectedInGroup.length > group.maxSelect) {
          throw new InvalidBarModifierError(`"${group.name}" needs between ${group.minSelect} and ${group.maxSelect} selection(s).`);
        }
        for (const m of selectedInGroup) modifierCreates.push({ tenantId, name: m.name, priceDelta: m.priceDelta });
      }

      return {
        tenantId,
        drinkId: item.drinkId,
        variantId: item.variantId,
        variantName,
        quantity: item.quantity,
        unitPrice,
        modifiers: modifierCreates.length > 0 ? { create: modifierCreates } : undefined,
      };
    }),
  );
}

export class RoomPropertyMismatchError extends Error {
  constructor(roomId: string, propertyId: string) {
    super(`Room ${roomId} does not belong to property ${propertyId}`);
  }
}

interface CreateBarOrderInput {
  tableId?: string;
  seatId?: string;
  // EPIC 1 gap-closure — room charge, mirroring createKitchenOrder's
  // roomId param exactly (see that function's own comment): when
  // reservationId isn't given, auto-resolves it from whichever stay
  // currently has the room checked in.
  roomId?: string;
  // Phase 6 gap-closure (2026-08-31) — lets a caller that already knows
  // exactly which reservation this order belongs to (the guest portal,
  // which resolved it from the guest's own session via
  // getActiveReservation) say so directly, instead of falling back to
  // "whichever reservation currently has this room checked in." That
  // fallback picks the wrong stay whenever a room has more than one
  // CHECKED_IN reservation at once (a new guest checked in before an
  // old one checked out) — a real cross-guest billing bug caught via
  // live verification of the new /account/bar guest page. Staff-side
  // POS callers (no specific guest session to trust) omit this and keep
  // today's room-based resolution.
  reservationId?: string;
  guestName?: string;
  guestPhone?: string;
  staffId?: string;
  notes?: string;
  // P5 - optional idempotency key for taking the order.
  clientRequestId?: string;
  items: BarOrderItemInput[];
}

const barOrderInclude = {
  items: { include: { drink: true, combo: true, modifiers: true, comboSelections: true } },
} as const;

// P5 - taking a Bar order is idempotent on an optional clientRequestId: the same key always yields the SAME order (double tap, retry after
// a lost response, two tabs). Without a key the behaviour is exactly what it was.
export async function createBarOrder(tenantId: string, propertyId: string, input: CreateBarOrderInput) {
  const key = input.clientRequestId?.trim() || undefined;
  if (key) {
    const existing = await withTenant(tenantId, (tx) => tx.barOrder.findFirst({ where: { clientRequestId: key }, include: barOrderInclude }));
    if (existing) return existing;
  }
  try {
    return await createBarOrderOnce(tenantId, propertyId, { ...input, clientRequestId: key });
  } catch (error) {
    if (key && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const winner = await withTenant(tenantId, (tx) => tx.barOrder.findFirst({ where: { clientRequestId: key }, include: barOrderInclude }));
      if (winner) return winner;
    }
    throw error;
  }
}

async function createBarOrderOnce(tenantId: string, propertyId: string, input: CreateBarOrderInput) {
  return withTenant(tenantId, async (tx) => {
    if (input.tableId) {
      const table = await tx.barTable.findUniqueOrThrow({ where: { id: input.tableId }, select: { propertyId: true } });
      if (table.propertyId !== propertyId) throw new TableOrSeatPropertyMismatchError(propertyId);
    }
    if (input.seatId) {
      const seat = await tx.barSeat.findUniqueOrThrow({ where: { id: input.seatId }, select: { propertyId: true } });
      if (seat.propertyId !== propertyId) throw new TableOrSeatPropertyMismatchError(propertyId);
    }
    if (input.roomId) {
      const room = await tx.room.findUniqueOrThrow({ where: { id: input.roomId }, select: { propertyId: true } });
      if (room.propertyId !== propertyId) throw new RoomPropertyMismatchError(input.roomId, propertyId);
    }

    const currentStay = input.reservationId
      ? await resolveChargeableStay(tx, { tenantId, propertyId, reservationId: input.reservationId, roomId: input.roomId })
      : input.roomId
        ? await tx.reservation.findFirst({ where: { roomId: input.roomId, status: "CHECKED_IN" }, orderBy: { checkIn: "desc" } })
        : null;

    const guest = input.guestPhone ? await findOrCreateGuest(tx, tenantId, { name: input.guestName ?? "Guest", phone: input.guestPhone }) : null;
    const itemsData = await resolveBarOrderItemsData(tx, tenantId, propertyId, input.items);

    const order = await tx.barOrder.create({
      data: {
        tenantId,
        propertyId,
        tableId: input.tableId,
        seatId: input.seatId,
        roomId: input.roomId,
        reservationId: currentStay?.id,
        guestName: input.guestName,
        guestId: guest?.id,
        staffId: input.staffId,
        clientRequestId: input.clientRequestId,
        notes: input.notes,
        items: { create: itemsData },
      },
      include: barOrderInclude,
    });

    if (currentStay) {
      await adoptNewOrderCharge(tx, { tenantId, sourceType: "bar_order", sourceId: order.id, stay: { id: currentStay.id, roomId: currentStay.roomId, propertyId }, actorUserId: getRequestContext()?.staff?.userId ?? null });
    }

    await consumeRecipeIngredientsForBarOrderItems(
      tx,
      tenantId,
      propertyId,
      order.id,
      order.items.map((i) => ({ id: i.id, drinkId: i.drinkId, quantity: i.quantity })),
    );

    return order;
  });
}

export class OrderNotOpenError extends Error {
  constructor() {
    super("Only an order that hasn't been paid, voided, or cancelled can have items added.");
  }
}

// Tabs — a guest ordering a second round adds to the one open order
// instead of starting a new one, same reasoning as Kitchen's
// addItemsToKitchenOrder. Adding to an already-SERVED order reopens it
// to PREPARING (this codebase tracks status per order, not per line).
export async function addItemsToBarOrder(tenantId: string, orderId: string, items: BarOrderItemInput[], contextPropertyId?: string, clientRequestId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.barOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    // P5 3.1 - the same key never appends the same items twice, however the requests are repeated or interleaved.
    const key = clientRequestId?.trim();
    if (key) {
      const claim = await claimOrderRequestKey(tx, { tenantId, propertyId: order.propertyId, scope: "bar_order_items", orderId, key, payload: items });
      if (claim === "REPLAY") return tx.barOrder.findUniqueOrThrow({ where: { id: orderId }, include: barOrderInclude });
    }
    if (order.status === "PAID" || order.status === "VOIDED" || order.status === "CANCELLED") {
      throw new OrderNotOpenError();
    }

    const existingItemIds = new Set((await tx.barOrderItem.findMany({ where: { barOrderId: orderId }, select: { id: true } })).map((i) => i.id));
    const itemsData = await resolveBarOrderItemsData(tx, tenantId, order.propertyId, items);
    const wasServed = order.status === "SERVED";

    const updated = await tx.barOrder.update({
      where: { id: orderId },
      data: { items: { create: itemsData }, status: wasServed ? "PREPARING" : order.status },
      include: barOrderInclude,
    });

    const newItems = updated.items.filter((i) => !existingItemIds.has(i.id));
    await consumeRecipeIngredientsForBarOrderItems(
      tx,
      tenantId,
      order.propertyId,
      order.id,
      newItems.map((i) => ({ id: i.id, drinkId: i.drinkId, quantity: i.quantity })),
    );

    return updated;
  });
}

async function transitionBarOrder(tenantId: string, orderId: string, to: BarOrderStatus, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.barOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    assertValidBarOrderTransition(order.status, to);
    // P5 - compare-and-set: applies only if the order is STILL in the status we validated, so two bartenders pressing the same
    // button (or a stale screen) cannot both win; the loser gets the same invalid-transition answer.
    const changed = await tx.barOrder.updateMany({ where: { id: orderId, status: order.status }, data: { status: to } });
    if (changed.count !== 1) {
      const now = await tx.barOrder.findUniqueOrThrow({ where: { id: orderId }, select: { status: true } });
      assertValidBarOrderTransition(now.status, to);
      throw new InvalidBarOrderTransitionError(now.status, to);
    }
    if (to === "SERVED") {
      // The drink is ready / served: tell the waiter who took the order (consumed by the operational notification service).
      await publishEvent(tx, tenantId, "bar_order.served", { barOrderId: orderId, propertyId: order.propertyId, takenByStaffId: order.staffId ?? null, tableId: order.tableId ?? null });
    }
    return tx.barOrder.findUniqueOrThrow({ where: { id: orderId } });
  });
}

export const startPreparing = (tenantId: string, orderId: string, contextPropertyId?: string) =>
  transitionBarOrder(tenantId, orderId, "PREPARING", contextPropertyId);

export const markServed = (tenantId: string, orderId: string, contextPropertyId?: string) =>
  transitionBarOrder(tenantId, orderId, "SERVED", contextPropertyId);

// Not built on transitionBarOrder (unlike start/served) since cancelling
// also has to reverse any recipe-driven stock consumption from
// createBarOrder — same reasoning as Kitchen's own cancelOrder.
export async function cancelBarOrder(tenantId: string, orderId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.barOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    assertValidBarOrderTransition(order.status, "CANCELLED");
    const updated = await tx.barOrder.update({ where: { id: orderId }, data: { status: "CANCELLED" } });
    await reverseRecipeConsumptionForBarOrder(tx, tenantId, orderId, order.propertyId, `Reversed: Bar Order ${orderId} cancelled`);
    return updated;
  });
}

const round2 = (n: number) => Math.round(n * 100) / 100;

// The bill's totals, computed fresh every time — same reasoning as
// getKitchenOrderBalance. Deliberately no tax/service-charge line here:
// Bar has no settings-page equivalent of Restaurant's tax/service-charge
// config yet, so this stays subtotal-and-discount-only rather than
// inventing an unconfigurable rate — a real, explicitly scoped-out gap,
// not an oversight.
async function getBarOrderBalance(tx: Prisma.TransactionClient, tenantId: string, orderId: string) {
  const order = await tx.barOrder.findUniqueOrThrow({ where: { id: orderId }, include: { items: { include: { modifiers: true } } } });
  // EPIC 1 gap-closure — a voided line contributes nothing, same as
  // getKitchenOrderBalance; modifiers' priceDelta is now included in the
  // line total (previously missing — see that same fix's own comment on
  // getKitchenOrderBalance for the identical undercount bug shape).
  const subtotal = order.items.reduce((sum, item) => {
    if (item.voidedAt) return sum;
    const modifiersTotal = item.modifiers.reduce((s, m) => s + Number(m.priceDelta), 0);
    return sum + (Number(item.unitPrice) + modifiersTotal) * item.quantity;
  }, 0);
  const discountAmount = Number(order.discountAmount);

  // Tax/service-charge rates come from this Business Unit's own settings
  // page (dashboard.bar.settings.tsx) via the same generic
  // BusinessUnitInstallation.settings bag every unit uses — see
  // kitchenService.getKitchenOrderBalance's identical fix for the full
  // reasoning (Restaurant gap-closure, applied here for parity).
  const settings = (await getConfig(tenantId, "bar")) ?? {};
  const taxRatePercent = Number(settings.taxRatePercent) || 0;
  const serviceChargePercent = Number(settings.serviceChargePercent) || 0;
  const taxableBase = subtotal - discountAmount;
  const taxAmount = round2(taxableBase * (taxRatePercent / 100));
  const serviceChargeAmount = round2(taxableBase * (serviceChargePercent / 100));
  const totalDue = round2(taxableBase + taxAmount + serviceChargeAmount);

  const payments = await tx.payment.findMany({ where: { referenceType: "bar_order", referenceId: orderId, status: "COMPLETED" } });
  const totalPaid = round2(payments.reduce((sum, p) => sum + Number(p.amount), 0));

  return { order, subtotal: round2(subtotal), discountAmount, taxAmount, serviceChargeAmount, totalDue, totalPaid, balance: round2(totalDue - totalPaid) };
}

// P5 - the live totals of many Bar orders in ONE transaction (the cashier's bill list): one transaction per order per refresh would
// hold a connection far longer on a busy bar.
export async function getBarOrderBalances(tenantId: string, orderIds: string[], contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const out = new Map<string, { totalDue: number; totalPaid: number; balance: number }>();
    for (const id of orderIds) {
      const r = await getBarOrderBalance(tx, tenantId, id);
      assertPropertyContextMatch(r.order.propertyId, contextPropertyId);
      out.set(id, { totalDue: r.totalDue, totalPaid: round2(r.totalDue - r.balance), balance: r.balance });
    }
    return out;
  });
}

export async function getBarOrderBalancePublic(tenantId: string, orderId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const result = await getBarOrderBalance(tx, tenantId, orderId);
    assertPropertyContextMatch(result.order.propertyId, contextPropertyId);
    const { order, ...balance } = result;
    return balance;
  });
}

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

export async function applyBarOrderDiscount(
  tenantId: string,
  orderId: string,
  input: { discountAmount: number; discountReason?: string; discountedByStaffId?: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const { order, subtotal, totalPaid } = await getBarOrderBalance(tx, tenantId, orderId);
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (totalPaid > 0) throw new DiscountAfterPaymentError();
    const discountAmount = round2(input.discountAmount);
    if (discountAmount > subtotal) throw new DiscountExceedsSubtotalError();
    return tx.barOrder.update({
      where: { id: orderId },
      data: { discountAmount, discountReason: input.discountReason, discountedByStaffId: input.discountedByStaffId, discountedAt: new Date() },
    });
  });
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

export class MpesaPhoneRequiredError extends Error {
  constructor() {
    super("A phone number is required to pay by M-Pesa.");
  }
}

// Settling the tab — split/partial CASH/CARD payment settles inline
// (same as Kitchen); MPESA initiates an STK push and stays unsettled
// until Safaricom's callback confirms it via the shared
// orderSettlementRegistry (see settleBarOrderIfFullyPaid below and
// paymentService.ts's handleMpesaCallback). Not wrapped in one big
// transaction for the same reason payKitchenOrder isn't: the MPESA
// branch makes a slow external HTTP call that must not hold a Prisma
// interactive transaction open for its duration.
export async function payBarOrder(
  tenantId: string,
  orderId: string,
  input: { method: "CASH" | "CARD" | "MPESA"; amount?: number; phoneNumber?: string; callbackBaseUrl?: string; clientRequestId?: string },
  contextPropertyId?: string,
) {
  // P5 - idempotent collection (same design as the Restaurant's): a repeat of a request key that already created a payment returns
  // that payment's outcome and creates nothing new; the unique index on (tenant, key) is the guarantee.
  const key = input.clientRequestId?.trim() || undefined;
  const replay = async () => {
    const prior = await withTenant(tenantId, (tx) => tx.payment.findFirst({ where: { clientRequestId: key } }));
    if (!prior) return null;
    if (prior.referenceId !== orderId) throw new OrderNotOpenForPaymentError();
    const view = await withTenant(tenantId, async (tx) => {
      const r = await getBarOrderBalance(tx, tenantId, orderId);
      assertPropertyContextMatch(r.order.propertyId, contextPropertyId);
      return r;
    });
    return { ...view.order, totalDue: view.totalDue, totalPaid: round2(view.totalDue - view.balance), balance: view.balance, paymentPending: prior.status === "PENDING", paymentId: prior.id, idempotentReplay: true };
  };
  if (key) {
    const again = await replay();
    if (again) return again;
  }
  const { order, subtotal, discountAmount, totalDue, balance, amountToCharge } = await withTenant(tenantId, async (tx) => {
    const result = await getBarOrderBalance(tx, tenantId, orderId);
    assertPropertyContextMatch(result.order.propertyId, contextPropertyId);
    // EPIC 1 gap-closure — a room-linked tab is settled through the room
    // folio at checkout, never paid directly here (same rule
    // payKitchenOrder already enforces — see OrderNotPayableError there).
    if (result.order.status !== "SERVED" || result.order.reservationId) throw new OrderNotOpenForPaymentError();
    if (result.balance <= 0) throw new OrderAlreadySettledError();
    const requested = input.amount !== undefined ? round2(input.amount) : result.balance;
    if (requested <= 0) throw new InvalidPaymentAmountError();
    const amountToCharge = Math.min(requested, result.balance);
    return { ...result, amountToCharge };
  });

  if (input.method === "MPESA" || input.method === "CARD") {
    if (input.method === "MPESA" && !input.phoneNumber) throw new MpesaPhoneRequiredError();
    const payment = await initiateGatewayPayment({
      tenantId,
      propertyId: order.propertyId,
      businessUnitId: "bar",
      referenceType: "bar_order",
      referenceId: order.id,
      amount: amountToCharge,
      method: input.method,
      phoneNumber: input.phoneNumber,
      transactionDesc: `Bar Order ${order.id}`,
      subtotal,
      discountAmount,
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

  // The cash path is ONE transaction under a row lock on the order: the balance is re-read after the lock is held, so two simultaneous
  // collections cannot both see the same open balance and each take it.
  try {
    return await withTenant(tenantId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM bar_orders WHERE id = ${orderId} FOR UPDATE`;
      const fresh = await getBarOrderBalance(tx, tenantId, orderId);
      if (fresh.order.status !== "SERVED" || fresh.order.reservationId) throw new OrderNotOpenForPaymentError();
      if (fresh.balance <= 0) throw new OrderAlreadySettledError();
      const requested = input.amount !== undefined ? round2(input.amount) : fresh.balance;
      if (requested <= 0) throw new InvalidPaymentAmountError();
      const amountNow = Math.min(requested, fresh.balance);
      const recorded = await recordGenericPayment(
        tenantId,
        {
          propertyId: fresh.order.propertyId,
          businessUnitId: "bar",
          amount: amountNow,
          method: "CASH",
          referenceType: "bar_order",
          referenceId: fresh.order.id,
          subtotal: fresh.subtotal,
          discountAmount: fresh.discountAmount,
          clientRequestId: key,
        },
        tx,
      );
      await settleBarOrderIfFullyPaid(tx, tenantId, orderId);
      const updated = await tx.barOrder.findUniqueOrThrow({ where: { id: orderId } });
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

// Shared by the synchronous CASH/CARD path above and the async M-Pesa
// callback (via orderSettlementRegistry) — idempotent and defensive,
// same shape as Kitchen's settleKitchenOrderIfFullyPaid.
export async function settleBarOrderIfFullyPaid(tx: Prisma.TransactionClient, tenantId: string, orderId: string): Promise<void> {
  const { order, balance } = await getBarOrderBalance(tx, tenantId, orderId);
  if (order.status !== "SERVED" || balance > 0) return;
  await tx.barOrder.update({ where: { id: orderId }, data: { status: "PAID" } });
}

registerOrderSettlementHandler("bar_order", settleBarOrderIfFullyPaid);

export class OrderNotVoidableError extends Error {
  constructor() {
    super("Only a served or paid order can be voided.");
  }
}

// Reverses a SERVED or PAID order after the fact — distinct from
// cancelBarOrder (CANCELLED, pre-payment only). Voiding a PAID order
// also refunds every COMPLETED payment against it and credits back any
// recipe-driven stock consumption, same as Kitchen's voidKitchenOrder.
export async function voidBarOrder(tenantId: string, orderId: string, input: { reason?: string; voidedByStaffId?: string }, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.barOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (order.status !== "SERVED" && order.status !== "PAID") throw new OrderNotVoidableError();

    if (order.status === "PAID") {
      const payments = await tx.payment.findMany({ where: { referenceType: "bar_order", referenceId: orderId, status: "COMPLETED" } });
      // P2-02: a configured approval policy for these refunds stops the whole void before anything changes.
      await assertVoidRefundsNotGated(tx, tenantId, payments);
      for (const payment of payments) {
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: "REFUNDED", refundReason: input.reason ?? "Order voided", refundedByStaffId: input.voidedByStaffId, refundedAt: new Date() },
        });
        await recordRefundNoteIfReceipted(tx, tenantId, payment.id, null);
      }
    }

    const updated = await tx.barOrder.update({
      where: { id: orderId },
      data: { status: "VOIDED", voidReason: input.reason, voidedByStaffId: input.voidedByStaffId, voidedAt: new Date() },
    });
    await reverseRecipeConsumptionForBarOrder(tx, tenantId, orderId, order.propertyId, `Reversed: Bar Order ${orderId} voided`);
    return updated;
  });
}

export class OrderNotSplittableError extends Error {
  constructor(reason: string) {
    super(`This order can't be split: ${reason}`);
  }
}

// Splitting one tab into separate checks — moves the chosen items onto a
// brand new BarOrder at the same table/seat, exactly the same convention
// splitKitchenOrder already established (see its own comment for the
// full reasoning, including why this is restricted to before any
// discount/payment).
export async function splitBarOrder(tenantId: string, orderId: string, itemIdsToSplitOff: string[], contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.barOrder.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);

    if (order.status === "PAID" || order.status === "VOIDED" || order.status === "CANCELLED") {
      throw new OrderNotSplittableError("only an order that's still open can be split.");
    }
    if (Number(order.discountAmount) > 0) {
      throw new OrderNotSplittableError("a discount has already been applied to the whole bill.");
    }

    const orderItemIds = new Set(order.items.map((i) => i.id));
    const selected = itemIdsToSplitOff.filter((id) => orderItemIds.has(id));
    if (selected.length === 0) throw new OrderNotSplittableError("no valid items were selected to move to a new check.");
    if (selected.length === order.items.length) throw new OrderNotSplittableError("at least one item must stay on the original check.");

    const newOrder = await tx.barOrder.create({
      data: {
        tenantId,
        propertyId: order.propertyId,
        tableId: order.tableId,
        seatId: order.seatId,
        guestName: order.guestName ? `${order.guestName} (split)` : "Split tab",
        status: order.status,
        staffId: order.staffId,
      },
    });

    await tx.barOrderItem.updateMany({ where: { id: { in: selected } }, data: { barOrderId: newOrder.id } });
    await tx.barOrderItemConsumption.updateMany({ where: { barOrderItemId: { in: selected } }, data: { barOrderId: newOrder.id } });

    const [updatedOriginal, updatedNew] = await Promise.all([
      tx.barOrder.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } }),
      tx.barOrder.findUniqueOrThrow({ where: { id: newOrder.id }, include: { items: true } }),
    ]);

    return { original: updatedOriginal, split: updatedNew };
  });
}

export class OrderNotHoldableError extends Error {
  constructor() {
    super("Only a newly-opened tab (not yet sent to the bar) can be put on hold.");
  }
}
export class OrderNotOnHoldError extends Error {
  constructor() {
    super("This tab isn't on hold.");
  }
}

// EPIC 1 gap-closure — mirrors kitchenService.holdOrder/resumeOrder
// exactly (see that function's own comment): a layered flag, only
// reachable from OPEN (the state right after createBarOrder, before the
// bar has started on it).
export async function holdBarOrder(tenantId: string, orderId: string, reason: string | undefined, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.barOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (order.status !== "OPEN" || order.isOnHold) throw new OrderNotHoldableError();
    return tx.barOrder.update({ where: { id: orderId }, data: { isOnHold: true, holdReason: reason, heldAt: new Date() } });
  });
}

export async function resumeBarOrder(tenantId: string, orderId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.barOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (!order.isOnHold) throw new OrderNotOnHoldError();
    return tx.barOrder.update({ where: { id: orderId }, data: { isOnHold: false, holdReason: null } });
  });
}

export class OrderItemAlreadyVoidedError extends Error {
  constructor() {
    super("This line is already voided.");
  }
}

// Mirrors kitchenService.voidOrderItem exactly — see that function's own
// comment.
export async function voidBarOrderItem(
  tenantId: string,
  orderId: string,
  itemId: string,
  input: { reason?: string; voidedByStaffId?: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const { order, totalPaid } = await getBarOrderBalance(tx, tenantId, orderId);
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (totalPaid > 0) throw new DiscountAfterPaymentError();
    const item = order.items.find((i) => i.id === itemId);
    if (!item || item.voidedAt) throw new OrderItemAlreadyVoidedError();

    const updated = await tx.barOrderItem.update({
      where: { id: itemId },
      data: { voidedAt: new Date(), voidedByStaffId: input.voidedByStaffId, voidReason: input.reason },
    });

    const consumptions = await tx.barOrderItemConsumption.findMany({ where: { tenantId, barOrderItemId: itemId, reversedAt: null } });
    for (const c of consumptions) {
      await recordMovement(tx, tenantId, c.inventoryItemId, "ADJUSTED", Number(c.quantity), { note: `Reversed: Bar Order line ${itemId} voided` }, order.propertyId);
      await tx.barOrderItemConsumption.update({ where: { id: c.id }, data: { reversedAt: new Date() } });
    }

    return updated;
  });
}

export class OrderNotMergeableError extends Error {
  constructor() {
    super("Only two open tabs (not paid, voided, or cancelled) at the same property can be merged.");
  }
}

// Mirrors kitchenService.mergeOrders exactly — see that function's own
// comment.
export async function mergeBarOrders(tenantId: string, sourceOrderId: string, targetOrderId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const [source, target] = await Promise.all([
      tx.barOrder.findUniqueOrThrow({ where: { id: sourceOrderId } }),
      tx.barOrder.findUniqueOrThrow({ where: { id: targetOrderId } }),
    ]);
    assertPropertyContextMatch(source.propertyId, contextPropertyId);
    assertPropertyContextMatch(target.propertyId, contextPropertyId);
    const closedStatuses: BarOrderStatus[] = ["PAID", "VOIDED", "CANCELLED"];
    if (source.id === target.id || source.propertyId !== target.propertyId || closedStatuses.includes(source.status) || closedStatuses.includes(target.status)) {
      throw new OrderNotMergeableError();
    }

    await tx.barOrderItem.updateMany({ where: { barOrderId: sourceOrderId }, data: { barOrderId: targetOrderId } });
    await tx.barOrderItemConsumption.updateMany({ where: { barOrderId: sourceOrderId }, data: { barOrderId: targetOrderId } });
    await tx.barOrder.update({ where: { id: sourceOrderId }, data: { status: "CANCELLED", mergedIntoOrderId: targetOrderId } });

    return tx.barOrder.findUniqueOrThrow({ where: { id: targetOrderId }, include: barOrderInclude });
  });
}

export class OrderNotTransferableError extends Error {
  constructor() {
    super("Only an open tab (not paid, voided, or cancelled) can be moved to a different table.");
  }
}

// Mirrors kitchenService.transferKitchenOrderTable — a party moving
// tables mid-service.
export async function transferBarOrderTable(tenantId: string, orderId: string, tableId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.barOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (["PAID", "VOIDED", "CANCELLED"].includes(order.status)) throw new OrderNotTransferableError();
    const table = await tx.barTable.findUniqueOrThrow({ where: { id: tableId }, select: { propertyId: true } });
    if (table.propertyId !== order.propertyId) throw new TableOrSeatPropertyMismatchError(order.propertyId);
    return tx.barOrder.update({ where: { id: orderId }, data: { tableId } });
  });
}
