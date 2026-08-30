import laundryServiceRoutes from "../../laundryServices/laundryServiceRoutes.js";
import laundryOrderRoutes from "../../laundryServices/laundryOrderRoutes.js";
import { gateRouter } from "../businessUnitMiddleware.js";
import type { BusinessUnitDefinition } from "../businessUnitContract.js";

// EPIC 8 Phase 1 — another Business Unit built with no pre-existing
// placeholder to convert (same situation as Bar & Lounge, EPIC 7).
// Namespaced "laundry_services" (not "laundry") because an older,
// ungated LaundryRequest module used to occupy that name — EPIC 1
// retired it (see below), but the id/route/resource prefix are kept
// distinct rather than renamed, to avoid unnecessary churn.
//
// Every model in laundryServiceService.ts/laundryOrderService.ts is
// tenantId-only except LaundryOrder itself (propertyId-scoped, since it
// carries real per-property operational state). No FacilityType
// collision exists for laundry in the pre-existing generic Facility
// system, and InventoryDepartment.LAUNDRY is an unrelated internal enum
// (which department consumed stock) with no bearing on this unit.
//
// EPIC 1 gap-closure — per explicit user instruction, this is now the
// one real Laundry system: a full production order/pipeline (see
// laundryOrderService.ts — LaundryOrder/LaundryOrderItem, the real
// Received->Inspection->Sorting->Washing->Drying->Ironing->Folding->
// Quality Check->Ready->Collected/Delivered workflow, room-charge,
// M-Pesa, Guest Portal booking). The old ungated `laundry` module
// (LaundryRequest) is retired from reachability — its table and
// historical rows are left untouched, no data migrated into this model.
export const laundryServicesBusinessUnit: BusinessUnitDefinition = {
  id: "laundry_services",
  name: "Laundry Services",
  description: "A real production pipeline — catalog, orders, pricing, and turnaround times — for organizations that offer laundry as a paid service, with or without Accommodation.",
  icon: "Shirt",
  navigation: [
    { label: "Dashboard", to: "/dashboard/laundry-services", icon: "LayoutDashboard", section: "Business Units", roles: ["OWNER", "GM"], resource: "laundryServices.dashboard.view" },
    { label: "Orders", to: "/dashboard/laundry-services/orders", icon: "Shirt", section: "Business Units", roles: ["OWNER", "GM"], resource: "laundryServices.orders.view" },
    { label: "Services", to: "/dashboard/laundry-services/services", icon: "Tags", section: "Business Units", roles: ["OWNER", "GM"], resource: "laundryServices.services.view" },
    { label: "Service Categories", to: "/dashboard/laundry-services/categories", icon: "Tags", section: "Business Units", roles: ["OWNER", "GM"], resource: "laundryServices.services.view" },
    { label: "Reports", to: "/dashboard/laundry-services/reports", icon: "Receipt", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "reports" },
    // EPIC1 gap-closure (user feedback, 2026-08-30) — same shared-panel
    // pattern as Accommodation/Restaurant (see accommodation.ts's
    // comments). Distinct from the cross-BU rollups (kept, unchanged).
    // LAUNDRY is a real, relevant role here (unlike most other units'
    // Inventory pages, which have no dedicated operational role).
    { label: "Inventory", to: "/dashboard/laundry-services/inventory", icon: "Boxes", section: "Business Units", roles: ["OWNER", "GM", "LAUNDRY", "ACCOUNTING"], resource: "inventory_report" },
    { label: "Staff", to: "/dashboard/laundry-services/staff", icon: "Users", section: "Business Units", roles: ["OWNER", "GM"], resource: "staff" },
    { label: "Finance", to: "/dashboard/laundry-services/finance", icon: "PiggyBank", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "accounting" },
    { label: "Settings", to: "/dashboard/laundry-services/settings", icon: "Settings", section: "Business Units", roles: ["OWNER", "GM"], resource: "business_units_manage" },
  ],
  resources: [
    { key: "laundryServices.dashboard.view", label: "Laundry Services — dashboard", tier: "view" },
    { key: "laundryServices.services.view", label: "Laundry Services — catalog (view)", tier: "view" },
    { key: "laundryServices.services.manage", label: "Laundry Services — catalog (manage)", tier: "manage" },
    { key: "laundryServices.orders.view", label: "Laundry Services — orders (view)", tier: "view" },
    { key: "laundryServices.orders.manage", label: "Laundry Services — orders (manage)", tier: "manage" },
  ],
  routers: [gateRouter("laundry_services", laundryServiceRoutes), gateRouter("laundry_services", laundryOrderRoutes)],
  // FULL, not READONLY — the guest routes resolve propertyId from
  // getActiveReservation (requires CHECKED_IN), same reasoning as every
  // other guest-transactional BU's customerPortal entry this session.
  customerPortal: [{ label: "Laundry", to: "/account/laundry-services", icon: "Shirt", requiredAccessLevel: "FULL" }],
  subscription: { tier: "addon", requiresSubscription: true },
  order: 8,
};
