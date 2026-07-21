import { KitchenOrderStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { publishEvent } from "../../shared/events/outbox.js";
import { assertValidKitchenOrderTransition } from "./kitchenOrderStateMachine.js";

export async function listMenuItems(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.menuItem.findMany({ where: propertyId ? { propertyId } : undefined, orderBy: { name: "asc" } }),
  );
}

export async function createMenuItem(
  tenantId: string,
  input: { propertyId: string; name: string; price: number; category: "FOOD" | "BEVERAGE" | "OTHER" },
) {
  return withTenant(tenantId, (tx) => tx.menuItem.create({ data: { tenantId, ...input } }));
}

export async function setMenuItemAvailability(tenantId: string, menuItemId: string, available: boolean) {
  return withTenant(tenantId, (tx) =>
    tx.menuItem.update({ where: { id: menuItemId }, data: { available } }),
  );
}

export async function listKitchenOrders(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.kitchenOrder.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: { room: true, items: { include: { menuItem: true } } },
      orderBy: { createdAt: "desc" },
    }),
  );
}

interface CreateKitchenOrderInput {
  propertyId: string;
  roomId?: string;
  guestName: string;
  notes?: string;
  items: { menuItemId: string; quantity: number }[];
}

export async function createKitchenOrder(tenantId: string, input: CreateKitchenOrderInput) {
  return withTenant(tenantId, async (tx) => {
    // Attribute the charge to whichever stay is actually occupying this
    // room right now, so a checkout folio can find it directly later — no
    // reservationId at all if the room isn't currently checked in (a
    // lobby/restaurant walk-in order with no room, for instance).
    const currentStay = input.roomId
      ? await tx.reservation.findFirst({
          where: { roomId: input.roomId, status: "CHECKED_IN" },
          orderBy: { checkIn: "desc" },
        })
      : null;

    return tx.kitchenOrder.create({
      data: {
        tenantId,
        propertyId: input.propertyId,
        roomId: input.roomId,
        reservationId: currentStay?.id,
        guestName: input.guestName,
        notes: input.notes,
        items: {
          create: input.items.map((item) => ({
            tenantId,
            menuItemId: item.menuItemId,
            quantity: item.quantity,
          })),
        },
      },
      include: { items: { include: { menuItem: true } } },
    });
  });
}

async function transitionKitchenOrder(tenantId: string, orderId: string, to: KitchenOrderStatus) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.kitchenOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertValidKitchenOrderTransition(order.status, to);
    const updated = await tx.kitchenOrder.update({ where: { id: orderId }, data: { status: to } });

    if (to === "READY") {
      const room = order.roomId ? await tx.room.findUnique({ where: { id: order.roomId } }) : null;
      await publishEvent(tx, tenantId, "kitchen_order.ready", {
        kitchenOrderId: orderId,
        guestName: order.guestName,
        roomLabel: room?.label ?? null,
      });
    }

    return updated;
  });
}

export const startPreparing = (tenantId: string, orderId: string) =>
  transitionKitchenOrder(tenantId, orderId, "PREPARING");

export const markReady = (tenantId: string, orderId: string) =>
  transitionKitchenOrder(tenantId, orderId, "READY");

export const markDelivered = (tenantId: string, orderId: string) =>
  transitionKitchenOrder(tenantId, orderId, "DELIVERED");

export const cancelOrder = (tenantId: string, orderId: string) =>
  transitionKitchenOrder(tenantId, orderId, "CANCELLED");
