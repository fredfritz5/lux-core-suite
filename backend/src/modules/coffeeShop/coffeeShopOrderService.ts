import { adoptNewOrderCharge, resolveChargeableStay } from "../roomCharges/roomChargeService.js";
import { getRequestContext } from "../../shared/audit/requestContext.js";
import { assertVoidRefundsNotGated } from "../approvals/approvalGate.js";
import { recordRefundNoteIfReceipted } from "../receipts/receiptService.js";
import { CoffeeShopOrderStatus, type Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { assertValidCoffeeShopOrderTransition } from "./coffeeShopOrderStateMachine.js";
import { recordGenericPayment, initiateGatewayPayment } from "../payments/paymentService.js";
import { registerOrderSettlementHandler } from "../payments/orderSettlementRegistry.js";
import { recordMovement } from "../inventory/inventoryService.js";
import { findOrCreateGuest } from "../guests/guestService.js";
import { resolveItemNameAndPrice } from "../pricing/polymorphicItem.js";
import { getConfig } from "../businessUnits/businessUnitService.js";

// Coffee Shop/Cafeteria operational-completeness pass — brings
// CoffeeShopOrder up to the same POS-lifecycle depth Bar/Kitchen already
// have (split/partial payment, void+auto-refund, order-level discount,
// recipe-driven inventory consumption, variants, tabs, split checks,
// M-Pesa), mirroring barOrderService.ts function-for-function, while
// preserving Coffee Shop's own real modifier-group validation
// (minSelect/maxSelect against CoffeeShopMenuItemModifierGroup) that Bar
// has no equivalent of.

export class CounterOrSeatingAreaPropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`The selected counter or seating area does not belong to property ${propertyId}`);
  }
}

export class InvalidModifierSelectionError extends Error {}

export class InvalidMenuItemVariantError extends Error {
  constructor(name: string) {
    super(`That variant doesn't belong to "${name}".`);
  }
}

export class OrderNotOpenForPaymentError extends Error {
  constructor() {
    super("Only a SERVED order can be paid.");
  }
}

