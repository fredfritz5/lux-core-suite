import { api } from "./client";

// Restaurant Business Unit Program, Phase 11 (inventory/recipe
// integration) — polymorphic (itemType, itemId), same convention as
// pricing.ts's ItemVariant/Combo clients. itemType "menu_item" is the
// only value in use today.

export interface RecipeIngredient {
  id: string;
  itemType: string;
  itemId: string;
  inventoryItemId: string;
  quantityPerUnit: string;
  inventoryItem?: { id: string; name: string; unit: string; currentQuantity: string };
}

export function listRecipeIngredients(itemType: string, itemId: string) {
  return api.get<RecipeIngredient[]>(`/recipe-ingredients?itemType=${itemType}&itemId=${itemId}`);
}

export function createRecipeIngredient(input: { itemType: string; itemId: string; inventoryItemId: string; quantityPerUnit: number }) {
  return api.post<RecipeIngredient>("/recipe-ingredients", input);
}

export function updateRecipeIngredient(id: string, input: { quantityPerUnit: number }) {
  return api.patch<RecipeIngredient>(`/recipe-ingredients/${id}`, input);
}

export function deleteRecipeIngredient(id: string) {
  return api.delete<void>(`/recipe-ingredients/${id}`);
}
