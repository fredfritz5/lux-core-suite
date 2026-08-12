import { api } from "./client";
import type {
  FacilityBooking,
  GuestServiceCategory,
  GuestServiceRequest,
  KitchenOrder,
  LaundryRequest,
  MenuItem,
  Reservation,
  ReservationFolio,
} from "./types";

export function listMyReservations() {
  return api.get<Reservation[]>("/guest/reservations");
}

export function getMyReservationFolio(reservationId: string) {
  return api.get<ReservationFolio>(`/guest/reservations/${reservationId}/folio`);
}

export function cancelMyReservation(reservationId: string) {
  return api.patch<Reservation>(`/guest/reservations/${reservationId}/cancel`);
}

export function checkOutMyReservation(reservationId: string) {
  return api.patch<Reservation>(`/guest/reservations/${reservationId}/checkout`);
}

export function payMyReservationWithMpesa(
  reservationId: string,
  input: { phoneNumber: string; amount: number },
) {
  return api.post<{ id: string; status: string }>(
    `/guest/reservations/${reservationId}/pay/mpesa`,
    input,
  );
}

export function listMyFacilityBookings() {
  return api.get<FacilityBooking[]>("/guest/facility-bookings");
}

export function createMyFacilityBooking(input: {
  facilityId: string;
  startsAt: string;
  endsAt: string;
}) {
  return api.post<FacilityBooking>("/guest/facility-bookings", input);
}

// --- Room Service ---

export function getMyHotelMenu() {
  return api.get<MenuItem[]>("/guest/menu");
}

export function placeMyKitchenOrder(input: {
  items: { menuItemId: string; quantity: number; optionIds?: string[] }[];
  notes?: string;
}) {
  return api.post<KitchenOrder>("/guest/kitchen-orders", input);
}

export function listMyKitchenOrders() {
  return api.get<KitchenOrder[]>("/guest/kitchen-orders");
}

// --- Laundry ---

export function createMyLaundryRequest(input: { itemsDescription: string }) {
  return api.post<LaundryRequest>("/guest/laundry-requests", input);
}

export function listMyLaundryRequests() {
  return api.get<LaundryRequest[]>("/guest/laundry-requests");
}

// --- Housekeeping + Concierge requests ---

export function createMyServiceRequest(input: {
  category: GuestServiceCategory;
  type: string;
  details?: string;
}) {
  return api.post<GuestServiceRequest>("/guest/service-requests", input);
}

export function listMyServiceRequests(category?: GuestServiceCategory) {
  return api.get<GuestServiceRequest[]>(
    category ? `/guest/service-requests?category=${category}` : "/guest/service-requests",
  );
}
