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
import type { PortalSectionContribution, BusinessUnitSummary } from "./businessUnits";

export function listMyReservations() {
  return api.get<Reservation[]>("/guest/reservations");
}

// The guest-facing counterpart to getMyBusinessUnits (staff-only) — a
// guest has their own session, so this hits its own route. Drives which
// Business-Unit-contributed portal sections account.index.tsx shows (e.g.
// Accommodation's "Your Room").
export function getMyGuestBusinessUnits() {
  return api.get<Pick<BusinessUnitSummary, "id" | "name" | "customerPortal">[]>("/guest/business-units");
}

export type { PortalSectionContribution };

export function getMyReservationFolio(reservationId: string) {
  return api.get<ReservationFolio>(`/guest/reservations/${reservationId}/folio`);
}

export function cancelMyReservation(reservationId: string) {
  return api.patch<Reservation>(`/guest/reservations/${reservationId}/cancel`);
}

export function checkOutMyReservation(reservationId: string) {
  return api.patch<Reservation>(`/guest/reservations/${reservationId}/checkout`);
}

export function payMyReservationWithMpesa(reservationId: string, input: { phoneNumber: string; amount: number }) {
  return api.post<{ id: string; status: string }>(`/guest/reservations/${reservationId}/pay/mpesa`, input);
}

export function listMyFacilityBookings() {
  return api.get<FacilityBooking[]>("/guest/facility-bookings");
}

export function createMyFacilityBooking(input: { facilityId: string; startsAt: string; endsAt: string }) {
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

export function createMyServiceRequest(input: { category: GuestServiceCategory; type: string; details?: string }) {
  return api.post<GuestServiceRequest>("/guest/service-requests", input);
}

export function listMyServiceRequests(category?: GuestServiceCategory) {
  return api.get<GuestServiceRequest[]>(
    category ? `/guest/service-requests?category=${category}` : "/guest/service-requests",
  );
}
