import { api } from "./client";

export type VehicleStatus = "AVAILABLE" | "ASSIGNED" | "IN_TRIP" | "MAINTENANCE" | "OUT_OF_SERVICE";

export interface Vehicle {
  id: string;
  plateNumber: string;
  make: string;
  model: string;
  year: number | null;
  capacity: number;
  status: VehicleStatus;
  displayOrder: number;
  createdAt: string;
  imageUrl: string | null;
}

export interface TransportationDashboardStats {
  vehicleCount: number;
  availableVehicleCount: number;
  driverCount: number;
  serviceCategoryCount: number;
  totalServices: number;
  activeServices: number;
  locationCount: number;
}

export function getTransportationDashboard() {
  return api.get<TransportationDashboardStats>("/transportation/dashboard");
}

export function listVehicles() {
  return api.get<Vehicle[]>("/transportation/vehicles");
}
export function createVehicle(input: { plateNumber: string; make: string; model: string; year?: number; capacity: number; displayOrder?: number }) {
  return api.post<Vehicle>("/transportation/vehicles", input);
}
export function updateVehicle(
  id: string,
  input: Partial<{ plateNumber: string; make: string; model: string; year: number; capacity: number; displayOrder: number }>,
) {
  return api.patch<Vehicle>(`/transportation/vehicles/${id}`, input);
}
export function deleteVehicle(id: string) {
  return api.delete<void>(`/transportation/vehicles/${id}`);
}
export function setVehicleStatus(id: string, status: VehicleStatus) {
  return api.patch<Vehicle>(`/transportation/vehicles/${id}/status`, { status });
}
