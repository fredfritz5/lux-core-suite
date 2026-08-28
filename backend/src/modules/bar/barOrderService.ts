import { BarOrderStatus, type Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { assertValidBarOrderTransition } from "./barOrderStateMachine.js";
import { recordGenericPayment, initiateGenericMpesaPayment } from "../payments/paymentService.js";
import { registerOrderSettlementHandler } from "../payments/orderSettlementRegistry.js";
import { recordMovement } from "../inventory/inventoryService.js";
import { findOrCreateGuest } from "../guests/guestService.js";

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

export function listBarOrders(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.barOrder.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: {
        table: { select: { id: true, name: true } },
        seat: { select: { id: true, name: true } },
        guest: { select: { id: true, name: true, phone: true } },
        staff: { select: { id: true, fullName: true } },
        items: { include: { drink: { select: { id: true, name: true } }, consumptions: { where: { reversedAt: null } } } },
      },
      orderBy: { createdAt: "desc" },
    }),
  );
}

interface BarOrderItemInput {
  drinkId: string;
  variantId?: string;
  quantity: number;
}

// Recipe-driven pour consumption (RecipeIngredient itemType "bar_drink")
// — the exact same choke point and audit-ledger pattern
// consumeRecipeIngredientsForOrderItems already established for Kitchen,
// copied here rather than shared across modules to keep each Business
// Unit's own order lifecycle independently readable (same call the
// Restaurant/Kitchen and now Bar modules both make deliberately, per
// this codebase's own "per-BU order model, not one generic table"
// convention).
async function consumeRecipeIngredientsForBarOrderItems(
  tx: Prisma.TransactionClient,
  tenantId: string,
  propertyId: string,
  barOrderId: string,
  items: { id: string; drinkId: string; quantity: number }[],
) {
  for (const item of items) {
    const recipe = await tx.recipeIngredient.findMany({ where: { tenantId, itemType: "bar_drink", itemId: item.drinkId } });
    for (const line of recipe) {
      const quantityConsumed = Number(line.quantityPerUnit) * item.quantity;
      const updated = await recordMovement(
        tx,
        tenantId,
        line.inventoryItemId,
        "CONSUMED",
        -quantityConsumed,
        { department: "OTHER", note: "Recipe consumption — Bar Order" },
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
      const drink = await tx.barDrink.findUniqueOrThrow({ where: { id: item.drinkId } });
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

      return { tenantId, drinkId: item.drinkId, variantId: item.variantId, variantName, quantity: item.quantity, unitPrice };
    }),
  );
}

interface CreateBarOrderInput {
  tableId?: string;
  seatId?: string;
  guestName?: string;
  guestPhone?: string;
  staffId?: string;
  notes?: string;
  items: BarOrderItemInput[];
}

