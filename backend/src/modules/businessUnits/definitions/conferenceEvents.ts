import type { BusinessUnitDefinition } from "../businessUnitContract.js";

// Placeholder — see spa.ts's header comment for why this is deliberately
// empty beyond install/nav/placeholder-page.
export const conferenceEventsBusinessUnit: BusinessUnitDefinition = {
  id: "conference_events",
  name: "Conference & Events",
  description: "Venue booking, equipment, and event coordination. Not yet implemented — registered to prove an organization doesn't need Accommodation to exist.",
  icon: "CalendarRange",
  navigation: [
    { label: "Conference & Events", to: "/dashboard/conference-events", icon: "CalendarRange", section: "Operations", roles: ["OWNER", "GM"] },
  ],
  resources: [],
  routers: [],
  customerPortal: [],
  subscription: { tier: "addon", requiresSubscription: true },
};
