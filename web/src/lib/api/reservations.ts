import { api } from "./client";
import type { AgreedPrice } from "./accommodationRates";
import type { IdType, Reservation, ReservationFolio, ReservationSource } from "./types";

export function listReservations(propertyId?: string) {
  return api.get<Reservation[]>(propertyId ? `/reservations?propertyId=${propertyId}` : "/reservations");
}

// WP-8A1 — the restricted operational view (no guest data) Housekeeping
// and maintenance managers use; GET /reservations itself now requires
// accommodation.reservations.view.
export interface ReservationOperationalSummary {
  id: string;
  propertyId: string;
  roomId: string;
  status: Reservation["status"];
  checkIn: string;
  checkOut: string;
}

export function listReservationOperationalSummary(propertyId?: string) {
  return api.get<ReservationOperationalSummary[]>(
    propertyId ? `/reservations/operational-summary?propertyId=${propertyId}` : "/reservations/operational-summary",
  );
}

export function getReservation(id: string) {
  return api.get<Reservation>(`/reservations/${id}`);
}

export function getReservationFolio(id: string) {
  return api.get<ReservationFolio>(`/reservations/${id}/folio`);
}

// Front Desk's manual/incidental charge — see backend ReservationCharge's
// schema comment.
export function addReservationCharge(id: string, input: { description: string; amount: number }) {
  return api.post<{ id: string; description: string; amount: string }>(`/reservations/${id}/charges`, input);
}

// EPIC1 Phase 7 gap-closure — the room line plus every other charge
// category's line items, flattened. Every consumer of a folio should use
// this instead of hand-picking category keys (e.g. `charges.kitchen`,
// `charges.laundry`) — a page that only lists the categories that
// existed when it was written silently drops a guest's real charges the
// next time a Business Unit gains room-charge support, exactly the bug
// this replaces (Bar/Coffee Shop/Transportation charges were already
// computed here but never rendered on either checkout page).
export function flattenFolioCharges(charges: ReservationFolio["charges"]): { id: string; label: string; amount: number }[] {
  const { room, ...categories } = charges;
  return [{ id: "room", label: room.label, amount: room.amount }, ...Object.values(categories).flat()];
}

export interface ActivateGuestPortalResult {
  guestId: string;
  username: string;
  temporaryPassword: string;
  emailSent: boolean;
  emailError?: string;
}

export function activateGuestPortal(id: string) {
  return api.post<ActivateGuestPortalResult>(`/reservations/${id}/activate-portal`);
}

export function deactivateGuestPortal(id: string) {
  return api.post<{ guestId: string }>(`/reservations/${id}/deactivate-portal`);
}

export function searchReservations(query: string) {
  return api.get<Reservation[]>(`/reservations/search?q=${encodeURIComponent(query)}`);
}

export interface CreateReservationInput {
  propertyId: string;
  roomId: string;
  guest: { name: string; phone?: string; email: string };
  checkIn: string;
  checkOut: string;
  source?: ReservationSource;
  // Only accepted from people who may manage rates; the server refuses it for everyone else.
  agreedPrice?: AgreedPrice;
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

export function completeRegistration(id: string, input: { idType?: IdType; idNumber?: string }) {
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

export function restoreReservation(id: string) {
  return api.patch<Reservation>(`/reservations/${id}/restore`);
}

// P3-03 - change the dates of a booking / extend or shorten a stay. The server re-checks availability and pricing; nothing is
// decided in the browser. 409 codes: UNIT_NOT_AVAILABLE (conflicts named), REPRICE_REQUIRED, CHECK_IN_LOCKED, NOT_AMENDABLE, NOTHING_TO_CHANGE.
export interface AmendResult {
  reservation: Reservation;
  folio: { totalCharges: number; outstanding: number; overpaid: number };
}
export function amendReservation(id: string, body: { checkIn?: string; checkOut?: string }) {
  return api.patch<AmendResult>(`/reservations/${id}/amend`, body);
}
