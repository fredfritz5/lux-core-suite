import { api } from "./client";

export type RestaurantTableStatus = "AVAILABLE" | "OCCUPIED" | "RESERVED" | "CLEANING" | "OUT_OF_SERVICE";

export type RestaurantAreaLocation = "INDOOR" | "OUTDOOR" | "TERRACE" | "GARDEN" | "POOLSIDE" | "ROOFTOP";
export type RestaurantAreaView = "OCEAN" | "GARDEN" | "POOL" | "CITY" | "MOUNTAIN" | "NONE";
export type RestaurantDiningAreaAmenity = "OUTDOOR_SEATING" | "PRIVATE_DINING" | "WHEELCHAIR_ACCESSIBLE" | "AIR_CONDITIONING" | "WIFI" | "SCENIC_VIEW";

export interface RestaurantDiningArea {
  id: string;
  name: string;
  description: string | null;
  displayOrder: number;
  isActive: boolean;
  createdAt: string;
  location: RestaurantAreaLocation | null;
  view: RestaurantAreaView | null;
  amenities: RestaurantDiningAreaAmenity[];
  _count?: { tables: number };
  assignedStaffId: string | null;
  assignedStaff?: { id: string; fullName: string } | null;
}

export interface RestaurantTable {
  id: string;
  diningAreaId: string;
  name: string;
  capacity: number;
  minCapacity: number | null;
  status: RestaurantTableStatus;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  diningArea?: { id: string; name: string };
}

export type KitchenOrderStatusForDashboard = "PENDING" | "PREPARING" | "READY" | "DELIVERED" | "PAID" | "VOIDED" | "CANCELLED";

export interface RestaurantDashboardStats {
  diningAreaCount: number;
  tableCount: number;
  tableStatusCounts: Record<RestaurantTableStatus, number>;
  menuCategoryCount: number;
  menuItemCount: number;
  menuItemAvailableCount: number;
  // Restaurant Business Unit Program, Phase 14 — live, computed fresh on
  // every load from the same KitchenOrder/Payment/InventoryItem/
  // RestaurantTableReservation data every other Restaurant screen reads.
  revenueToday: number;
  averageOrderValueToday: number;
  ordersTodayCount: number;
  orderStatusCountsToday: Record<KitchenOrderStatusForDashboard, number>;
  reservationsTodayCount: number;
  lowStockIngredientCount: number;
  topItemsToday: { name: string; quantity: number }[];
  // EPIC 1 gap-closure — clocked in and not yet clocked out today.
  staffWorkingCount: number;
}

export function getRestaurantDashboard() {
  return api.get<RestaurantDashboardStats>("/restaurant/dashboard");
}

export function listDiningAreas() {
  return api.get<RestaurantDiningArea[]>("/restaurant/dining-areas");
}

export function createDiningArea(
  input: {
    name: string;
    description?: string;
    displayOrder?: number;
    location?: RestaurantAreaLocation;
    view?: RestaurantAreaView;
    amenities?: RestaurantDiningAreaAmenity[];
  },
) {
  return api.post<RestaurantDiningArea>("/restaurant/dining-areas", input);
}

export function updateDiningArea(
  id: string,
  input: Partial<{
    name: string;
    description: string;
    displayOrder: number;
    isActive: boolean;
    location: RestaurantAreaLocation;
    view: RestaurantAreaView;
    amenities: RestaurantDiningAreaAmenity[];
  }>,
) {
  return api.patch<RestaurantDiningArea>(`/restaurant/dining-areas/${id}`, input);
}

export function deleteDiningArea(id: string) {
  return api.delete<void>(`/restaurant/dining-areas/${id}`);
}

// Phase 2 (staff-linking pattern extension, 2026-08-31) — the brief's "a
// waiter should be assignable to a section."
export function assignDiningAreaStaff(id: string, staffId: string | null) {
  return api.patch<RestaurantDiningArea>(`/restaurant/dining-areas/${id}/staff`, { staffId });
}

export function listTables(diningAreaId?: string) {
  return api.get<RestaurantTable[]>(diningAreaId ? `/restaurant/tables?diningAreaId=${diningAreaId}` : "/restaurant/tables");
}

export function createTable(input: { diningAreaId: string; name: string; capacity: number; minCapacity?: number; displayOrder?: number }) {
  return api.post<RestaurantTable>("/restaurant/tables", input);
}

export function updateTable(id: string, input: Partial<{ name: string; capacity: number; minCapacity: number; displayOrder: number; isActive: boolean }>) {
  return api.patch<RestaurantTable>(`/restaurant/tables/${id}`, input);
}

export function setTableStatus(id: string, status: RestaurantTableStatus) {
  return api.patch<RestaurantTable>(`/restaurant/tables/${id}/status`, { status });
}

export function deleteTable(id: string) {
  return api.delete<void>(`/restaurant/tables/${id}`);
}