export function listCoffeeShopOrders(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.coffeeShopOrder.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: {
        counter: { select: { id: true, name: true } },
        seatingArea: { select: { id: true, name: true } },
        room: { select: { id: true, label: true } },
        guest: { select: { id: true, name: true, phone: true } },
        staff: { select: { id: true, fullName: true } },
        items: {
          include: {
            menuItem: { select: { id: true, name: true } },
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

// EPIC 1 gap-closure — exactly one of menuItemId/comboId per line, same
// convention as CreateKitchenOrderItemInput/BarOrderItemInput.
interface CoffeeShopOrderItemInput {
  menuItemId?: string;
  comboId?: string;
  variantId?: string;
  quantity: number;
  modifierIds?: string[];
  comboSelections?: { choiceGroupId: string; itemId: string }[];
}

export class InvalidComboSelectionError extends Error {}
export class ComboPropertyMismatchError extends Error {
  constructor(comboId: string, propertyId: string) {
    super(`Combo ${comboId} does not belong to property ${propertyId}`);
  }
}

// Mirrors kitchenService.buildComboLine/barOrderService.buildBarComboLine
// exactly — see either's own comment for the choice-group resolution
// logic.
async function buildCoffeeShopComboLine(tx: Prisma.TransactionClient, tenantId: string, orderPropertyId: string, item: CoffeeShopOrderItemInput) {
  const combo = await tx.combo.findUniqueOrThrow({ where: { id: item.comboId! }, include: { components: true } });
  if (combo.propertyId !== orderPropertyId) throw new ComboPropertyMismatchError(item.comboId!, orderPropertyId);

  const fixed = combo.components.filter((c) => !c.choiceGroupId);
  const choiceGroupIds = [...new Set(combo.components.filter((c) => c.choiceGroupId).map((c) => c.choiceGroupId!))];

  const resolvedComponents = [...fixed];
  for (const groupId of choiceGroupIds) {
    const alternatives = combo.components.filter((c) => c.choiceGroupId === groupId);
    const selection = (item.comboSelections ?? []).find((s) => s.choiceGroupId === groupId);
    if (!selection) throw new InvalidComboSelectionError(`"${combo.name}" requires a selection for one of its choice groups.`);
    const chosen = alternatives.find((a) => a.itemId === selection.itemId);
    if (!chosen) throw new InvalidComboSelectionError(`"${selection.itemId}" is not a valid choice for "${combo.name}".`);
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

// Recipe-driven consumption (RecipeIngredient itemType
// "coffee_shop_menu_item" — the first call site to actually use this
// itemType) — same choke point/audit-ledger pattern as Bar/Kitchen.
// Combo lines (menuItemId null) are skipped, same as Kitchen/Bar.
async function consumeRecipeIngredientsForCoffeeShopOrderItems(
  tx: Prisma.TransactionClient,
  tenantId: string,
  propertyId: string,
  coffeeShopOrderId: string,
  items: { id: string; menuItemId: string | null; quantity: number }[],
) {
  for (const item of items) {
    if (!item.menuItemId) continue;
    const recipe = await tx.recipeIngredient.findMany({ where: { tenantId, itemType: "coffee_shop_menu_item", itemId: item.menuItemId } });
    for (const line of recipe) {
      const quantityConsumed = Number(line.quantityPerUnit) * item.quantity;
      const updated = await recordMovement(
        tx,
        tenantId,
        line.inventoryItemId,
        "CONSUMED",
        -quantityConsumed,
        { department: "COFFEE_SHOP", note: "Recipe consumption: Coffee Shop Order" },
        propertyId,
      );
      await tx.coffeeShopOrderItemConsumption.create({
        data: {
          tenantId,
          coffeeShopOrderId,
          coffeeShopOrderItemId: item.id,
          inventoryItemId: line.inventoryItemId,
          inventoryItemName: updated.name,
          unit: updated.unit,
          quantity: quantityConsumed,
        },
      });
    }
  }
}

async function reverseRecipeConsumptionForCoffeeShopOrder(
  tx: Prisma.TransactionClient,
  tenantId: string,
  coffeeShopOrderId: string,
  propertyId: string,
  reason: string,
) {
  const consumptions = await tx.coffeeShopOrderItemConsumption.findMany({ where: { tenantId, coffeeShopOrderId, reversedAt: null } });
  for (const c of consumptions) {
    await recordMovement(tx, tenantId, c.inventoryItemId, "ADJUSTED", Number(c.quantity), { note: reason }, propertyId);
    await tx.coffeeShopOrderItemConsumption.update({ where: { id: c.id }, data: { reversedAt: new Date() } });
  }
}

// Price snapshot at order time (unitPrice + optional variant override on
// the item, name+priceDelta on each selected modifier) — same convention
// as KitchenOrderItem/BarOrderItem, extended with Coffee Shop's own real
// modifier-group validation that neither of those units has.
async function resolveCoffeeShopOrderItemsData(
  tx: Prisma.TransactionClient,
  tenantId: string,
  propertyId: string,
  items: CoffeeShopOrderItemInput[],
) {
  return Promise.all(
    items.map(async (item) => {
      if (Boolean(item.menuItemId) === Boolean(item.comboId)) {
        throw new InvalidModifierSelectionError("Each order line must be exactly one menu item or one combo, not both or neither.");
      }
      if (item.comboId) {
        return buildCoffeeShopComboLine(tx, tenantId, propertyId, item);
      }

      const menuItem = await tx.coffeeShopMenuItem.findUniqueOrThrow({
        where: { id: item.menuItemId! },
        include: { modifierLinks: { include: { modifierGroup: { include: { modifiers: true } } } } },
      });
      if (menuItem.propertyId !== propertyId) throw new CounterOrSeatingAreaPropertyMismatchError(propertyId);

      const selectedIds = new Set(item.modifierIds ?? []);
      const selectedModifiers: { name: string; priceDelta: number }[] = [];

      for (const link of menuItem.modifierLinks) {
        const group = link.modifierGroup;
        const picked = group.modifiers.filter((m) => selectedIds.has(m.id));
        if (picked.length < group.minSelect) {
          throw new InvalidModifierSelectionError(
            `"${menuItem.name}" requires at least ${group.minSelect} selection(s) from "${group.name}".`,
          );
        }
        if (picked.length > group.maxSelect) {
          throw new InvalidModifierSelectionError(
            `"${menuItem.name}" allows at most ${group.maxSelect} selection(s) from "${group.name}".`,
          );
        }
        selectedModifiers.push(...picked.map((m) => ({ name: m.name, priceDelta: Number(m.priceDelta) })));
      }

      let unitPrice = menuItem.price;
      let variantName: string | undefined;
      if (item.variantId) {
        const variant = await tx.itemVariant.findUniqueOrThrow({ where: { id: item.variantId } });
        if (variant.itemType !== "coffee_shop_menu_item" || variant.itemId !== item.menuItemId) {
          throw new InvalidMenuItemVariantError(menuItem.name);
        }
        unitPrice = variant.priceOverride;
        variantName = variant.name;
      }

      return {
        tenantId,
        menuItemId: item.menuItemId,
        variantId: item.variantId,
        variantName,
        quantity: item.quantity,
        unitPrice,
        modifiers: { create: selectedModifiers.map((m) => ({ tenantId, ...m })) },
      };
    }),
  );
}

export class RoomPropertyMismatchError extends Error {
  constructor(roomId: string, propertyId: string) {
    super(`Room ${roomId} does not belong to property ${propertyId}`);
  }
}

interface CreateCoffeeShopOrderInput {
  counterId?: string;
  seatingAreaId?: string;
  // EPIC 1 gap-closure — room charge, mirroring createKitchenOrder's
  // roomId param exactly: when reservationId isn't given, auto-resolves
  // it from whichever stay currently has the room checked in.
  roomId?: string;
  // Phase 6 gap-closure (2026-08-31) — see barOrderService.ts's matching
  // field comment: lets a caller that already knows the exact
  // reservation (the guest portal) say so directly instead of falling
  // back to "whichever reservation currently has this room checked in,"
  // which mis-attributes the order when a room briefly has two
  // CHECKED_IN reservations at once.
  reservationId?: string;
  guestName?: string;
  guestPhone?: string;
  staffId?: string;
  notes?: string;
  items: CoffeeShopOrderItemInput[];
}

const coffeeShopOrderInclude = {
  items: { include: { menuItem: true, combo: true, modifiers: true, comboSelections: true } },
} as const;

export async function createCoffeeShopOrder(tenantId: string, propertyId: string, input: CreateCoffeeShopOrderInput) {
  return withTenant(tenantId, async (tx) => {
    if (input.counterId) {
      const counter = await tx.coffeeShopCounter.findUniqueOrThrow({ where: { id: input.counterId }, select: { propertyId: true } });
      if (counter.propertyId !== propertyId) throw new CounterOrSeatingAreaPropertyMismatchError(propertyId);
    }
    if (input.seatingAreaId) {
      const seatingArea = await tx.coffeeShopSeatingArea.findUniqueOrThrow({ where: { id: input.seatingAreaId }, select: { propertyId: true } });
      if (seatingArea.propertyId !== propertyId) throw new CounterOrSeatingAreaPropertyMismatchError(propertyId);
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

    // EPIC 1 gap-closure — a sequential pickup ticket number, reset every
    // day per property: count of today's orders at this property, plus
    // one. A simple count-based counter, not a DB sequence — matches the
    // codebase's existing lightweight-counter style; a rare double-count
    // under very high concurrency is an acceptable tradeoff for a display
    // number, not a financial or uniqueness-critical value.
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todaysOrderCount = await tx.coffeeShopOrder.count({ where: { tenantId, propertyId, createdAt: { gte: startOfToday } } });

    const guest = input.guestPhone ? await findOrCreateGuest(tx, tenantId, { name: input.guestName ?? "Guest", phone: input.guestPhone }) : null;
    const itemsData = await resolveCoffeeShopOrderItemsData(tx, tenantId, propertyId, input.items);

    const order = await tx.coffeeShopOrder.create({
      data: {
        tenantId,
        propertyId,
        counterId: input.counterId,
        seatingAreaId: input.seatingAreaId,
        roomId: input.roomId,
        reservationId: currentStay?.id,
        queueNumber: todaysOrderCount + 1,
        guestName: input.guestName,
        guestId: guest?.id,
        staffId: input.staffId,
        notes: input.notes,
        items: { create: itemsData },
      },
      include: coffeeShopOrderInclude,
    });

    if (currentStay) {
      await adoptNewOrderCharge(tx, { tenantId, sourceType: "coffee_shop_order", sourceId: order.id, stay: { id: currentStay.id, roomId: currentStay.roomId, propertyId }, actorUserId: getRequestContext()?.staff?.userId ?? null });
    }

    await consumeRecipeIngredientsForCoffeeShopOrderItems(
      tx,
      tenantId,
      propertyId,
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

// Tabs — mirrors addItemsToBarOrder: adding to an already-SERVED order
// reopens it to PREPARING (status is tracked per order, not per line).
export async function addItemsToCoffeeShopOrder(
  tenantId: string,
  orderId: string,
  items: CoffeeShopOrderItemInput[],
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.coffeeShopOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (order.status === "PAID" || order.status === "VOIDED" || order.status === "CANCELLED") {
      throw new OrderNotOpenError();
    }

    const existingItemIds = new Set(
      (await tx.coffeeShopOrderItem.findMany({ where: { coffeeShopOrderId: orderId }, select: { id: true } })).map((i) => i.id),
    );
    const itemsData = await resolveCoffeeShopOrderItemsData(tx, tenantId, order.propertyId, items);
    const wasServed = order.status === "SERVED";

    const updated = await tx.coffeeShopOrder.update({
      where: { id: orderId },
      data: { items: { create: itemsData }, status: wasServed ? "PREPARING" : order.status },
      include: coffeeShopOrderInclude,
    });

    const newItems = updated.items.filter((i) => !existingItemIds.has(i.id));
    await consumeRecipeIngredientsForCoffeeShopOrderItems(
      tx,
      tenantId,
      order.propertyId,
      order.id,
      newItems.map((i) => ({ id: i.id, menuItemId: i.menuItemId, quantity: i.quantity })),
    );

    return updated;
  });
}

async function transitionCoffeeShopOrder(tenantId: string, orderId: string, to: CoffeeShopOrderStatus, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.coffeeShopOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    assertValidCoffeeShopOrderTransition(order.status, to);
    return tx.coffeeShopOrder.update({ where: { id: orderId }, data: { status: to } });
  });
}

export const startPreparing = (tenantId: string, orderId: string, contextPropertyId?: string) =>
  transitionCoffeeShopOrder(tenantId, orderId, "PREPARING", contextPropertyId);

export const markServed = (tenantId: string, orderId: string, contextPropertyId?: string) =>
  transitionCoffeeShopOrder(tenantId, orderId, "SERVED", contextPropertyId);

// Not built on transitionCoffeeShopOrder (unlike start/served) since
// cancelling also has to reverse any recipe-driven stock consumption
// from createCoffeeShopOrder — same reasoning as Bar/Kitchen.
export async function cancelCoffeeShopOrder(tenantId: string, orderId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.coffeeShopOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    assertValidCoffeeShopOrderTransition(order.status, "CANCELLED");
    const updated = await tx.coffeeShopOrder.update({ where: { id: orderId }, data: { status: "CANCELLED" } });
    await reverseRecipeConsumptionForCoffeeShopOrder(tx, tenantId, orderId, order.propertyId, `Reversed: Coffee Shop Order ${orderId} cancelled`);
    return updated;
  });
}

const round2 = (n: number) => Math.round(n * 100) / 100;

// The bill's totals, computed fresh every time, including each item's
// modifiers — same reasoning as getBarOrderBalance. No tax/service-charge
// line here either, for the same explicitly scoped-out reason Bar has
// none (Coffee Shop has no settings-page equivalent yet).
async function getCoffeeShopOrderBalance(tx: Prisma.TransactionClient, tenantId: string, orderId: string) {
  const order = await tx.coffeeShopOrder.findUniqueOrThrow({ where: { id: orderId }, include: { items: { include: { modifiers: true } } } });
  // EPIC 1 gap-closure — a voided line contributes nothing, same as
  // getKitchenOrderBalance/getBarOrderBalance.
  const subtotal = order.items.reduce((sum, item) => {
    if (item.voidedAt) return sum;
    const modifiersTotal = item.modifiers.reduce((s, m) => s + Number(m.priceDelta), 0);
    return sum + (Number(item.unitPrice) + modifiersTotal) * item.quantity;
  }, 0);
  const discountAmount = Number(order.discountAmount);

  // Tax/service-charge rates come from this Business Unit's own settings
  // page (dashboard.coffee-shop.settings.tsx) via the same generic
  // BusinessUnitInstallation.settings bag every unit uses — see
  // kitchenService.getKitchenOrderBalance's identical fix for the full
  // reasoning (Restaurant gap-closure, applied here for parity).
  const settings = (await getConfig(tenantId, "coffee_shop")) ?? {};
  const taxRatePercent = Number(settings.taxRatePercent) || 0;
  const serviceChargePercent = Number(settings.serviceChargePercent) || 0;
  const taxableBase = subtotal - discountAmount;
  const taxAmount = round2(taxableBase * (taxRatePercent / 100));
  const serviceChargeAmount = round2(taxableBase * (serviceChargePercent / 100));
  const totalDue = round2(taxableBase + taxAmount + serviceChargeAmount);

  const payments = await tx.payment.findMany({ where: { referenceType: "coffee_shop_order", referenceId: orderId, status: "COMPLETED" } });
  const totalPaid = round2(payments.reduce((sum, p) => sum + Number(p.amount), 0));

  return { order, subtotal: round2(subtotal), discountAmount, taxAmount, serviceChargeAmount, totalDue, totalPaid, balance: round2(totalDue - totalPaid) };
}

export async function getCoffeeShopOrderBalancePublic(tenantId: string, orderId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const result = await getCoffeeShopOrderBalance(tx, tenantId, orderId);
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

export async function applyCoffeeShopOrderDiscount(
  tenantId: string,
  orderId: string,
  input: { discountAmount: number; discountReason?: string; discountedByStaffId?: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const { order, subtotal, totalPaid } = await getCoffeeShopOrderBalance(tx, tenantId, orderId);
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (totalPaid > 0) throw new DiscountAfterPaymentError();
    const discountAmount = round2(input.discountAmount);
    if (discountAmount > subtotal) throw new DiscountExceedsSubtotalError();
    return tx.coffeeShopOrder.update({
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

// Settling the tab — mirrors payBarOrder exactly: validate/compute in a
// short transaction, then branch outside any transaction for MPESA
// (a slow external HTTP call must not hold a Prisma interactive
// transaction open), CASH/CARD settles inline in a second transaction.
export async function payCoffeeShopOrder(
  tenantId: string,
  orderId: string,
  input: { method: "CASH" | "CARD" | "MPESA"; amount?: number; phoneNumber?: string; callbackBaseUrl?: string },
  contextPropertyId?: string,
) {
  const { order, subtotal, discountAmount, totalDue, balance, amountToCharge } = await withTenant(tenantId, async (tx) => {
    const result = await getCoffeeShopOrderBalance(tx, tenantId, orderId);
    assertPropertyContextMatch(result.order.propertyId, contextPropertyId);
    // EPIC 1 gap-closure — a room-linked order is settled through the
    // room folio at checkout, never paid directly here (same rule
    // payKitchenOrder/payBarOrder already enforce).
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
      businessUnitId: "coffee_shop",
      referenceType: "coffee_shop_order",
      referenceId: order.id,
      amount: amountToCharge,
      method: input.method,
      phoneNumber: input.phoneNumber,
      transactionDesc: `Coffee Shop Order ${order.id}`,
      subtotal,
      discountAmount,
    });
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

  return withTenant(tenantId, async (tx) => {
    await recordGenericPayment(tenantId, {
      propertyId: order.propertyId,
      businessUnitId: "coffee_shop",
      amount: amountToCharge,
      method: "CASH",
      referenceType: "coffee_shop_order",
      referenceId: order.id,
      subtotal,
      discountAmount,
    });
    await settleCoffeeShopOrderIfFullyPaid(tx, tenantId, orderId);
    const updated = await tx.coffeeShopOrder.findUniqueOrThrow({ where: { id: orderId } });
    return { ...updated, totalDue, totalPaid: round2(totalDue - balance + amountToCharge), balance: round2(balance - amountToCharge) };
  });
}

// Shared by the synchronous CASH/CARD path above and the async M-Pesa
// callback (via orderSettlementRegistry) — idempotent and defensive,
// same shape as settleBarOrderIfFullyPaid.
export async function settleCoffeeShopOrderIfFullyPaid(tx: Prisma.TransactionClient, tenantId: string, orderId: string): Promise<void> {
  const { order, balance } = await getCoffeeShopOrderBalance(tx, tenantId, orderId);
  if (order.status !== "SERVED" || balance > 0) return;
  await tx.coffeeShopOrder.update({ where: { id: orderId }, data: { status: "PAID" } });
}

registerOrderSettlementHandler("coffee_shop_order", settleCoffeeShopOrderIfFullyPaid);

export class OrderNotVoidableError extends Error {
  constructor() {
    super("Only a served or paid order can be voided.");
  }
}

// Reverses a SERVED or PAID order after the fact — distinct from
// cancelCoffeeShopOrder (CANCELLED, pre-payment only). Voiding a PAID
// order also refunds every COMPLETED payment against it and credits
// back any recipe-driven stock consumption, same as voidBarOrder.
export async function voidCoffeeShopOrder(
  tenantId: string,
  orderId: string,
  input: { reason?: string; voidedByStaffId?: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.coffeeShopOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (order.status !== "SERVED" && order.status !== "PAID") throw new OrderNotVoidableError();

    if (order.status === "PAID") {
      const payments = await tx.payment.findMany({ where: { referenceType: "coffee_shop_order", referenceId: orderId, status: "COMPLETED" } });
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

    const updated = await tx.coffeeShopOrder.update({
      where: { id: orderId },
      data: { status: "VOIDED", voidReason: input.reason, voidedByStaffId: input.voidedByStaffId, voidedAt: new Date() },
    });
    await reverseRecipeConsumptionForCoffeeShopOrder(tx, tenantId, orderId, order.propertyId, `Reversed: Coffee Shop Order ${orderId} voided`);
    return updated;
  });
}

export class OrderNotSplittableError extends Error {
  constructor(reason: string) {
    super(`This order can't be split: ${reason}`);
  }
}

// Splitting one tab into separate checks — moves the chosen items onto a
// brand new CoffeeShopOrder at the same counter/seating area, same
// convention splitBarOrder/splitKitchenOrder already established.
export async function splitCoffeeShopOrder(tenantId: string, orderId: string, itemIdsToSplitOff: string[], contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.coffeeShopOrder.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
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

    const newOrder = await tx.coffeeShopOrder.create({
      data: {
        tenantId,
        propertyId: order.propertyId,
        counterId: order.counterId,
        seatingAreaId: order.seatingAreaId,
        guestName: order.guestName ? `${order.guestName} (split)` : "Split tab",
        status: order.status,
        staffId: order.staffId,
      },
    });

    await tx.coffeeShopOrderItem.updateMany({ where: { id: { in: selected } }, data: { coffeeShopOrderId: newOrder.id } });
    await tx.coffeeShopOrderItemConsumption.updateMany({ where: { coffeeShopOrderItemId: { in: selected } }, data: { coffeeShopOrderId: newOrder.id } });

    const [updatedOriginal, updatedNew] = await Promise.all([
      tx.coffeeShopOrder.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } }),
      tx.coffeeShopOrder.findUniqueOrThrow({ where: { id: newOrder.id }, include: { items: true } }),
    ]);

    return { original: updatedOriginal, split: updatedNew };
  });
}

export class OrderNotHoldableError extends Error {
  constructor() {
    super("Only a newly-opened order (not yet sent for preparation) can be put on hold.");
  }
}
export class OrderNotOnHoldError extends Error {
  constructor() {
    super("This order isn't on hold.");
  }
}

// Mirrors kitchenService.holdOrder/resumeOrder and
// barOrderService.holdBarOrder/resumeBarOrder exactly.
export async function holdCoffeeShopOrder(tenantId: string, orderId: string, reason: string | undefined, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.coffeeShopOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (order.status !== "OPEN" || order.isOnHold) throw new OrderNotHoldableError();
    return tx.coffeeShopOrder.update({ where: { id: orderId }, data: { isOnHold: true, holdReason: reason, heldAt: new Date() } });
  });
}

export async function resumeCoffeeShopOrder(tenantId: string, orderId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.coffeeShopOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (!order.isOnHold) throw new OrderNotOnHoldError();
    return tx.coffeeShopOrder.update({ where: { id: orderId }, data: { isOnHold: false, holdReason: null } });
  });
}

export class OrderItemAlreadyVoidedError extends Error {
  constructor() {
    super("This line is already voided.");
  }
}

// Mirrors kitchenService.voidOrderItem/barOrderService.voidBarOrderItem
// exactly.
export async function voidCoffeeShopOrderItem(
  tenantId: string,
  orderId: string,
  itemId: string,
  input: { reason?: string; voidedByStaffId?: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const { order, totalPaid } = await getCoffeeShopOrderBalance(tx, tenantId, orderId);
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (totalPaid > 0) throw new DiscountAfterPaymentError();
    const item = order.items.find((i) => i.id === itemId);
    if (!item || item.voidedAt) throw new OrderItemAlreadyVoidedError();

    const updated = await tx.coffeeShopOrderItem.update({
      where: { id: itemId },
      data: { voidedAt: new Date(), voidedByStaffId: input.voidedByStaffId, voidReason: input.reason },
    });

    const consumptions = await tx.coffeeShopOrderItemConsumption.findMany({ where: { tenantId, coffeeShopOrderItemId: itemId, reversedAt: null } });
    for (const c of consumptions) {
      await recordMovement(tx, tenantId, c.inventoryItemId, "ADJUSTED", Number(c.quantity), { note: `Reversed: Coffee Shop Order line ${itemId} voided` }, order.propertyId);
      await tx.coffeeShopOrderItemConsumption.update({ where: { id: c.id }, data: { reversedAt: new Date() } });
    }

    return updated;
  });
}

