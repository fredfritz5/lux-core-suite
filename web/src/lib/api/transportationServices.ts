import { api } from "./client";

export interface TransferServiceCategory {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  _count?: { services: number };
}

export interface TransferService {
  id: string;
  categoryId: string;
  pickupLocationId: string | null;
  dropoffLocationId: string | null;
  name: string;
  description: string | null;
  price: string;
  estimatedDurationMinutes: number | null;
  capacity: number | null;
  isActive: boolean;
  isAvailable: boolean;
  displayOrder: number;
  createdAt: string;
  category?: { id: string; name: string };
  pickupLocation?: { id: string; name: string } | null;
  dropoffLocation?: { id: string; name: string } | null;
}

export function listServiceCategories() {
  return api.get<TransferServiceCategory[]>("/transportation/service-categories");
}
export function createServiceCategory(input: { name: string; description?: string; displayOrder?: number }) {
  return api.post<TransferServiceCategory>("/transportation/service-categories", input);
}
export function updateServiceCategory(
  id: string,
  input: Partial<{ name: string; description: string; displayOrder: number; isActive: boolean }>,
) {
  return api.patch<TransferServiceCategory>(`/transportation/service-categories/${id}`, input);
}
export function deleteServiceCategory(id: string) {
  return api.delete<void>(`/transportation/service-categories/${id}`);
}

export function listServices(categoryId?: string) {
  return api.get<TransferService[]>(categoryId ? `/transportation/services?categoryId=${categoryId}` : "/transportation/services");
}
export function createService(input: {
  categoryId: string;
  pickupLocationId?: string;
  dropoffLocationId?: string;
  name: string;
  description?: string;
  price: number;
  estimatedDurationMinutes?: number;
  capacity?: number;
  displayOrder?: number;
}) {
  return api.post<TransferService>("/transportation/services", input);
}
export function updateService(
  id: string,
  input: Partial<{
    name: string;
    description: string;
    price: number;
    estimatedDurationMinutes: number;
    capacity: number;
    categoryId: string;
    pickupLocationId: string | null;
    dropoffLocationId: string | null;
    displayOrder: number;
    isActive: boolean;
    isAvailable: boolean;
  }>,
) {
  return api.patch<TransferService>(`/transportation/services/${id}`, input);
}
export function deleteService(id: string) {
  return api.delete<void>(`/transportation/services/${id}`);
}
