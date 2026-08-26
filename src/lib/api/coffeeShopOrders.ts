import { api } from "./client";

export type CoffeeShopOrderStatus = "OPEN" | "PREPARING" | "SERVED" | "PAID" | "CANCELLED";

export interface CoffeeShopOrderItemModifier {
  id: string;
  name: string;
  priceDelta: string;
}

export interface CoffeeShopOrderItem {
  id: string;
  menuItemId: string;
  quantity: number;
  unitPrice: string;
  menuItem?: { id: string; name: string };
  modifiers: CoffeeShopOrderItemModifier[];
}

export interface CoffeeShopOrder {
  id: string;
  propertyId: string;
  counterId: string | null;
  seatingAreaId: string | null;
  guestName: string | null;
  staffId: string | null;
  status: CoffeeShopOrderStatus;
  notes: string | null;
  createdAt: string;
  counter?: { id: string; name: string } | null;
  seatingArea?: { id: string; name: string } | null;
  items: CoffeeShopOrderItem[];
}

export function listCoffeeShopOrders() {
  return api.get<CoffeeShopOrder[]>("/coffee-shop/orders");
}

export function createCoffeeShopOrder(input: {
  counterId?: string;
  seatingAreaId?: string;
  guestName?: string;
  notes?: string;
  items: { menuItemId: string; quantity: number; modifierIds?: string[] }[];
}) {
  return api.post<CoffeeShopOrder>("/coffee-shop/orders", input);
}

export function startPreparingCoffeeShopOrder(id: string) {
  return api.patch<CoffeeShopOrder>(`/coffee-shop/orders/${id}/preparing`, {});
}
export function markCoffeeShopOrderServed(id: string) {
  return api.patch<CoffeeShopOrder>(`/coffee-shop/orders/${id}/served`, {});
}
export function cancelCoffeeShopOrder(id: string) {
  return api.patch<CoffeeShopOrder>(`/coffee-shop/orders/${id}/cancel`, {});
}
export function payCoffeeShopOrder(id: string, method: "CASH" | "CARD") {
  return api.patch<CoffeeShopOrder>(`/coffee-shop/orders/${id}/pay`, { method });
}
