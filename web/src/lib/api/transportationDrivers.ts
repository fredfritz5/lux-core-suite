import { api } from "./client";

export interface Driver {
  id: string;
  name: string;
  phone: string | null;
  licenseNumber: string | null;
  licenseExpiry: string | null;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  imageUrl: string | null;
  staffId: string | null;
  staff?: { id: string; fullName: string } | null;
}

export function listDrivers() {
  return api.get<Driver[]>("/transportation/drivers");
}
export function createDriver(input: { name: string; phone?: string; licenseNumber?: string; licenseExpiry?: string; displayOrder?: number }) {
  return api.post<Driver>("/transportation/drivers", input);
}
export function updateDriver(
  id: string,
  input: Partial<{ name: string; phone: string; licenseNumber: string; licenseExpiry: string; displayOrder: number; isActive: boolean }>,
) {
  return api.patch<Driver>(`/transportation/drivers/${id}`, input);
}
export function deleteDriver(id: string) {
  return api.delete<void>(`/transportation/drivers/${id}`);
}
export function linkDriverToStaff(id: string, staffId: string | null) {
  return api.patch<Driver>(`/transportation/drivers/${id}/staff`, { staffId });
}
