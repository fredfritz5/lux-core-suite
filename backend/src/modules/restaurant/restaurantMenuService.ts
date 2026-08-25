import { withTenant } from "../../shared/db/tenantContext.js";
import { listMediaAssetsForLinkedIds } from "../media/mediaService.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

export class ParentPropertyMismatchError extends Error {}

// --- Menu Categories ---

export function listMenuCategories(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.restaurantMenuCategory.findMany({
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
    tx.restaurantMenuCategory.create({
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
    const existing = await tx.restaurantMenuCategory.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.restaurantMenuCategory.update({ where: { id }, data: input });
  });
}

export class MenuCategoryHasItemsError extends Error {}

export async function deleteMenuCategory(tenantId: string, id: string, contextPropertyId?: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const existing = await tx.restaurantMenuCategory.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    const itemCount = await tx.restaurantMenuItem.count({ where: { categoryId: id } });
    if (itemCount > 0) throw new MenuCategoryHasItemsError(id);
    await tx.restaurantMenuCategory.delete({ where: { id } });
  });
}

// --- Menu Items ---

export async function listMenuItems(tenantId: string, categoryId?: string, propertyId?: string) {
  const items = await withTenant(tenantId, (tx) =>
    tx.restaurantMenuItem.findMany({
      where: { tenantId, categoryId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { category: { select: { id: true, name: true } } },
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
  input: { categoryId: string; name: string; description?: string; price: number; displayOrder?: number },
) {
  return withTenant(tenantId, async (tx) => {
    const category = await tx.restaurantMenuCategory.findUniqueOrThrow({ where: { id: input.categoryId }, select: { propertyId: true } });
    if (category.propertyId !== propertyId) throw new ParentPropertyMismatchError();
    return tx.restaurantMenuItem.create({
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
    isGuestVisible?: boolean;
  },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.restaurantMenuItem.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.restaurantMenuItem.update({ where: { id }, data: input });
  });
}

export async function deleteMenuItem(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.restaurantMenuItem.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.restaurantMenuItem.delete({ where: { id } });
  });
}

// --- Guest Portal read-only view ---
// The one place Restaurant's menu data crosses into the Guest Portal —
// called from restaurantGuestRoutes.ts, never duplicated there. Effective
// guest visibility is computed here, not stored redundantly: an item needs
// its own isActive/isAvailable/isGuestVisible AND its category's
// isActive/isGuestVisible all true. Returns only guest-relevant fields —
// no tenantId, no isActive/isAvailable/isGuestVisible in the response,
// since a guest has no use for the internal operational flags.
export async function listGuestVisibleMenu(tenantId: string, propertyId: string) {
  const categories = await withTenant(tenantId, (tx) =>
    tx.restaurantMenuCategory.findMany({
      where: { tenantId, propertyId, isActive: true, isGuestVisible: true },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: {
        items: {
          where: { isActive: true, isAvailable: true, isGuestVisible: true },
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
