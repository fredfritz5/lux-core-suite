import { api } from "./client";
import type { FacilityBooking, Reservation, ReservationFolio } from "./types";

export function listMyReservations() {
  return api.get<Reservation[]>("/guest/reservations");
}

export function getMyReservationFolio(reservationId: string) {
  return api.get<ReservationFolio>(`/guest/reservations/${reservationId}/folio`);
}

export function cancelMyReservation(reservationId: string) {
  return api.patch<Reservation>(`/guest/reservations/${reservationId}/cancel`);
}

export function listMyFacilityBookings() {
  return api.get<FacilityBooking[]>("/guest/facility-bookings");
}

export function createMyFacilityBooking(input: { facilityId: string; startsAt: string; endsAt: string }) {
  return api.post<FacilityBooking>("/guest/facility-bookings", input);
}
