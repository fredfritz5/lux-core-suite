import { api } from "./client";
import type { Equipment, EquipmentStatus } from "./types";

export function listEquipment(businessUnitId?: string) {
  return api.get<Equipment[]>(businessUnitId ? `/equipment?businessUnitId=${businessUnitId}` : "/equipment");
}

export function createEquipment(input: {
  businessUnitId?: string;
  name: string;
  category?: string;
  serialNumber?: string;
  purchaseDate?: string;
  purchaseCost?: number;
  notes?: string;
  warrantyExpiresAt?: string;
  maintenanceIntervalDays?: number;
}) {
  return api.post<Equipment>("/equipment", input);
}

export function updateEquipment(
  id: string,
  input: Partial<{
    name: string;
    category: string;
    serialNumber: string;
    purchaseDate: string;
    purchaseCost: number;
    status: EquipmentStatus;
    notes: string;
    warrantyExpiresAt: string;
    maintenanceIntervalDays: number;
    nextMaintenanceDueAt: string;
  }>,
) {
  return api.patch<Equipment>(`/equipment/${id}`, input);
}

export function logMaintenance(id: string, notes?: string) {
  return api.post<Equipment>(`/equipment/${id}/log-maintenance`, { notes });
}

export function deleteEquipment(id: string) {
  return api.delete(`/equipment/${id}`);
}
