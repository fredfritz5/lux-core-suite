import { api } from "./client";
import type { Equipment } from "./types";

export interface GymEquipment {
  id: string;
  fitnessAreaId: string | null;
  name: string;
  description: string | null;
  quantity: number;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  fitnessArea?: { id: string; name: string } | null;
  // Phase D-inventory — optional link into the tenant-wide Equipment
  // asset register (warranty/maintenance scheduling).
  equipmentId?: string | null;
  equipment?: Equipment | null;
}

export function listEquipment(fitnessAreaId?: string) {
  return api.get<GymEquipment[]>(fitnessAreaId ? `/gym/equipment?fitnessAreaId=${fitnessAreaId}` : "/gym/equipment");
}
export function createEquipment(input: { fitnessAreaId?: string; name: string; description?: string; quantity?: number; displayOrder?: number }) {
  return api.post<GymEquipment>("/gym/equipment", input);
}
export function updateEquipment(
  id: string,
  input: Partial<{ fitnessAreaId: string | null; name: string; description: string; quantity: number; displayOrder: number; isActive: boolean }>,
) {
  return api.patch<GymEquipment>(`/gym/equipment/${id}`, input);
}
export function deleteEquipment(id: string) {
  return api.delete<void>(`/gym/equipment/${id}`);
}
export function linkToEquipmentRegister(id: string) {
  return api.post<GymEquipment>(`/gym/equipment/${id}/link-to-register`);
}
export function backfillGymEquipmentLinks() {
  return api.post<string[]>("/gym/equipment/backfill-links");
}
