import { api } from "./client";

export interface SpaPackageItem {
  id: string;
  packageId: string;
  treatmentId: string;
  quantity: number;
  treatment?: { id: string; name: string; price: string; durationMinutes: number };
}

export interface SpaPackage {
  id: string;
  name: string;
  description: string | null;
  price: string;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  items: SpaPackageItem[];
}

export function listPackages() {
  return api.get<SpaPackage[]>("/spa/packages");
}
export function createPackage(input: { name: string; description?: string; price: number; displayOrder?: number }) {
  return api.post<SpaPackage>("/spa/packages", input);
}
export function updatePackage(
  id: string,
  input: Partial<{ name: string; description: string; price: number; displayOrder: number; isActive: boolean }>,
) {
  return api.patch<SpaPackage>(`/spa/packages/${id}`, input);
}
export function deletePackage(id: string) {
  return api.delete<void>(`/spa/packages/${id}`);
}
export function addPackageItem(packageId: string, input: { treatmentId: string; quantity?: number }) {
  return api.post<SpaPackageItem>(`/spa/packages/${packageId}/items`, input);
}
export function removePackageItem(packageId: string, itemId: string) {
  return api.delete<void>(`/spa/packages/${packageId}/items/${itemId}`);
}
