import { api } from "./client";
import type { Property, Room, RoomType, StaffUser, TenantSettings, UserRole } from "./types";

export function registerTenant(input: { name: string; ownerEmail: string; ownerPassword: string }) {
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

export function createProperty(name: string) {
  return api.post<Property>("/properties", { name });
}

export function deleteProperty(propertyId: string) {
  return api.delete<void>(`/properties/${propertyId}`);
}

export function listRoomTypes(propertyId?: string) {
  return api.get<RoomType[]>(propertyId ? `/room-types?propertyId=${propertyId}` : "/room-types");
}

export function createRoomType(input: { propertyId: string; name: string; basePrice: number }) {
  return api.post<RoomType>("/room-types", input);
}

export function listRooms(propertyId?: string) {
  return api.get<Room[]>(propertyId ? `/rooms?propertyId=${propertyId}` : "/rooms");
}

export function createRoom(input: { propertyId: string; roomTypeId: string; label: string }) {
  return api.post<Room>("/rooms", input);
}

export function listStaff() {
  return api.get<StaffUser[]>("/staff");
}

export function createStaff(input: { email: string; password: string; role: UserRole }) {
  return api.post<StaffUser>("/staff", input);
}
