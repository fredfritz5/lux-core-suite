import { api } from "./client";

export interface CoffeeShopCounter {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  assignedStaffId: string | null;
  assignedStaff?: { id: string; fullName: string } | null;
}

export interface CoffeeShopSeatingArea {
  id: string;
  name: string;
  description: string | null;
  capacity: number;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
}

export type CoffeeShopOrderStatusForDashboard = "OPEN" | "PREPARING" | "SERVED" | "PAID" | "VOIDED" | "CANCELLED";

export interface CoffeeShopDashboardStats {
  counterCount: number;
  seatingAreaCount: number;
  menuCategoryCount: number;
  itemCount: number;
  activeItemCount: number;
  modifierGroupCount: number;
  revenueToday: number;
  averageOrderValueToday: number;
  ordersTodayCount: number;
  orderStatusCountsToday: Record<CoffeeShopOrderStatusForDashboard, number>;
  topItemsToday: { name: string; quantity: number }[];
}

export function getCoffeeShopDashboard() {
  return api.get<CoffeeShopDashboardStats>("/coffee-shop/dashboard");
}

export function listCounters() {
  return api.get<CoffeeShopCounter[]>("/coffee-shop/counters");
}
export function createCounter(input: { name: string; description?: string; displayOrder?: number }) {
  return api.post<CoffeeShopCounter>("/coffee-shop/counters", input);
}
export function updateCounter(id: string, input: Partial<{ name: string; description: string; displayOrder: number; isActive: boolean }>) {
  return api.patch<CoffeeShopCounter>(`/coffee-shop/counters/${id}`, input);
}
export function deleteCounter(id: string) {
  return api.delete<void>(`/coffee-shop/counters/${id}`);
}
// Phase 2 (staff-linking pattern extension, 2026-08-31) — who's stationed
// at this counter right now.
export function assignCounterStaff(id: string, staffId: string | null) {
  return api.patch<CoffeeShopCounter>(`/coffee-shop/counters/${id}/staff`, { staffId });
}

export function listSeatingAreas() {
  return api.get<CoffeeShopSeatingArea[]>("/coffee-shop/seating-areas");
}
export function createSeatingArea(input: { name: string; description?: string; capacity?: number; displayOrder?: number }) {
  return api.post<CoffeeShopSeatingArea>("/coffee-shop/seating-areas", input);
}
export function updateSeatingArea(
  id: string,
  input: Partial<{ name: string; description: string; capacity: number; displayOrder: number; isActive: boolean }>,
) {
  return api.patch<CoffeeShopSeatingArea>(`/coffee-shop/seating-areas/${id}`, input);
}
export function deleteSeatingArea(id: string) {
  return api.delete<void>(`/coffee-shop/seating-areas/${id}`);
}
