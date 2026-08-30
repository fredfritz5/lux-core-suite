import poolAreaRoutes from "../../poolRecreation/poolAreaRoutes.js";
import poolActivityRoutes from "../../poolRecreation/poolActivityRoutes.js";
import poolInstructorRoutes from "../../poolRecreation/poolInstructorRoutes.js";
import poolRentalRoutes from "../../poolRecreation/poolRentalRoutes.js";
import poolBookingRoutes from "../../poolRecreation/poolBookingRoutes.js";
import { gateRouter } from "../businessUnitMiddleware.js";
import type { BusinessUnitDefinition } from "../businessUnitContract.js";

// EPIC 9 Phase 1 — another Business Unit built with no pre-existing
// placeholder to convert (same situation as Bar & Lounge, EPIC 7, and
// Laundry Services, EPIC 8): confirmed via Glob/Grep that no
// definitions/poolRecreation.ts, no registry.ts entry, and no
// dashboard.pool-recreation.* route existed before this build.
//
// Deliberately NOT reduced to a Facility-booking module — this unit's
// own tables (pools, activity catalog, instructors, cabanas, loungers,
// equipment) are the source of truth, with no capacity-controlled
// booking/check-in/waitlist engine yet (that's Phase 2). Not to be
// confused with the pre-existing, unrelated FacilityType.POOL /
// Facility / FacilityBooking system (propertyId-scoped, guest-bookable)
// — left untouched entirely, same non-collision as Gym/Spa/Conference &
// Events before it.
//
// Every model in poolAreaService.ts/poolActivityService.ts/
// poolInstructorService.ts/poolRentalService.ts is tenantId-only, no
// propertyId, no dependency on Accommodation.
//
// PoolActivity.poolId and PoolEquipmentItem.poolId are both nullable —
// a day pass or a piece of loanable gear isn't tied to one physical
// pool's deck — matching GymEquipment's nullable fitnessAreaId
// precedent. PoolCabana/PoolLounger require a poolId, since they're
// physically sited furniture (Pool's own version of Bar's table/seat
// split — see poolAreaService.ts's PoolAreaHasContentError for why all
// four child types block their pool's deletion).
//
// EPIC 1 gap-closure — the booking engine, POS (incl. M-Pesa), and Guest
// Portal exposure are all real now (see poolBookingService.ts and the
// guest routes in guestPortalRoutes.ts). PoolBookingItemKind gained
// EQUIPMENT and ACTIVITY lines gained a real scheduledTime/endsAt
// session window with application-level capacity enforcement.
export const poolRecreationBusinessUnit: BusinessUnitDefinition = {
  id: "pool_recreation",
  name: "Pool & Recreation",
  description: "Pools, activities (sessions, day passes, lessons), instructors, cabanas, loungers, and equipment for organizations that run a pool or recreation area — with or without Accommodation.",
  icon: "Waves",
  navigation: [
    { label: "Dashboard", to: "/dashboard/pool-recreation", icon: "LayoutDashboard", section: "Business Units", roles: ["OWNER", "GM"], resource: "poolRecreation.dashboard.view" },
    { label: "Pools", to: "/dashboard/pool-recreation/areas", icon: "Waves", section: "Business Units", roles: ["OWNER", "GM"], resource: "poolRecreation.areas.view" },
    { label: "Activity Categories", to: "/dashboard/pool-recreation/activity-categories", icon: "Tags", section: "Business Units", roles: ["OWNER", "GM"], resource: "poolRecreation.activities.view" },
    { label: "Activities", to: "/dashboard/pool-recreation/activities", icon: "CalendarRange", section: "Business Units", roles: ["OWNER", "GM"], resource: "poolRecreation.activities.view" },
    { label: "Instructors", to: "/dashboard/pool-recreation/instructors", icon: "Users", section: "Business Units", roles: ["OWNER", "GM"], resource: "poolRecreation.instructors.view" },
    { label: "Rentals", to: "/dashboard/pool-recreation/rentals", icon: "Armchair", section: "Business Units", roles: ["OWNER", "GM"], resource: "poolRecreation.rentals.view" },
    { label: "Bookings", to: "/dashboard/pool-recreation/bookings", icon: "Receipt", section: "Business Units", roles: ["OWNER", "GM"], resource: "poolRecreation.bookings.view" },
    { label: "Reports", to: "/dashboard/pool-recreation/reports", icon: "Receipt", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "reports" },
    // EPIC1 gap-closure (user feedback, 2026-08-30) — same shared-panel
    // pattern as Accommodation/Restaurant (see accommodation.ts's
    // comments). Distinct from the cross-BU rollups (kept, unchanged).
    { label: "Inventory", to: "/dashboard/pool-recreation/inventory", icon: "Boxes", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "inventory_report" },
    { label: "Staff", to: "/dashboard/pool-recreation/staff", icon: "Users", section: "Business Units", roles: ["OWNER", "GM"], resource: "staff" },
    { label: "Finance", to: "/dashboard/pool-recreation/finance", icon: "PiggyBank", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "accounting" },
    { label: "Settings", to: "/dashboard/pool-recreation/settings", icon: "Settings", section: "Business Units", roles: ["OWNER", "GM"], resource: "business_units_manage" },
  ],
  resources: [
    { key: "poolRecreation.dashboard.view", label: "Pool & Recreation — dashboard", tier: "view" },
    { key: "poolRecreation.areas.view", label: "Pool & Recreation — pools (view)", tier: "view" },
    { key: "poolRecreation.areas.manage", label: "Pool & Recreation — pools (manage)", tier: "manage" },
    { key: "poolRecreation.activities.view", label: "Pool & Recreation — activities (view)", tier: "view" },
    { key: "poolRecreation.activities.manage", label: "Pool & Recreation — activities (manage)", tier: "manage" },
    { key: "poolRecreation.instructors.view", label: "Pool & Recreation — instructors (view)", tier: "view" },
    { key: "poolRecreation.instructors.manage", label: "Pool & Recreation — instructors (manage)", tier: "manage" },
    { key: "poolRecreation.rentals.view", label: "Pool & Recreation — rentals (view)", tier: "view" },
    { key: "poolRecreation.rentals.manage", label: "Pool & Recreation — rentals (manage)", tier: "manage" },
    { key: "poolRecreation.bookings.view", label: "Pool & Recreation — bookings (view)", tier: "view" },
    { key: "poolRecreation.bookings.manage", label: "Pool & Recreation — bookings (manage)", tier: "manage" },
  ],
  routers: [
    gateRouter("pool_recreation", poolAreaRoutes),
    gateRouter("pool_recreation", poolActivityRoutes),
    gateRouter("pool_recreation", poolInstructorRoutes),
    gateRouter("pool_recreation", poolRentalRoutes),
    gateRouter("pool_recreation", poolBookingRoutes),
  ],
  // FULL, not READONLY — the guest routes resolve propertyId from
  // getActiveReservation (requires CHECKED_IN), same reasoning as
  // Conference/Gym/Transportation's customerPortal entries.
  customerPortal: [{ label: "Pool & Recreation", to: "/account/pool", icon: "Waves", requiredAccessLevel: "FULL" }],
  subscription: { tier: "addon", requiresSubscription: true },
  order: 9,
};
