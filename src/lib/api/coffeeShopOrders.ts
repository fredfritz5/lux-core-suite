import { api } from "./client";

// Coffee Shop/Cafeteria operational-completeness pass — brings Coffee
// Shop's client up to the same POS-lifecycle depth Bar's client already
// has (split/partial payment, void, discount, tabs, split checks,
// M-Pesa), while keeping the real modifier-selection fields Bar has no
// equivalent of.

export type CoffeeShopOrderStatus = "OPEN" | "PREPARING" | "SERVED" | "PAID" | "VOIDED" | "CANCELLED";

export interface CoffeeShopOrderItemModifier {
  id: string;
  name: string;
  priceDelta: string;
}

export interface CoffeeShopOrderItem {
  id: string;
  menuItemId: string;
  variantId: string | null;
  variantName: string | null;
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
  guestId: string | null;
  staffId: string | null;
  status: CoffeeShopOrderStatus;
  notes: string | null;
  discountAmount: string;
  discountReason: string | null;
  voidReason: string | null;
  createdAt: string;
  counter?: { id: string; name: string } | null;
  seatingArea?: { id: string; name: string } | null;
  guest?: { id: string; name: string; phone: string | null } | null;
  staff?: { id: string; fullName: string } | null;
  items: CoffeeShopOrderItem[];
}

export interface CoffeeShopOrderBalance {
  subtotal: number;
  discountAmount: number;
  totalDue: number;
  totalPaid: number;
  balance: number;
}

export function listCoffeeShopOrders() {
  return api.get<CoffeeShopOrder[]>("/coffee-shop/orders");
}

export interface CreateCoffeeShopOrderItemInput {
  menuItemId: string;
  variantId?: string;
  quantity: number;
  modifierIds?: string[];
}

export function createCoffeeShopOrder(input: {
  counterId?: string;
  seatingAreaId?: string;
  guestName?: string;
  guestPhone?: string;
  notes?: string;
  items: CreateCoffeeShopOrderItemInput[];
}) {
  return api.post<CoffeeShopOrder>("/coffee-shop/orders", input);
}

// Tabs — more items on an order that's already open, instead of a whole
// new separate order for a second round.
export function addItemsToCoffeeShopOrder(id: string, items: CreateCoffeeShopOrderItemInput[]) {
  return api.post<CoffeeShopOrder>(`/coffee-shop/orders/${id}/items`, { items });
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

export function getCoffeeShopOrderBalance(id: string) {
  return api.get<CoffeeShopOrderBalance>(`/coffee-shop/orders/${id}/balance`);
}

export function applyCoffeeShopOrderDiscount(id: string, input: { discountAmount: number; discountReason?: string }) {
  return api.patch<CoffeeShopOrder>(`/coffee-shop/orders/${id}/discount`, input);
}

// amount omitted pays the full remaining balance; pass it explicitly for
// a partial/split payment. phoneNumber is required for MPESA — the
// response comes back with mpesaPending: true and the order stays
// unpaid until Safaricom's callback confirms it.
export function payCoffeeShopOrder(id: string, input: { method: "CASH" | "CARD" | "MPESA"; amount?: number; phoneNumber?: string }) {
  return api.patch<CoffeeShopOrder & CoffeeShopOrderBalance & { mpesaPending?: boolean; paymentId?: string }>(`/coffee-shop/orders/${id}/pay`, input);
}

// A reversal of a SERVED/PAID order, distinct from cancelCoffeeShopOrder
// — automatically refunds any payment already recorded.
export function voidCoffeeShopOrder(id: string, input: { reason?: string }) {
  return api.patch<CoffeeShopOrder>(`/coffee-shop/orders/${id}/void`, input);
}

// Splitting one tab into two separate, independently-payable checks.
export function splitCoffeeShopOrder(id: string, itemIds: string[]) {
  return api.patch<{ original: CoffeeShopOrder; split: CoffeeShopOrder }>(`/coffee-shop/orders/${id}/split`, { itemIds });
}
