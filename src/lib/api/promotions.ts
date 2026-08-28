import { api } from "./client";

export type PromotionDiscountType = "PERCENTAGE" | "FIXED_AMOUNT";
export type PromotionScope = "ORDER" | "CATEGORY" | "ITEM";

export interface Promotion {
  id: string;
  businessUnitId: string;
  code: string;
  name: string;
  description: string | null;
  discountType: PromotionDiscountType;
  value: string;
  scope: PromotionScope;
  // Polymorphic scope target (e.g. "menu_category"/"menu_item" + id) —
  // scopeItemName is resolved server-side for display only.
  scopeItemType: string | null;
  scopeItemId: string | null;
  scopeItemName: string | null;
  minOrderAmount: string | null;
  startsAt: string | null;
  endsAt: string | null;
  usageLimit: number | null;
  usageLimitPerGuest: number | null;
  timesUsed: number;
  isActive: boolean;
  createdAt: string;
}

export function listPromotions() {
  return api.get<Promotion[]>("/restaurant/promotions");
}

export function createPromotion(input: {
  code: string;
  name: string;
  description?: string;
  discountType: PromotionDiscountType;
  value: number;
  scope?: PromotionScope;
  scopeCategoryId?: string;
  scopeMenuItemId?: string;
  minOrderAmount?: number;
  startsAt?: string;
  endsAt?: string;
  usageLimit?: number;
  usageLimitPerGuest?: number;
}) {
  return api.post<Promotion>("/restaurant/promotions", input);
}

export function updatePromotion(
  id: string,
  input: Partial<{
    name: string;
    description: string;
    value: number;
    minOrderAmount: number | null;
    startsAt: string | null;
    endsAt: string | null;
    usageLimit: number | null;
    usageLimitPerGuest: number | null;
    isActive: boolean;
  }>,
) {
  return api.patch<Promotion>(`/restaurant/promotions/${id}`, input);
}

export function deletePromotion(id: string) {
  return api.delete<void>(`/restaurant/promotions/${id}`);
}
