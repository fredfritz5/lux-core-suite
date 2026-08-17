import { withTenant } from "../../shared/db/tenantContext.js";

// --- Menu Categories ---

export function listMenuCategories(tenantId: string) {
  return withTenant(tenantId, (tx) =>
    tx.restaurantMenuCategory.findMany({
      where: { tenantId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { _count: { select: { items: true } } },
    }),
  );
}

export function createMenuCategory(tenantId: string, input: { name: string; description?: string; displayOrder?: number }) {
  return withTenant(tenantId, (tx) =>
    tx.restaurantMenuCategory.create({
      data: { tenantId, name: input.name, description: input.description, displayOrder: input.displayOrder ?? 0 },
    }),
  );
}

export function updateMenuCategory(
  tenantId: string,
  id: string,
  input: { name?: string; description?: string; displayOrder?: number; isActive?: boolean; isGuestVisible?: boolean },
) {
  return withTenant(tenantId, (tx) => tx.restaurantMenuCategory.update({ where: { id }, data: input }));
}

export class MenuCategoryHasItemsError extends Error {}

export async function deleteMenuCategory(tenantId: string, id: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const itemCount = await tx.restaurantMenuItem.count({ where: { categoryId: id } });
    if (itemCount > 0) throw new MenuCategoryHasItemsError(id);
    await tx.restaurantMenuCategory.delete({ where: { id } });
  });
}

// --- Menu Items ---

export function listMenuItems(tenantId: string, categoryId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.restaurantMenuItem.findMany({
      where: { tenantId, categoryId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { category: { select: { id: true, name: true } } },
    }),
  );
}

export function createMenuItem(
  tenantId: string,
  input: { categoryId: string; name: string; description?: string; price: number; displayOrder?: number },
) {
  return withTenant(tenantId, (tx) =>
    tx.restaurantMenuItem.create({
      data: {
        tenantId,
        categoryId: input.categoryId,
        name: input.name,
        description: input.description,
        price: input.price,
        displayOrder: input.displayOrder ?? 0,
      },
    }),
  );
}

export function updateMenuItem(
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
) {
  return withTenant(tenantId, (tx) => tx.restaurantMenuItem.update({ where: { id }, data: input }));
}

export function deleteMenuItem(tenantId: string, id: string) {
  return withTenant(tenantId, (tx) => tx.restaurantMenuItem.delete({ where: { id } }));
}

// --- Guest Portal read-only view ---
// The one place Restaurant's menu data crosses into the Guest Portal —
// called from restaurantGuestRoutes.ts, never duplicated there. Effective
// guest visibility is computed here, not stored redundantly: an item needs
// its own isActive/isAvailable/isGuestVisible AND its category's
// isActive/isGuestVisible all true. Returns only guest-relevant fields —
// no tenantId, no isActive/isAvailable/isGuestVisible in the response,
// since a guest has no use for the internal operational flags.
export async function listGuestVisibleMenu(tenantId: string) {
  const categories = await withTenant(tenantId, (tx) =>
    tx.restaurantMenuCategory.findMany({
      where: { tenantId, isActive: true, isGuestVisible: true },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: {
        items: {
          where: { isActive: true, isAvailable: true, isGuestVisible: true },
          orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
        },
      },
    }),
  );

  return categories
    .filter((category) => category.items.length > 0)
    .map((category) => ({
      id: category.id,
      name: category.name,
      description: category.description,
      items: category.items.map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description,
        price: item.price,
      })),
    }));
}
