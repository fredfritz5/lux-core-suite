import { api } from "./client";
import type { FacilityType } from "./types";

export interface SuperAdmin {
  id: string;
  email: string;
}

export interface TenantHealth {
  id: string;
  name: string;
  slug: string;
  domain: string | null;
  createdAt: string;
  suspendedAt: string | null;
  enabledFacilityTypes: FacilityType[];
  propertyCount: number;
  roomCount: number;
  reservationCount: number;
  revenue: string;
}

export function superAdminLogin(email: string, password: string) {
  return api.post<{ superAdmin: SuperAdmin }>("/super-admin/login", { email, password });
}

export function superAdminLogout() {
  return api.post<void>("/super-admin/logout");
}

export function getSuperAdminMe() {
  return api.get<{ superAdmin: SuperAdmin }>("/super-admin/me");
}

export function listTenantsWithHealth() {
  return api.get<TenantHealth[]>("/super-admin/tenants");
}

export function suspendTenant(id: string) {
  return api.patch<TenantHealth>(`/super-admin/tenants/${id}/suspend`);
}

export function reactivateTenant(id: string) {
  return api.patch<TenantHealth>(`/super-admin/tenants/${id}/reactivate`);
}

export function setTenantFacilityTypes(id: string, enabledFacilityTypes: FacilityType[]) {
  return api.patch<TenantHealth>(`/super-admin/tenants/${id}/facility-types`, {
    enabledFacilityTypes,
  });
}
