import { api } from "./client";

export interface SpaTherapistAvailability {
  id: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
}

export interface SpaTherapist {
  id: string;
  name: string;
  bio: string | null;
  specialties: string[];
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  imageUrl: string | null;
  availability: SpaTherapistAvailability[];
}

export function listTherapists() {
  return api.get<SpaTherapist[]>("/spa/therapists");
}
export function createTherapist(input: { name: string; bio?: string; specialties?: string[]; displayOrder?: number }) {
  return api.post<SpaTherapist>("/spa/therapists", input);
}
export function updateTherapist(
  id: string,
  input: Partial<{ name: string; bio: string; specialties: string[]; displayOrder: number; isActive: boolean }>,
) {
  return api.patch<SpaTherapist>(`/spa/therapists/${id}`, input);
}
export function deleteTherapist(id: string) {
  return api.delete<void>(`/spa/therapists/${id}`);
}
export function setTherapistAvailability(id: string, days: { dayOfWeek: number; startTime: string; endTime: string }[]) {
  return api.put<SpaTherapistAvailability[]>(`/spa/therapists/${id}/availability`, { days });
}
