import { api } from "./client";
import type { FacilityType } from "./types";
import type { BusinessUnitSummary, BusinessUnitInstallationStatus } from "./businessUnits";
import type { Subscription, SubscriptionPlan, SubscriptionStatus, PlanChangeResult } from "./subscriptions";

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
  // Platform Consolidation Phase B: null = installed tenant-wide, set =
  // installed at exactly that one property. See businessUnitService.ts's
  // isBusinessUnitActive comment for the strict two-mode model.
  propertyId: string | null;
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

export interface SuperAdminProperty {
  id: string;
  name: string;
}

export function superAdminListTenantProperties(tenantId: string) {
  return api.get<SuperAdminProperty[]>(`/super-admin/tenants/${tenantId}/properties`);
}

// Cross-organization lifecycle control — same underlying service functions
// as the Owner-facing routes, keyed by a :tenantId in the URL instead of
// the caller's own session. propertyId omitted installs tenant-wide
// (unchanged default); provided installs scoped to exactly that property.
export function superAdminInstallBusinessUnit(tenantId: string, businessUnitId: string, propertyId?: string) {
  return api.post<{ installed: true }>(`/super-admin/tenants/${tenantId}/business-units/${businessUnitId}/install`, { propertyId });
}

export function superAdminSetBusinessUnitStatus(
  tenantId: string,
  businessUnitId: string,
  status: BusinessUnitInstallationStatus,
  propertyId?: string,
) {
  return api.patch<{ status: BusinessUnitInstallationStatus }>(`/super-admin/tenants/${tenantId}/business-units/${businessUnitId}`, {
    status,
    propertyId,
  });
}

export function superAdminGetBusinessUnitConfig(tenantId: string, businessUnitId: string) {
  return api.get<{ settings: Record<string, unknown> | null }>(`/super-admin/tenants/${tenantId}/business-units/${businessUnitId}/config`);
}

export function superAdminSetBusinessUnitConfig(tenantId: string, businessUnitId: string, settings: Record<string, unknown>) {
  return api.patch<{ settings: Record<string, unknown> }>(`/super-admin/tenants/${tenantId}/business-units/${businessUnitId}/config`, { settings });
}

// --- Subscription visibility/control (Subscription/Entitlement foundation) ---

export function superAdminListSubscriptionPlans() {
  return api.get<SubscriptionPlan[]>("/super-admin/subscription-plans");
}

export function superAdminGetTenantSubscription(tenantId: string) {
  return api.get<Subscription | null>(`/super-admin/tenants/${tenantId}/subscription`);
}

export interface SuperAdminSubscription extends Subscription {
  tenant: { id: string; name: string; slug: string };
}

export function superAdminListSubscriptions() {
  return api.get<SuperAdminSubscription[]>("/super-admin/subscriptions");
}

export function superAdminChangeTenantPlan(tenantId: string, planId: string) {
  return api.patch<PlanChangeResult>(`/super-admin/tenants/${tenantId}/subscription/plan`, { planId });
}

export function superAdminSetSubscriptionStatus(tenantId: string, status: SubscriptionStatus) {
  return api.patch<{ status: SubscriptionStatus }>(`/super-admin/tenants/${tenantId}/subscription/status`, { status });
}
