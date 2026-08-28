import { api } from "./client";

// EPIC 1 gap-closure — Bar's own reusable modifier-group library,
// mirroring coffeeShopModifiers.ts exactly.

export interface BarModifier {
  id: string;
  groupId: string;
  name: string;
  priceDelta: string;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
}

export interface BarModifierGroup {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  modifiers: BarModifier[];
  _count?: { drinkLinks: number };
}

export function listModifierGroups() {
  return api.get<BarModifierGroup[]>("/bar/modifier-groups");
}
export function createModifierGroup(input: { name: string; minSelect?: number; maxSelect?: number; displayOrder?: number }) {
  return api.post<BarModifierGroup>("/bar/modifier-groups", input);
}
export function updateModifierGroup(
  id: string,
  input: Partial<{ name: string; minSelect: number; maxSelect: number; displayOrder: number; isActive: boolean }>,
) {
  return api.patch<BarModifierGroup>(`/bar/modifier-groups/${id}`, input);
}
export function deleteModifierGroup(id: string) {
  return api.delete<void>(`/bar/modifier-groups/${id}`);
}

export function addModifier(groupId: string, input: { name: string; priceDelta?: number; displayOrder?: number }) {
  return api.post<BarModifier>(`/bar/modifier-groups/${groupId}/modifiers`, input);
}
export function updateModifier(id: string, input: Partial<{ name: string; priceDelta: number; displayOrder: number; isActive: boolean }>) {
  return api.patch<BarModifier>(`/bar/modifiers/${id}`, input);
}
export function removeModifier(groupId: string, modifierId: string) {
  return api.delete<void>(`/bar/modifier-groups/${groupId}/modifiers/${modifierId}`);
}

export function linkModifierGroupToDrink(drinkId: string, modifierGroupId: string) {
  return api.post<void>(`/bar/drinks/${drinkId}/modifier-groups`, { modifierGroupId });
}
export function unlinkModifierGroupFromDrink(drinkId: string, modifierGroupId: string) {
  return api.delete<void>(`/bar/drinks/${drinkId}/modifier-groups/${modifierGroupId}`);
}
