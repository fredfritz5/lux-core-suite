import { api } from "./client";
import type { PermissionCatalogResponse } from "@/lib/capabilities/model";

// Keep this list in sync with the backend's RESOURCES catalog
// (backend/src/modules/permissions/permissionCatalog.ts) — it's the same
// fixed set, just duplicated here since the frontend has no way to import
// backend TypeScript directly.
//
// EPIC1 gap-closure (user feedback, 2026-08-30) — this list had drifted
// badly behind the backend's real catalog: every dot-namespaced
// Business-Unit resource added since Restaurant/EPIC 2 Phase 1
// (restaurant.*, spa.*, gym.*, bar.*, coffeeShop.*, conferenceEvents.*,
// laundryServices.*, poolRecreation.*, transportation.* — ~140 keys) was
// missing here, so the Staff Permissions page could never actually grant
// or revoke any of them even though nav items and backend routes already
// gate on them. Brought back in sync so "staff permissions per Business
// Unit" (see BusinessUnitPermissionsPanel.tsx) has a real catalog to
// filter from.
export const RESOURCES = [
  "accounting",
  "automation",
  "business_units_manage",
  "channels",
  "concierge",
  "facilities_manage",
  "facilities_book",
  "finance",
  "guest_services",
  "guest_requests_queue",
  "housekeeping",
  "housekeeping_assign",
  "housekeeping.rooms.work",
  "housekeeping.rooms.inspect",
  "inventory_report",
  "inventory_manage",
  "kitchen_menu",
  "kitchen_orders",
  "kitchen_manage",
  "laundry_request",
  "laundry_manage",
  "lost_found_report",
  "lost_found_manage",
  "maintenance_report",
  "maintenance_manage",
  "maintenance.tasks.work",
  "cashier.session.open",
  "cashier.session.close",
  "cashier.session.view",
  "cashier.session.supervise",
  "cashier.session.review",
  "approvals.policy.manage",
  "operatingDay.view",
  "operatingDay.close",
  "operatingDay.manage",
  "receipts.view",
  "receipts.issue",
  "receipts.reprint",
  "roomCharge.post",
  "roomCharge.reverse",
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
  "restaurant.dashboard.view",
  "restaurant.diningAreas.view",
  "restaurant.diningAreas.manage",
  "restaurant.tables.view",
  "restaurant.tables.manage",
  "restaurant.menu.view",
  "restaurant.menu.manage",
  "restaurant.recipes.view",
  "restaurant.recipes.manage",
  "restaurant.reservations.view",
  "restaurant.reservations.manage",
  "restaurant.promotions.view",
  "restaurant.promotions.manage",
  "restaurant.pos.void",
  "restaurant.pos.refund",
  "restaurant.pos.discount",
  "restaurant.orders.take",
  "restaurant.orders.settle",
  "kitchen.orders.progress",
  "spa.dashboard.view",
  "spa.treatments.view",
  "spa.treatments.manage",
  "spa.treatmentRooms.view",
  "spa.treatmentRooms.manage",
  "spa.therapists.view",
  "spa.therapists.manage",
  "spa.packages.view",
  "spa.packages.manage",
  "spa.appointments.view",
  "spa.appointments.manage",
  "spa.retail.view",
  "spa.retail.manage",
  "gym.dashboard.view",
  "gym.plans.view",
  "gym.plans.manage",
  "gym.members.view",
  "gym.members.manage",
  "gym.trainers.view",
  "gym.trainers.manage",
  "gym.fitnessAreas.view",
  "gym.fitnessAreas.manage",
  "gym.equipment.view",
  "gym.equipment.manage",
  "gym.classes.view",
  "gym.classes.manage",
  "gym.attendance.view",
  "gym.attendance.manage",
  "gym.personalTraining.view",
  "gym.personalTraining.manage",
  "gym.retail.view",
  "gym.retail.manage",
  "conferenceEvents.dashboard.view",
  "conferenceEvents.venues.view",
  "conferenceEvents.venues.manage",
  "conferenceEvents.bookings.view",
  "conferenceEvents.bookings.manage",
  "coffeeShop.dashboard.view",
  "coffeeShop.counters.view",
  "coffeeShop.counters.manage",
  "coffeeShop.seatingAreas.view",
  "coffeeShop.seatingAreas.manage",
  "coffeeShop.menu.view",
  "coffeeShop.menu.manage",
  "coffeeShop.modifiers.view",
  "coffeeShop.modifiers.manage",
  "coffeeShop.orders.view",
  "coffeeShop.orders.manage",
  "coffeeShop.orders.take",
  "coffeeShop.orders.settle",
  "coffeeShop.pos.void",
  "coffeeShop.pos.refund",
  "coffeeShop.pos.discount",
  "bar.dashboard.view",
  "bar.areas.view",
  "bar.areas.manage",
  "bar.seating.view",
  "bar.seating.manage",
  "bar.drinks.view",
  "bar.drinks.manage",
  "bar.modifiers.view",
  "bar.modifiers.manage",
  "bar.orders.view",
  "bar.orders.manage",
  "bar.orders.take",
  "bar.orders.settle",
  "bar.orders.takeOwn",
  "bar.orders.progress",
  "bar.pos.void",
  "bar.pos.refund",
  "bar.pos.discount",
  "laundryServices.dashboard.view",
  "laundryServices.services.view",
  "laundryServices.services.manage",
  "laundryServices.orders.view",
  "laundryServices.orders.manage",
  "poolRecreation.dashboard.view",
  "poolRecreation.areas.view",
  "poolRecreation.areas.manage",
  "poolRecreation.activities.view",
  "poolRecreation.activities.manage",
  "poolRecreation.instructors.view",
  "poolRecreation.instructors.manage",
  "poolRecreation.rentals.view",
  "poolRecreation.rentals.manage",
  "poolRecreation.bookings.view",
  "poolRecreation.bookings.manage",
  "transportation.dashboard.view",
  "transportation.vehicles.view",
  "transportation.vehicles.manage",
  "transportation.drivers.view",
  "transportation.drivers.manage",
  "transportation.services.view",
  "transportation.services.manage",
  "transportation.locations.view",
  "transportation.locations.manage",
  "transportation.bookings.view",
  "transportation.bookings.manage",
  // WP-8A1 (backend authorization hardening) — kept in sync with the
  // backend catalog so the Owner's permission grid can grant them.
  "accommodation.reservations.view",
  "accommodation.payments.refund",
  "guests.view",
  "guests.manage",
  "payments.refund",
  // WP-8B — read the audit log (server-scoped to the holder's branch).
  "audit.view",
  // P2 Package 1 — Accommodation configuration and occupancy keys (each
  // implied by the legacy key that already gated the same power).
  "accommodation.models.configure",
  "accommodation.inventory.manage",
  "accommodation.availability.view",
  "accommodation.holds.manage",
  "accommodation.blocks.manage",
] as const;

