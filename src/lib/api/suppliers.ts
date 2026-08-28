import { api } from "./client";
import type { PurchaseOrder, Supplier, SupplierCategory } from "./types";

export function listSuppliers() {
  return api.get<Supplier[]>("/suppliers");
}

export function createSupplier(input: { name: string; phone?: string; email?: string; category: SupplierCategory }) {
  return api.post<Supplier>("/suppliers", input);
}

export function listPurchaseOrders(propertyId?: string) {
  return api.get<PurchaseOrder[]>(propertyId ? `/purchase-orders?propertyId=${propertyId}` : "/purchase-orders");
}

export function createPurchaseOrder(input: {
  propertyId: string;
  supplierId: string;
  description: string;
  amount: number;
  inventoryItemId?: string;
  quantity?: number;
}) {
  return api.post<PurchaseOrder>("/purchase-orders", input);
}

const transition = (id: string, action: string) => api.patch<PurchaseOrder>(`/purchase-orders/${id}/${action}`);

export const markOrdered = (id: string) => transition(id, "mark-ordered");
export const markReceived = (id: string) => transition(id, "mark-received");
export const markPaid = (id: string) => transition(id, "mark-paid");
