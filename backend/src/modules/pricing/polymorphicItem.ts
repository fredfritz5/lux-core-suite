import type { Prisma } from "@prisma/client";

// Resolves a polymorphic (itemType, itemId) pair to its current name and
// price — used wherever a Combo/ComboComponent or an order needs to look
// up what an item actually is right now (menu display, combo-line
// resolution at order time). Only "menu_item" is implemented today,
// since that's the only itemType any caller passes — Bar/Coffee Shop
// adopting ItemVariant/Combo later extends this switch, not the schema.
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
  throw new UnsupportedItemTypeError(itemType);
}
