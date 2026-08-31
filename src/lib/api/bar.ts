import { api } from "./client";

export interface BarArea {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  _count?: { tables: number; seats: number };
  assignedStaffId: string | null;
  assignedStaff?: { id: string; fullName: string } | null;
}

export interface BarTable {
  id: string;
  areaId: string;
  name: string;
  capacity: number;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  area?: { id: string; name: string };
}

export interface BarSeat {
  id: string;
  areaId: string;
  name: string;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  area?: { id: string; name: string };
}

export type BarOrderStatusForDashboard = "OPEN" | "PREPARING" | "SERVED" | "PAID" | "VOIDED" | "CANCELLED";

export interface BarDashboardStats {
  areaCount: number;
  tableCount: number;
  seatCount: number;
  drinkCategoryCount: number;
  drinkCount: number;
  activeDrinkCount: number;
  // Bar & Lounge operational-completeness pass — live, computed fresh on
  // every load, mirroring restaurantService.ts's own dashboard metrics.
  revenueToday: number;
  averageOrderValueToday: number;
  ordersTodayCount: number;
  orderStatusCountsToday: Record<BarOrderStatusForDashboard, number>;
  topDrinksToday: { name: string; quantity: number }[];
}

export function getBarDashboard() {
  return api.get<BarDashboardStats>("/bar/dashboard");
}

export function listAreas() {
  return api.get<BarArea[]>("/bar/areas");
}
export function createArea(input: { name: string; description?: string; displayOrder?: number }) {
  return api.post<BarArea>("/bar/areas", input);
}
export function updateArea(id: string, input: Partial<{ name: string; description: string; displayOrder: number; isActive: boolean }>) {
  return api.patch<BarArea>(`/bar/areas/${id}`, input);
}
export function deleteArea(id: string) {
  return api.delete<void>(`/bar/areas/${id}`);
}
// Phase 2 (staff-linking pattern extension, 2026-08-31) — who's stationed
// at this bar area right now.
export function assignAreaStaff(id: string, staffId: string | null) {
  return api.patch<BarArea>(`/bar/areas/${id}/staff`, { staffId });
}

export function listTables(areaId?: string) {
  return api.get<BarTable[]>(areaId ? `/bar/tables?areaId=${areaId}` : "/bar/tables");
}
export function createTable(input: { areaId: string; name: string; capacity: number; displayOrder?: number }) {
  return api.post<BarTable>("/bar/tables", input);
}
export function updateTable(id: string, input: Partial<{ name: string; capacity: number; displayOrder: number; isActive: boolean }>) {
  return api.patch<BarTable>(`/bar/tables/${id}`, input);
}
export function deleteTable(id: string) {
  return api.delete<void>(`/bar/tables/${id}`);
}

export function listSeats(areaId?: string) {
  return api.get<BarSeat[]>(areaId ? `/bar/seats?areaId=${areaId}` : "/bar/seats");
}
export function createSeat(input: { areaId: string; name: string; displayOrder?: number }) {
  return api.post<BarSeat>("/bar/seats", input);
}
export function updateSeat(id: string, input: Partial<{ name: string; displayOrder: number; isActive: boolean }>) {
  return api.patch<BarSeat>(`/bar/seats/${id}`, input);
}
export function deleteSeat(id: string) {
  return api.delete<void>(`/bar/seats/${id}`);
}
