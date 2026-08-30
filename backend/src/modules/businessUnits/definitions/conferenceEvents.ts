import conferenceEventsRoutes from "../../conferenceEvents/conferenceEventsRoutes.js";
import conferenceBookingRoutes from "../../conferenceEvents/conferenceBookingRoutes.js";
import { gateRouter } from "../businessUnitMiddleware.js";
import type { BusinessUnitDefinition } from "../businessUnitContract.js";

// EPIC 5 Phase 1 — replicates the Restaurant/Spa/Gym Business Unit pattern.
// Deliberately standalone-capable: every model in
// conferenceEventsService.ts is tenantId-only, no propertyId, no
// dependency on Accommodation.
//
// EPIC 1 gap-closure — the booking engine is real now (a full
// INQUIRY→QUOTED→TENTATIVE→CONFIRMED→IN_PROGRESS→COMPLETED→PAID
// lifecycle, since a quotation is not automatically a confirmed
// booking), and Guest Portal enquiry submission is wired below.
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
    { label: "Reports", to: "/dashboard/conference-events/reports", icon: "Receipt", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "reports" },
    // EPIC1 gap-closure (user feedback, 2026-08-30) — same shared-panel
    // pattern as Accommodation/Restaurant (see accommodation.ts's
    // comments). Distinct from the cross-BU rollups (kept, unchanged).
    { label: "Inventory", to: "/dashboard/conference-events/inventory", icon: "Boxes", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "inventory_report" },
    { label: "Staff", to: "/dashboard/conference-events/staff", icon: "Users", section: "Business Units", roles: ["OWNER", "GM"], resource: "staff" },
    { label: "Finance", to: "/dashboard/conference-events/finance", icon: "PiggyBank", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "accounting" },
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
  // FULL, not READONLY — the guest routes below resolve propertyId from
  // getActiveReservation, which requires CHECKED_IN (same gate Room
  // Service/Laundry/Concierge use), so a not-yet-checked-in guest
  // couldn't actually use this even if the nav link were visible.
  customerPortal: [{ label: "Events", to: "/account/conference", icon: "CalendarRange", requiredAccessLevel: "FULL" }],
  subscription: { tier: "addon", requiresSubscription: true },
  order: 7,
};
