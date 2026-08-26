import transportationVehicleRoutes from "../../transportation/transportationVehicleRoutes.js";
import transportationDriverRoutes from "../../transportation/transportationDriverRoutes.js";
import transportationServiceRoutes from "../../transportation/transportationServiceRoutes.js";
import transportationLocationRoutes from "../../transportation/transportationLocationRoutes.js";
import transferBookingRoutes from "../../transportation/transferBookingRoutes.js";
import { gateRouter } from "../businessUnitMiddleware.js";
import type { BusinessUnitDefinition } from "../businessUnitContract.js";

// EPIC 10 Phase 1 — the final Business Unit in the 10-Epic roadmap.
// Another unit built with no pre-existing placeholder to convert (same
// situation as Bar & Lounge, Laundry Services, and Pool & Recreation
// before it): confirmed via case-insensitive search that no "vehicle",
// "driver", "transfer", or "transport" reference existed anywhere in
// schema.prisma or role-nav.tsx before this build.
//
// Every model in transportationVehicleService.ts/
// transportationDriverService.ts/transportationServiceService.ts/
// transportationLocationService.ts is tenantId-only, no propertyId, no
// dependency on Accommodation.
//
// Vehicle.status is this codebase's second real state-machine guard
// (GymMember was the first) — AVAILABLE/ASSIGNED/IN_TRIP/MAINTENANCE/
// OUT_OF_SERVICE, transitioned only via the dedicated
// PATCH /transportation/vehicles/:id/status endpoint, never via the
// general update route. Nothing automatically drives ASSIGNED/IN_TRIP
// yet — no booking+dispatch engine exists until Phase 2, so every
// transition this phase is an explicit admin action.
//
// TransferService.pickupLocationId/dropoffLocationId are both
// nullable — a charter service has no fixed route — matching
// PoolActivity.poolId's nullable-FK precedent. A TransferLocation
// (e.g. "JKIA Airport") can be referenced as either a pickup or a
// dropoff point depending on trip direction, not locked to one.
//
// No booking+dispatch engine, no POS, no vehicle/driver maintenance
// ops, no Guest Portal exposure yet — all later phases (2-7).
// customerPortal stays empty this phase.
export const transportationBusinessUnit: BusinessUnitDefinition = {
  id: "transportation",
  name: "Airport Transfers & Transportation",
  description: "Vehicles, drivers, transfer services and pricing, and pickup/drop-off/airport locations for organizations that run transfers — with or without Accommodation.",
  icon: "Truck",
  navigation: [
    { label: "Dashboard", to: "/dashboard/transportation", icon: "LayoutDashboard", section: "Business Units", roles: ["OWNER", "GM"], resource: "transportation.dashboard.view" },
    { label: "Vehicles", to: "/dashboard/transportation/vehicles", icon: "Truck", section: "Business Units", roles: ["OWNER", "GM"], resource: "transportation.vehicles.view" },
    { label: "Drivers", to: "/dashboard/transportation/drivers", icon: "Users", section: "Business Units", roles: ["OWNER", "GM"], resource: "transportation.drivers.view" },
    { label: "Service Categories", to: "/dashboard/transportation/service-categories", icon: "Tags", section: "Business Units", roles: ["OWNER", "GM"], resource: "transportation.services.view" },
    { label: "Services", to: "/dashboard/transportation/services", icon: "Route", section: "Business Units", roles: ["OWNER", "GM"], resource: "transportation.services.view" },
    { label: "Locations", to: "/dashboard/transportation/locations", icon: "MapPin", section: "Business Units", roles: ["OWNER", "GM"], resource: "transportation.locations.view" },
    { label: "Bookings", to: "/dashboard/transportation/bookings", icon: "Receipt", section: "Business Units", roles: ["OWNER", "GM"], resource: "transportation.bookings.view" },
    { label: "Settings", to: "/dashboard/transportation/settings", icon: "Settings", section: "Business Units", roles: ["OWNER", "GM"], resource: "business_units_manage" },
  ],
  resources: [
    { key: "transportation.dashboard.view", label: "Transportation — dashboard", tier: "view" },
    { key: "transportation.vehicles.view", label: "Transportation — vehicles (view)", tier: "view" },
    { key: "transportation.vehicles.manage", label: "Transportation — vehicles (manage)", tier: "manage" },
    { key: "transportation.drivers.view", label: "Transportation — drivers (view)", tier: "view" },
    { key: "transportation.drivers.manage", label: "Transportation — drivers (manage)", tier: "manage" },
    { key: "transportation.services.view", label: "Transportation — services (view)", tier: "view" },
    { key: "transportation.services.manage", label: "Transportation — services (manage)", tier: "manage" },
    { key: "transportation.locations.view", label: "Transportation — locations (view)", tier: "view" },
    { key: "transportation.locations.manage", label: "Transportation — locations (manage)", tier: "manage" },
    { key: "transportation.bookings.view", label: "Transportation — bookings (view)", tier: "view" },
    { key: "transportation.bookings.manage", label: "Transportation — bookings (manage)", tier: "manage" },
  ],
  routers: [
    gateRouter("transportation", transportationVehicleRoutes),
    gateRouter("transportation", transportationDriverRoutes),
    gateRouter("transportation", transportationServiceRoutes),
    gateRouter("transportation", transportationLocationRoutes),
    gateRouter("transportation", transferBookingRoutes),
  ],
  customerPortal: [],
  subscription: { tier: "addon", requiresSubscription: true },
  order: 10,
};
