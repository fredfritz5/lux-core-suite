import { api } from "./client";
import type { AccommodationOperatingModel, Property, Room, RoomAmenity, RoomCategory, RoomType, TenantSettings, BedType } from "./types";

export interface RegisterBranchInput {
  name: string;
  address?: string;
  phone?: string;
  email: string;
  // Omitted = this branch gets every Business Unit the signup selected
  // overall — set explicitly only when a branch operates a narrower subset.
  businessUnitIds?: string[];
}

export function registerTenant(input: {
  onboarding: true;
  name: string;
  email: string;
  ownerEmail: string;
  ownerPassword: string;
  businessUnitIds?: string[];
  planId?: string;
  properties?: RegisterBranchInput[];
}) {
  return api.post<TenantSettings>("/tenants", input);
}

export function getMyTenant() {
  return api.get<TenantSettings>("/tenants/me");
}

export function updateTenantDomain(domain: string) {
  return api.patch<TenantSettings>("/tenants/me/domain", { domain });
}

export function updateEnabledFacilityTypes(enabledFacilityTypes: string[]) {
  return api.patch<TenantSettings>("/tenants/me/facility-types", { enabledFacilityTypes });
}

export function listProperties() {
  return api.get<Property[]>("/properties");
}

export function createProperty(input: { name: string; address?: string; phone?: string; email: string }) {
  return api.post<Property>("/properties", input);
}

export function updateProperty(
  propertyId: string,
  input: Partial<{ name: string; address: string; phone: string; email: string; status: "ACTIVE" | "INACTIVE" }>,
) {
  // P1-A — the target branch is also sent as the explicit property context
  // (?propertyId=), so an Owner editing branch B while branch A is selected
  // in the switcher is not refused by the x-property-id header. A
  // branch-restricted user gains nothing: attachPropertyContext still 403s
  // any branch other than their own.
  return api.patch<Property>(`/properties/${propertyId}?propertyId=${encodeURIComponent(propertyId)}`, input);
}

export function deleteProperty(propertyId: string) {
  return api.delete<void>(`/properties/${propertyId}`);
}

export interface RoomTypeDetails {
  category?: RoomCategory;
  description?: string;
  weekendPrice?: number;
  holidayPrice?: number;
  extraAdultCharge?: number;
  extraChildCharge?: number;
  maxAdults?: number;
  maxChildren?: number;
  maxOccupancy?: number;
  numberOfBeds?: number;
  bedConfiguration?: BedType[];
  sizeSqm?: number;
  sizeSqft?: number;
  amenities?: RoomAmenity[];
  smokingAllowed?: boolean;
  petsAllowed?: boolean;
  partiesAllowed?: boolean;
  extraBedAllowed?: boolean;
  childrenAllowed?: boolean;
  visibility?: boolean;
  minStay?: number;
  maxStay?: number;
  instantBooking?: boolean;
  advanceBookingWindowDays?: number;
  cancellationPolicy?: string;
  refundPolicy?: string;
  videoTourUrl?: string;
  tour360Url?: string;
}

export function listRoomTypes(propertyId?: string) {
  return api.get<RoomType[]>(propertyId ? `/room-types?propertyId=${propertyId}` : "/room-types");
}

export function createRoomType(input: { propertyId: string; name: string; basePrice: number } & RoomTypeDetails) {
  return api.post<RoomType>("/room-types", input);
}

export function updateRoomType(roomTypeId: string, input: { name?: string; basePrice?: number } & RoomTypeDetails) {
  return api.patch<RoomType>(`/room-types/${roomTypeId}`, input);
}

export function listRooms(propertyId?: string) {
  return api.get<Room[]>(propertyId ? `/rooms?propertyId=${propertyId}` : "/rooms");
}

export type RoomUnitDetails = Partial<Pick<Room, "name" | "floor" | "wing" | "buildingId" | "unitKind" | "furnishing" | "bedrooms" | "bathrooms" | "sizeSqm" | "parentUnitId" | "isSellable">> & { eligibleModels?: AccommodationOperatingModel[] };

export function createRoom(input: { propertyId: string; roomTypeId: string; label: string } & RoomUnitDetails) {
  return api.post<Room>("/rooms", input);
}

// P2 Package 1 (INV-02) — no `status`: the backend refuses status changes
// on the generic room edit; status moves only through the housekeeping /
// maintenance actions (lib/api/housekeeping.ts).
export function updateRoom(
  roomId: string,
  input: Partial<{ roomTypeId: string; label: string }> & RoomUnitDetails,
  propertyId?: string,
) {
  return api.patch<Room>(`/rooms/${roomId}${propertyId ? `?propertyId=${encodeURIComponent(propertyId)}` : ""}`, input);
}

export function setRoomEligibility(propertyId: string, roomId: string, models: AccommodationOperatingModel[]) {
  return api.put<{ roomId: string; effectiveFrom: string; eligibleModels: AccommodationOperatingModel[]; futureCommitmentsUnaffected: number }>(
    `/rooms/${roomId}/eligibility?propertyId=${encodeURIComponent(propertyId)}`, { models },
  );
}

export function deleteRoom(roomId: string) {
  return api.delete<void>(`/rooms/${roomId}`);
}

export function createRoomsBulk(input: {
  propertyId: string;
  roomTypeId: string;
  labels: string[];
  name?: string;
  floor?: string;
  wing?: string;
}) {
  return api.post<Room[]>("/rooms/bulk", input);
}

// UX-5 — "12 Standard Rooms and 8 Deluxe Rooms": several room types and
// their units in one all-or-nothing call. Each group is either an existing
// room type (`roomTypeId`) or a new one (`name` + `basePrice`); a name that
// already exists exactly is reused by the server, never duplicated.
export interface QuickSetupGroupInput {
  roomTypeId?: string;
  name?: string;
  basePrice?: number;
  maxAdults?: number;
  maxChildren?: number;
  count: number;
  labelPrefix?: string;
  startNumber?: number;
}

export interface QuickSetupResult {
  totalUnits: number;
  groups: { roomTypeId: string; roomTypeName: string; createdType: boolean; count: number; labels: string[] }[];
}

export function quickSetupUnits(input: { propertyId: string; groups: QuickSetupGroupInput[] }) {
  return api.post<QuickSetupResult>("/rooms/quick-setup", input);
}

// Staff (workforce) API moved to ./staff.ts — Phase D3.1, see that
// file's header comment.
