import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

// Restaurant Business Unit Program, Phase 11 (inventory/recipe
// integration) — see schema.prisma's RecipeIngredient comment for why
// this is polymorphic (itemType, itemId) rather than a hard FK to
// MenuItem, matching ItemVariant/ComboComponent's established
// convention. itemType "menu_item" is the only one any caller uses
// today. Recipe CRUD lives here (Restaurant-owned, dot-namespaced
// restaurant.recipes.view/manage permission), but the actual stock
// consumption these recipes drive is triggered from kitchenService.ts
// and written through inventoryService.ts's recordMovement — this file
// never touches InventoryMovement/currentQuantity itself.

export class RecipeIngredientPropertyMismatchError extends Error {
  constructor(inventoryItemId: string, propertyId: string) {
    super(`Inventory item ${inventoryItemId} does not belong to property ${propertyId}`);
  }
}

export function listRecipeIngredients(tenantId: string, itemType: string, itemId: string) {
  return withTenant(tenantId, (tx) =>
    tx.recipeIngredient.findMany({
      where: { tenantId, itemType, itemId },
      include: { inventoryItem: { select: { id: true, name: true, unit: true, currentQuantity: true } } },
      orderBy: { createdAt: "asc" },
    }),
  );
}

interface CreateRecipeIngredientInput {
  itemType: string;
  itemId: string;
  inventoryItemId: string;
  quantityPerUnit: number;
}

export async function createRecipeIngredient(tenantId: string, propertyId: string, input: CreateRecipeIngredientInput) {
  return withTenant(tenantId, async (tx) => {
    const inventoryItem = await tx.inventoryItem.findUniqueOrThrow({ where: { id: input.inventoryItemId }, select: { propertyId: true } });
    if (inventoryItem.propertyId !== propertyId) {
      throw new RecipeIngredientPropertyMismatchError(input.inventoryItemId, propertyId);
    }
    return tx.recipeIngredient.create({
      data: {
        tenantId,
        propertyId,
        itemType: input.itemType,
        itemId: input.itemId,
        inventoryItemId: input.inventoryItemId,
        quantityPerUnit: input.quantityPerUnit,
      },
      include: { inventoryItem: { select: { id: true, name: true, unit: true, currentQuantity: true } } },
    });
  });
}

export async function updateRecipeIngredient(
  tenantId: string,
  id: string,
  input: { quantityPerUnit: number },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.recipeIngredient.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.recipeIngredient.update({ where: { id }, data: { quantityPerUnit: input.quantityPerUnit } });
  });
}

export async function deleteRecipeIngredient(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.recipeIngredient.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.recipeIngredient.delete({ where: { id } });
  });
}
