import { api } from "./client";

// Restaurant Business Unit Program, Phase 12 — a real future-dated table
// booking, distinct from a table's live status. See schema.prisma's
// RestaurantTableReservation comment for the double-booking-prevention
// mechanism (same as Accommodation's own room reservations).

export type TableReservationStatus = "CONFIRMED" | "SEATED" | "COMPLETED" | "CANCELLED" | "NO_SHOW";

export interface TableReservation {
  id: string;
  tenantId: string;
  propertyId: string;
  tableId: string;
  guestId: string | null;
  guestName: string;
  phone: string | null;
  partySize: number;
  startsAt: string;
  endsAt: string;
  status: TableReservationStatus;
  notes: string | null;
  createdAt: string;
  table?: { id: string; name: string };
  guest?: { id: string; name: string; phone: string | null } | null;
}

export function listTableReservations() {
  return api.get<TableReservation[]>("/restaurant/table-reservations");
}

export function createTableReservation(input: {
  tableId: string;
  guestName: string;
  phone?: string;
  partySize: number;
  startsAt: string;
  durationMinutes?: number;
  notes?: string;
}) {
  return api.post<TableReservation>("/restaurant/table-reservations", input);
}

const transition = (id: string, action: string) => api.patch<TableReservation>(`/restaurant/table-reservations/${id}/${action}`);

export const seatTableReservation = (id: string) => transition(id, "seat");
export const completeTableReservation = (id: string) => transition(id, "complete");
export const cancelTableReservation = (id: string) => transition(id, "cancel");
export const markTableReservationNoShow = (id: string) => transition(id, "no-show");
