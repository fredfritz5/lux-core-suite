import { api } from "./client";

export interface LaundryServiceCategory {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  _count?: { services: number };
}

export interface LaundryService {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  price: string;
  turnaroundHours: number;
  isActive: boolean;
  isAvailable: boolean;
  displayOrder: number;
  createdAt: string;
  category?: { id: string; name: string };
}

export interface LaundryServicesDashboardStats {
  categoryCount: number;
  totalServices: number;
  activeServices: number;
}

export function getLaundryServicesDashboard() {
  return api.get<LaundryServicesDashboardStats>("/laundry-services/dashboard");
}

export function listServiceCategories() {
  return api.get<LaundryServiceCategory[]>("/laundry-services/categories");
}
export function createServiceCategory(input: { name: string; description?: string; displayOrder?: number }) {
  return api.post<LaundryServiceCategory>("/laundry-services/categories", input);
}
export function updateServiceCategory(
  id: string,
  input: Partial<{ name: string; description: string; displayOrder: number; isActive: boolean }>,
) {
  return api.patch<LaundryServiceCategory>(`/laundry-services/categories/${id}`, input);
}
export function deleteServiceCategory(id: string) {
  return api.delete<void>(`/laundry-services/categories/${id}`);
}

export function listServices(categoryId?: string) {
  return api.get<LaundryService[]>(categoryId ? `/laundry-services/services?categoryId=${categoryId}` : "/laundry-services/services");
}
export function createService(input: {
  categoryId: string;
  name: string;
  description?: string;
  price: number;
  turnaroundHours: number;
  displayOrder?: number;
}) {
  return api.post<LaundryService>("/laundry-services/services", input);
}
export function updateService(
  id: string,
  input: Partial<{
    name: string;
    description: string;
    price: number;
    turnaroundHours: number;
    categoryId: string;
    displayOrder: number;
    isActive: boolean;
    isAvailable: boolean;
  }>,
) {
  return api.patch<LaundryService>(`/laundry-services/services/${id}`, input);
}
export function deleteService(id: string) {
  return api.delete<void>(`/laundry-services/services/${id}`);
}
