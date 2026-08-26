import { BarOrderStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { assertValidBarOrderTransition } from "./barOrderStateMachine.js";
import { recordGenericPayment } from "../payments/paymentService.js";

// Phase D3 — the Master POS pattern-setter. Deliberately mirrors
// kitchenService.ts's shape (same price-snapshot-on-item convention,
// same tenant+property scoping, same table/seat-vs-order property
// consistency check as Kitchen's RoomPropertyMismatchError) rather than
// introducing a different structure — this is meant to be the template
// the other 6 catalog-only Business Units' own order models replicate,
// not a one-off.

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

export function listBarOrders(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.barOrder.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: {
        table: { select: { id: true, name: true } },
        seat: { select: { id: true, name: true } },
        items: { include: { drink: { select: { id: true, name: true } } } },
      },
      orderBy: { createdAt: "desc" },
    }),
  );
}

interface CreateBarOrderInput {
  tableId?: string;
  seatId?: string;
  guestName?: string;
  staffId?: string;
  notes?: string;
  items: { drinkId: string; quantity: number }[];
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

    // Price snapshot at order time, same convention as
    // KitchenOrderItem.unitPrice — a later drink price change must never
    // rewrite the price on an order already in flight.
    const itemsData = await Promise.all(
      input.items.map(async (item) => {
        const drink = await tx.barDrink.findUniqueOrThrow({ where: { id: item.drinkId }, select: { propertyId: true, price: true } });
        if (drink.propertyId !== propertyId) throw new TableOrSeatPropertyMismatchError(propertyId);
        return { tenantId, drinkId: item.drinkId, quantity: item.quantity, unitPrice: drink.price };
      }),
    );

    return tx.barOrder.create({
      data: {
        tenantId,
        propertyId,
        tableId: input.tableId,
        seatId: input.seatId,
        guestName: input.guestName,
        staffId: input.staffId,
        notes: input.notes,
        items: { create: itemsData },
      },
      include: { items: { include: { drink: true } } },
    });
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

export const cancelBarOrder = (tenantId: string, orderId: string, contextPropertyId?: string) =>
  transitionBarOrder(tenantId, orderId, "CANCELLED", contextPropertyId);

// Settling the tab: validates the order is actually payable, records the
// charge through the shared, generalized Payment model
// (businessUnitId: "bar", referenceType: "bar_order" — see
// paymentService.ts's recordGenericPayment and Payment's schema
// comment), and moves the order to PAID in the same step. This is the
// concrete proof that a Business Unit can record a real sale without
// Accommodation or a reservation anywhere in the chain.
export async function payBarOrder(
  tenantId: string,
  orderId: string,
  input: { method: "CASH" | "CARD" },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.barOrder.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (order.status !== "SERVED") throw new OrderNotOpenForPaymentError();

    const amount = order.items.reduce((sum, item) => sum + Number(item.unitPrice) * item.quantity, 0);

    await recordGenericPayment(tenantId, {
      propertyId: order.propertyId,
      businessUnitId: "bar",
      amount,
      method: input.method,
      referenceType: "bar_order",
      referenceId: order.id,
    });

    return tx.barOrder.update({ where: { id: orderId }, data: { status: "PAID" } });
  });
}
