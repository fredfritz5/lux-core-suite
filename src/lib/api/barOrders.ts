import { api } from "./client";

// Bar & Lounge operational-completeness pass — brings Bar's client up to
// the same POS-lifecycle depth Restaurant's Kitchen client already has
// (split/partial payment, void, discount, tabs, split checks, M-Pesa).

export type BarOrderStatus = "OPEN" | "PREPARING" | "SERVED" | "PAID" | "VOIDED" | "CANCELLED";

export interface BarOrderItem {
  id: string;
  drinkId: string;
  variantId: string | null;
  variantName: string | null;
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
  guestId: string | null;
  staffId: string | null;
  status: BarOrderStatus;
  notes: string | null;
  discountAmount: string;
  discountReason: string | null;
  voidReason: string | null;
  createdAt: string;
  table?: { id: string; name: string } | null;
  seat?: { id: string; name: string } | null;
  guest?: { id: string; name: string; phone: string | null } | null;
  staff?: { id: string; fullName: string } | null;
  items: BarOrderItem[];
}

export interface BarOrderBalance {
  subtotal: number;
  discountAmount: number;
  totalDue: number;
  totalPaid: number;
  balance: number;
}

export function listBarOrders() {
  return api.get<BarOrder[]>("/bar/orders");
}

export interface CreateBarOrderItemInput {
  drinkId: string;
  variantId?: string;
  quantity: number;
}

export function createBarOrder(input: {
  tableId?: string;
  seatId?: string;
  guestName?: string;
  guestPhone?: string;
  notes?: string;
  items: CreateBarOrderItemInput[];
}) {
  return api.post<BarOrder>("/bar/orders", input);
}

// Tabs — more items on an order that's already open, instead of a whole
// new separate order for a second round.
export function addItemsToBarOrder(id: string, items: CreateBarOrderItemInput[]) {
  return api.post<BarOrder>(`/bar/orders/${id}/items`, { items });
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

export function getBarOrderBalance(id: string) {
  return api.get<BarOrderBalance>(`/bar/orders/${id}/balance`);
}

export function applyBarOrderDiscount(id: string, input: { discountAmount: number; discountReason?: string }) {
  return api.patch<BarOrder>(`/bar/orders/${id}/discount`, input);
}

// amount omitted pays the full remaining balance; pass it explicitly for
// a partial/split payment. phoneNumber is required for MPESA — the
// response comes back with mpesaPending: true and the order stays
// unpaid until Safaricom's callback confirms it.
export function payBarOrder(id: string, input: { method: "CASH" | "CARD" | "MPESA"; amount?: number; phoneNumber?: string }) {
  return api.patch<BarOrder & BarOrderBalance & { mpesaPending?: boolean; paymentId?: string }>(`/bar/orders/${id}/pay`, input);
}

// A reversal of a SERVED/PAID order, distinct from cancelBarOrder —
// automatically refunds any payment already recorded.
export function voidBarOrder(id: string, input: { reason?: string }) {
  return api.patch<BarOrder>(`/bar/orders/${id}/void`, input);
}

// Splitting one tab into two separate, independently-payable checks.
export function splitBarOrder(id: string, itemIds: string[]) {
  return api.patch<{ original: BarOrder; split: BarOrder }>(`/bar/orders/${id}/split`, { itemIds });
}
