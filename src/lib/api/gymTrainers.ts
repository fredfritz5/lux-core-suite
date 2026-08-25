import { api } from "./client";

export interface GymTrainer {
  id: string;
  name: string;
  bio: string | null;
  specialties: string[];
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  imageUrl: string | null;
}

export function listTrainers() {
  return api.get<GymTrainer[]>("/gym/trainers");
}
export function createTrainer(input: { name: string; bio?: string; specialties?: string[]; displayOrder?: number }) {
  return api.post<GymTrainer>("/gym/trainers", input);
}
export function updateTrainer(
  id: string,
  input: Partial<{ name: string; bio: string; specialties: string[]; displayOrder: number; isActive: boolean }>,
) {
  return api.patch<GymTrainer>(`/gym/trainers/${id}`, input);
}
export function deleteTrainer(id: string) {
  return api.delete<void>(`/gym/trainers/${id}`);
}
