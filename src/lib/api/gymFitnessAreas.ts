import { api } from "./client";

export interface GymFitnessArea {
  id: string;
  name: string;
  description: string | null;
  capacity: number;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  _count?: { equipment: number };
}

export function listFitnessAreas() {
  return api.get<GymFitnessArea[]>("/gym/fitness-areas");
}
export function createFitnessArea(input: { name: string; description?: string; capacity?: number; displayOrder?: number }) {
  return api.post<GymFitnessArea>("/gym/fitness-areas", input);
}
export function updateFitnessArea(
  id: string,
  input: Partial<{ name: string; description: string; capacity: number; displayOrder: number; isActive: boolean }>,
) {
  return api.patch<GymFitnessArea>(`/gym/fitness-areas/${id}`, input);
}
export function deleteFitnessArea(id: string) {
  return api.delete<void>(`/gym/fitness-areas/${id}`);
}
