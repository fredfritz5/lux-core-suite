import { api } from "./client";

export type SpaAppointmentStatus = "BOOKED" | "IN_PROGRESS" | "COMPLETED" | "PAID" | "CANCELLED" | "NO_SHOW";

export interface SpaAppointment {
  id: string;
  propertyId: string;
  treatmentId: string;
  therapistId: string | null;
  roomId: string | null;
  guestName: string | null;
  staffId: string | null;
  startTime: string;
  status: SpaAppointmentStatus;
  price: string;
  notes: string | null;
  createdAt: string;
  treatment?: { id: string; name: string };
  therapist?: { id: string; name: string } | null;
  room?: { id: string; name: string } | null;
}

export function listAppointments() {
  return api.get<SpaAppointment[]>("/spa/appointments");
}

export function createAppointment(input: {
  treatmentId: string;
  therapistId?: string;
  roomId?: string;
  guestName?: string;
  startTime: string;
  notes?: string;
}) {
  return api.post<SpaAppointment>("/spa/appointments", input);
}

export function startAppointment(id: string) {
  return api.patch<SpaAppointment>(`/spa/appointments/${id}/start`, {});
}
export function completeAppointment(id: string) {
  return api.patch<SpaAppointment>(`/spa/appointments/${id}/complete`, {});
}
export function cancelAppointment(id: string) {
  return api.patch<SpaAppointment>(`/spa/appointments/${id}/cancel`, {});
}
export function markNoShow(id: string) {
  return api.patch<SpaAppointment>(`/spa/appointments/${id}/no-show`, {});
}
export function payAppointment(id: string, method: "CASH" | "CARD") {
  return api.patch<SpaAppointment>(`/spa/appointments/${id}/pay`, { method });
}