export class OrderNotMergeableError extends Error {
  constructor() {
    super("Only two open orders (not paid, voided, or cancelled) at the same property can be merged.");
  }
}

// Mirrors kitchenService.mergeOrders/barOrderService.mergeBarOrders
// exactly.
export async function mergeCoffeeShopOrders(tenantId: string, sourceOrderId: string, targetOrderId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const [source, target] = await Promise.all([
      tx.coffeeShopOrder.findUniqueOrThrow({ where: { id: sourceOrderId } }),
      tx.coffeeShopOrder.findUniqueOrThrow({ where: { id: targetOrderId } }),
    ]);
    assertPropertyContextMatch(source.propertyId, contextPropertyId);
    assertPropertyContextMatch(target.propertyId, contextPropertyId);
    const closedStatuses: CoffeeShopOrderStatus[] = ["PAID", "VOIDED", "CANCELLED"];
    if (source.id === target.id || source.propertyId !== target.propertyId || closedStatuses.includes(source.status) || closedStatuses.includes(target.status)) {
      throw new OrderNotMergeableError();
    }

    await tx.coffeeShopOrderItem.updateMany({ where: { coffeeShopOrderId: sourceOrderId }, data: { coffeeShopOrderId: targetOrderId } });
    await tx.coffeeShopOrderItemConsumption.updateMany({ where: { coffeeShopOrderId: sourceOrderId }, data: { coffeeShopOrderId: targetOrderId } });
    await tx.coffeeShopOrder.update({ where: { id: sourceOrderId }, data: { status: "CANCELLED", mergedIntoOrderId: targetOrderId } });

    return tx.coffeeShopOrder.findUniqueOrThrow({ where: { id: targetOrderId }, include: coffeeShopOrderInclude });
  });
}

export class OrderNotTransferableError extends Error {
  constructor() {
    super("Only an open order (not paid, voided, or cancelled) can be moved to a different counter.");
  }
}

// Mirrors barOrderService.transferBarOrderTable — reassigning which
// counter an order is being picked up/prepared at.
export async function transferCoffeeShopOrderCounter(tenantId: string, orderId: string, counterId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.coffeeShopOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (["PAID", "VOIDED", "CANCELLED"].includes(order.status)) throw new OrderNotTransferableError();
    const counter = await tx.coffeeShopCounter.findUniqueOrThrow({ where: { id: counterId }, select: { propertyId: true } });
    if (counter.propertyId !== order.propertyId) throw new CounterOrSeatingAreaPropertyMismatchError(order.propertyId);
    return tx.coffeeShopOrder.update({ where: { id: orderId }, data: { counterId } });
  });
}
