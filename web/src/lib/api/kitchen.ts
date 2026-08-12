import { api } from "./client";
import type {
  KitchenOrder,
  MenuItem,
  MenuItemCategory,
  MenuItemOptionGroup,
  MenuItemOption,
} from "./types";

export function listMenuItems(propertyId?: string) {
  return api.get<MenuItem[]>(propertyId ? `/menu-items?propertyId=${propertyId}` : "/menu-items");
}

export interface MenuItemInput {
  propertyId: string;
  name: string;
  price: number;
  category: MenuItemCategory;
  shortDescription?: string;
  description?: string;
  prepTimeMinutes?: number;
}

export function createMenuItem(input: MenuItemInput) {
  return api.post<MenuItem>("/menu-items", input);
}

export function updateMenuItem(menuItemId: string, input: Partial<MenuItemInput>) {
  return api.patch<MenuItem>(`/menu-items/${menuItemId}`, input);
}

export function deleteMenuItem(menuItemId: string) {
  return api.delete<void>(`/menu-items/${menuItemId}`);
}

export function setMenuItemAvailability(menuItemId: string, available: boolean) {
  return api.patch<MenuItem>(`/menu-items/${menuItemId}/availability`, { available });
}

export function createMenuItemOptionGroup(input: {
  menuItemId: string;
  name: string;
  minSelect: number;
  maxSelect: number;
}) {
  return api.post<MenuItemOptionGroup>("/menu-items/option-groups", input);
}

export function deleteMenuItemOptionGroup(groupId: string) {
  return api.delete<void>(`/menu-items/option-groups/${groupId}`);
}

export function createMenuItemOption(input: { groupId: string; name: string; priceDelta: number }) {
  return api.post<MenuItemOption>("/menu-items/options", input);
}

export function deleteMenuItemOption(optionId: string) {
  return api.delete<void>(`/menu-items/options/${optionId}`);
}

export function listKitchenOrders(propertyId?: string) {
  return api.get<KitchenOrder[]>(
    propertyId ? `/kitchen-orders?propertyId=${propertyId}` : "/kitchen-orders",
  );
}

export interface CreateKitchenOrderInput {
  propertyId: string;
  roomId?: string;
  guestName: string;
  notes?: string;
  items: { menuItemId: string; quantity: number; optionIds?: string[] }[];
}

export function createKitchenOrder(input: CreateKitchenOrderInput) {
  return api.post<KitchenOrder>("/kitchen-orders", input);
}

const transition = (id: string, action: string) =>
  api.patch<KitchenOrder>(`/kitchen-orders/${id}/${action}`);

export const startPreparing = (id: string) => transition(id, "start-preparing");
export const markReady = (id: string) => transition(id, "mark-ready");
export const markDelivered = (id: string) => transition(id, "mark-delivered");
export const cancelOrder = (id: string) => transition(id, "cancel");
