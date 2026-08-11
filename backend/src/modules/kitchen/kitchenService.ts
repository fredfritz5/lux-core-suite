import { KitchenOrderStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { publishEvent } from "../../shared/events/outbox.js";
import { assertValidKitchenOrderTransition } from "./kitchenOrderStateMachine.js";

export class InvalidMenuItemOptionsError extends Error {}
export class MenuItemHasOrdersError extends Error {
  constructor() {
    super("This item has already been ordered — mark it unavailable instead of deleting it.");
  }
}

export async function listMenuItems(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.menuItem.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: { optionGroups: { include: { options: { orderBy: { createdAt: "asc" } } }, orderBy: { createdAt: "asc" } } },
      orderBy: { name: "asc" },
    }),
  );
}

interface MenuItemInput {
  propertyId: string;
  name: string;
  price: number;
  category: "FOOD" | "BEVERAGE" | "OTHER";
  shortDescription?: string;
  description?: string;
  prepTimeMinutes?: number;
}

export async function createMenuItem(tenantId: string, input: MenuItemInput) {
  return withTenant(tenantId, (tx) => tx.menuItem.create({ data: { tenantId, ...input } }));
}

export async function updateMenuItem(tenantId: string, menuItemId: string, input: Partial<MenuItemInput>) {
  return withTenant(tenantId, (tx) => tx.menuItem.update({ where: { id: menuItemId }, data: input }));
}

export async function setMenuItemAvailability(tenantId: string, menuItemId: string, available: boolean) {
  return withTenant(tenantId, (tx) =>
    tx.menuItem.update({ where: { id: menuItemId }, data: { available } }),
  );
}

// A hard delete only makes sense for an item that's never actually been
// ordered — one with real order history needs to stay for those past
// orders' own records to still make sense, so it's marked unavailable
// instead (setMenuItemAvailability). Cleans up its own option groups/
// options first, the same manual cleanup deleteMenuItemOptionGroup already
// does for a single group, just for all of an item's groups at once.
export async function deleteMenuItem(tenantId: string, menuItemId: string) {
  return withTenant(tenantId, async (tx) => {
    const orderCount = await tx.kitchenOrderItem.count({ where: { menuItemId } });
    if (orderCount > 0) throw new MenuItemHasOrdersError();

    const groups = await tx.menuItemOptionGroup.findMany({ where: { menuItemId }, select: { id: true } });
    await tx.menuItemOption.deleteMany({ where: { groupId: { in: groups.map((g) => g.id) } } });
    await tx.menuItemOptionGroup.deleteMany({ where: { menuItemId } });
    await tx.menuItem.delete({ where: { id: menuItemId } });
  });
}

export async function createMenuItemOptionGroup(
  tenantId: string,
  input: { menuItemId: string; name: string; minSelect: number; maxSelect: number },
) {
  return withTenant(tenantId, (tx) =>
    tx.menuItemOptionGroup.create({ data: { tenantId, ...input }, include: { options: true } }),
  );
}

export async function deleteMenuItemOptionGroup(tenantId: string, groupId: string) {
  return withTenant(tenantId, async (tx) => {
    await tx.menuItemOption.deleteMany({ where: { groupId } });
    return tx.menuItemOptionGroup.delete({ where: { id: groupId } });
  });
}

export async function createMenuItemOption(
  tenantId: string,
  input: { groupId: string; name: string; priceDelta: number },
) {
  return withTenant(tenantId, (tx) => tx.menuItemOption.create({ data: { tenantId, ...input } }));
}

export async function deleteMenuItemOption(tenantId: string, optionId: string) {
  return withTenant(tenantId, (tx) => tx.menuItemOption.delete({ where: { id: optionId } }));
}

export async function listKitchenOrders(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.kitchenOrder.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: { room: true, items: { include: { menuItem: true, options: true } } },
      orderBy: { createdAt: "desc" },
    }),
  );
}

interface CreateKitchenOrderInput {
  propertyId: string;
  roomId?: string;
  guestName: string;
  notes?: string;
  items: { menuItemId: string; quantity: number; optionIds?: string[] }[];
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

    // Snapshot the base price and every selected option's name/priceDelta
    // at order time, validating each item's selections against its own
    // option groups (a required group must have a selection; a group can't
    // receive more selections than its maxSelect) — this can't be caught by
    // the DB schema alone, so it's enforced here before any row is written.
    const itemsData = await Promise.all(
      input.items.map(async (item) => {
        const menuItem = await tx.menuItem.findUniqueOrThrow({
          where: { id: item.menuItemId },
          include: { optionGroups: { include: { options: true } } },
        });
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
          quantity: item.quantity,
          unitPrice: menuItem.price,
          options: { create: selectedOptions.map((o) => ({ tenantId, ...o })) },
        };
      }),
    );

    return tx.kitchenOrder.create({
      data: {
        tenantId,
        propertyId: input.propertyId,
        roomId: input.roomId,
        reservationId: currentStay?.id,
        guestName: input.guestName,
        notes: input.notes,
        items: { create: itemsData },
      },
      include: { items: { include: { menuItem: true, options: true } } },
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
