import { withTenant } from "../../shared/db/tenantContext.js";
import { listMediaAssetsForLinkedIds } from "../media/mediaService.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

export class ParentPropertyMismatchError extends Error {}

// Phase D2 (Restaurant/Kitchen unification) — this file used to own its
// own RestaurantMenuCategory/RestaurantMenuItem tables, entirely separate
// from the MenuItem catalog Kitchen orders (walk-in and Room Service both)
// actually read from. That meant nothing an Owner configured here could
// ever be ordered. Both models were retired; this file now manages the
// same MenuCategory/MenuItem tables kitchenService.ts uses, keeping its
// route paths (/restaurant/menu-categories, /restaurant/menu-items)
// unchanged so the frontend needed no API-shape changes for this file.

// --- Menu Categories ---

export function listMenuCategories(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.menuCategory.findMany({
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
    tx.menuCategory.create({
      data: { tenantId, propertyId, name: input.name, description: input.description, displayOrder: input.displayOrder ?? 0 },
    }),
  );
}

export async function updateMenuCategory(
  tenantId: string,
  id: string,
  input: { name?: string; description?: string; displayOrder?: number; isActive?: boolean; isGuestVisible?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.menuCategory.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.menuCategory.update({ where: { id }, data: input });
  });
}

export class MenuCategoryHasItemsError extends Error {}

export async function deleteMenuCategory(tenantId: string, id: string, contextPropertyId?: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const existing = await tx.menuCategory.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    const itemCount = await tx.menuItem.count({ where: { categoryId: id } });
    if (itemCount > 0) throw new MenuCategoryHasItemsError(id);
    await tx.menuCategory.delete({ where: { id } });
  });
}

// --- Menu Items ---

export async function listMenuItems(tenantId: string, categoryId?: string, propertyId?: string) {
  const items = await withTenant(tenantId, (tx) =>
    tx.menuItem.findMany({
      where: { tenantId, categoryId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { category: { select: { id: true, name: true } }, station: { select: { id: true, name: true } } },
    }),
  );

  const imageByItemId = await listMediaAssetsForLinkedIds(
    tenantId,
    "RESTAURANT_MENU_ITEM",
    items.map((item) => item.id),
  );

  return items.map((item) => ({ ...item, imageUrl: imageByItemId.get(item.id) ?? null }));
}

export function createMenuItem(
  tenantId: string,
  propertyId: string,
  input: {
    categoryId: string;
    stationId?: string;
    name: string;
    description?: string;
    price: number;
    displayOrder?: number;
    sku?: string;
    costPrice?: number;
    prepTimeMinutes?: number;
    dietaryTags?: string[];
  },
) {
  return withTenant(tenantId, async (tx) => {
    const category = await tx.menuCategory.findUniqueOrThrow({ where: { id: input.categoryId }, select: { propertyId: true } });
    if (category.propertyId !== propertyId) throw new ParentPropertyMismatchError();
    return tx.menuItem.create({
      data: {
        tenantId,
        propertyId,
        categoryId: input.categoryId,
        stationId: input.stationId,
        name: input.name,
        description: input.description,
        price: input.price,
        displayOrder: input.displayOrder ?? 0,
        sku: input.sku,
        costPrice: input.costPrice,
        prepTimeMinutes: input.prepTimeMinutes,
        dietaryTags: input.dietaryTags ?? [],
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
    stationId?: string | null;
    displayOrder?: number;
    isActive?: boolean;
    // MenuItem's day-to-day availability field is named `available` (the
    // original D1 Kitchen field name, kept as-is through the D2 merge —
    // see MenuItem's schema comment).
    available?: boolean;
    isGuestVisible?: boolean;
    sku?: string | null;
    costPrice?: number | null;
    prepTimeMinutes?: number | null;
    dietaryTags?: string[];
  },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.menuItem.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.menuItem.update({ where: { id }, data: input });
  });
}

export async function deleteMenuItem(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.menuItem.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.menuItem.delete({ where: { id } });
  });
}

// --- Channel price levels ---
// See schema.prisma's MenuItemPriceOverride comment for why this is
// keyed on KitchenOrderType, not a free-standing "price level" concept
// of its own, and why kitchenService.resolveOrderItemsData only
// consults it when no variant was selected on the line.

export async function listMenuItemPriceOverrides(tenantId: string, menuItemId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const item = await tx.menuItem.findUniqueOrThrow({ where: { id: menuItemId }, select: { propertyId: true } });
    assertPropertyContextMatch(item.propertyId, contextPropertyId);
    return tx.menuItemPriceOverride.findMany({ where: { menuItemId } });
  });
}

export async function setMenuItemPriceOverride(
  tenantId: string,
  menuItemId: string,
  orderType: "DINE_IN" | "TAKEAWAY" | "ROOM_SERVICE" | "COUNTER",
  price: number,
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const item = await tx.menuItem.findUniqueOrThrow({ where: { id: menuItemId }, select: { propertyId: true } });
    assertPropertyContextMatch(item.propertyId, contextPropertyId);
    return tx.menuItemPriceOverride.upsert({
      where: { menuItemId_orderType: { menuItemId, orderType } },
      create: { tenantId, menuItemId, orderType, price },
      update: { price },
    });
  });
}

export async function deleteMenuItemPriceOverride(
  tenantId: string,
  menuItemId: string,
  orderType: "DINE_IN" | "TAKEAWAY" | "ROOM_SERVICE" | "COUNTER",
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const item = await tx.menuItem.findUniqueOrThrow({ where: { id: menuItemId }, select: { propertyId: true } });
    assertPropertyContextMatch(item.propertyId, contextPropertyId);
    await tx.menuItemPriceOverride.delete({ where: { menuItemId_orderType: { menuItemId, orderType } } });
  });
}

// --- Guest Portal read-only view ---
// The one place Restaurant's menu data crosses into the Guest Portal —
// called from restaurantGuestRoutes.ts, never duplicated there. Effective
// guest visibility is computed here, not stored redundantly: an item needs
// its own isActive/available/isGuestVisible AND its category's
// isActive/isGuestVisible all true. Returns only guest-relevant fields —
// no tenantId, no isActive/available/isGuestVisible in the response, since
// a guest has no use for the internal operational flags.
export async function listGuestVisibleMenu(tenantId: string, propertyId: string) {
  const categories = await withTenant(tenantId, (tx) =>
    tx.menuCategory.findMany({
      where: { tenantId, propertyId, isActive: true, isGuestVisible: true },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: {
        items: {
          where: { isActive: true, available: true, isGuestVisible: true },
          orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
        },
      },
    }),
  );

  const visible = categories.filter((category) => category.items.length > 0);
  const imageByItemId = await listMediaAssetsForLinkedIds(
    tenantId,
    "RESTAURANT_MENU_ITEM",
    visible.flatMap((category) => category.items.map((item) => item.id)),
  );

  return visible.map((category) => ({
    id: category.id,
    name: category.name,
    description: category.description,
    items: category.items.map((item) => ({
      id: item.id,
      name: item.name,
      description: item.description,
      price: item.price,
      imageUrl: imageByItemId.get(item.id) ?? null,
    })),
  }));
}
