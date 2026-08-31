import { api } from "./client";

export interface CoffeeShopMenuCategory {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  _count?: { items: number };
}

export interface CoffeeShopMenuItemModifierLink {
  id: string;
  modifierGroupId: string;
  modifierGroup?: { id: string; name: string };
}

export interface CoffeeShopMenuItem {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  price: string;
  isActive: boolean;
  isAvailable: boolean;
  displayOrder: number;
  createdAt: string;
  imageUrl: string | null;
  category?: { id: string; name: string };
  modifierLinks: CoffeeShopMenuItemModifierLink[];
}

export function listMenuCategories() {
  return api.get<CoffeeShopMenuCategory[]>("/coffee-shop/menu-categories");
}
export function createMenuCategory(input: { name: string; description?: string; displayOrder?: number }) {
  return api.post<CoffeeShopMenuCategory>("/coffee-shop/menu-categories", input);
}
export function updateMenuCategory(
  id: string,
  input: Partial<{ name: string; description: string; displayOrder: number; isActive: boolean }>,
) {
  return api.patch<CoffeeShopMenuCategory>(`/coffee-shop/menu-categories/${id}`, input);
}
export function deleteMenuCategory(id: string) {
  return api.delete<void>(`/coffee-shop/menu-categories/${id}`);
}

export function listMenuItems(categoryId?: string) {
  return api.get<CoffeeShopMenuItem[]>(categoryId ? `/coffee-shop/menu-items?categoryId=${categoryId}` : "/coffee-shop/menu-items");
}
export function createMenuItem(input: { categoryId: string; name: string; description?: string; price: number; displayOrder?: number }) {
  return api.post<CoffeeShopMenuItem>("/coffee-shop/menu-items", input);
}
export function updateMenuItem(
  id: string,
  input: Partial<{
    name: string;
    description: string;
    price: number;
    categoryId: string;
    displayOrder: number;
    isActive: boolean;
    isAvailable: boolean;
  }>,
) {
  return api.patch<CoffeeShopMenuItem>(`/coffee-shop/menu-items/${id}`, input);
}
export function deleteMenuItem(id: string) {
  return api.delete<void>(`/coffee-shop/menu-items/${id}`);
}

export function linkModifierGroupToItem(menuItemId: string, modifierGroupId: string) {
  return api.post<CoffeeShopMenuItemModifierLink>(`/coffee-shop/menu-items/${menuItemId}/modifier-groups`, { modifierGroupId });
}
export function unlinkModifierGroupFromItem(menuItemId: string, modifierGroupId: string) {
  return api.delete<void>(`/coffee-shop/menu-items/${menuItemId}/modifier-groups/${modifierGroupId}`);
}
