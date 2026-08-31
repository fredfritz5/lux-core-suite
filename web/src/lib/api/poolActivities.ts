import { api } from "./client";

export interface PoolActivityCategory {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  _count?: { activities: number };
}

export interface PoolActivity {
  id: string;
  categoryId: string;
  poolId: string | null;
  name: string;
  description: string | null;
  price: string;
  durationMinutes: number | null;
  capacity: number | null;
  isActive: boolean;
  isAvailable: boolean;
  displayOrder: number;
  createdAt: string;
  category?: { id: string; name: string };
  pool?: { id: string; name: string } | null;
}

export function listActivityCategories() {
  return api.get<PoolActivityCategory[]>("/pool-recreation/activity-categories");
}
export function createActivityCategory(input: { name: string; description?: string; displayOrder?: number }) {
  return api.post<PoolActivityCategory>("/pool-recreation/activity-categories", input);
}
export function updateActivityCategory(
  id: string,
  input: Partial<{ name: string; description: string; displayOrder: number; isActive: boolean }>,
) {
  return api.patch<PoolActivityCategory>(`/pool-recreation/activity-categories/${id}`, input);
}
export function deleteActivityCategory(id: string) {
  return api.delete<void>(`/pool-recreation/activity-categories/${id}`);
}

export function listActivities(categoryId?: string) {
  return api.get<PoolActivity[]>(categoryId ? `/pool-recreation/activities?categoryId=${categoryId}` : "/pool-recreation/activities");
}
export function createActivity(input: {
  categoryId: string;
  poolId?: string;
  name: string;
  description?: string;
  price: number;
  durationMinutes?: number;
  capacity?: number;
  displayOrder?: number;
}) {
  return api.post<PoolActivity>("/pool-recreation/activities", input);
}
export function updateActivity(
  id: string,
  input: Partial<{
    name: string;
    description: string;
    price: number;
    durationMinutes: number;
    capacity: number;
    categoryId: string;
    poolId: string | null;
    displayOrder: number;
    isActive: boolean;
    isAvailable: boolean;
  }>,
) {
  return api.patch<PoolActivity>(`/pool-recreation/activities/${id}`, input);
}
export function deleteActivity(id: string) {
  return api.delete<void>(`/pool-recreation/activities/${id}`);
}
