import { api } from "./client";

export type ConferenceBookingStatus = "INQUIRY" | "QUOTED" | "TENTATIVE" | "CONFIRMED" | "IN_PROGRESS" | "COMPLETED" | "PAID" | "CANCELLED";

export interface ConferenceBooking {
  id: string;
  propertyId: string;
  venueId: string;
  seatingConfigurationId: string | null;
  clientName: string;
  guestId: string | null;
  staffId: string | null;
  startTime: string;
  endTime: string;
  status: ConferenceBookingStatus;
  quotedPrice: string;
  quoteSentAt: string | null;
  quoteValidUntil: string | null;
  notes: string | null;
  roomId: string | null;
  reservationId: string | null;
  createdAt: string;
  venue?: { id: string; name: string };
  seatingConfiguration?: { id: string; name: string } | null;
  guest?: { id: string; name: string; phone: string | null } | null;
  room?: { id: string; label: string } | null;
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
  roomId?: string;
}) {
  return api.post<ConferenceBooking>("/conference-events/bookings", input);
}

export function sendQuote(id: string, input: { quotedPrice?: number; quoteValidUntil?: string }) {
  return api.patch<ConferenceBooking>(`/conference-events/bookings/${id}/send-quote`, input);
}
export function markTentative(id: string) {
  return api.patch<ConferenceBooking>(`/conference-events/bookings/${id}/mark-tentative`, {});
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
  return api.patch<ConferenceBooking & { paymentPending?: boolean; checkoutUrl?: string; paymentId?: string }>(`/conference-events/bookings/${id}/pay`, { method });
}
