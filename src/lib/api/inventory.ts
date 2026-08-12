import { api } from "./client";
import type {
  InventoryCategory,
  InventoryDepartment,
  InventoryItem,
  InventoryMovement,
} from "./types";

export function listInventoryItems(
  filters: { propertyId?: string; category?: InventoryCategory } = {},
) {
  const params = new URLSearchParams();
  if (filters.propertyId) params.set("propertyId", filters.propertyId);
  if (filters.category) params.set("category", filters.category);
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
}) {
  return api.post<InventoryItem>("/inventory-items", input);
}

export function listInventoryMovements(itemId: string) {
  return api.get<InventoryMovement[]>(`/inventory-items/${itemId}/movements`);
}

export function receiveStock(itemId: string, input: { quantity: number; note?: string }) {
  return api.post<InventoryItem>(`/inventory-items/${itemId}/receive`, input);
}

export function recordConsumption(
  itemId: string,
  input: { quantity: number; department?: InventoryDepartment; note?: string },
) {
  return api.post<InventoryItem>(`/inventory-items/${itemId}/consume`, input);
}

export function recordWastage(itemId: string, input: { quantity: number; note?: string }) {
  return api.post<InventoryItem>(`/inventory-items/${itemId}/waste`, input);
}

export function adjustStock(itemId: string, input: { delta: number; note?: string }) {
  return api.post<InventoryItem>(`/inventory-items/${itemId}/adjust`, input);
}
