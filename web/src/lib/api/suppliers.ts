import { api } from "./client";
import type { PurchaseOrder, Supplier, SupplierCategory } from "./types";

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
  amount: number;
  inventoryItemId?: string;
  quantity?: number;
  businessUnitId?: string;
}) {
  return api.post<PurchaseOrder>("/purchase-orders", input);
}

const transition = (id: string, action: string) => api.patch<PurchaseOrder>(`/purchase-orders/${id}/${action}`);

export const markOrdered = (id: string) => transition(id, "mark-ordered");
export const markReceived = (id: string) => transition(id, "mark-received");
export const markPaid = (id: string) => transition(id, "mark-paid");