export type Resource = (typeof RESOURCES)[number];

const FLAT_RESOURCE_LABELS: Record<string, string> = {
  accounting: "Accounting",
  automation: "Automation rules",
  business_units_manage: "Business Units: install & configure",
  channels: "OTA Channels",
  concierge: "Concierge",
  facilities_manage: "Facilities: manage",
  facilities_book: "Facilities: book",
  finance: "Finance overview",
  guest_services: "Guest requests (housekeeping/concierge)",
  guest_requests_queue: "Guest Requests: cross-department queue",
  housekeeping: "Housekeeping: clean rooms",
  housekeeping_assign: "Housekeeping: assign tasks",
  inventory_report: "Inventory: log usage",
  inventory_manage: "Inventory: items, stock & reorder",
  kitchen_menu: "Kitchen: manage menu",
  kitchen_orders: "Kitchen: place orders",
  kitchen_manage: "Kitchen: run the kitchen board",
  laundry_request: "Laundry: request",
  laundry_manage: "Laundry: run the laundry board",
  lost_found_report: "Lost & Found: log an item",
  lost_found_manage: "Lost & Found: resolve claims",
  maintenance_report: "Maintenance: report issues",
  maintenance_manage: "Maintenance: assign & resolve",
  media: "Photo uploads",
  payments: "Payments",
  properties: "Properties & rooms",
  reports: "Reports",
  reservations: "Reservations & front desk",
  security: "Security: view & resolve",
  security_create: "Security: log entries",
  settings: "Settings",
  staff: "Staff accounts",
  staff_activity: "Staff activity log",
  suppliers: "Suppliers",
};

// Dot-namespaced Business Unit resources (restaurant.menu.view, etc.)
// are auto-labeled from their own segments instead of ~140 hand-written
// strings — "<Business Unit> — <Area> (<tier>)". A camelCase segment
// like diningAreas/treatmentRooms/fitnessAreas splits into title-cased
// words; the handful of irregular Business Unit names (coffeeShop,
// conferenceEvents, poolRecreation, laundryServices) get an explicit
// display name since a plain camelCase split would read worse ("Coffee
// Shop" not "CoffeeShop").
const BUSINESS_UNIT_DISPLAY_NAMES: Record<string, string> = {
  restaurant: "Restaurant",
  spa: "Spa",
  gym: "Gym",
  bar: "Bar",
  coffeeShop: "Coffee Shop",
  conferenceEvents: "Conference & Events",
  laundryServices: "Laundry Services",
  poolRecreation: "Pool & Recreation",
  transportation: "Transportation",
};

function splitCamelCase(segment: string): string {
  return segment
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^./, (c) => c.toUpperCase());
}

