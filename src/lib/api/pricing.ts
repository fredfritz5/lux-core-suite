import { api } from "./client";

// Restaurant Business Unit Program, Phase 2 — shared pricing
// infrastructure client. itemType is a plain string tag ("menu_item" is
// the only one any UI passes today) so this file works unchanged if
// Bar/Coffee Shop adopt the same tables later — see backend schema.prisma's
// ItemVariant/Combo comments for the full reasoning.

export interface ItemVariant {
  id: string;
  itemType: string;
  itemId: string;
  name: string;
  priceOverride: string;
  costOverride: string | null;
  sku: string | null;
  prepTimeMinutes: number | null;
  isActive: boolean;
  isDefault: boolean;
  displayOrder: number;
}

export function listItemVariants(itemType: string, itemId: string) {
  return api.get<ItemVariant[]>(`/item-variants?itemType=${itemType}&itemId=${itemId}`);
}

export function createItemVariant(input: {
  itemType: string;
  itemId: string;
  name: string;
  priceOverride: number;
  costOverride?: number;
  sku?: string;
  prepTimeMinutes?: number;
  isDefault?: boolean;
  displayOrder?: number;
}) {
  return api.post<ItemVariant>("/item-variants", input);
}

export function updateItemVariant(id: string, input: Partial<{ name: string; priceOverride: number; costOverride: number; sku: string; prepTimeMinutes: number; isActive: boolean; isDefault: boolean; displayOrder: number }>) {
  return api.patch<ItemVariant>(`/item-variants/${id}`, input);
}

export function deleteItemVariant(id: string) {
  return api.delete<void>(`/item-variants/${id}`);
}

export interface ComboComponent {
  id: string;
  itemType: string;
  itemId: string;
  itemName: string;
  variantId: string | null;
  variantName: string | null;
  quantity: number;
  choiceGroupId: string | null;
}

export interface Combo {
  id: string;
  name: string;
  description: string | null;
  price: string;
  isActive: boolean;
  isGuestVisible: boolean;
  displayOrder: number;
  components: ComboComponent[];
}

export function listCombos() {
  return api.get<Combo[]>("/combos");
}

export function createCombo(input: {
  name: string;
  description?: string;
  price: number;
  displayOrder?: number;
  components: { itemType: string; itemId: string; variantId?: string; quantity?: number; choiceGroupId?: string; displayOrder?: number }[];
  // Which Business Unit owns this combo — defaults server-side to
  // "restaurant" when omitted (pre-existing callers keep working
  // unchanged). Pass it explicitly for a Bar/Coffee Shop combo so the
  // stored ownership metadata matches its actual components.
  businessUnitId?: string;
}) {
  return api.post<Combo>("/combos", input);
}

export function updateCombo(id: string, input: Partial<{ name: string; description: string; price: number; isActive: boolean; isGuestVisible: boolean; displayOrder: number }>) {
  return api.patch<Combo>(`/combos/${id}`, input);
}

export function deleteCombo(id: string) {
  return api.delete<void>(`/combos/${id}`);
}
