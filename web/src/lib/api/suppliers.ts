import { api } from "./client";
import type { PurchaseOrder, PurchaseOrderLine, Supplier, SupplierCategory, SupplierItem } from "./types";

export function listSuppliers(businessUnitId?: string) {
  return api.get<Supplier[]>(businessUnitId ? `/suppliers?businessUnitId=${businessUnitId}` : "/suppliers");
}

export function createSupplier(input: {
  name: string;
  phone?: string;
  email?: string;
  category: SupplierCategory;
  businessUnitId?: string;
}) {
  return api.post<Supplier>("/suppliers", input);
}

// --- SupplierItem: which suppliers carry a given InventoryItem ---

export function listSupplierItems(filters: { supplierId?: string; inventoryItemId?: string } = {}) {
  const params = new URLSearchParams();
  if (filters.supplierId) params.set("supplierId", filters.supplierId);
  if (filters.inventoryItemId) params.set("inventoryItemId", filters.inventoryItemId);
  const qs = params.toString();
  return api.get<SupplierItem[]>(qs ? `/supplier-items?${qs}` : "/supplier-items");
}

export function upsertSupplierItem(input: {
  supplierId: string;
  inventoryItemId: string;
  supplierSku?: string;
  unitCost?: number;
  leadTimeDays?: number;
  isPreferred?: boolean;
}) {
  return api.post<SupplierItem>("/supplier-items", input);
}

export function deleteSupplierItem(id: string) {
  return api.delete(`/supplier-items/${id}`);
}

export function backfillSupplierItems(businessUnitId?: string) {
  return api.post<{ supplierId: string; inventoryItemId: string }[]>(
    `/supplier-items/backfill${businessUnitId ? `?businessUnitId=${encodeURIComponent(businessUnitId)}` : ""}`,
  );
}

export function listPurchaseOrders(propertyId?: string, businessUnitId?: string) {
  const params = new URLSearchParams();
  if (propertyId) params.set("propertyId", propertyId);
  if (businessUnitId) params.set("businessUnitId", businessUnitId);
  const qs = params.toString();
  return api.get<PurchaseOrder[]>(qs ? `/purchase-orders?${qs}` : "/purchase-orders");
}

export function createPurchaseOrder(input: {
  propertyId: string;
  supplierId: string;
  description: string;
  amount?: number;
  inventoryItemId?: string;
  quantity?: number;
  businessUnitId?: string;
  // Phase D-inventory — a real multi-line PO; when given, `amount` is
  // computed server-side from the lines.
  lines?: { inventoryItemId: string; quantity: number; unitCost: number }[];
}) {
  return api.post<PurchaseOrder>("/purchase-orders", input);
}

const transition = (id: string, action: string) => api.patch<PurchaseOrder>(`/purchase-orders/${id}/${action}`);

export const markOrdered = (id: string) => transition(id, "mark-ordered");
export const markReceived = (id: string) => transition(id, "mark-received");
export const markPaid = (id: string) => transition(id, "mark-paid");

// --- Purchase order lines: partial receiving / returns ---

export function receivePurchaseOrderLine(lineId: string, quantity: number) {
  return api.post<PurchaseOrder>(`/purchase-order-lines/${lineId}/receive`, { quantity });
}

export function returnPurchaseOrderLine(lineId: string, quantity: number, note?: string) {
  return api.post<PurchaseOrderLine>(`/purchase-order-lines/${lineId}/return`, { quantity, note });
}
