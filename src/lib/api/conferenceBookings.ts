import { api } from "./client";

export type ConferenceBookingStatus = "INQUIRY" | "CONFIRMED" | "IN_PROGRESS" | "COMPLETED" | "PAID" | "CANCELLED";

export interface ConferenceBooking {
  id: string;
  propertyId: string;
  venueId: string;
  seatingConfigurationId: string | null;
  clientName: string;
  staffId: string | null;
  startTime: string;
  endTime: string;
  status: ConferenceBookingStatus;
  quotedPrice: string;
  notes: string | null;
  createdAt: string;
  venue?: { id: string; name: string };
  seatingConfiguration?: { id: string; name: string } | null;
}

export function listBookings() {
  return api.get<ConferenceBooking[]>("/conference-events/bookings");
}

export function createBooking(input: {
  venueId: string;
  seatingConfigurationId?: string;
  clientName: string;
  startTime: string;
  endTime: string;
  quotedPrice: number;
  notes?: string;
}) {
  return api.post<ConferenceBooking>("/conference-events/bookings", input);
}

export function confirmBooking(id: string) {
  return api.patch<ConferenceBooking>(`/conference-events/bookings/${id}/confirm`, {});
}
export function startBooking(id: string) {
  return api.patch<ConferenceBooking>(`/conference-events/bookings/${id}/start`, {});
}
export function completeBooking(id: string) {
  return api.patch<ConferenceBooking>(`/conference-events/bookings/${id}/complete`, {});
}
export function cancelBooking(id: string) {
  return api.patch<ConferenceBooking>(`/conference-events/bookings/${id}/cancel`, {});
}
export function payBooking(id: string, method: "CASH" | "CARD") {
  return api.patch<ConferenceBooking>(`/conference-events/bookings/${id}/pay`, { method });
}