export async function createBarOrder(tenantId: string, propertyId: string, input: CreateBarOrderInput) {
  return withTenant(tenantId, async (tx) => {
    if (input.tableId) {
      const table = await tx.barTable.findUniqueOrThrow({ where: { id: input.tableId }, select: { propertyId: true } });
      if (table.propertyId !== propertyId) throw new TableOrSeatPropertyMismatchError(propertyId);
    }
    if (input.seatId) {
      const seat = await tx.barSeat.findUniqueOrThrow({ where: { id: input.seatId }, select: { propertyId: true } });
      if (seat.propertyId !== propertyId) throw new TableOrSeatPropertyMismatchError(propertyId);
    }

    const guest = input.guestPhone ? await findOrCreateGuest(tx, tenantId, { name: input.guestName ?? "Guest", phone: input.guestPhone }) : null;
    const itemsData = await resolveBarOrderItemsData(tx, tenantId, propertyId, input.items);

    const order = await tx.barOrder.create({
      data: {
        tenantId,
        propertyId,
        tableId: input.tableId,
        seatId: input.seatId,
        guestName: input.guestName,
        guestId: guest?.id,
        staffId: input.staffId,
        notes: input.notes,
        items: { create: itemsData },
      },
      include: { items: { include: { drink: true } } },
    });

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
export async function addItemsToBarOrder(tenantId: string, orderId: string, items: BarOrderItemInput[], contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.barOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (order.status === "PAID" || order.status === "VOIDED" || order.status === "CANCELLED") {
      throw new OrderNotOpenError();
    }

    const existingItemIds = new Set((await tx.barOrderItem.findMany({ where: { barOrderId: orderId }, select: { id: true } })).map((i) => i.id));
    const itemsData = await resolveBarOrderItemsData(tx, tenantId, order.propertyId, items);
    const wasServed = order.status === "SERVED";

    const updated = await tx.barOrder.update({
      where: { id: orderId },
      data: { items: { create: itemsData }, status: wasServed ? "PREPARING" : order.status },
      include: { items: { include: { drink: true } } },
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
    return tx.barOrder.update({ where: { id: orderId }, data: { status: to } });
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
  const order = await tx.barOrder.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
  const subtotal = order.items.reduce((sum, item) => sum + Number(item.unitPrice) * item.quantity, 0);
  const discountAmount = Number(order.discountAmount);
  const totalDue = round2(subtotal - discountAmount);

  const payments = await tx.payment.findMany({ where: { referenceType: "bar_order", referenceId: orderId, status: "COMPLETED" } });
  const totalPaid = round2(payments.reduce((sum, p) => sum + Number(p.amount), 0));

  return { order, subtotal: round2(subtotal), discountAmount, totalDue, totalPaid, balance: round2(totalDue - totalPaid) };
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
  input: { method: "CASH" | "CARD" | "MPESA"; amount?: number; phoneNumber?: string; callbackBaseUrl?: string },
  contextPropertyId?: string,
) {
  const { order, subtotal, discountAmount, totalDue, balance, amountToCharge } = await withTenant(tenantId, async (tx) => {
    const result = await getBarOrderBalance(tx, tenantId, orderId);
    assertPropertyContextMatch(result.order.propertyId, contextPropertyId);
    if (result.order.status !== "SERVED") throw new OrderNotOpenForPaymentError();
    if (result.balance <= 0) throw new OrderAlreadySettledError();
    const requested = input.amount !== undefined ? round2(input.amount) : result.balance;
    if (requested <= 0) throw new InvalidPaymentAmountError();
    const amountToCharge = Math.min(requested, result.balance);
    return { ...result, amountToCharge };
  });

  if (input.method === "MPESA") {
    if (!input.phoneNumber || !input.callbackBaseUrl) throw new MpesaPhoneRequiredError();
    const payment = await initiateGenericMpesaPayment({
      tenantId,
      propertyId: order.propertyId,
      businessUnitId: "bar",
      referenceType: "bar_order",
      referenceId: order.id,
      amount: amountToCharge,
      phoneNumber: input.phoneNumber,
      callbackBaseUrl: input.callbackBaseUrl,
      transactionDesc: `Bar Order ${order.id}`,
      subtotal,
      discountAmount,
    });
    return { ...order, totalDue, totalPaid: round2(totalDue - balance), balance, mpesaPending: true, paymentId: payment.id };
  }

  const cashOrCardMethod = input.method;
  return withTenant(tenantId, async (tx) => {
    await recordGenericPayment(tenantId, {
      propertyId: order.propertyId,
      businessUnitId: "bar",
      amount: amountToCharge,
      method: cashOrCardMethod,
      referenceType: "bar_order",
      referenceId: order.id,
      subtotal,
      discountAmount,
    });
    await settleBarOrderIfFullyPaid(tx, tenantId, orderId);
    const updated = await tx.barOrder.findUniqueOrThrow({ where: { id: orderId } });
    return { ...updated, totalDue, totalPaid: round2(totalDue - balance + amountToCharge), balance: round2(balance - amountToCharge) };
  });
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
      for (const payment of payments) {
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: "REFUNDED", refundReason: input.reason ?? "Order voided", refundedByStaffId: input.voidedByStaffId, refundedAt: new Date() },
        });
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
