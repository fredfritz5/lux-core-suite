import laundryServiceRoutes from "../../laundryServices/laundryServiceRoutes.js";
import { gateRouter } from "../businessUnitMiddleware.js";
import type { BusinessUnitDefinition } from "../businessUnitContract.js";

// EPIC 8 Phase 1 — another Business Unit built with no pre-existing
// placeholder to convert (same situation as Bar & Lounge, EPIC 7):
// confirmed via Glob/Grep that no definitions/laundryServices.ts, no
// registry.ts entry, and no dashboard.laundry-services.* route existed
// before this build.
//
// This unit is deliberately namespaced "laundry_services" — not
// "laundry" — because a genuinely separate, pre-existing Laundry system
// already occupies that name: LaundryRequest (guest room-pickup requests
// tied to a reservation/room, its own REQUESTED→IN_PROGRESS→READY→
// DELIVERED lifecycle, free-text itemsDescription, no service catalog),
// living at routes /laundry-requests/*, resources laundry_request/
// laundry_manage, and nav entry "Laundry" → /dashboard/laundry. That
// system is left completely untouched — same unmerged-coexistence
// pattern as Restaurant/Kitchen (EPIC 2), except here the plain names
// would have collided, so id/route/resource prefix are all deliberately
// different: id "laundry_services", routes /dashboard/laundry-services,
// resources laundryServices.*.
//
// Every model in laundryServiceService.ts is tenantId-only, no
// propertyId, no dependency on Accommodation. No FacilityType collision
// exists for laundry in the pre-existing generic Facility system, and
// InventoryDepartment.LAUNDRY is an unrelated internal enum (which
// department consumed stock) with no bearing on this unit.
//
// Phase 1 is a service catalog only: categories → services with price
// and turnaroundHours (the one genuinely new field this Epic
// introduces). No physical-space model, no photos (not showcase-
// relevant the way a cocktail or treatment is) — see this unit's plan
// for the full reasoning. No pickup/order flow, no Guest Portal
// exposure yet — later phases. customerPortal stays empty this phase.
export const laundryServicesBusinessUnit: BusinessUnitDefinition = {
  id: "laundry_services",
  name: "Laundry Services",
  description: "A service catalog — categories, services, pricing, and turnaround times — for organizations that offer laundry as a paid service, with or without Accommodation.",
  icon: "Shirt",
  navigation: [
    { label: "Dashboard", to: "/dashboard/laundry-services", icon: "LayoutDashboard", section: "Business Units", roles: ["OWNER", "GM"], resource: "laundryServices.dashboard.view" },
    { label: "Services", to: "/dashboard/laundry-services/services", icon: "Shirt", section: "Business Units", roles: ["OWNER", "GM"], resource: "laundryServices.services.view" },
    { label: "Service Categories", to: "/dashboard/laundry-services/categories", icon: "Tags", section: "Business Units", roles: ["OWNER", "GM"], resource: "laundryServices.services.view" },
    { label: "Settings", to: "/dashboard/laundry-services/settings", icon: "Settings", section: "Business Units", roles: ["OWNER", "GM"], resource: "business_units_manage" },
  ],
  resources: [
    { key: "laundryServices.dashboard.view", label: "Laundry Services — dashboard", tier: "view" },
    { key: "laundryServices.services.view", label: "Laundry Services — catalog (view)", tier: "view" },
    { key: "laundryServices.services.manage", label: "Laundry Services — catalog (manage)", tier: "manage" },
  ],
  routers: [gateRouter("laundry_services", laundryServiceRoutes)],
  customerPortal: [],
  subscription: { tier: "addon", requiresSubscription: true },
  order: 8,
};
