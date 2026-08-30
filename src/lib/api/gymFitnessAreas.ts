import { api } from "./client";

export type GymAreaAmenity =
  | "CHANGING_ROOMS"
  | "SHOWERS"
  | "LOCKERS"
  | "WATER_STATION"
  | "PERSONAL_TRAINING_AREA"
  | "WHEELCHAIR_ACCESSIBLE"
  | "AIR_CONDITIONING";

export interface GymFitnessArea {
  id: string;
  name: string;
  description: string | null;
  capacity: number;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  amenities: GymAreaAmenity[];
  _count?: { equipment: number };
}

export function listFitnessAreas() {
  return api.get<GymFitnessArea[]>("/gym/fitness-areas");
}
export function createFitnessArea(
  input: { name: string; description?: string; capacity?: number; displayOrder?: number; amenities?: GymAreaAmenity[] },
) {
  return api.post<GymFitnessArea>("/gym/fitness-areas", input);
}
export function updateFitnessArea(
  id: string,
  input: Partial<{ name: string; description: string; capacity: number; displayOrder: number; isActive: boolean; amenities: GymAreaAmenity[] }>,
) {
  return api.patch<GymFitnessArea>(`/gym/fitness-areas/${id}`, input);
}
export function deleteFitnessArea(id: string) {
  return api.delete<void>(`/gym/fitness-areas/${id}`);
}
