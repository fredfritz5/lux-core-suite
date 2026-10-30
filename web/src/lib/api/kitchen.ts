import { api } from "./client";
import type { KitchenOrder, MenuItem, MenuItemOptionGroup, MenuItemOption } from "./types";

export function listMenuItems(propertyId?: string) {
  return api.get<MenuItem[]>(propertyId ? `/menu-items?propertyId=${propertyId}` : "/menu-items");
}

export function setMenuItemAvailability(menuItemId: string, available: boolean) {
  return api.patch<MenuItem>(`/menu-items/${menuItemId}/availability`, { available });
}

export function createMenuItemOptionGroup(input: { menuItemId: string; name: string; minSelect: number; maxSelect: number }) {
  return api.post<MenuItemOptionGroup>("/menu-items/option-groups", input);
}

export function deleteMenuItemOptionGroup(groupId: string) {
  return api.delete<void>(`/menu-items/option-groups/${groupId}`);
}

export function createMenuItemOption(input: { groupId: string; name: string; priceDelta: number }) {
  return api.post<MenuItemOption>("/menu-items/options", input);
}

export function deleteMenuItemOption(optionId: string) {
  return api.delete<void>(`/menu-items/options/${optionId}`);
}

// open: only orders still in play (the polling screens); without it the server returns the newest 1000.
export function listKitchenOrders(propertyId?: string, open = false) {
  const q = [propertyId ? `propertyId=${propertyId}` : "", open ? "open=1" : ""].filter(Boolean).join("&");
  return api.get<KitchenOrder[]>(q ? `/kitchen-orders?${q}` : "/kitchen-orders");
}

export interface CreateKitchenOrderInput {
  propertyId: string;
  roomId?: string;
  restaurantTableId?: string;
  orderType?: "TAKEAWAY" | "COUNTER";
  guestName: string;
  // Restaurant Business Unit Program, Phase 12 — optional customer/table-
  // reservation linkage; see kitchenService.createKitchenOrder's comment.
  guestPhone?: string;
  tableReservationId?: string;
  notes?: string;
  // Phase 4 - idempotency key: a repeat of the same key returns the same order.
  clientRequestId?: string;
  items: {
    menuItemId?: string;
    comboId?: string;
    variantId?: string;
    quantity: number;
    optionIds?: string[];
    comboSelections?: { choiceGroupId: string; itemId: string }[];
  }[];
}

export function createKitchenOrder(input: CreateKitchenOrderInput) {
  return api.post<KitchenOrder>("/kitchen-orders", input);
}

const transition = (id: string, action: string) => api.patch<KitchenOrder>(`/kitchen-orders/${id}/${action}`);

export const startPreparing = (id: string) => transition(id, "start-preparing");
export const markReady = (id: string) => transition(id, "mark-ready");
export const markDelivered = (id: string) => transition(id, "mark-delivered");
export const cancelOrder = (id: string) => transition(id, "cancel");

export interface KitchenOrderBalance {
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  serviceChargeAmount: number;
  totalDue: number;
  totalPaid: number;
  balance: number;
}

export function getKitchenOrderBalance(id: string) {
  return api.get<KitchenOrderBalance>(`/kitchen-orders/${id}/balance`);
}

// amount omitted pays the full remaining balance; pass it explicitly for
// a partial/split payment (e.g. 2,000 cash now, the rest later/by card).
// phoneNumber is required for MPESA (format 2547XXXXXXXX) — an M-Pesa
// payment doesn't settle immediately like CASH/CARD; the response comes
// back with mpesaPending: true and the order stays unpaid until
// Safaricom's callback confirms it (see kitchenService.payKitchenOrder's
// own comment).
export function payKitchenOrder(id: string, input: { method: "CASH" | "CARD" | "MPESA"; amount?: number; phoneNumber?: string; clientRequestId?: string }) {
  return api.patch<KitchenOrder & KitchenOrderBalance & { idempotentReplay?: boolean; mpesaPending?: boolean; paymentPending?: boolean; checkoutUrl?: string; paymentId?: string }>(`/kitchen-orders/${id}/pay`, input);
}

