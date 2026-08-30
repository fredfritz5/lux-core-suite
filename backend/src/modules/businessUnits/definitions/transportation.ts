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
// OUT_OF_SERVICE. EPIC 1 gap-closure — ASSIGNED/IN_TRIP are now really
// driven by the booking lifecycle (transferBookingService.assignBooking/
// syncVehicleStatus), not just the standalone manual status endpoint;
// the manual endpoint still exists for MAINTENANCE/OUT_OF_SERVICE, which
// nothing else drives.
//
// TransferService.pickupLocationId/dropoffLocationId are both
// nullable — a charter service has no fixed route — matching
// PoolActivity.poolId's nullable-FK precedent. A TransferLocation
// (e.g. "JKIA Airport") can be referenced as either a pickup or a
// dropoff point depending on trip direction, not locked to one.
//
// EPIC 1 gap-closure — the full REQUESTED..PAID dispatch lifecycle,
// driver-to-Staff linking, room-charge, and Guest Portal booking are
// all real now (see transferBookingService.ts and the guest routes in
// guestPortalRoutes.ts).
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
    { label: "Reports", to: "/dashboard/transportation/reports", icon: "Receipt", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "reports" },
    // EPIC1 gap-closure (user feedback, 2026-08-30) — same shared-panel
    // pattern as Accommodation/Restaurant (see accommodation.ts's
    // comments). Distinct from the cross-BU rollups (kept, unchanged).
    { label: "Inventory", to: "/dashboard/transportation/inventory", icon: "Boxes", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "inventory_report" },
    { label: "Staff", to: "/dashboard/transportation/staff", icon: "Users", section: "Business Units", roles: ["OWNER", "GM"], resource: "staff" },
    { label: "Finance", to: "/dashboard/transportation/finance", icon: "PiggyBank", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "accounting" },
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
  // FULL, not READONLY — the guest routes resolve propertyId from
  // getActiveReservation (requires CHECKED_IN), same reasoning as
  // Conference & Events'/Gym's customerPortal entries.
  customerPortal: [{ label: "Airport Transfers", to: "/account/transportation", icon: "Truck", requiredAccessLevel: "FULL" }],
  subscription: { tier: "addon", requiresSubscription: true },
  order: 10,
};
