import { api } from "./client";
import type { IdType, Reservation, ReservationSource } from "./types";

export function listReservations(propertyId?: string) {
  return api.get<Reservation[]>(propertyId ? `/reservations?propertyId=${propertyId}` : "/reservations");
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

export function beginCheckIn(id: string) {
  return api.patch<Reservation>(`/reservations/${id}/begin-check-in`);
}

export function checkInReservation(id: string, keyLabel?: string) {
  return api.patch<Reservation>(`/reservations/${id}/check-in`, keyLabel ? { keyLabel } : undefined);
}

export function completeRegistration(id: string, input: { idType: IdType; idNumber: string }) {
  return api.patch<Reservation>(`/reservations/${id}/registration`, input);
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
