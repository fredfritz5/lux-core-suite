import { api } from "./client";

// Bar & Lounge operational-completeness pass — brings Bar's client up to
// the same POS-lifecycle depth Restaurant's Kitchen client already has
// (split/partial payment, void, discount, tabs, split checks, M-Pesa,
// and now — EPIC 1 gap-closure — modifiers, combo ordering, per-line
// void, hold/resume, merge, tab transfer, room charge).

export type BarOrderStatus = "OPEN" | "PREPARING" | "SERVED" | "PAID" | "VOIDED" | "CANCELLED";

export interface BarOrderItemModifier {
  id: string;
  name: string;
  priceDelta: string;
}

export interface BarOrderItemComboSelection {
  id: string;
  itemType: string;
  itemId: string;
  itemName: string;
  variantId: string | null;
  variantName: string | null;
  quantity: number;
}

export interface BarOrderItem {
  id: string;
  drinkId: string | null;
  comboId: string | null;
  comboName: string | null;
  variantId: string | null;
  variantName: string | null;
  quantity: number;
  unitPrice: string;
  voidedAt: string | null;
  voidedByStaffId: string | null;
  voidReason: string | null;
  drink?: { id: string; name: string } | null;
  combo?: { id: string; name: string } | null;
  modifiers?: BarOrderItemModifier[];
  comboSelections?: BarOrderItemComboSelection[];
}

export interface BarOrder {
  id: string;
  propertyId: string;
  tableId: string | null;
  seatId: string | null;
  roomId: string | null;
  reservationId: string | null;
  guestName: string | null;
  guestId: string | null;
  staffId: string | null;
  status: BarOrderStatus;
  notes: string | null;
  discountAmount: string;
  discountReason: string | null;
  voidReason: string | null;
  isOnHold: boolean;
  holdReason: string | null;
  heldAt: string | null;
  mergedIntoOrderId: string | null;
  createdAt: string;
  table?: { id: string; name: string } | null;
  seat?: { id: string; name: string } | null;
  room?: { id: string; label: string } | null;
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

// Only orders still in play - what the polling screens need (the unfiltered list returns the newest 1000).
export function listOpenBarOrders() {
  return api.get<BarOrder[]>("/bar/orders?open=1");
}

export interface CreateBarOrderItemInput {
  drinkId?: string;
  comboId?: string;
  variantId?: string;
  modifierIds?: string[];
  comboSelections?: { choiceGroupId: string; itemId: string }[];
  quantity: number;
}

export function createBarOrder(input: {
  tableId?: string;
  seatId?: string;
  roomId?: string;
  guestName?: string;
  guestPhone?: string;
  notes?: string;
  // Phase 5 - idempotency key: the same key always returns the same order.
  clientRequestId?: string;
  items: CreateBarOrderItemInput[];
}) {
  return api.post<BarOrder>("/bar/orders", input);
}

// Tabs — more items on an order that's already open, instead of a whole
// new separate order for a second round.
// clientRequestId: the same key never appends the same items twice (retries, double taps, races).
export function addItemsToBarOrder(id: string, items: CreateBarOrderItemInput[], clientRequestId?: string) {
  return api.post<BarOrder>(`/bar/orders/${id}/items`, { items, clientRequestId });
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
export function payBarOrder(id: string, input: { method: "CASH" | "CARD" | "MPESA"; amount?: number; phoneNumber?: string; clientRequestId?: string }) {
  return api.patch<BarOrder & BarOrderBalance & { mpesaPending?: boolean; paymentPending?: boolean; checkoutUrl?: string; paymentId?: string }>(`/bar/orders/${id}/pay`, input);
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

// Voids ONE line, distinct from voiding the whole tab — only before the
// tab's first payment.
export function voidBarOrderItem(id: string, itemId: string, input: { reason?: string }) {
  return api.patch<BarOrderItem>(`/bar/orders/${id}/items/${itemId}/void`, input);
}

// Parks a tab that's been opened but not yet sent to the bar. Only
// reachable while the tab is still OPEN.
export function holdBarOrder(id: string, input: { reason?: string }) {
  return api.patch<BarOrder>(`/bar/orders/${id}/hold`, input);
}
export function resumeBarOrder(id: string) {
  return api.patch<BarOrder>(`/bar/orders/${id}/resume`);
}

// Folds sourceOrderId's line items into targetOrderId; the source closes
// out with zero items.
export function mergeBarOrders(sourceOrderId: string, targetOrderId: string) {
  return api.patch<BarOrder>(`/bar/orders/${sourceOrderId}/merge`, { targetOrderId });
}

export function transferBarOrderTable(id: string, tableId: string) {
  return api.patch<BarOrder>(`/bar/orders/${id}/transfer-table`, { tableId });
}
