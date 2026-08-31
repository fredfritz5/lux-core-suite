import spaRoutes from "../../spa/spaRoutes.js";
import spaTreatmentRoutes from "../../spa/spaTreatmentRoutes.js";
import spaTherapistRoutes from "../../spa/spaTherapistRoutes.js";
import spaPackageRoutes from "../../spa/spaPackageRoutes.js";
import spaAppointmentRoutes from "../../spa/spaAppointmentRoutes.js";
import { gateRouter } from "../businessUnitMiddleware.js";
import type { BusinessUnitDefinition } from "../businessUnitContract.js";

// EPIC 3 Phase 1 — replicates the Restaurant Business Unit's pattern (EPIC 2
// Phase 1) almost exactly. Deliberately standalone-capable: every model in
// spaService.ts/spaTreatmentService.ts/spaTherapistService.ts/
// spaPackageService.ts is tenantId-only, no propertyId, no dependency on
// Accommodation.
//
// EPIC 1 gap-closure — appointments are now a real live-calendar booking
// engine (double-booking prevention via Postgres EXCLUDE constraints,
// full BOOKED..PAID lifecycle, guest linkage, package purchases, retail
// sales) and the Guest Portal integration is real (guest/spa/* routes in
// guestPortalRoutes.ts, gated the same way as every other BU).
//
// Phase 6 (Guest Portal completion, 2026-08-31) — customerPortal was
// left empty despite those guest/spa/* routes already existing; that
// was an oversight (every other BU with a working guest route set had
// its nav entry too), fixed here now that account.spa.tsx exists.
//
// Not to be confused with the pre-existing, unrelated FacilityType.SPA /
// Facility / FacilityBooking system (propertyId-scoped, guest-bookable) —
// left untouched by this Business Unit entirely.
export const spaBusinessUnit: BusinessUnitDefinition = {
  id: "spa",
  name: "Spa & Wellness",
  description: "Treatments, treatment rooms, therapists, and packages for organizations that run a spa — with or without Accommodation.",
  icon: "Sparkles",
  navigation: [
    { label: "Dashboard", to: "/dashboard/spa", icon: "LayoutDashboard", section: "Business Units", roles: ["OWNER", "GM"], resource: "spa.dashboard.view" },
    { label: "Treatments", to: "/dashboard/spa/treatments", icon: "Sparkles", section: "Business Units", roles: ["OWNER", "GM"], resource: "spa.treatments.view" },
    { label: "Treatment Categories", to: "/dashboard/spa/treatment-categories", icon: "Sparkles", section: "Business Units", roles: ["OWNER", "GM"], resource: "spa.treatments.view" },
    { label: "Treatment Rooms", to: "/dashboard/spa/treatment-rooms", icon: "DoorOpen", section: "Business Units", roles: ["OWNER", "GM"], resource: "spa.treatmentRooms.view" },
    { label: "Therapists", to: "/dashboard/spa/therapists", icon: "Users", section: "Business Units", roles: ["OWNER", "GM"], resource: "spa.therapists.view" },
    { label: "Packages", to: "/dashboard/spa/packages", icon: "Boxes", section: "Business Units", roles: ["OWNER", "GM"], resource: "spa.packages.view" },
    { label: "Appointments", to: "/dashboard/spa/appointments", icon: "CalendarCheck", section: "Business Units", roles: ["OWNER", "GM"], resource: "spa.appointments.view" },
    { label: "Retail Sales", to: "/dashboard/spa/retail-sales", icon: "ShoppingBag", section: "Business Units", roles: ["OWNER", "GM"], resource: "spa.retail.view" },
    { label: "Reports", to: "/dashboard/spa/reports", icon: "BarChart3", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "reports" },
    // EPIC1 gap-closure (user feedback, 2026-08-30) — same shared-panel
    // pattern as Accommodation/Restaurant (see accommodation.ts's
    // comments). Distinct from the cross-BU rollups (kept, unchanged).
    { label: "Inventory", to: "/dashboard/spa/inventory", icon: "Boxes", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "inventory_report" },
    { label: "Staff", to: "/dashboard/spa/staff", icon: "Users", section: "Business Units", roles: ["OWNER", "GM"], resource: "staff" },
    { label: "Finance", to: "/dashboard/spa/finance", icon: "PiggyBank", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "accounting" },
    { label: "Settings", to: "/dashboard/spa/settings", icon: "Settings", section: "Business Units", roles: ["OWNER", "GM"], resource: "business_units_manage" },
  ],
  resources: [
    { key: "spa.dashboard.view", label: "Spa — dashboard", tier: "view" },
    { key: "spa.treatments.view", label: "Spa — treatments & categories (view)", tier: "view" },
    { key: "spa.treatments.manage", label: "Spa — treatments & categories (manage)", tier: "manage" },
    { key: "spa.treatmentRooms.view", label: "Spa — treatment rooms (view)", tier: "view" },
    { key: "spa.treatmentRooms.manage", label: "Spa — treatment rooms (manage)", tier: "manage" },
    { key: "spa.therapists.view", label: "Spa — therapists (view)", tier: "view" },
    { key: "spa.therapists.manage", label: "Spa — therapists (manage)", tier: "manage" },
    { key: "spa.packages.view", label: "Spa — packages (view)", tier: "view" },
    { key: "spa.packages.manage", label: "Spa — packages (manage)", tier: "manage" },
    { key: "spa.appointments.view", label: "Spa — appointments (view)", tier: "view" },
    { key: "spa.appointments.manage", label: "Spa — appointments (manage)", tier: "manage" },
    { key: "spa.retail.view", label: "Spa — retail sales (view)", tier: "view" },
    { key: "spa.retail.manage", label: "Spa — retail sales (manage)", tier: "manage" },
  ],
  routers: [
    gateRouter("spa", spaRoutes),
    gateRouter("spa", spaTreatmentRoutes),
    gateRouter("spa", spaTherapistRoutes),
    gateRouter("spa", spaPackageRoutes),
    gateRouter("spa", spaAppointmentRoutes),
  ],
  customerPortal: [{ label: "Spa & Wellness", to: "/account/spa", icon: "Sparkles", requiredAccessLevel: "FULL" }],
  subscription: { tier: "addon", requiresSubscription: true },
  order: 5,
};
