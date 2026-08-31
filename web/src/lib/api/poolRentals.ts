import { api } from "./client";

export interface PoolCabana {
  id: string;
  poolId: string;
  name: string;
  capacity: number;
  price: string;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  pool?: { id: string; name: string };
}

export interface PoolLounger {
  id: string;
  poolId: string;
  name: string;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  pool?: { id: string; name: string };
}

export interface PoolEquipmentItem {
  id: string;
  poolId: string | null;
  name: string;
  description: string | null;
  quantity: number;
  rentalPrice: string;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  pool?: { id: string; name: string } | null;
}

export function listCabanas(poolId?: string) {
  return api.get<PoolCabana[]>(poolId ? `/pool-recreation/cabanas?poolId=${poolId}` : "/pool-recreation/cabanas");
}
export function createCabana(input: { poolId: string; name: string; capacity: number; price: number; displayOrder?: number }) {
  return api.post<PoolCabana>("/pool-recreation/cabanas", input);
}
export function updateCabana(id: string, input: Partial<{ name: string; capacity: number; price: number; displayOrder: number; isActive: boolean }>) {
  return api.patch<PoolCabana>(`/pool-recreation/cabanas/${id}`, input);
}
export function deleteCabana(id: string) {
  return api.delete<void>(`/pool-recreation/cabanas/${id}`);
}

export function listLoungers(poolId?: string) {
  return api.get<PoolLounger[]>(poolId ? `/pool-recreation/loungers?poolId=${poolId}` : "/pool-recreation/loungers");
}
export function createLounger(input: { poolId: string; name: string; displayOrder?: number }) {
  return api.post<PoolLounger>("/pool-recreation/loungers", input);
}
export function updateLounger(id: string, input: Partial<{ name: string; displayOrder: number; isActive: boolean }>) {
  return api.patch<PoolLounger>(`/pool-recreation/loungers/${id}`, input);
}
export function deleteLounger(id: string) {
  return api.delete<void>(`/pool-recreation/loungers/${id}`);
}

export function listEquipment(poolId?: string) {
  return api.get<PoolEquipmentItem[]>(poolId ? `/pool-recreation/equipment?poolId=${poolId}` : "/pool-recreation/equipment");
}
export function createEquipment(input: {
  poolId?: string;
  name: string;
  description?: string;
  quantity?: number;
  rentalPrice: number;
  displayOrder?: number;
}) {
  return api.post<PoolEquipmentItem>("/pool-recreation/equipment", input);
}
export function updateEquipment(
  id: string,
  input: Partial<{ name: string; description: string; quantity: number; rentalPrice: number; poolId: string | null; displayOrder: number; isActive: boolean }>,
) {
  return api.patch<PoolEquipmentItem>(`/pool-recreation/equipment/${id}`, input);
}
export function deleteEquipment(id: string) {
  return api.delete<void>(`/pool-recreation/equipment/${id}`);
}