// Applied once to the whole bill, only before the first payment — see
// backend kitchenService.applyKitchenOrderDiscount's own comment.
export function applyKitchenOrderDiscount(id: string, input: { discountAmount: number; discountReason?: string }) {
  return api.patch<KitchenOrder>(`/kitchen-orders/${id}/discount`, input);
}

// A rule-driven alternative to the manual discount above — writes
// through the exact same discountAmount/discountReason fields (see
// kitchenService.applyPromotionCode's own comment), so applying one
// replaces whichever discount (manual or promo) was there before.
export function applyPromoCode(id: string, code: string) {
  return api.patch<KitchenOrder & { promotionCode: string; discountAmount: number }>(`/kitchen-orders/${id}/apply-promo`, { code });
}

// A reversal of a DELIVERED/PAID order, distinct from cancelOrder — see
// backend kitchenService.voidKitchenOrder's own comment. Automatically
// refunds any payment already recorded.
export function voidKitchenOrder(id: string, input: { reason?: string }) {
  return api.patch<KitchenOrder>(`/kitchen-orders/${id}/void`, input);
}

export function assignKitchenOrder(id: string, assignedToStaffId: string | null) {
  return api.patch<KitchenOrder>(`/kitchen-orders/${id}/assign`, { assignedToStaffId });
}

// Restaurant Business Unit Program, Phase 4 (table operations).
export function transferKitchenOrderTable(id: string, restaurantTableId: string) {
  return api.patch<KitchenOrder>(`/kitchen-orders/${id}/transfer-table`, { restaurantTableId });
}

export function reassignKitchenOrderServer(id: string, takenByStaffId: string | null) {
  return api.patch<KitchenOrder>(`/kitchen-orders/${id}/reassign-server`, { takenByStaffId });
}

// EPIC 1 gap-closure — a "tab": more items on an order that's already
// open, instead of a whole new separate order for a second round.
// clientRequestId (Phase 5): the same key never appends the same items twice (retries, double taps, races).
export function addItemsToKitchenOrder(id: string, items: CreateKitchenOrderInput["items"], clientRequestId?: string) {
  return api.post<KitchenOrder>(`/kitchen-orders/${id}/items`, { items, clientRequestId });
}

// Moves the given line items onto a brand-new check, leaving the rest on
// the original — "split bill." At least one item must stay behind, and
// only an unpaid, undiscounted, non-room-service order can be split (see
// backend kitchenService.splitKitchenOrder's own comment for why).
export function splitKitchenOrder(id: string, itemIds: string[]) {
  return api.patch<{ original: KitchenOrder; split: KitchenOrder }>(`/kitchen-orders/${id}/split`, { itemIds });
}

// Voids ONE line, distinct from voiding the whole order — only before
// the order's first payment.
export function voidOrderItem(id: string, itemId: string, input: { reason?: string }) {
  return api.patch<KitchenOrder>(`/kitchen-orders/${id}/items/${itemId}/void`, input);
}

// Parks a ticket that's been started but not yet sent to the kitchen.
// Only reachable while the order is still PENDING.
export function holdOrder(id: string, input: { reason?: string }) {
  return api.patch<KitchenOrder>(`/kitchen-orders/${id}/hold`, input);
}

export function resumeOrder(id: string) {
  return api.patch<KitchenOrder>(`/kitchen-orders/${id}/resume`);
}

// Folds sourceOrderId's line items into targetOrderId (e.g. two tables'
// parties decide to pay together); the source closes out with zero items.
export function mergeOrders(sourceOrderId: string, targetOrderId: string) {
  return api.patch<KitchenOrder>(`/kitchen-orders/${sourceOrderId}/merge`, { targetOrderId });
}
