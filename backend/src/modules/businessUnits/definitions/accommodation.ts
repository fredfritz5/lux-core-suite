import reservationRoutes from "../../reservations/reservationRoutes.js";
import roomStatusRoutes from "../../housekeeping/roomStatusRoutes.js";
import myRoomsRoutes from "../../housekeeping/myRoomsRoutes.js";
import channelRoutes from "../../channels/channelRoutes.js";
import accommodationPropertyRoutes from "./accommodationPropertyRoutes.js";
import accommodationSetupRoutes from "../../accommodation/accommodationSetupRoutes.js";
import occupancyRoutes from "../../accommodation/occupancyRoutes.js";
import ratePlanRoutes from "../../accommodation/ratePlanRoutes.js";
import { gateHotelRouter, gateRouter } from "../businessUnitMiddleware.js";
import type { BusinessUnitDefinition } from "../businessUnitContract.js";

// The first (and, this phase, only) registered Business Unit — everything
// that only makes sense for an organization that rents out physical
// rooms. reservationRoutes/roomStatusRoutes/channelRoutes are existing,
// already-working routers wrapped with gateRouter rather than edited —
// see businessUnitMiddleware.ts's comment on why. accommodationPropertyRoutes
// is the one genuinely new file this unit owns (relocated out of
// tenantRoutes.ts).
export const accommodationBusinessUnit: BusinessUnitDefinition = {
  id: "accommodation",
  name: "Accommodation",
  description: "Rooms, reservations, front desk, and OTA channel sync for organizations that rent out physical rooms.",
  icon: "BedDouble",
  navigation: [
    { label: "Accommodation Overview", to: "/dashboard/accommodation", icon: "BedDouble", section: "Business Units", roles: ["OWNER", "GM", "FRONT_DESK", "HOUSEKEEPING"] },
    { label: "Front Desk", to: "/dashboard/frontdesk", icon: "IdCard", section: "Business Units", roles: ["OWNER", "GM", "FRONT_DESK"], resource: "reservations" },
    { label: "Reservations", to: "/dashboard/reservations", icon: "CalendarCheck", section: "Business Units", roles: ["OWNER", "GM", "FRONT_DESK"], resource: "reservations" },
    { label: "Accommodation Units", to: "/dashboard/accommodation/units", icon: "BedDouble", section: "Business Units", roles: ["OWNER", "GM", "FRONT_DESK", "HOUSEKEEPING"] },
    // Housekeeping/Concierge/Guests moved here from the static nav —
    // same reasoning as Front Desk/Reservations/Rooms above: none of
    // these mean anything for an organization with no guests staying in
    // rooms. roles/resource values carried over unchanged from
    // role-nav.tsx's old static entries.
    { label: "Housekeeping", to: "/dashboard/housekeeping", icon: "ClipboardList", section: "Business Units", roles: ["OWNER", "GM", "HOUSEKEEPING"], resource: "housekeeping" },
    { label: "Concierge", to: "/dashboard/concierge", icon: "ConciergeBell", section: "Business Units", roles: ["OWNER", "GM", "FRONT_DESK"], resource: "concierge" },
    { label: "Guests", to: "/dashboard/guests", icon: "Users", section: "Business Units", roles: ["OWNER", "GM", "FRONT_DESK"] },
    { label: "OTA Channels", to: "/dashboard/channels", icon: "Radio", section: "Business Units", roles: ["OWNER", "GM"], resource: "channels" },
    // Moved here from role-nav.tsx's static array (user feedback,
    // 2026-08-30) — same reasoning as Housekeeping/Concierge/Guests
    // above: occupancy/ADR/RevPAR/booking-source metrics and guest-room-
    // adjacent request queues are just as meaningless for an
    // organization with no Accommodation installed as Front Desk was.
    // roles/resource values carried over unchanged from their old
    // static entries.
    { label: "Dashboard", to: "/dashboard", icon: "BarChart3", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING", "AI_SERVICE"], resource: "reports" },
    { label: "Portfolio Analytics", to: "/dashboard/owner/analytics", icon: "PiggyBank", section: "Business Units", roles: ["OWNER"] },
    { label: "Analytics", to: "/dashboard/analytics", icon: "BarChart3", section: "Business Units", roles: ["OWNER", "GM"] },
    { label: "Guest Requests", to: "/dashboard/guest-requests", icon: "Inbox", section: "Business Units", roles: ["OWNER", "GM", "FRONT_DESK"], resource: "guest_requests_queue" },
    { label: "Maintenance", to: "/dashboard/maintenance", icon: "Wrench", section: "Business Units", roles: ["OWNER", "GM", "FRONT_DESK", "HOUSEKEEPING", "SECURITY"], resource: "maintenance_report" },
    { label: "Lost & Found", to: "/dashboard/lost-found", icon: "PackageSearch", section: "Business Units", roles: ["OWNER", "GM", "FRONT_DESK", "HOUSEKEEPING", "SECURITY"], resource: "lost_found_report" },
    // EPIC1 gap-closure (user feedback, 2026-08-30) — Accommodation's own
    // inventory page (linens/toiletries/cleaning supplies), distinct
    // from the cross-BU rollup at /dashboard/inventory (kept, unchanged
    // — Owner/GM still want that aggregate view). See
    // BusinessUnitInventoryPanel's own header comment.
    { label: "Inventory", to: "/dashboard/accommodation/inventory", icon: "Boxes", section: "Business Units", roles: ["OWNER", "GM", "HOUSEKEEPING", "FRONT_DESK", "ACCOUNTING"], resource: "inventory_report" },
    // EPIC1 gap-closure (user feedback, 2026-08-30) — Accommodation's own
    // staff roster + leave (Staff.primaryBusinessUnitId-scoped), distinct
    // from the cross-BU rollup at /dashboard/staff (kept, unchanged).
    { label: "Staff", to: "/dashboard/accommodation/staff", icon: "Users", section: "Business Units", roles: ["OWNER", "GM"], resource: "staff" },
    // EPIC1 gap-closure (user feedback, 2026-08-30) — Accommodation's own
    // revenue/expenses/purchase-orders view (Payment/Expense/PurchaseOrder
    // .businessUnitId-scoped), distinct from the cross-BU rollup at
    // /dashboard/finance (kept, unchanged).
    { label: "Finance", to: "/dashboard/accommodation/finance", icon: "PiggyBank", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "accounting" },
    // EPIC1 gap-closure (user feedback, 2026-08-30) — Accommodation's
    // first dedicated, date-range Reports page (see reportingService
    // .getAccommodationSalesReport's own comment), same "Reports" role/
    // resource shape every other Business Unit's own Reports entry uses.
    { label: "Reports", to: "/dashboard/accommodation/reports", icon: "Receipt", section: "Business Units", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "reports" },
  ],
  resources: [
    { key: "reservations", label: "Reservations", tier: "manage" },
    { key: "properties", label: "Properties", tier: "manage" },
    { key: "housekeeping", label: "Housekeeping (room status)", tier: "manage" },
    { key: "channels", label: "OTA Channels", tier: "manage" },
  ],
  routers: [
    gateHotelRouter(reservationRoutes),
    // WP-8C — own-room view/updates; first among the room routers so /rooms/mine is never read as /rooms/:id.
    gateRouter("accommodation", myRoomsRoutes),
    gateRouter("accommodation", roomStatusRoutes),
    gateRouter("accommodation", channelRoutes),
    gateRouter("accommodation", accommodationPropertyRoutes),
    // P2 Package 1 — operating models, setup status, buildings, eligibility.
    gateRouter("accommodation", accommodationSetupRoutes),
    // P2 Package 1 (A3a) — availability, holds, inventory blocks.
    gateRouter("accommodation", occupancyRoutes),
    // P2-A3b — property-scoped rate plans, dated rates and authoritative quotes.
    gateRouter("accommodation", ratePlanRoutes),
  ],
  customerPortal: [
    // Icon matches exactly what account.index.tsx's "Your Room" link
    // rendered before this moved out of hardcoded JSX — DoorOpen, not
    // BedDouble (BedDouble is Rooms' own staff-dashboard icon).
    { label: "Your Room", to: "/account/room", icon: "DoorOpen", requiredAccessLevel: "FULL" },
  ],
  subscription: { tier: "core", requiresSubscription: false },
  order: 1,
};
