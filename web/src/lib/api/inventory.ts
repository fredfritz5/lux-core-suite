import { api } from "./client";
import type { InventoryCategory, InventoryDepartment, InventoryItem, InventoryMovement, WastageType } from "./types";

export function listInventoryItems(filters: { propertyId?: string; category?: InventoryCategory; businessUnitId?: string } = {}) {
  const params = new URLSearchParams();
  if (filters.propertyId) params.set("propertyId", filters.propertyId);
  if (filters.category) params.set("category", filters.category);
  if (filters.businessUnitId) params.set("businessUnitId", filters.businessUnitId);
  const qs = params.toString();
  return api.get<InventoryItem[]>(`/inventory-items${qs ? `?${qs}` : ""}`);
}

export function createInventoryItem(input: {
  propertyId: string;
  name: string;
  category?: InventoryCategory;
  unit: string;
  parLevel?: number;
  reorderQuantity?: number;
  supplierId?: string;
  businessUnitId?: string;
}) {
  return api.post<InventoryItem>("/inventory-items", input);
}

export function listInventoryMovements(itemId: string) {
  return api.get<InventoryMovement[]>(`/inventory-items/${itemId}/movements`);
}

// EPIC 1 gap-closure — every stock increase/decrease across one Business
// Unit's own items, newest first. What makes stock visible per BU on its
// own Inventory page rather than only reachable one item at a time.
export function listInventoryMovementsForBusinessUnit(businessUnitId: string) {
  return api.get<InventoryMovement[]>(`/inventory-items/movements?businessUnitId=${encodeURIComponent(businessUnitId)}`);
}

export function receiveStock(itemId: string, input: { quantity: number; note?: string }) {
  return api.post<InventoryItem>(`/inventory-items/${itemId}/receive`, input);
}

export function recordConsumption(itemId: string, input: { quantity: number; department?: InventoryDepartment; note?: string }) {
  return api.post<InventoryItem>(`/inventory-items/${itemId}/consume`, input);
}

export function recordWastage(itemId: string, input: { quantity: number; type?: WastageType; note?: string }) {
  return api.post<InventoryItem>(`/inventory-items/${itemId}/waste`, input);
}

export function recordReturnToSupplier(itemId: string, input: { quantity: number; note?: string }) {
  return api.post<InventoryItem>(`/inventory-items/${itemId}/return-to-supplier`, input);
}

export function sweepExpiredBatches(businessUnitId?: string) {
  return api.post<{ itemId: string; quantity: number }[]>(
    `/inventory-items/sweep-expired${businessUnitId ? `?businessUnitId=${encodeURIComponent(businessUnitId)}` : ""}`,
  );
}

export function adjustStock(itemId: string, input: { delta: number; note?: string }) {
  return api.post<InventoryItem>(`/inventory-items/${itemId}/adjust`, input);
}
