import { api } from "./client";
import type { UserRole } from "./types";
import type { Resource } from "./permissions";

// Mirrors the backend's NavContribution (businessUnitContract.ts) exactly,
// except `icon` stays a string here too — role-nav.tsx maps it to a real
// lucide-react component at render time (see ICON_MAP there).
export interface NavContribution {
  label: string;
  to: string;
  icon: string;
  section: string;
  roles: UserRole[];
  resource?: Resource;
}

export type PortalAccessLevel = "LIMITED" | "FULL" | "READONLY";

export interface PortalSectionContribution {
  label: string;
  to: string;
  icon: string;
  requiredAccessLevel: PortalAccessLevel;
}

export type BusinessUnitInstallationStatus = "ACTIVE" | "SUSPENDED" | "DISABLED";

export interface BusinessUnitSummary {
  id: string;
  name: string;
  description: string;
  icon: string;
  navigation: NavContribution[];
  customerPortal: PortalSectionContribution[];
  subscription?: { tier: string; requiresSubscription: boolean };
  // Present on /my-business-units (this tenant's installs) — absent on the
  // full /business-units catalog, which has no per-tenant install state.
  status?: BusinessUnitInstallationStatus;
  installedAt?: string;
}

export function getBusinessUnitCatalog() {
  return api.get<BusinessUnitSummary[]>("/business-units");
}

// What the signed-in user's own organization has installed and ACTIVE —
// drives the dynamic nav merge in role-nav.tsx's useNavForRole. A
// SUSPENDED/DISABLED unit is already excluded server-side, not filtered
// here.
export function getMyBusinessUnits() {
  return api.get<BusinessUnitSummary[]>("/my-business-units");
}

export function installBusinessUnit(id: string) {
  return api.post<{ installed: true }>(`/business-units/${id}/install`);
}

export function setBusinessUnitStatus(id: string, status: BusinessUnitInstallationStatus) {
  return api.patch<{ status: BusinessUnitInstallationStatus }>(`/business-units/${id}`, { status });
}

export function getBusinessUnitConfig(id: string) {
  return api.get<{ settings: Record<string, unknown> | null }>(`/business-units/${id}/config`);
}

export function setBusinessUnitConfig(id: string, settings: Record<string, unknown>) {
  return api.patch<{ settings: Record<string, unknown> }>(`/business-units/${id}/config`, { settings });
}
