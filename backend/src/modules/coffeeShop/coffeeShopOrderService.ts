import { CoffeeShopOrderStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { assertValidCoffeeShopOrderTransition } from "./coffeeShopOrderStateMachine.js";
import { recordGenericPayment } from "../payments/paymentService.js";

// Phase D3 — Coffee Shop's own Order model, replicating the Bar Orders
// pattern (see barOrderService.ts's comment) rather than Kitchen's order
// shape (counter/walk-up service, not room-delivered), but reusing
// Kitchen's modifier-selection validation (minSelect/maxSelect against
// CoffeeShopMenuItemModifierGroup) since Coffee Shop's modifier system is
// structurally identical to Kitchen's option groups.

export class CounterOrSeatingAreaPropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`The selected counter or seating area does not belong to property ${propertyId}`);
  }
}

export class InvalidModifierSelectionError extends Error {}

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
        items: { include: { menuItem: { select: { id: true, name: true } }, modifiers: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
  );
}

interface CreateCoffeeShopOrderInput {
  counterId?: string;
  seatingAreaId?: string;
  guestName?: string;
  staffId?: string;
  notes?: string;
  items: { menuItemId: string; quantity: number; modifierIds?: string[] }[];
}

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

    // Price snapshot at order time (unitPrice on the item, name+priceDelta
    // on each selected modifier) — same convention as
    // KitchenOrderItem/KitchenOrderItemOption and BarOrderItem.
    const itemsData = await Promise.all(
      input.items.map(async (item) => {
        const menuItem = await tx.coffeeShopMenuItem.findUniqueOrThrow({
          where: { id: item.menuItemId },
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

        return {
          tenantId,
          menuItemId: item.menuItemId,
          quantity: item.quantity,
          unitPrice: menuItem.price,
          modifiers: { create: selectedModifiers.map((m) => ({ tenantId, ...m })) },
        };
      }),
    );

    return tx.coffeeShopOrder.create({
      data: {
        tenantId,
        propertyId,
        counterId: input.counterId,
        seatingAreaId: input.seatingAreaId,
        guestName: input.guestName,
        staffId: input.staffId,
        notes: input.notes,
        items: { create: itemsData },
      },
      include: { items: { include: { menuItem: true, modifiers: true } } },
    });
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

export const cancelCoffeeShopOrder = (tenantId: string, orderId: string, contextPropertyId?: string) =>
  transitionCoffeeShopOrder(tenantId, orderId, "CANCELLED", contextPropertyId);

// Settles the tab through the shared, generalized Payment model
// (businessUnitId: "coffee_shop", referenceType: "coffee_shop_order") —
// same proof-of-standalone-POS pattern as payBarOrder.
export async function payCoffeeShopOrder(
  tenantId: string,
  orderId: string,
  input: { method: "CASH" | "CARD" },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.coffeeShopOrder.findUniqueOrThrow({ where: { id: orderId }, include: { items: { include: { modifiers: true } } } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    if (order.status !== "SERVED") throw new OrderNotOpenForPaymentError();

    const amount = order.items.reduce((sum, item) => {
      const modifiersTotal = item.modifiers.reduce((s, m) => s + Number(m.priceDelta), 0);
      return sum + (Number(item.unitPrice) + modifiersTotal) * item.quantity;
    }, 0);

    await recordGenericPayment(tenantId, {
      propertyId: order.propertyId,
      businessUnitId: "coffee_shop",
      amount,
      method: input.method,
      referenceType: "coffee_shop_order",
      referenceId: order.id,
    });

    return tx.coffeeShopOrder.update({ where: { id: orderId }, data: { status: "PAID" } });
  });
}
