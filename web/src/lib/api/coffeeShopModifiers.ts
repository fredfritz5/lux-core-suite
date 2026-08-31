import { api } from "./client";

export interface CoffeeShopModifier {
  id: string;
  groupId: string;
  name: string;
  priceDelta: string;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
}

export interface CoffeeShopModifierGroup {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  modifiers: CoffeeShopModifier[];
  _count?: { menuItemLinks: number };
}

export function listModifierGroups() {
  return api.get<CoffeeShopModifierGroup[]>("/coffee-shop/modifier-groups");
}
export function createModifierGroup(input: { name: string; minSelect?: number; maxSelect?: number; displayOrder?: number }) {
  return api.post<CoffeeShopModifierGroup>("/coffee-shop/modifier-groups", input);
}
export function updateModifierGroup(
  id: string,
  input: Partial<{ name: string; minSelect: number; maxSelect: number; displayOrder: number; isActive: boolean }>,
) {
  return api.patch<CoffeeShopModifierGroup>(`/coffee-shop/modifier-groups/${id}`, input);
}
export function deleteModifierGroup(id: string) {
  return api.delete<void>(`/coffee-shop/modifier-groups/${id}`);
}

export function addModifier(groupId: string, input: { name: string; priceDelta?: number; displayOrder?: number }) {
  return api.post<CoffeeShopModifier>(`/coffee-shop/modifier-groups/${groupId}/modifiers`, input);
}
export function updateModifier(id: string, input: Partial<{ name: string; priceDelta: number; displayOrder: number; isActive: boolean }>) {
  return api.patch<CoffeeShopModifier>(`/coffee-shop/modifiers/${id}`, input);
}
export function removeModifier(groupId: string, modifierId: string) {
  return api.delete<void>(`/coffee-shop/modifier-groups/${groupId}/modifiers/${modifierId}`);
}
