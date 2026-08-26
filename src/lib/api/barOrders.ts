import { api } from "./client";

export type BarOrderStatus = "OPEN" | "PREPARING" | "SERVED" | "PAID" | "CANCELLED";

export interface BarOrderItem {
  id: string;
  drinkId: string;
  quantity: number;
  unitPrice: string;
  drink?: { id: string; name: string };
}

export interface BarOrder {
  id: string;
  propertyId: string;
  tableId: string | null;
  seatId: string | null;
  guestName: string | null;
  staffId: string | null;
  status: BarOrderStatus;
  notes: string | null;
  createdAt: string;
  table?: { id: string; name: string } | null;
  seat?: { id: string; name: string } | null;
  items: BarOrderItem[];
}

export function listBarOrders() {
  return api.get<BarOrder[]>("/bar/orders");
}

export function createBarOrder(input: {
  tableId?: string;
  seatId?: string;
  guestName?: string;
  notes?: string;
  items: { drinkId: string; quantity: number }[];
}) {
  return api.post<BarOrder>("/bar/orders", input);
}

export function startPreparingBarOrder(id: string) {
  return api.patch<BarOrder>(`/bar/orders/${id}/preparing`, {});
}
export function markBarOrderServed(id: string) {
  return api.patch<BarOrder>(`/bar/orders/${id}/served`, {});
}
export function cancelBarOrder(id: string) {
  return api.patch<BarOrder>(`/bar/orders/${id}/cancel`, {});
}
export function payBarOrder(id: string, method: "CASH" | "CARD") {
  return api.patch<BarOrder>(`/bar/orders/${id}/pay`, { method });
}