// WP-8A1 — explicit labels: two-segment keys (guests.view) don't fit the
// "<unit>.<area>.<tier>" auto-label pattern below.
const WP8A1_RESOURCE_LABELS: Record<string, string> = {
  "accommodation.reservations.view": "Reservations: view guest bookings",
  "accommodation.payments.refund": "Accommodation: execute refunds",
  "guests.view": "Guests: view profiles",
  "guests.manage": "Guests: create & edit profiles",
  "payments.refund": "Payments: execute refunds (all business units)",
  // WP-8B
  "audit.view": "Audit log: view (own branch; Owner sees all)",
  // P2 Package 1
  "accommodation.models.configure": "Accommodation: configure operating models & unit eligibility",
  "accommodation.inventory.manage": "Accommodation: manage units & buildings",
  "accommodation.availability.view": "Accommodation: view availability (no guest details)",
  "accommodation.holds.manage": "Accommodation: place & release holds",
  "accommodation.blocks.manage": "Accommodation: manage maintenance / owner blocks",
};

function labelForResource(resource: string): string {
  if (WP8A1_RESOURCE_LABELS[resource]) return WP8A1_RESOURCE_LABELS[resource];
  if (!resource.includes(".")) return FLAT_RESOURCE_LABELS[resource] ?? resource;
  const [unit, area, tier] = resource.split(".");
  const unitName = BUSINESS_UNIT_DISPLAY_NAMES[unit] ?? splitCamelCase(unit);
  return `${unitName}: ${splitCamelCase(area)} (${tier})`;
}

export const RESOURCE_LABELS: Record<Resource, string> = Object.fromEntries(
  RESOURCES.map((resource) => [resource, labelForResource(resource)]),
) as Record<Resource, string>;

// Labels for any key, including keys the backend catalog knows about but
// this hand-maintained list does not (it falls back to the same
// auto-labelling rules instead of showing nothing).
export function resourceLabel(resource: string): string {
  return (RESOURCE_LABELS as Record<string, string>)[resource] ?? labelForResource(resource);
}

// WP-8A2 — role keys are data (system AND custom roles), not a fixed
// 7-value union: the grid lists whatever roles this organization has.
export type PermissionRole = string;

export interface RolePermissionGridEntry {
  role: PermissionRole;
  resources: { resource: Resource; granted: boolean }[];
}

export function getPermissionGrid() {
  return api.get<RolePermissionGridEntry[]>("/role-permissions");
}

export function setRoleResources(role: PermissionRole, resources: string[]) {
  return api.put<RolePermissionGridEntry[]>("/role-permissions", { role, resources });
}

export function getMyPermissions() {
  return api.get<{ resources: Resource[] }>("/my-permissions");
}

// WP-8A2 — the backend-served catalog (GET /permissions/catalog): the
// resource list, the legacy implication rules and the caller's OWN
// explicit / effective / implied authority. Drives the capability layer
// (hooks/use-capabilities.ts); see lib/capabilities/model.ts.
export type { PermissionCatalogResponse };

export function getPermissionCatalog() {
  return api.get<PermissionCatalogResponse>("/permissions/catalog");
}

// WP-8A2 — Owner-only (GET /permissions/catalog/roles): every configurable
// role, system and custom, with explicit/effective/implied grants, plus
// Business Unit availability for marking keys that currently do nothing.
export interface RoleAuthorityEntry {
  key: string;
  name: string;
  isSystem: boolean;
  scope: "PLATFORM" | "ORGANIZATION" | "BUSINESS_UNIT";
  businessUnitId: string | null;
  // P1 — logins currently holding this role (server-counted).
  assignedUsers?: number;
  explicit: string[];
  effective: string[];
  impliedBy: Record<string, string[][]>;
}

export interface BusinessUnitAvailability {
  id: string;
  name: string;
  installedAnywhere: boolean;
  entitled: boolean;
}

export interface RoleCatalogResponse {
  roles: RoleAuthorityEntry[];
  businessUnits: BusinessUnitAvailability[];
}

export function getRoleCatalog() {
  return api.get<RoleCatalogResponse>("/permissions/catalog/roles");
}

// Every role in this organization (GET /roles — readable by any staff
// member). Used to offer custom roles in the grant-access dialog; the
// backend's grant ceiling still decides whether a grant is allowed.
export interface TenantRole {
  key: string;
  name: string;
  isSystem: boolean;
  bypassesPermissionChecks: boolean;
}

export function listRoles() {
  return api.get<TenantRole[]>("/roles");
}

// P1 (Owner workspace) — custom-role administration. All Owner-only on
// the server (requireRole("OWNER")); these calls are offered only to the
// Owner in the UI, and the server's refusal message is always shown.
// Only ORGANIZATION scope is offered: Role.scope / businessUnitId are
// stored but NOT enforced (PF-03), so the UI must not promise unit-only
// isolation it cannot deliver.
export function createRole(input: { key: string; name: string }) {
  return api.post<TenantRole>("/roles", { ...input, scope: "ORGANIZATION" });
}

export function renameRole(key: string, name: string) {
  return api.patch<TenantRole>(`/roles/${encodeURIComponent(key)}`, { name });
}

export function deleteRole(key: string) {
  return api.delete<void>(`/roles/${encodeURIComponent(key)}`);
}
