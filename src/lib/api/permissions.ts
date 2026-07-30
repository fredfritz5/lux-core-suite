import { api } from "./client";

// Keep this list in sync with the backend's RESOURCES catalog
// (backend/src/modules/permissions/permissionCatalog.ts) — it's the same
// fixed set, just duplicated here since the frontend has no way to import
// backend TypeScript directly.
export const RESOURCES = [
  "accounting",
  "channels",
  "facilities_manage",
  "facilities_book",
  "guest_services",
  "housekeeping",
  "housekeeping_assign",
  "kitchen_menu",
  "kitchen_orders",
  "kitchen_manage",
  "laundry_request",
  "laundry_manage",
  "maintenance_report",
  "maintenance_manage",
  "media",
  "payments",
  "properties",
  "reports",
  "reservations",
  "security",
  "security_create",
  "settings",
  "staff",
  "staff_activity",
  "suppliers",
] as const;

export type Resource = (typeof RESOURCES)[number];

export const RESOURCE_LABELS: Record<Resource, string> = {
  accounting: "Accounting",
  channels: "OTA Channels",
  facilities_manage: "Facilities — manage",
  facilities_book: "Facilities — book",
  guest_services: "Guest requests (housekeeping/concierge)",
  housekeeping: "Housekeeping — clean rooms",
  housekeeping_assign: "Housekeeping — assign tasks",
  kitchen_menu: "Kitchen — manage menu",
  kitchen_orders: "Kitchen — place orders",
  kitchen_manage: "Kitchen — run the kitchen board",
  laundry_request: "Laundry — request",
  laundry_manage: "Laundry — run the laundry board",
  maintenance_report: "Maintenance — report issues",
  maintenance_manage: "Maintenance — assign & resolve",
  media: "Photo uploads",
  payments: "Payments",
  properties: "Properties & rooms",
  reports: "Reports",
  reservations: "Reservations & front desk",
  security: "Security — view & resolve",
  security_create: "Security — log entries",
  settings: "Settings",
  staff: "Staff accounts",
  staff_activity: "Staff activity log",
  suppliers: "Suppliers",
};

export type PermissionRole = "GM" | "FRONT_DESK" | "HOUSEKEEPING" | "KITCHEN" | "LAUNDRY" | "SECURITY" | "ACCOUNTING";

export interface RolePermissionGridEntry {
  role: PermissionRole;
  resources: { resource: Resource; granted: boolean }[];
}

export function getPermissionGrid() {
  return api.get<RolePermissionGridEntry[]>("/role-permissions");
}

export function setRoleResources(role: PermissionRole, resources: Resource[]) {
  return api.put<RolePermissionGridEntry[]>("/role-permissions", { role, resources });
}

export function getMyPermissions() {
  return api.get<{ resources: Resource[] }>("/my-permissions");
}
