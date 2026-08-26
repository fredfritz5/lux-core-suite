import { api } from "./client";

export type TransferBookingStatus = "REQUESTED" | "CONFIRMED" | "EN_ROUTE" | "COMPLETED" | "PAID" | "CANCELLED";

export interface TransferBooking {
  id: string;
  propertyId: string;
  serviceId: string;
  vehicleId: string | null;
  driverId: string | null;
  pickupLocationId: string | null;
  dropoffLocationId: string | null;
  guestName: string | null;
  staffId: string | null;
  scheduledTime: string;
  status: TransferBookingStatus;
  price: string;
  notes: string | null;
  createdAt: string;
  service?: { id: string; name: string };
  vehicle?: { id: string; plateNumber: string; make: string; model: string } | null;
  driver?: { id: string; name: string } | null;
  pickupLocation?: { id: string; name: string } | null;
  dropoffLocation?: { id: string; name: string } | null;
}

export function listBookings() {
  return api.get<TransferBooking[]>("/transportation/bookings");
}

export function createBooking(input: {
  serviceId: string;
  vehicleId?: string;
  driverId?: string;
  pickupLocationId?: string;
  dropoffLocationId?: string;
  guestName?: string;
  scheduledTime: string;
  notes?: string;
}) {
  return api.post<TransferBooking>("/transportation/bookings", input);
}

export function confirmBooking(id: string) {
  return api.patch<TransferBooking>(`/transportation/bookings/${id}/confirm`, {});
}
export function startTrip(id: string) {
  return api.patch<TransferBooking>(`/transportation/bookings/${id}/en-route`, {});
}
export function completeTrip(id: string) {
  return api.patch<TransferBooking>(`/transportation/bookings/${id}/complete`, {});
}
export function cancelBooking(id: string) {
  return api.patch<TransferBooking>(`/transportation/bookings/${id}/cancel`, {});
}
export function payBooking(id: string, method: "CASH" | "CARD") {
  return api.patch<TransferBooking>(`/transportation/bookings/${id}/pay`, { method });
}
