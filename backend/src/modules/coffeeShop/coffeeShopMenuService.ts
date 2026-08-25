import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { listMediaAssetsForLinkedIds } from "../media/mediaService.js";

export class ParentPropertyMismatchError extends Error {}

// --- Menu Categories ---

export function listMenuCategories(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.coffeeShopMenuCategory.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { _count: { select: { items: true } } },
    }),
  );
}

export function createMenuCategory(
  tenantId: string,
  propertyId: string,
  input: { name: string; description?: string; displayOrder?: number },
) {
  return withTenant(tenantId, (tx) =>
    tx.coffeeShopMenuCategory.create({
      data: { tenantId, propertyId, name: input.name, description: input.description, displayOrder: input.displayOrder ?? 0 },
    }),
  );
}

export async function updateMenuCategory(
  tenantId: string,
  id: string,
  input: { name?: string; description?: string; displayOrder?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.coffeeShopMenuCategory.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.coffeeShopMenuCategory.update({ where: { id }, data: input });
  });
}

export class MenuCategoryHasItemsError extends Error {}

export async function deleteMenuCategory(tenantId: string, id: string, contextPropertyId?: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const existing = await tx.coffeeShopMenuCategory.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    const itemCount = await tx.coffeeShopMenuItem.count({ where: { categoryId: id } });
    if (itemCount > 0) throw new MenuCategoryHasItemsError(id);
    await tx.coffeeShopMenuCategory.delete({ where: { id } });
  });
}

// --- Menu Items ---

export async function listMenuItems(tenantId: string, categoryId?: string, propertyId?: string) {
  const items = await withTenant(tenantId, (tx) =>
    tx.coffeeShopMenuItem.findMany({
      where: { tenantId, categoryId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: {
        category: { select: { id: true, name: true } },
        modifierLinks: { include: { modifierGroup: { select: { id: true, name: true } } } },
      },
    }),
  );

  const imageByItemId = await listMediaAssetsForLinkedIds(
    tenantId,
    "COFFEE_MENU_ITEM",
    items.map((i) => i.id),
  );

  return items.map((i) => ({ ...i, imageUrl: imageByItemId.get(i.id) ?? null }));
}

export function createMenuItem(
  tenantId: string,
  propertyId: string,
  input: { categoryId: string; name: string; description?: string; price: number; displayOrder?: number },
) {
  return withTenant(tenantId, async (tx) => {
    const category = await tx.coffeeShopMenuCategory.findUniqueOrThrow({ where: { id: input.categoryId }, select: { propertyId: true } });
    if (category.propertyId !== propertyId) throw new ParentPropertyMismatchError();
    return tx.coffeeShopMenuItem.create({
      data: {
        tenantId,
        propertyId,
        categoryId: input.categoryId,
        name: input.name,
        description: input.description,
        price: input.price,
        displayOrder: input.displayOrder ?? 0,
      },
    });
  });
}

export async function updateMenuItem(
  tenantId: string,
  id: string,
  input: {
    name?: string;
    description?: string;
    price?: number;
    categoryId?: string;
    displayOrder?: number;
    isActive?: boolean;
    isAvailable?: boolean;
  },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.coffeeShopMenuItem.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    if (input.categoryId) {
      const category = await tx.coffeeShopMenuCategory.findUniqueOrThrow({ where: { id: input.categoryId }, select: { propertyId: true } });
      if (category.propertyId !== existing.propertyId) throw new ParentPropertyMismatchError();
    }
    return tx.coffeeShopMenuItem.update({ where: { id }, data: input });
  });
}

// Deleting an item cascades its own modifier-group links first — those
// join rows are just associations with no independent meaning, unlike the
// modifier groups themselves (see coffeeShopModifierService.ts's
// ModifierGroupInUseError, which protects the group side instead).
export async function deleteMenuItem(tenantId: string, id: string, contextPropertyId?: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const existing = await tx.coffeeShopMenuItem.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    await tx.coffeeShopMenuItemModifierGroup.deleteMany({ where: { menuItemId: id } });
    await tx.coffeeShopMenuItem.delete({ where: { id } });
  });
}
