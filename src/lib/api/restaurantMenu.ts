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
  // Restaurant Business Unit Program, Phase 5 (kitchen station routing).
  stationId: string | null;
  name: string;
  description: string | null;
  price: string;
  isActive: boolean;
  // Named `available` (not `isAvailable`) to match MenuItem's own field —
  // this client type describes the same underlying menu_items table
  // kitchenService.ts's MenuItem client type also describes (see D2's
  // Restaurant/Kitchen unification).
  available: boolean;
  isGuestVisible: boolean;
  displayOrder: number;
  createdAt: string;
  imageUrl: string | null;
  category?: { id: string; name: string };
  station?: { id: string; name: string } | null;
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

export function createMenuItem(input: { categoryId: string; stationId?: string; name: string; description?: string; price: number; displayOrder?: number }) {
  return api.post<RestaurantMenuItem>("/restaurant/menu-items", input);
}

export function updateMenuItem(
  id: string,
  input: Partial<{
    name: string;
    description: string;
    price: number;
    categoryId: string;
    stationId: string | null;
    displayOrder: number;
    isActive: boolean;
    available: boolean;
    isGuestVisible: boolean;
  }>,
) {
  return api.patch<RestaurantMenuItem>(`/restaurant/menu-items/${id}`, input);
}

export function deleteMenuItem(id: string) {
  return api.delete<void>(`/restaurant/menu-items/${id}`);
}

// Restaurant Business Unit Program, Phase 5 (kitchen station routing).
export interface KitchenStation {
  id: string;
  name: string;
  isActive: boolean;
  displayOrder: number;
  assignedStaffId: string | null;
  assignedStaff?: { id: string; fullName: string } | null;
}

export function listKitchenStations() {
  return api.get<KitchenStation[]>("/kitchen-stations");
}

export function createKitchenStation(input: { name: string; displayOrder?: number }) {
  return api.post<KitchenStation>("/kitchen-stations", input);
}

export function updateKitchenStation(id: string, input: Partial<{ name: string; isActive: boolean; displayOrder: number }>) {
  return api.patch<KitchenStation>(`/kitchen-stations/${id}`, input);
}

export function deleteKitchenStation(id: string) {
  return api.delete<void>(`/kitchen-stations/${id}`);
}

// Phase 2 (staff-linking pattern extension, 2026-08-31) — "who's on this
// station right now," not an identity link (see the backend's own
// comment on KitchenStation.assignedStaffId).
export function assignKitchenStationStaff(id: string, staffId: string | null) {
  return api.patch<KitchenStation>(`/kitchen-stations/${id}/staff`, { staffId });
}

// Gap-closure — the flat, cross-order production queue for one station
// (e.g. a wall-mounted Grill display), distinct from the Kanban board's
// per-order-status view: a cook at one station wants just their own
// tickets, not every item in every open order.
export interface KitchenStationQueueItem {
  orderItemId: string;
  itemName: string;
  variantName: string | null;
  quantity: number;
  orderId: string;
  orderStatus: string;
  orderType: string;
  tableName: string | null;
  guestName: string;
  orderedAt: string;
}

export function getKitchenStationQueue(stationId: string) {
  return api.get<KitchenStationQueueItem[]>(`/kitchen-stations/${stationId}/queue`);
}
