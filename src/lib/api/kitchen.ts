import { api } from "./client";
import type { KitchenOrder, MenuItem, MenuItemCategory } from "./types";

export function listMenuItems(propertyId?: string) {
  return api.get<MenuItem[]>(propertyId ? `/menu-items?propertyId=${propertyId}` : "/menu-items");
}

export function createMenuItem(input: { propertyId: string; name: string; price: number; category: MenuItemCategory }) {
  return api.post<MenuItem>("/menu-items", input);
}

export function setMenuItemAvailability(menuItemId: string, available: boolean) {
  return api.patch<MenuItem>(`/menu-items/${menuItemId}/availability`, { available });
}

export function listKitchenOrders(propertyId?: string) {
  return api.get<KitchenOrder[]>(propertyId ? `/kitchen-orders?propertyId=${propertyId}` : "/kitchen-orders");
}

export interface CreateKitchenOrderInput {
  propertyId: string;
  roomId?: string;
  guestName: string;
  notes?: string;
  items: { menuItemId: string; quantity: number }[];
}

export function createKitchenOrder(input: CreateKitchenOrderInput) {
  return api.post<KitchenOrder>("/kitchen-orders", input);
}

const transition = (id: string, action: string) => api.patch<KitchenOrder>(`/kitchen-orders/${id}/${action}`);

export const startPreparing = (id: string) => transition(id, "start-preparing");
export const markReady = (id: string) => transition(id, "mark-ready");
export const markDelivered = (id: string) => transition(id, "mark-delivered");
export const cancelOrder = (id: string) => transition(id, "cancel");
