import { api } from "./client";

export type TransferLocationType = "PICKUP" | "DROPOFF" | "AIRPORT" | "OTHER";

export interface TransferLocation {
  id: string;
  name: string;
  address: string | null;
  type: TransferLocationType;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  _count?: { pickupServices: number; dropoffServices: number };
}

export function listLocations() {
  return api.get<TransferLocation[]>("/transportation/locations");
}
export function createLocation(input: { name: string; address?: string; type?: TransferLocationType; displayOrder?: number }) {
  return api.post<TransferLocation>("/transportation/locations", input);
}
export function updateLocation(
  id: string,
  input: Partial<{ name: string; address: string; type: TransferLocationType; displayOrder: number; isActive: boolean }>,
) {
  return api.patch<TransferLocation>(`/transportation/locations/${id}`, input);
}
export function deleteLocation(id: string) {
  return api.delete<void>(`/transportation/locations/${id}`);
}
