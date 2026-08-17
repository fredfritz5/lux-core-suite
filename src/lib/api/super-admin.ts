import { api } from "./client";
import type { FacilityType } from "./types";
import type { BusinessUnitSummary, BusinessUnitInstallationStatus } from "./businessUnits";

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
  return api.patch<TenantHealth>(`/super-admin/tenants/${id}/facility-types`, { enabledFacilityTypes });
}

export interface BusinessUnitInstallationRow {
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  businessUnitId: string;
  status: BusinessUnitInstallationStatus;
  installedAt: string;
}

export interface BusinessUnitsOverview {
  catalog: Omit<BusinessUnitSummary, "status" | "installedAt">[];
  installations: BusinessUnitInstallationRow[];
}

export function getBusinessUnitsOverview() {
  return api.get<BusinessUnitsOverview>("/super-admin/business-units");
}

// Cross-organization lifecycle control — same underlying service functions
// as the Owner-facing routes, keyed by a :tenantId in the URL instead of
// the caller's own session.
export function superAdminInstallBusinessUnit(tenantId: string, businessUnitId: string) {
  return api.post<{ installed: true }>(`/super-admin/tenants/${tenantId}/business-units/${businessUnitId}/install`);
}

export function superAdminSetBusinessUnitStatus(tenantId: string, businessUnitId: string, status: BusinessUnitInstallationStatus) {
  return api.patch<{ status: BusinessUnitInstallationStatus }>(`/super-admin/tenants/${tenantId}/business-units/${businessUnitId}`, { status });
}

export function superAdminGetBusinessUnitConfig(tenantId: string, businessUnitId: string) {
  return api.get<{ settings: Record<string, unknown> | null }>(`/super-admin/tenants/${tenantId}/business-units/${businessUnitId}/config`);
}

export function superAdminSetBusinessUnitConfig(tenantId: string, businessUnitId: string, settings: Record<string, unknown>) {
  return api.patch<{ settings: Record<string, unknown> }>(`/super-admin/tenants/${tenantId}/business-units/${businessUnitId}/config`, { settings });
}
