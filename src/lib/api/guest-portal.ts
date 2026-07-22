import { api } from "./client";
import type { Reservation, ReservationFolio } from "./types";

export function listMyReservations() {
  return api.get<Reservation[]>("/guest/reservations");
}

export function getMyReservationFolio(reservationId: string) {
  return api.get<ReservationFolio>(`/guest/reservations/${reservationId}/folio`);
}

export function cancelMyReservation(reservationId: string) {
  return api.patch<Reservation>(`/guest/reservations/${reservationId}/cancel`);
}
