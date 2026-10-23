import { api, API_URL } from "./client";
import type {
  Facility,
  FacilityBooking,
  FaqEntry,
  FooterContent,
  HeroContent,
  IdType,
  MediaAsset,
  MediaCategory,
  PolicyEntry,
  Property,
  Reservation,
  RoomType,
} from "./types";
import type { AccommodationQuote } from "./accommodationRates";
import type { AccommodationOperatingModel } from "./types";

// No tenant id anywhere here on purpose — the backend figures out which
// hotel this is from the browser's own page origin (see
// resolvePublicTenantId in publicRoutes.ts). Every hotel's public site is
// the exact same build; nothing here needs to be configured per tenant.

export function listPublicProperties() {
  return api.get<Property[]>("/public/properties");
}

export function listPublicRoomTypes(propertyId?: string) {
  return api.get<RoomType[]>(propertyId ? `/public/room-types?propertyId=${propertyId}` : "/public/room-types");
}

export function checkAvailability(input: { roomTypeId: string; checkIn: string; checkOut: string }) {
  const params = new URLSearchParams(input);
  return api.get<{ available: boolean; roomsAvailable: number }>(
    `/public/availability?${params.toString()}`,
  );
}

export interface CreatePublicReservationInput {
  propertyId: string;
  roomTypeId: string;
  guest: { name: string; phone?: string; email: string };
  checkIn: string;
  checkOut: string;
}

export function createPublicReservation(input: CreatePublicReservationInput) {
  return api.post<Reservation>("/public/reservations", input);
}

export interface PublicAccommodationRatePlan {
  id: string; code: string; name: string; model: AccommodationOperatingModel;
  basis: "NIGHTLY" | "WEEKLY" | "MONTHLY"; currency: string;
  optionalFees: Array<{ code: string; name: string; kind: "FIXED_PER_STAY" | "PERCENT"; value: string; taxable: boolean }>;
  cancellationSummary: string | null;
  depositRequired: boolean;
}
export function listPublicAccommodationRatePlans(input: { propertyId: string; roomTypeId: string; checkIn: string; checkOut: string }) {
  const params = new URLSearchParams(input);
  return api.get<PublicAccommodationRatePlan[]>(`/public/accommodation/rate-plans?${params.toString()}`);
}
export function createPublicAccommodationQuote(input: { propertyId: string; roomTypeId: string; ratePlanId: string; checkIn: string; checkOut: string; discountCode?: string; feeCodes?: string[] }) {
  return api.post<AccommodationQuote>("/public/accommodation/quotes", input);
}
export function confirmPublicAccommodationQuote(input: { quoteId: string; propertyId: string; guest: { name: string; email: string; phone?: string } }) {
  return api.post<Reservation>(`/public/accommodation/quotes/${input.quoteId}/confirm`, { propertyId: input.propertyId, guest: input.guest });
}

export function getPublicReservation(id: string) {
  return api.get<Reservation & { folio: { totalCharges: number; totalPaid: number; outstanding: number } }>(`/public/reservations/${id}`);
}

export function completePublicRegistration(id: string, input: { idType?: IdType; idNumber?: string }) {
  return api.patch<Reservation>(`/public/reservations/${id}/registration`, input);
}

export function payPublicReservationWithMpesa(
  reservationId: string,
  input: { phoneNumber: string; amount: number },
) {
  return api.post(`/public/reservations/${reservationId}/pay/mpesa`, input);
}

export function payPublicReservationWithCard(reservationId: string, input: { amount: number }) {
  return api.post<{ id: string; status: string; checkoutUrl: string | null }>(
    `/public/reservations/${reservationId}/pay/card`,
    input,
  );
}

export function listPublicFacilities(propertyId?: string) {
  return api.get<Facility[]>(propertyId ? `/public/facilities?propertyId=${propertyId}` : "/public/facilities");
}

export function checkFacilityAvailability(input: { facilityId: string; startsAt: string; endsAt: string }) {
  const params = new URLSearchParams(input);
  return api.get<{ available: boolean }>(`/public/facilities/availability?${params.toString()}`);
}

export interface CreatePublicFacilityBookingInput {
  facilityId: string;
  guest: { name: string; phone?: string; email?: string };
  startsAt: string;
  endsAt: string;
}

export function createPublicFacilityBooking(input: CreatePublicFacilityBookingInput) {
  return api.post<FacilityBooking>("/public/facility-bookings", input);
}

export interface ContactMessageInput {
  name: string;
  email?: string;
  phone?: string;
  message: string;
}

export function sendContactMessage(input: ContactMessageInput) {
  return api.post<{ ok: true }>("/public/contact", input);
}

export function listPublicMedia(params: { category?: MediaCategory; linkedToId?: string } = {}) {
  const query = new URLSearchParams();
  if (params.category) query.set("category", params.category);
  if (params.linkedToId) query.set("linkedToId", params.linkedToId);
  const qs = query.toString();
  return api.get<MediaAsset[]>(`/public/media${qs ? `?${qs}` : ""}`);
}

// MediaAsset.url is a relative path (e.g. /uploads/{tenantId}/...) served by
// the backend, not the frontend — always resolve it against the API's own
// origin before using it in an <img src>.
export function mediaUrl(asset: Pick<MediaAsset, "url">): string {
  return `${API_URL}${asset.url}`;
}

export function getPublicHero() {
  return api.get<HeroContent | null>("/public/cms/hero");
}

export function listPublicPolicies() {
  return api.get<PolicyEntry[]>("/public/cms/policies");
}

export function listPublicFaqs() {
  return api.get<FaqEntry[]>("/public/cms/faq");
}

export function getPublicFooter() {
  return api.get<FooterContent | null>("/public/cms/footer");
}
