import { api } from "./client";

export interface BarDrinkCategory {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  _count?: { drinks: number };
}

export interface BarModifier {
  id: string;
  groupId: string;
  name: string;
  priceDelta: string;
  isActive: boolean;
  displayOrder: number;
}

export interface BarModifierGroup {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  isActive: boolean;
  displayOrder: number;
  modifiers: BarModifier[];
  _count?: { drinkLinks: number };
}

export interface BarDrink {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  price: string;
  isAlcoholic: boolean;
  isActive: boolean;
  isAvailable: boolean;
  displayOrder: number;
  createdAt: string;
  imageUrl: string | null;
  category?: { id: string; name: string };
  // EPIC 1 gap-closure — which modifier groups apply to this drink.
  modifierLinks?: { modifierGroup: BarModifierGroup }[];
}

export function listDrinkCategories() {
  return api.get<BarDrinkCategory[]>("/bar/drink-categories");
}
export function createDrinkCategory(input: { name: string; description?: string; displayOrder?: number }) {
  return api.post<BarDrinkCategory>("/bar/drink-categories", input);
}
export function updateDrinkCategory(
  id: string,
  input: Partial<{ name: string; description: string; displayOrder: number; isActive: boolean }>,
) {
  return api.patch<BarDrinkCategory>(`/bar/drink-categories/${id}`, input);
}
export function deleteDrinkCategory(id: string) {
  return api.delete<void>(`/bar/drink-categories/${id}`);
}

export function listDrinks(categoryId?: string) {
  return api.get<BarDrink[]>(categoryId ? `/bar/drinks?categoryId=${categoryId}` : "/bar/drinks");
}
export function createDrink(input: {
  categoryId: string;
  name: string;
  description?: string;
  price: number;
  isAlcoholic?: boolean;
  displayOrder?: number;
}) {
  return api.post<BarDrink>("/bar/drinks", input);
}
export function updateDrink(
  id: string,
  input: Partial<{
    name: string;
    description: string;
    price: number;
    categoryId: string;
    isAlcoholic: boolean;
    displayOrder: number;
    isActive: boolean;
    isAvailable: boolean;
  }>,
) {
  return api.patch<BarDrink>(`/bar/drinks/${id}`, input);
}
export function deleteDrink(id: string) {
  return api.delete<void>(`/bar/drinks/${id}`);
}
