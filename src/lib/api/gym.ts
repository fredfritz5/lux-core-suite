import { api } from "./client";

export interface GymMembershipPlan {
  id: string;
  name: string;
  description: string | null;
  price: string;
  durationDays: number;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  _count?: { members: number };
}

export type GymMembershipStatus = "PENDING" | "ACTIVE" | "FROZEN" | "EXPIRED" | "SUSPENDED" | "CANCELLED";

export interface GymDashboardStats {
  planCount: number;
  memberCount: number;
  memberStatusCounts: Record<GymMembershipStatus, number>;
  trainerCount: number;
  fitnessAreaCount: number;
  equipmentCount: number;
}

export function getGymDashboard() {
  return api.get<GymDashboardStats>("/gym/dashboard");
}

export function listPlans() {
  return api.get<GymMembershipPlan[]>("/gym/membership-plans");
}

export function createPlan(input: { name: string; description?: string; price: number; durationDays: number; displayOrder?: number }) {
  return api.post<GymMembershipPlan>("/gym/membership-plans", input);
}

export function updatePlan(
  id: string,
  input: Partial<{ name: string; description: string; price: number; durationDays: number; displayOrder: number; isActive: boolean }>,
) {
  return api.patch<GymMembershipPlan>(`/gym/membership-plans/${id}`, input);
}

export function deletePlan(id: string) {
  return api.delete<void>(`/gym/membership-plans/${id}`);
}
