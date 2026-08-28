import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { listMediaAssetsForLinkedIds } from "../media/mediaService.js";

export class ParentPropertyMismatchError extends Error {}

// --- Drink Categories ---

export function listDrinkCategories(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.barDrinkCategory.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { _count: { select: { drinks: true } } },
    }),
  );
}

export function createDrinkCategory(
  tenantId: string,
  propertyId: string,
  input: { name: string; description?: string; displayOrder?: number },
) {
  return withTenant(tenantId, (tx) =>
    tx.barDrinkCategory.create({
      data: { tenantId, propertyId, name: input.name, description: input.description, displayOrder: input.displayOrder ?? 0 },
    }),
  );
}

export async function updateDrinkCategory(
  tenantId: string,
  id: string,
  input: { name?: string; description?: string; displayOrder?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.barDrinkCategory.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.barDrinkCategory.update({ where: { id }, data: input });
  });
}

export class DrinkCategoryHasDrinksError extends Error {}

export async function deleteDrinkCategory(tenantId: string, id: string, contextPropertyId?: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const existing = await tx.barDrinkCategory.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    const drinkCount = await tx.barDrink.count({ where: { categoryId: id } });
    if (drinkCount > 0) throw new DrinkCategoryHasDrinksError(id);
    await tx.barDrinkCategory.delete({ where: { id } });
  });
}

// --- Drinks ---

export async function listDrinks(tenantId: string, categoryId?: string, propertyId?: string) {
  const drinks = await withTenant(tenantId, (tx) =>
    tx.barDrink.findMany({
      where: { tenantId, categoryId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      // EPIC 1 gap-closure — modifierLinks lets the POS/guest-ordering UI
      // know which modifier groups apply to this drink without a second
      // round-trip, same convention as MenuItem.optionGroups.
      include: { category: { select: { id: true, name: true } }, modifierLinks: { include: { modifierGroup: { include: { modifiers: true } } } } },
    }),
  );

  const imageByDrinkId = await listMediaAssetsForLinkedIds(
    tenantId,
    "BAR_DRINK",
    drinks.map((d) => d.id),
  );

  return drinks.map((d) => ({ ...d, imageUrl: imageByDrinkId.get(d.id) ?? null }));
}

export function createDrink(
  tenantId: string,
  propertyId: string,
  input: { categoryId: string; name: string; description?: string; price: number; isAlcoholic?: boolean; displayOrder?: number },
) {
  return withTenant(tenantId, async (tx) => {
    const category = await tx.barDrinkCategory.findUniqueOrThrow({ where: { id: input.categoryId }, select: { propertyId: true } });
    if (category.propertyId !== propertyId) throw new ParentPropertyMismatchError();
    return tx.barDrink.create({
      data: {
        tenantId,
        propertyId,
        categoryId: input.categoryId,
        name: input.name,
        description: input.description,
        price: input.price,
        isAlcoholic: input.isAlcoholic ?? true,
        displayOrder: input.displayOrder ?? 0,
      },
    });
  });
}

export async function updateDrink(
  tenantId: string,
  id: string,
  input: {
    name?: string;
    description?: string;
    price?: number;
    categoryId?: string;
    isAlcoholic?: boolean;
    displayOrder?: number;
    isActive?: boolean;
    isAvailable?: boolean;
  },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.barDrink.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    if (input.categoryId) {
      const category = await tx.barDrinkCategory.findUniqueOrThrow({ where: { id: input.categoryId }, select: { propertyId: true } });
      if (category.propertyId !== existing.propertyId) throw new ParentPropertyMismatchError();
    }
    return tx.barDrink.update({ where: { id }, data: input });
  });
}

export async function deleteDrink(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.barDrink.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.barDrink.delete({ where: { id } });
  });
}
