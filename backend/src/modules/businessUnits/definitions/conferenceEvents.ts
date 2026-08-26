import conferenceEventsRoutes from "../../conferenceEvents/conferenceEventsRoutes.js";
import conferenceBookingRoutes from "../../conferenceEvents/conferenceBookingRoutes.js";
import { gateRouter } from "../businessUnitMiddleware.js";
import type { BusinessUnitDefinition } from "../businessUnitContract.js";

// EPIC 5 Phase 1 — replicates the Restaurant/Spa/Gym Business Unit pattern.
// Deliberately standalone-capable: every model in
// conferenceEventsService.ts is tenantId-only, no propertyId, no
// dependency on Accommodation.
//
// Phase 1 scope is genuinely narrow — venues and their seating
// configurations only. No booking engine, no double-booking logic, no
// operational event workspace, no POS, no AV/resource management, no
// Guest Portal integration yet — all later phases (2-7). customerPortal
// stays empty this phase.
//
// Not to be confused with the pre-existing, unrelated
// FacilityType.CONFERENCE_ROOM / Facility / FacilityBooking system
// (propertyId-scoped, guest-bookable) — left untouched by this Business
// Unit entirely.
export const conferenceEventsBusinessUnit: BusinessUnitDefinition = {
  id: "conference_events",
  name: "Conference & Events",
  description: "Venues and seating configurations for organizations that run conferences or events — with or without Accommodation.",
  icon: "CalendarRange",
  navigation: [
    { label: "Dashboard", to: "/dashboard/conference-events", icon: "LayoutDashboard", section: "Business Units", roles: ["OWNER", "GM"], resource: "conferenceEvents.dashboard.view" },
    { label: "Venues", to: "/dashboard/conference-events/venues", icon: "CalendarRange", section: "Business Units", roles: ["OWNER", "GM"], resource: "conferenceEvents.venues.view" },
    { label: "Bookings", to: "/dashboard/conference-events/bookings", icon: "CalendarCheck", section: "Business Units", roles: ["OWNER", "GM"], resource: "conferenceEvents.bookings.view" },
    { label: "Settings", to: "/dashboard/conference-events/settings", icon: "Settings", section: "Business Units", roles: ["OWNER", "GM"], resource: "business_units_manage" },
  ],
  resources: [
    { key: "conferenceEvents.dashboard.view", label: "Conference & Events — dashboard", tier: "view" },
    { key: "conferenceEvents.venues.view", label: "Conference & Events — venues (view)", tier: "view" },
    { key: "conferenceEvents.venues.manage", label: "Conference & Events — venues (manage)", tier: "manage" },
    { key: "conferenceEvents.bookings.view", label: "Conference & Events — bookings (view)", tier: "view" },
    { key: "conferenceEvents.bookings.manage", label: "Conference & Events — bookings (manage)", tier: "manage" },
  ],
  routers: [gateRouter("conference_events", conferenceEventsRoutes), gateRouter("conference_events", conferenceBookingRoutes)],
  customerPortal: [],
  subscription: { tier: "addon", requiresSubscription: true },
  order: 7,
};
