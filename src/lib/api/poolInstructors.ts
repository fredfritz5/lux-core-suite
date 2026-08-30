import { api } from "./client";

export interface PoolInstructor {
  id: string;
  name: string;
  bio: string | null;
  specialties: string[];
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  imageUrl: string | null;
  staffId: string | null;
  staff?: { id: string; fullName: string } | null;
}

export function listInstructors() {
  return api.get<PoolInstructor[]>("/pool-recreation/instructors");
}
export function createInstructor(input: { name: string; bio?: string; specialties?: string[]; displayOrder?: number }) {
  return api.post<PoolInstructor>("/pool-recreation/instructors", input);
}
export function updateInstructor(
  id: string,
  input: Partial<{ name: string; bio: string; specialties: string[]; displayOrder: number; isActive: boolean }>,
) {
  return api.patch<PoolInstructor>(`/pool-recreation/instructors/${id}`, input);
}
export function deleteInstructor(id: string) {
  return api.delete<void>(`/pool-recreation/instructors/${id}`);
}
export function linkInstructorToStaff(id: string, staffId: string | null) {
  return api.patch<PoolInstructor>(`/pool-recreation/instructors/${id}/staff`, { staffId });
}
