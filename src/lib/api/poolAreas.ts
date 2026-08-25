import { api } from "./client";

export interface PoolArea {
  id: string;
  name: string;
  description: string | null;
  capacity: number;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  imageUrl: string | null;
  _count?: { activities: number; cabanas: number; loungers: number; equipment: number };
}

export interface PoolRecreationDashboardStats {
  poolCount: number;
  activityCategoryCount: number;
  totalActivities: number;
  activeActivities: number;
  instructorCount: number;
  cabanaCount: number;
  loungerCount: number;
  equipmentCount: number;
}

export function getPoolRecreationDashboard() {
  return api.get<PoolRecreationDashboardStats>("/pool-recreation/dashboard");
}

export function listAreas() {
  return api.get<PoolArea[]>("/pool-recreation/areas");
}
export function createArea(input: { name: string; description?: string; capacity?: number; displayOrder?: number }) {
  return api.post<PoolArea>("/pool-recreation/areas", input);
}
export function updateArea(
  id: string,
  input: Partial<{ name: string; description: string; capacity: number; displayOrder: number; isActive: boolean }>,
) {
  return api.patch<PoolArea>(`/pool-recreation/areas/${id}`, input);
}
export function deleteArea(id: string) {
  return api.delete<void>(`/pool-recreation/areas/${id}`);
}
