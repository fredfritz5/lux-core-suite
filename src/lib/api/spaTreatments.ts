import { api } from "./client";

export interface SpaTreatmentCategory {
  id: string;
  name: string;
  description: string | null;
  displayOrder: number;
  isActive: boolean;
  createdAt: string;
  _count?: { treatments: number };
}

export interface SpaTreatment {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  durationMinutes: number;
  price: string;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  imageUrl: string | null;
  category?: { id: string; name: string };
}

export function listTreatmentCategories() {
  return api.get<SpaTreatmentCategory[]>("/spa/treatment-categories");
}
export function createTreatmentCategory(input: { name: string; description?: string; displayOrder?: number }) {
  return api.post<SpaTreatmentCategory>("/spa/treatment-categories", input);
}
export function updateTreatmentCategory(
  id: string,
  input: Partial<{ name: string; description: string; displayOrder: number; isActive: boolean }>,
) {
  return api.patch<SpaTreatmentCategory>(`/spa/treatment-categories/${id}`, input);
}
export function deleteTreatmentCategory(id: string) {
  return api.delete<void>(`/spa/treatment-categories/${id}`);
}

export function listTreatments(categoryId?: string) {
  return api.get<SpaTreatment[]>(categoryId ? `/spa/treatments?categoryId=${categoryId}` : "/spa/treatments");
}
export function createTreatment(input: {
  categoryId: string;
  name: string;
  description?: string;
  durationMinutes: number;
  price: number;
  displayOrder?: number;
}) {
  return api.post<SpaTreatment>("/spa/treatments", input);
}
export function updateTreatment(
  id: string,
  input: Partial<{
    name: string;
    description: string;
    durationMinutes: number;
    price: number;
    categoryId: string;
    displayOrder: number;
    isActive: boolean;
  }>,
) {
  return api.patch<SpaTreatment>(`/spa/treatments/${id}`, input);
}
export function deleteTreatment(id: string) {
  return api.delete<void>(`/spa/treatments/${id}`);
}
