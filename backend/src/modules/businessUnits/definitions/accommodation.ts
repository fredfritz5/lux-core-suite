import reservationRoutes from "../../reservations/reservationRoutes.js";
import roomStatusRoutes from "../../housekeeping/roomStatusRoutes.js";
import channelRoutes from "../../channels/channelRoutes.js";
import accommodationPropertyRoutes from "./accommodationPropertyRoutes.js";
import { gateRouter } from "../businessUnitMiddleware.js";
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
    { label: "Front Desk", to: "/dashboard/frontdesk", icon: "IdCard", section: "Operations", roles: ["OWNER", "GM", "FRONT_DESK"], resource: "reservations" },
    { label: "Reservations", to: "/dashboard/reservations", icon: "CalendarCheck", section: "Operations", roles: ["OWNER", "GM", "FRONT_DESK"], resource: "reservations" },
    { label: "Rooms", to: "/dashboard/rooms", icon: "BedDouble", section: "Operations", roles: ["OWNER", "GM", "FRONT_DESK", "HOUSEKEEPING"] },
    { label: "Properties", to: "/dashboard/properties", icon: "Building2", section: "Property", roles: ["OWNER", "GM"], resource: "properties" },
    { label: "OTA Channels", to: "/dashboard/channels", icon: "Radio", section: "Property", roles: ["OWNER", "GM"], resource: "channels" },
  ],
  resources: [
    { key: "reservations", label: "Reservations", tier: "manage" },
    { key: "properties", label: "Properties", tier: "manage" },
    { key: "housekeeping", label: "Housekeeping (room status)", tier: "manage" },
    { key: "channels", label: "OTA Channels", tier: "manage" },
  ],
  routers: [
    gateRouter("accommodation", reservationRoutes),
    gateRouter("accommodation", roomStatusRoutes),
    gateRouter("accommodation", channelRoutes),
    gateRouter("accommodation", accommodationPropertyRoutes),
  ],
  customerPortal: [
    // Icon matches exactly what account.index.tsx's "Your Room" link
    // rendered before this moved out of hardcoded JSX — DoorOpen, not
    // BedDouble (BedDouble is Rooms' own staff-dashboard icon).
    { label: "Your Room", to: "/account/room", icon: "DoorOpen", requiredAccessLevel: "FULL" },
  ],
  subscription: { tier: "core", requiresSubscription: false },
};
