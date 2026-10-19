import { RESOURCES, type Resource } from "@/lib/api/permissions";

// EPIC1 gap-closure (user feedback, 2026-08-30) — "staff permissions need
// to be well defined for each business unit." The permission catalog
// itself stays one flat, tenant-wide list (see permissions.ts) — this
// just answers "which of those resources does this Business Unit's own
// Permissions page show," so a GM configuring Restaurant's access isn't
// scrolling through Spa/Gym/Transportation toggles too.
//
// Dot-namespaced Business Units (added from Restaurant/EPIC 2 Phase 1
// onward) are matched by their own prefix. Accommodation predates that
// convention — its resources are flat, legacy snake_case keys shared
// with the platform-level catalog (reservations, housekeeping, ...), so
// it's a curated explicit list instead of a prefix.
//
// Resources genuinely shared across every Business Unit's own per-BU
// page (staff, finance/accounting, inventory_report/inventory_manage,
// suppliers, reports) are NOT included in any unit's list below — they
// stay tenant-wide grants on the master Staff Permissions page. A real
// per-BU split of those (e.g. "accommodation.staff.manage" distinct from
// "restaurant.staff.manage") would mean adding new resource keys and
// rewiring every requirePermission() call site across ~10 Business
// Units — a genuinely separate, larger piece of work, not attempted in
// this pass.
// Keys here are each Business Unit's real businessUnitId (its
// BusinessUnitDefinition.id — the exact string stored on
// Payment.businessUnitId/InventoryItem.businessUnitId/etc, snake_case
// for the multi-word units), NOT the camelCase prefix the permission
// catalog happens to use for that same unit's resource keys — those are
// two independent naming choices that only coincide for the
// single-word units (restaurant, spa, gym, bar, transportation).
const BUSINESS_UNIT_PREFIXES: Record<string, string> = {
  restaurant: "restaurant.",
  spa: "spa.",
  gym: "gym.",
  bar: "bar.",
  conference_events: "conferenceEvents.",
  coffee_shop: "coffeeShop.",
  laundry_services: "laundryServices.",
  pool_recreation: "poolRecreation.",
  transportation: "transportation.",
};

const ACCOMMODATION_RESOURCES: Resource[] = [
  "reservations",
  "properties",
  "channels",
  "concierge",
  "housekeeping",
  "housekeeping_assign",
  "guest_services",
  "guest_requests_queue",
  "lost_found_report",
  "lost_found_manage",
  "maintenance_report",
  "maintenance_manage",
  // WP-8A1 action-level keys (WP-8A2: listed here so the Accommodation
  // permissions panel shows them, including when they are only implied).
  "accommodation.reservations.view",
  "accommodation.payments.refund",
  "guests.view",
  "guests.manage",
  // P2 Package 1 — Accommodation configuration and occupancy keys.
  "accommodation.models.configure",
  "accommodation.inventory.manage",
  "accommodation.availability.view",
  "accommodation.holds.manage",
  "accommodation.blocks.manage",
];

export function resourcesForBusinessUnit(businessUnitId: string): Resource[] {
  if (businessUnitId === "accommodation") return ACCOMMODATION_RESOURCES;
  const prefix = BUSINESS_UNIT_PREFIXES[businessUnitId];
  if (!prefix) return [];
  return RESOURCES.filter((r) => r.startsWith(prefix));
}
