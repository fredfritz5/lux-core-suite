import { api } from "./client";

export type GymPTAppointmentStatus = "BOOKED" | "COMPLETED" | "PAID" | "CANCELLED" | "NO_SHOW";

export interface GymPTAppointment {
  id: string;
  trainerId: string;
  memberId: string | null;
  guestId: string | null;
  guestName: string | null;
  startTime: string;
  endsAt: string;
  price: string;
  status: GymPTAppointmentStatus;
  notes: string | null;
  roomId: string | null;
  reservationId: string | null;
  createdAt: string;
  trainer?: { id: string; name: string };
  member?: { id: string; fullName: string } | null;
  guest?: { id: string; name: string; phone: string | null } | null;
  room?: { id: string; label: string } | null;
}

export function listAppointments() {
  return api.get<GymPTAppointment[]>("/gym/personal-training");
}

export function createAppointment(input: {
  trainerId: string;
  memberId?: string;
  guestName?: string;
  guestPhone?: string;
  startTime: string;
  durationMinutes: number;
  price: number;
  notes?: string;
  roomId?: string;
}) {
  return api.post<GymPTAppointment>("/gym/personal-training", input);
}

export function completeAppointment(id: string) {
  return api.patch<GymPTAppointment>(`/gym/personal-training/${id}/complete`, {});
}
export function cancelAppointment(id: string) {
  return api.patch<GymPTAppointment>(`/gym/personal-training/${id}/cancel`, {});
}
export function markNoShow(id: string) {
  return api.patch<GymPTAppointment>(`/gym/personal-training/${id}/no-show`, {});
}
export function payAppointment(id: string, method: "CASH" | "CARD") {
  return api.patch<GymPTAppointment & { paymentPending?: boolean; checkoutUrl?: string; paymentId?: string }>(`/gym/personal-training/${id}/pay`, { method });
}
