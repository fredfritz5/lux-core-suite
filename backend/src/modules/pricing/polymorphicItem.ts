import type { Prisma } from "@prisma/client";

// Resolves a polymorphic (itemType, itemId) pair to its current name and
// price — used wherever a Combo/ComboComponent or an order needs to look
// up what an item actually is right now (menu display, combo-line
// resolution at order time). EPIC 1 gap-closure — extended to "bar_drink"
// (Bar Stage 2 combo ordering) exactly as this comment always said the
// extension point would be; "coffee_shop_menu_item" is the next adopter.
export class UnsupportedItemTypeError extends Error {
  constructor(itemType: string) {
    super(`Item type "${itemType}" is not supported yet.`);
  }
}

export async function resolveItemNameAndPrice(
  tx: Prisma.TransactionClient,
  itemType: string,
  itemId: string,
): Promise<{ name: string; price: number }> {
  if (itemType === "menu_item") {
    const item = await tx.menuItem.findUniqueOrThrow({ where: { id: itemId }, select: { name: true, price: true } });
    return { name: item.name, price: Number(item.price) };
  }
  if (itemType === "bar_drink") {
    const drink = await tx.barDrink.findUniqueOrThrow({ where: { id: itemId }, select: { name: true, price: true } });
    return { name: drink.name, price: Number(drink.price) };
  }
  if (itemType === "coffee_shop_menu_item") {
    const item = await tx.coffeeShopMenuItem.findUniqueOrThrow({ where: { id: itemId }, select: { name: true, price: true } });
    return { name: item.name, price: Number(item.price) };
  }
  throw new UnsupportedItemTypeError(itemType);
}
