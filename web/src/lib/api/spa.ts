import { api } from "./client";

export type SpaRoomAmenity =
  | "SAUNA"
  | "STEAM_ROOM"
  | "JACUZZI"
  | "PRIVATE_SHOWER"
  | "LOCKERS"
  | "RELAXATION_AREA"
  | "TOWELS_PROVIDED"
  | "ROBES_PROVIDED"
  | "AROMATHERAPY"
  | "WHEELCHAIR_ACCESSIBLE"
  | "COUPLES_ROOM";

export interface SpaTreatmentRoom {
  id: string;
  name: string;
  description: string | null;
  capacity: number;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  amenities: SpaRoomAmenity[];
}

export interface SpaDashboardStats {
  treatmentCategoryCount: number;
  treatmentCount: number;
  activeTreatmentCount: number;
  treatmentRoomCount: number;
  therapistCount: number;
  packageCount: number;
}

export function getSpaDashboard() {
  return api.get<SpaDashboardStats>("/spa/dashboard");
}

export function listTreatmentRooms() {
  return api.get<SpaTreatmentRoom[]>("/spa/treatment-rooms");
}

export function createTreatmentRoom(
  input: { name: string; description?: string; capacity?: number; displayOrder?: number; amenities?: SpaRoomAmenity[] },
) {
  return api.post<SpaTreatmentRoom>("/spa/treatment-rooms", input);
}

export function updateTreatmentRoom(
  id: string,
  input: Partial<{ name: string; description: string; capacity: number; displayOrder: number; isActive: boolean; amenities: SpaRoomAmenity[] }>,
) {
  return api.patch<SpaTreatmentRoom>(`/spa/treatment-rooms/${id}`, input);
}

export function deleteTreatmentRoom(id: string) {
  return api.delete<void>(`/spa/treatment-rooms/${id}`);
}
