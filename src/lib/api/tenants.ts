import { api } from "./client";
import type { BedType, Property, Room, RoomAmenity, RoomCategory, RoomType, StaffUser, TenantSettings, UserRole } from "./types";

export interface RegisterBranchInput {
  name: string;
  address?: string;
  phone?: string;
  email?: string;
  // Omitted = this branch gets every Business Unit the signup selected
  // overall — set explicitly only when a branch operates a narrower subset.
  businessUnitIds?: string[];
}

export function registerTenant(input: {
  name: string;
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

export function createProperty(input: { name: string; address?: string; phone?: string; email?: string }) {
  return api.post<Property>("/properties", input);
}

export function updateProperty(
  propertyId: string,
  input: Partial<{ name: string; address: string; phone: string; email: string; status: "ACTIVE" | "INACTIVE" }>,
) {
  return api.patch<Property>(`/properties/${propertyId}`, input);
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

export function createRoom(input: { propertyId: string; roomTypeId: string; label: string; name?: string; floor?: string; wing?: string }) {
  return api.post<Room>("/rooms", input);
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

export function listStaff(propertyId?: string) {
  return api.get<StaffUser[]>(propertyId ? `/staff?propertyId=${propertyId}` : "/staff");
}

export function createStaff(input: {
  email: string;
  password: string;
  role: UserRole;
  fullName?: string;
  employeeNumber?: string;
  jobTitle?: string;
  phone?: string;
  hireDate?: string;
  managerId?: string;
  primaryPropertyId?: string;
  primaryBusinessUnitId?: string;
}) {
  return api.post<StaffUser>("/staff", input);
}

export function updateStaff(
  id: string,
  input: Partial<{
    fullName: string;
    employeeNumber: string;
    jobTitle: string;
    phone: string;
    hireDate: string;
    managerId: string | null;
    primaryPropertyId: string | null;
    primaryBusinessUnitId: string | null;
  }>,
) {
  return api.patch<StaffUser>(`/staff/${id}`, input);
}

export function updateStaffStatus(id: string, employmentStatus: "ACTIVE" | "ON_LEAVE" | "TERMINATED") {
  return api.patch<StaffUser>(`/staff/${id}/status`, { employmentStatus });
}
