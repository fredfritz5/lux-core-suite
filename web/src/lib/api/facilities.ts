import { api } from "./client";
import type { Facility, FacilityBooking, FacilityPricingMode, FacilityType } from "./types";

export function listFacilities(propertyId?: string) {
  return api.get<Facility[]>(propertyId ? `/facilities?propertyId=${propertyId}` : "/facilities");
}

export function createFacility(input: {
  propertyId: string;
  type: FacilityType;
  name: string;
  description?: string;
  capacity?: number;
  settings?: Record<string, unknown>;
  pricingMode?: FacilityPricingMode;
  basePrice: number;
}) {
  return api.post<Facility>("/facilities", input);
}

export function deleteFacility(id: string) {
  return api.delete<void>(`/facilities/${id}`);
}

export function listFacilityBookings(facilityId?: string) {
  return api.get<FacilityBooking[]>(
    facilityId ? `/facility-bookings?facilityId=${facilityId}` : "/facility-bookings",
  );
}

export function createFacilityBooking(input: {
  facilityId: string;
  guestName: string;
  guestPhone?: string;
  guestEmail?: string;
  startsAt: string;
  endsAt: string;
}) {
  return api.post<FacilityBooking>("/facility-bookings", input);
}

export function cancelFacilityBooking(id: string) {
  return api.patch<FacilityBooking>(`/facility-bookings/${id}/cancel`);
}
