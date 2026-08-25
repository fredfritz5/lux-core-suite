import { api } from "./client";

export interface RestaurantMenuCategory {
  id: string;
  name: string;
  description: string | null;
  displayOrder: number;
  isActive: boolean;
  isGuestVisible: boolean;
  createdAt: string;
  _count?: { items: number };
}

export interface RestaurantMenuItem {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  price: string;
  isActive: boolean;
  isAvailable: boolean;
  isGuestVisible: boolean;
  displayOrder: number;
  createdAt: string;
  imageUrl: string | null;
  category?: { id: string; name: string };
}

export function listMenuCategories() {
  return api.get<RestaurantMenuCategory[]>("/restaurant/menu-categories");
}

export function createMenuCategory(input: { name: string; description?: string; displayOrder?: number }) {
  return api.post<RestaurantMenuCategory>("/restaurant/menu-categories", input);
}

export function updateMenuCategory(
  id: string,
  input: Partial<{ name: string; description: string; displayOrder: number; isActive: boolean; isGuestVisible: boolean }>,
) {
  return api.patch<RestaurantMenuCategory>(`/restaurant/menu-categories/${id}`, input);
}

export function deleteMenuCategory(id: string) {
  return api.delete<void>(`/restaurant/menu-categories/${id}`);
}

export function listMenuItems(categoryId?: string) {
  return api.get<RestaurantMenuItem[]>(categoryId ? `/restaurant/menu-items?categoryId=${categoryId}` : "/restaurant/menu-items");
}

export function createMenuItem(input: { categoryId: string; name: string; description?: string; price: number; displayOrder?: number }) {
  return api.post<RestaurantMenuItem>("/restaurant/menu-items", input);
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
    isGuestVisible: boolean;
  }>,
) {
  return api.patch<RestaurantMenuItem>(`/restaurant/menu-items/${id}`, input);
}

export function deleteMenuItem(id: string) {
  return api.delete<void>(`/restaurant/menu-items/${id}`);
}
