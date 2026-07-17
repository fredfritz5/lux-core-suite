import { api } from "./client";
import type { Reservation, ReservationSource } from "./types";

export function listReservations() {
  return api.get<Reservation[]>("/reservations");
}

export function getReservation(id: string) {
  return api.get<Reservation>(`/reservations/${id}`);
}

export interface CreateReservationInput {
  propertyId: string;
  roomId: string;
  guest: { name: string; phone?: string; email?: string };
  checkIn: string;
  checkOut: string;
  source?: ReservationSource;
}

export function createReservation(input: CreateReservationInput) {
  return api.post<Reservation>("/reservations", input);
}

export function checkInReservation(id: string) {
  return api.patch<Reservation>(`/reservations/${id}/check-in`);
}

export function checkOutReservation(id: string) {
  return api.patch<Reservation>(`/reservations/${id}/check-out`);
}

export function cancelReservation(id: string) {
  return api.patch<Reservation>(`/reservations/${id}/cancel`);
}

export function markNoShow(id: string) {
  return api.patch<Reservation>(`/reservations/${id}/no-show`);
}
