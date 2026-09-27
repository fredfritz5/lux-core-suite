import { api } from "./client";

// Coffee Shop/Cafeteria operational-completeness pass — brings Coffee
// Shop's client up to the same POS-lifecycle depth Bar's client already
// has (split/partial payment, void, discount, tabs, split checks,
// M-Pesa, and now — EPIC 1 gap-closure — combo ordering, per-line void,
// hold/resume, merge, counter transfer, room charge, queue numbers),
// while keeping the real modifier-selection fields Bar already matches.

export type CoffeeShopOrderStatus = "OPEN" | "PREPARING" | "SERVED" | "PAID" | "VOIDED" | "CANCELLED";

export interface CoffeeShopOrderItemModifier {
  id: string;
  name: string;
  priceDelta: string;
}

export interface CoffeeShopOrderItemComboSelection {
  id: string;
  itemType: string;
  itemId: string;
  itemName: string;
  variantId: string | null;
  variantName: string | null;
  quantity: number;
}

export interface CoffeeShopOrderItem {
  id: string;
  menuItemId: string | null;
  comboId: string | null;
  comboName: string | null;
  variantId: string | null;
  variantName: string | null;
  quantity: number;
  unitPrice: string;
  voidedAt: string | null;
  voidedByStaffId: string | null;
  voidReason: string | null;
  menuItem?: { id: string; name: string } | null;
  combo?: { id: string; name: string } | null;
  modifiers: CoffeeShopOrderItemModifier[];
  comboSelections?: CoffeeShopOrderItemComboSelection[];
}

export interface CoffeeShopOrder {
  id: string;
  propertyId: string;
  counterId: string | null;
  seatingAreaId: string | null;
  roomId: string | null;
  reservationId: string | null;
  queueNumber: number | null;
  guestName: string | null;
  guestId: string | null;
  staffId: string | null;
  status: CoffeeShopOrderStatus;
  notes: string | null;
  discountAmount: string;
  discountReason: string | null;
  voidReason: string | null;
  isOnHold: boolean;
  holdReason: string | null;
  heldAt: string | null;
  mergedIntoOrderId: string | null;
  createdAt: string;
  counter?: { id: string; name: string } | null;
  seatingArea?: { id: string; name: string } | null;
  room?: { id: string; label: string } | null;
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
  menuItemId?: string;
  comboId?: string;
  variantId?: string;
  quantity: number;
  modifierIds?: string[];
  comboSelections?: { choiceGroupId: string; itemId: string }[];
}

export function createCoffeeShopOrder(input: {
  counterId?: string;
  seatingAreaId?: string;
  roomId?: string;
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
  return api.patch<CoffeeShopOrder & CoffeeShopOrderBalance & { mpesaPending?: boolean; paymentPending?: boolean; checkoutUrl?: string; paymentId?: string }>(`/coffee-shop/orders/${id}/pay`, input);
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

// Voids ONE line, distinct from voiding the whole order — only before
// the order's first payment.
export function voidCoffeeShopOrderItem(id: string, itemId: string, input: { reason?: string }) {
  return api.patch<CoffeeShopOrderItem>(`/coffee-shop/orders/${id}/items/${itemId}/void`, input);
}

// Parks an order that's been opened but not yet sent for preparation.
// Only reachable while the order is still OPEN.
export function holdCoffeeShopOrder(id: string, input: { reason?: string }) {
  return api.patch<CoffeeShopOrder>(`/coffee-shop/orders/${id}/hold`, input);
}
export function resumeCoffeeShopOrder(id: string) {
  return api.patch<CoffeeShopOrder>(`/coffee-shop/orders/${id}/resume`);
}

// Folds sourceOrderId's line items into targetOrderId; the source closes
// out with zero items.
export function mergeCoffeeShopOrders(sourceOrderId: string, targetOrderId: string) {
  return api.patch<CoffeeShopOrder>(`/coffee-shop/orders/${sourceOrderId}/merge`, { targetOrderId });
}

export function transferCoffeeShopOrderCounter(id: string, counterId: string) {
  return api.patch<CoffeeShopOrder>(`/coffee-shop/orders/${id}/transfer-counter`, { counterId });
}
